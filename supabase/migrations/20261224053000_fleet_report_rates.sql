create table public.fleet_internal_rates (
 id uuid primary key default gen_random_uuid(),
 asset_id uuid not null references public.assets(id) on delete cascade,
 weekly_rate numeric(12,2) not null check(weekly_rate>=0 and weekly_rate<1e10),
 monthly_rate numeric(12,2) not null check(monthly_rate>=0 and monthly_rate<1e10),
 daily_rate numeric(12,2) not null check(daily_rate>=0 and daily_rate<'Infinity'::numeric),
 unique(asset_id)
);
create table public.fleet_site_events (
 id uuid primary key default gen_random_uuid(), asset_id uuid not null,
 asset_tag text not null, location text not null, recorded_at timestamptz not null default clock_timestamp()
);
alter table public.fleet_internal_rates enable row level security;
alter table public.fleet_site_events enable row level security;
revoke all on public.fleet_internal_rates, public.fleet_site_events from anon,authenticated;
grant select on public.fleet_internal_rates, public.fleet_site_events to authenticated;
grant insert(asset_id,weekly_rate,monthly_rate,daily_rate),update(asset_id,weekly_rate,monthly_rate,daily_rate) on public.fleet_internal_rates to authenticated;
create policy fleet_rate_read on public.fleet_internal_rates for select to authenticated using(true);
create policy fleet_rate_owner on public.fleet_internal_rates for all to authenticated using ((select auth.uid())='de197a8c-7681-4dd3-85e4-5becd4db8685') with check ((select auth.uid())='de197a8c-7681-4dd3-85e4-5becd4db8685');
create policy fleet_site_read on public.fleet_site_events for select to authenticated using(true);
create function public.record_fleet_site() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and lower(trim(old.location)) is not distinct from lower(trim(new.location)) then return new; end if;
 if nullif(trim(new.asset_tag),'') is not null then
 insert into public.fleet_site_events(asset_id,asset_tag,location) values(new.id,new.asset_tag,coalesce(nullif(trim(new.location),''),'Unassigned'));
 end if;
 return new;
end $$;
revoke execute on function public.record_fleet_site() from public,anon,authenticated;
create trigger record_fleet_site after insert or update of location on public.assets for each row execute function public.record_fleet_site();
insert into public.fleet_site_events(asset_id,asset_tag,location,recorded_at)
select id,asset_tag,trim(location),coalesce(scanned_date::timestamptz,last_update_date::timestamptz,now()) from public.assets where nullif(trim(location),'') is not null and nullif(trim(asset_tag),'') is not null;

