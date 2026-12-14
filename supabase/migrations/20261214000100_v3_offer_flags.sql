-- v3.6.0: reservation and multi-stop flags sent by UberIntel.
-- The phone sends isReservation / isMultiStop (booleans, false when not seen) and optionally stopCount.
-- A stop count above zero also marks the offer multi-stop. On repeat sends a flag that was ever true stays true,
-- and the largest stop count wins. Needs the history table from 20261213000300 (PR 7), already applied.

alter table public.uber_offers
    add column if not exists is_reservation boolean not null default false,
    add column if not exists is_multi_stop boolean not null default false,
    add column if not exists stop_count smallint check (stop_count is null or stop_count between 0 and 20);

alter table public.uber_offer_history
    add column if not exists is_reservation boolean not null default false,
    add column if not exists is_multi_stop boolean not null default false,
    add column if not exists stop_count smallint check (stop_count is null or stop_count between 0 and 20);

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
        is_dummy, is_reservation, is_multi_stop, stop_count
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
        v_stop_count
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
        stop_count = greatest(o.stop_count, excluded.stop_count)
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

create or replace function public.record_uber_offer_history()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
    if new.is_dummy then
        return new;
    end if;

    insert into public.uber_offer_history as h (
        owner_id, client_offer_id, captured_at, received_at, card_type, ride_type,
        fare_pence, holiday_pay_pence, rider_rating,
        pickup_minutes, pickup_miles, trip_minutes, trip_miles,
        pickup_name, pickup_area, pickup_postcode, pickup_lat, pickup_lon,
        destination_name, destination_area, destination_postcode, destination_lat, destination_lon,
        is_reservation, is_multi_stop, stop_count
    ) values (
        new.owner_id, new.client_offer_id, new.captured_at, new.received_at, new.card_type, new.ride_type,
        new.fare_pence, new.holiday_pay_pence, new.rider_rating,
        new.pickup_minutes, new.pickup_miles, new.trip_minutes, new.trip_miles,
        new.pickup_name, new.pickup_area, new.pickup_postcode, new.pickup_lat, new.pickup_lon,
        new.destination_name, new.destination_area, new.destination_postcode, new.destination_lat, new.destination_lon,
        new.is_reservation, new.is_multi_stop, new.stop_count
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
        is_reservation = h.is_reservation or excluded.is_reservation,
        is_multi_stop = h.is_multi_stop or excluded.is_multi_stop,
        stop_count = greatest(h.stop_count, excluded.stop_count),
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
$function$;

revoke all on function public.record_uber_offer_history() from public, anon, authenticated;
