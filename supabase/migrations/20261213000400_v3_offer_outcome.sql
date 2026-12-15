-- Migration: 20261213000400_v3_offer_outcome
-- Description: The phone reports whether an offer was accepted. The first answer
-- wins; an unknown client_offer_id is ignored (its offer POST may have failed).
-- The history trigger never writes outcome columns, so later offer updates keep it.

create or replace function public.set_uber_offer_outcome(
    p_device_token text,
    p_client_offer_id text,
    p_outcome text,
    p_outcome_at timestamptz default now()
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_owner uuid;
    v_rows integer;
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
    return v_rows > 0;
end;
$$;

revoke all on function public.set_uber_offer_outcome(text, text, text, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.set_uber_offer_outcome(text, text, text, timestamptz) to anon, authenticated;
