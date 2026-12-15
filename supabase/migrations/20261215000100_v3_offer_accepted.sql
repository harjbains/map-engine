-- Beta auto-navigation: the phone reports an accepted ride quickly, and map-engine (listening to
-- uber_offers via Realtime) starts Navigate to A, or queues the ride when it came during a trip.
alter table public.uber_offers
    add column if not exists accepted_at timestamptz,
    add column if not exists during_trip boolean not null default false;

-- The outcome RPC keeps its signature; an accept now also stamps the live offer row.
create or replace function public.set_uber_offer_outcome(p_device_token text, p_client_offer_id text, p_outcome text, p_outcome_at timestamp with time zone default now())
 returns boolean
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
    v_owner uuid;
    v_rows integer;
    v_live integer := 0;
begin
    if p_device_token is null or char_length(p_device_token) < 32 then
        raise exception 'invalid device token' using errcode = '28000';
    end if;
    select owner_id into v_owner
    from public.uber_offer_devices
    where token_hash = encode(extensions.digest(p_device_token, 'sha256'), 'hex')
      and revoked_at is null;
    if not found then
        raise exception 'invalid device token' using errcode = '28000';
    end if;
    if p_outcome is null or p_outcome not in ('accepted', 'not_accepted') then
        raise exception 'outcome must be accepted or not_accepted' using errcode = '22023';
    end if;

    update public.uber_offer_history
    set outcome = p_outcome, outcome_at = coalesce(p_outcome_at, now()), updated_at = now()
    where owner_id = v_owner and client_offer_id = p_client_offer_id and outcome is null;
    get diagnostics v_rows = row_count;

    if p_outcome = 'accepted' then
        update public.uber_offers
        set accepted_at = coalesce(p_outcome_at, now())
        where owner_id = v_owner and client_offer_id = p_client_offer_id and accepted_at is null;
        get diagnostics v_live = row_count;
    end if;
    return v_rows > 0 or v_live > 0;
end;
$function$;

-- submit_uber_offer: same as before plus "duringTrip" (the phone saw the offer while already on a trip).
create or replace function public.submit_uber_offer(p_device_token text, p_offer jsonb)
 returns uuid
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
    v_device public.uber_offer_devices;
    v_id uuid;
    v_pickup jsonb := coalesce(p_offer -> 'pickup', '{}'::jsonb);
    v_destination jsonb := coalesce(p_offer -> 'destination', '{}'::jsonb);
    v_stop_count smallint := case when p_offer ? 'stopCount' and jsonb_typeof(p_offer -> 'stopCount') = 'number'
        then least(greatest(round((p_offer ->> 'stopCount')::numeric), 0), 20)::smallint end;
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

    if (select count(*) from public.uber_offers
        where device_id = v_device.id and received_at > now() - interval '1 hour') >= 300 then
        raise exception 'too many offers' using errcode = '54000';
    end if;

    insert into public.uber_offers as o (
        owner_id, device_id, client_offer_id, captured_at, card_type, ride_type,
        fare_pence, holiday_pay_pence, rider_rating,
        pickup_minutes, pickup_miles, trip_minutes, trip_miles,
        pickup_name, pickup_area, pickup_postcode, pickup_lat, pickup_lon,
        destination_name, destination_area, destination_postcode, destination_lat, destination_lon,
        is_dummy, is_reservation, is_multi_stop, stop_count, during_trip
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
        coalesce((p_offer ->> 'isDummy')::boolean, false),
        coalesce((p_offer ->> 'isReservation')::boolean, false),
        coalesce((p_offer ->> 'isMultiStop')::boolean, false) or coalesce(v_stop_count, 0) > 0,
        v_stop_count,
        coalesce((p_offer ->> 'duringTrip')::boolean, false)
    )
    on conflict (owner_id, client_offer_id) do update set
        card_type = coalesce(o.card_type, excluded.card_type),
        ride_type = coalesce(o.ride_type, excluded.ride_type),
        holiday_pay_pence = coalesce(o.holiday_pay_pence, excluded.holiday_pay_pence),
        rider_rating = coalesce(o.rider_rating, excluded.rider_rating),
        pickup_minutes = coalesce(o.pickup_minutes, excluded.pickup_minutes),
        pickup_miles = coalesce(o.pickup_miles, excluded.pickup_miles),
        trip_minutes = coalesce(o.trip_minutes, excluded.trip_minutes),
        trip_miles = coalesce(o.trip_miles, excluded.trip_miles),
        pickup_name = coalesce(o.pickup_name, excluded.pickup_name),
        pickup_area = coalesce(o.pickup_area, excluded.pickup_area),
        pickup_postcode = coalesce(o.pickup_postcode, excluded.pickup_postcode),
        pickup_lat = coalesce(o.pickup_lat, excluded.pickup_lat),
        pickup_lon = coalesce(o.pickup_lon, excluded.pickup_lon),
        destination_name = coalesce(o.destination_name, excluded.destination_name),
        destination_area = coalesce(o.destination_area, excluded.destination_area),
        destination_postcode = coalesce(o.destination_postcode, excluded.destination_postcode),
        destination_lat = coalesce(o.destination_lat, excluded.destination_lat),
        destination_lon = coalesce(o.destination_lon, excluded.destination_lon),
        is_reservation = o.is_reservation or excluded.is_reservation,
        is_multi_stop = o.is_multi_stop or excluded.is_multi_stop,
        stop_count = greatest(o.stop_count, excluded.stop_count),
        during_trip = o.during_trip or excluded.during_trip
    where o.device_id = excluded.device_id
    returning id into v_id;

    if v_id is null then
        select id into v_id from public.uber_offers
        where owner_id = v_device.owner_id and client_offer_id = p_offer ->> 'clientOfferId';
    end if;

    update public.uber_offer_devices set last_seen_at = now() where id = v_device.id;
    delete from public.uber_offers where owner_id = v_device.owner_id and received_at < now() - interval '7 days';
    return v_id;
end;
$function$;
