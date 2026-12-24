alter table public.fleet_internal_rates
  add column effective_from date not null default current_date,
  drop constraint fleet_internal_rates_asset_id_key,
  add constraint fleet_rate_start unique(asset_id,effective_from);
alter table public.fleet_internal_rates alter column effective_from drop default;
revoke update(asset_id,daily_rate,weekly_rate,monthly_rate) on public.fleet_internal_rates from authenticated;
grant insert(effective_from) on public.fleet_internal_rates to authenticated;
notify pgrst, 'reload schema';
