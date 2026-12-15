-- Screen timings for live offers: when the map page got the offer, showed the
-- A/B pins and drew the route (page clock, ms since epoch). Used to find where
-- the delay is between the phone reading a card and the Tesla showing it.

alter table public.uber_offers add column if not exists page_timing jsonb;

create or replace function public.record_uber_offer_page_timing(p_offer_id uuid, p_timing jsonb)
returns boolean
language plpgsql
security definer
set search_path to ''
as $$
declare
    v_rows integer;
begin
    if auth.uid() is null or p_timing is null or pg_column_size(p_timing) > 4000 then
        return false;
    end if;
    update public.uber_offers
    set page_timing = p_timing
    where id = p_offer_id and owner_id = auth.uid() and page_timing is null;
    get diagnostics v_rows = row_count;
    return v_rows > 0;
end;
$$;

revoke all on function public.record_uber_offer_page_timing(uuid, jsonb) from public, anon;
grant execute on function public.record_uber_offer_page_timing(uuid, jsonb) to authenticated;
