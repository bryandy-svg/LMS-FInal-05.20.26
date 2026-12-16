alter table public.purchase_orders add column if not exists backorder_days integer check (backorder_days between 0 and 3650);
