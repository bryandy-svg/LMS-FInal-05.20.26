-- Preserve insertion order without updating historical accounting documents.
-- Legacy rows remain NULL and retain their previous UUID ordering in the UI.
create sequence public.document_part_entry_order_seq as bigint;
grant usage on sequence public.document_part_entry_order_seq to authenticated, service_role;

alter table public.purchase_order_lines add column entry_order bigint;
alter table public.sales_order_lines add column entry_order bigint;
alter table public.work_order_parts add column entry_order bigint;

create function public.preserve_document_part_entry_order()
returns trigger language plpgsql security invoker set search_path = pg_catalog as $$
declare prior_order bigint; prior_exists boolean;
begin
  if tg_op = 'UPDATE' then
    new.entry_order := old.entry_order;
    return new;
  end if;
  -- An upsert executes BEFORE INSERT before its conflict UPDATE. Preserve the
  -- original sequence, including NULL for a legacy row, on retries/updates.
  execute format('select true, entry_order from %I.%I where id = $1', tg_table_schema, tg_table_name)
    into prior_exists, prior_order using new.id;
  if coalesce(prior_exists, false) then
    new.entry_order := prior_order;
  else
    new.entry_order := nextval('public.document_part_entry_order_seq'::regclass);
  end if;
  return new;
end;
$$;
revoke all on function public.preserve_document_part_entry_order() from public, anon;
grant execute on function public.preserve_document_part_entry_order() to authenticated, service_role;

create trigger preserve_entry_order before insert or update on public.purchase_order_lines
for each row execute function public.preserve_document_part_entry_order();
create trigger preserve_entry_order before insert or update on public.sales_order_lines
for each row execute function public.preserve_document_part_entry_order();
create trigger preserve_entry_order before insert or update on public.work_order_parts
for each row execute function public.preserve_document_part_entry_order();

comment on column public.purchase_order_lines.entry_order is 'Immutable first-insert order; NULL denotes legacy rows whose original entry order was not recorded.';
comment on column public.sales_order_lines.entry_order is 'Immutable first-insert order; NULL denotes legacy rows whose original entry order was not recorded.';
comment on column public.work_order_parts.entry_order is 'Immutable first-insert order; NULL denotes legacy rows whose original entry order was not recorded.';
