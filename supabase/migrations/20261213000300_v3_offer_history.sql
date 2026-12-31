-- Migration: 20261213000300_v3_offer_history
-- Description: Permanent record of every real (non-dummy) offer, for analysing
-- Harj's acceptance strategy. Kept forever with full addresses (Harj's choice,
-- 13 Dec 2026), unlike uber_offers which is cleared after 7 days.
-- Filled by a trigger on uber_offers, so the phone payload is unchanged.
-- Owner-only reads; no client writes.

create table public.uber_offer_history (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null references auth.users(id) on delete cascade,
    client_offer_id text not null,
    captured_at timestamptz not null,
    received_at timestamptz not null,
    card_type text,
    ride_type text,
    fare_pence integer not null,
    holiday_pay_pence integer,
    rider_rating text,
    pickup_minutes integer,
    pickup_miles numeric(6,1),
    trip_minutes integer,
    trip_miles numeric(6,1),
    pickup_name text,
    pickup_area text,
    pickup_postcode text,
    pickup_lat double precision,
    pickup_lon double precision,
    destination_name text,
    destination_area text,
    destination_postcode text,
    destination_lat double precision,
    destination_lon double precision,
    -- Derived on every write (fare / trip miles; fare per hour of pickup + trip).
    pence_per_mile integer,
    pence_per_hour integer,
    local_weekday smallint check (local_weekday between 1 and 7), -- ISO: 1 = Monday, Europe/London
    local_hour smallint check (local_hour between 0 and 23),       -- Europe/London
    -- Filled in later by the phone.
    outcome text check (outcome in ('accepted', 'not_accepted', 'unknown')),
    outcome_at timestamptz,
    driver_district text check (char_length(driver_district) <= 10),
    updated_at timestamptz not null default now(),
    unique (owner_id, client_offer_id)
);

create index uber_offer_history_owner_captured_idx on public.uber_offer_history (owner_id, captured_at desc);

alter table public.uber_offer_history enable row level security;

create policy "Owners can read their offer history"
    on public.uber_offer_history for select
    using (auth.uid() = owner_id);

revoke insert, update, delete on public.uber_offer_history from anon, authenticated;

create or replace function public.record_uber_offer_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.is_dummy then
        return new;
    end if;

    insert into public.uber_offer_history as h (
        owner_id, client_offer_id, captured_at, received_at, card_type, ride_type,
        fare_pence, holiday_pay_pence, rider_rating,
        pickup_minutes, pickup_miles, trip_minutes, trip_miles,
        pickup_name, pickup_area, pickup_postcode, pickup_lat, pickup_lon,
        destination_name, destination_area, destination_postcode, destination_lat, destination_lon
    ) values (
        new.owner_id, new.client_offer_id, new.captured_at, new.received_at, new.card_type, new.ride_type,
        new.fare_pence, new.holiday_pay_pence, new.rider_rating,
        new.pickup_minutes, new.pickup_miles, new.trip_minutes, new.trip_miles,
        new.pickup_name, new.pickup_area, new.pickup_postcode, new.pickup_lat, new.pickup_lon,
        new.destination_name, new.destination_area, new.destination_postcode, new.destination_lat, new.destination_lon
    )
    on conflict (owner_id, client_offer_id) do update set
        card_type = coalesce(h.card_type, excluded.card_type),
        ride_type = coalesce(h.ride_type, excluded.ride_type),
        holiday_pay_pence = coalesce(h.holiday_pay_pence, excluded.holiday_pay_pence),
        rider_rating = coalesce(h.rider_rating, excluded.rider_rating),
        pickup_minutes = coalesce(h.pickup_minutes, excluded.pickup_minutes),
        pickup_miles = coalesce(h.pickup_miles, excluded.pickup_miles),
        trip_minutes = coalesce(h.trip_minutes, excluded.trip_minutes),
        trip_miles = coalesce(h.trip_miles, excluded.trip_miles),
        pickup_name = coalesce(h.pickup_name, excluded.pickup_name),
        pickup_area = coalesce(h.pickup_area, excluded.pickup_area),
        pickup_postcode = coalesce(h.pickup_postcode, excluded.pickup_postcode),
        pickup_lat = coalesce(h.pickup_lat, excluded.pickup_lat),
        pickup_lon = coalesce(h.pickup_lon, excluded.pickup_lon),
        destination_name = coalesce(h.destination_name, excluded.destination_name),
        destination_area = coalesce(h.destination_area, excluded.destination_area),
        destination_postcode = coalesce(h.destination_postcode, excluded.destination_postcode),
        destination_lat = coalesce(h.destination_lat, excluded.destination_lat),
        destination_lon = coalesce(h.destination_lon, excluded.destination_lon),
        updated_at = now();

    update public.uber_offer_history set
        pence_per_mile = case when trip_miles > 0 then round(fare_pence / trip_miles)::integer end,
        pence_per_hour = case when coalesce(pickup_minutes, 0) + coalesce(trip_minutes, 0) > 0 and trip_minutes is not null
            then round(fare_pence * 60.0 / (coalesce(pickup_minutes, 0) + trip_minutes))::integer end,
        local_weekday = extract(isodow from captured_at at time zone 'Europe/London')::smallint,
        local_hour = extract(hour from captured_at at time zone 'Europe/London')::smallint
    where owner_id = new.owner_id and client_offer_id = new.client_offer_id;

    return new;
end;
$$;

revoke all on function public.record_uber_offer_history() from public, anon, authenticated;

create trigger uber_offers_record_history
    after insert or update on public.uber_offers
    for each row execute function public.record_uber_offer_history();

-- Backfill real offers still held in uber_offers (the trigger fills them via a no-op update).
update public.uber_offers set fare_pence = fare_pence where not is_dummy;
