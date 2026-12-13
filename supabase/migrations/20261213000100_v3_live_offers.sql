-- Migration: 20261213000100_v3_live_offers
-- Description: Live ride offers sent from the UberIntel phone app to map-engine.
--
-- The phone has no Supabase Auth session, so it authenticates with a per-device
-- secret token. Only a SHA-256 hash of the token is stored. The phone calls
-- submit_uber_offer() (security definer); it can never read offers back.
-- The signed-in owner reads their own offers and receives inserts via Realtime.
-- Real offers carry passenger addresses, so rows older than 7 days are deleted
-- whenever a new offer arrives. OCR can miss any field, so most are nullable.

create table public.uber_offer_devices (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null references auth.users(id) on delete cascade,
    label text not null default 'UberIntel phone' check (char_length(label) between 1 and 60),
    token_hash text not null unique,
    created_at timestamptz not null default now(),
    last_seen_at timestamptz,
    revoked_at timestamptz
);

alter table public.uber_offer_devices enable row level security;

create policy "Owners can see their offer devices"
    on public.uber_offer_devices for select
    using (auth.uid() = owner_id);

create table public.uber_offers (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null references auth.users(id) on delete cascade,
    device_id uuid references public.uber_offer_devices(id) on delete set null,
    client_offer_id text not null check (char_length(client_offer_id) between 1 and 120),
    captured_at timestamptz not null,
    received_at timestamptz not null default now(),
    card_type text check (card_type in ('BLUE', 'BLACK')),
    ride_type text check (char_length(ride_type) <= 40),
    fare_pence integer not null check (fare_pence between 0 and 100000),
    holiday_pay_pence integer check (holiday_pay_pence between 0 and 10000),
    rider_rating text check (char_length(rider_rating) <= 8),
    pickup_minutes integer check (pickup_minutes between 0 and 600),
    pickup_miles numeric(6,1) check (pickup_miles between 0 and 1000),
    trip_minutes integer check (trip_minutes between 0 and 1440),
    trip_miles numeric(6,1) check (trip_miles between 0 and 2000),
    pickup_name text check (char_length(pickup_name) <= 200),
    pickup_area text check (char_length(pickup_area) <= 120),
    pickup_postcode text check (char_length(pickup_postcode) <= 10),
    pickup_lat double precision check (pickup_lat between -90 and 90),
    pickup_lon double precision check (pickup_lon between -180 and 180),
    destination_name text check (char_length(destination_name) <= 200),
    destination_area text check (char_length(destination_area) <= 120),
    destination_postcode text check (char_length(destination_postcode) <= 10),
    destination_lat double precision check (destination_lat between -90 and 90),
    destination_lon double precision check (destination_lon between -180 and 180),
    is_dummy boolean not null default false,
    unique (owner_id, client_offer_id)
);

create index uber_offers_owner_received_idx on public.uber_offers (owner_id, received_at desc);

alter table public.uber_offers enable row level security;

create policy "Owners can read their offers"
    on public.uber_offers for select
    using (auth.uid() = owner_id);

create policy "Owners can delete their offers"
    on public.uber_offers for delete
    using (auth.uid() = owner_id);

-- Phone -> database. Returns the offer id; a repeated client_offer_id returns the existing id.
create or replace function public.submit_uber_offer(p_device_token text, p_offer jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_device public.uber_offer_devices;
    v_id uuid;
    v_pickup jsonb := coalesce(p_offer -> 'pickup', '{}'::jsonb);
    v_destination jsonb := coalesce(p_offer -> 'destination', '{}'::jsonb);
begin
    if p_device_token is null or char_length(p_device_token) < 32 then
        raise exception 'invalid device token' using errcode = '28000';
    end if;

    select * into v_device
    from public.uber_offer_devices
    where token_hash = encode(extensions.digest(p_device_token, 'sha256'), 'hex')
      and revoked_at is null;
    if not found then
        raise exception 'invalid device token' using errcode = '28000';
    end if;

    -- Basic flood guard: at most 300 offers per device per hour.
    if (select count(*) from public.uber_offers
        where device_id = v_device.id and received_at > now() - interval '1 hour') >= 300 then
        raise exception 'too many offers' using errcode = '54000';
    end if;

    insert into public.uber_offers (
        owner_id, device_id, client_offer_id, captured_at, card_type, ride_type,
        fare_pence, holiday_pay_pence, rider_rating,
        pickup_minutes, pickup_miles, trip_minutes, trip_miles,
        pickup_name, pickup_area, pickup_postcode, pickup_lat, pickup_lon,
        destination_name, destination_area, destination_postcode, destination_lat, destination_lon,
        is_dummy
    ) values (
        v_device.owner_id, v_device.id, nullif(p_offer ->> 'clientOfferId', ''),
        coalesce((p_offer ->> 'capturedAt')::timestamptz, now()),
        p_offer ->> 'cardType', p_offer ->> 'rideType',
        (p_offer ->> 'farePence')::integer, (p_offer ->> 'holidayPayPence')::integer, p_offer ->> 'riderRating',
        (p_offer ->> 'pickupMinutes')::integer, (p_offer ->> 'pickupMiles')::numeric,
        (p_offer ->> 'tripMinutes')::integer, (p_offer ->> 'tripMiles')::numeric,
        v_pickup ->> 'name', v_pickup ->> 'area', v_pickup ->> 'postcode',
        (v_pickup ->> 'lat')::double precision, (v_pickup ->> 'lon')::double precision,
        v_destination ->> 'name', v_destination ->> 'area', v_destination ->> 'postcode',
        (v_destination ->> 'lat')::double precision, (v_destination ->> 'lon')::double precision,
        coalesce((p_offer ->> 'isDummy')::boolean, false)
    )
    on conflict (owner_id, client_offer_id) do nothing
    returning id into v_id;

    if v_id is null then
        select id into v_id from public.uber_offers
        where owner_id = v_device.owner_id and client_offer_id = p_offer ->> 'clientOfferId';
    end if;

    update public.uber_offer_devices set last_seen_at = now() where id = v_device.id;
    delete from public.uber_offers where owner_id = v_device.owner_id and received_at < now() - interval '7 days';
    return v_id;
end;
$$;

-- Signed-in owner creates a phone token. The plain token is returned once and never stored.
create or replace function public.create_uber_offer_device(p_label text default 'UberIntel phone')
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
    if auth.uid() is null then
        raise exception 'sign in required' using errcode = '28000';
    end if;
    insert into public.uber_offer_devices (owner_id, label, token_hash)
    values (auth.uid(), coalesce(nullif(trim(p_label), ''), 'UberIntel phone'), encode(extensions.digest(v_token, 'sha256'), 'hex'));
    return v_token;
end;
$$;

revoke all on function public.submit_uber_offer(text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.submit_uber_offer(text, jsonb) to anon, authenticated;

revoke all on function public.create_uber_offer_device(text) from public, anon, authenticated, service_role;
grant execute on function public.create_uber_offer_device(text) to authenticated;

revoke insert, update on public.uber_offers from anon, authenticated;
revoke insert, update, delete on public.uber_offer_devices from anon, authenticated;

alter publication supabase_realtime add table public.uber_offers;
