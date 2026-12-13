-- Migration: 20261213000200_v3_live_offer_fill_in
-- Description: The phone re-sends the same clientOfferId as later OCR frames
-- read more of the card. A repeat from the same device now fills in columns
-- that are still null; it never overwrites a value already stored (fare and
-- captured_at stay as first sent). Realtime delivers the UPDATE to the page.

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

    insert into public.uber_offers as o (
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
        destination_lon = coalesce(o.destination_lon, excluded.destination_lon)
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
$$;
