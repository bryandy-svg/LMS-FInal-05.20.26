-- Compare cost snapshots at the browser JSON number precision. Keep exact quantity checks.
-- Monetary calculations below remain numeric; actual cost changes and missing snapshots still conflict.
CREATE OR REPLACE FUNCTION public.correct_receipts_atomic(p_changes jsonb, p_posting_date date, p_invoice_no text, p_invoice_date date, p_actor text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 x jsonb; r public.goods_receipts; prod public.products; m public.stock_movements; wo public.work_orders;
 c record; a record; q numeric; base numeric; landed numeric; oldbase numeric; oldcost numeric; consumed numeric;
 partsdelta numeric; landdelta numeric; gross numeric; expense numeric; ref text; account text; source text; glref text; part_id uuid;
 result jsonb:='[]'; snapshot jsonb; delta numeric;
begin
 if auth.uid() is null or not exists(select 1 from public.app_profiles where id=auth.uid() and (lower(role) in ('administrator','admin','owner','accounting') or coalesce(modules,'{}') && array['all','accounting'])) then raise exception 'Accounting access is required to correct receipts.'; end if;
 if p_posting_date is null or exists(select 1 from public.accounting_periods where status='Closed' and closed_through_date>=p_posting_date) then raise exception 'Correction posting date is in a closed period.'; end if;
 if jsonb_typeof(p_changes) is distinct from 'array' or (select count(distinct v->>'id') from jsonb_array_elements(p_changes) v)<>jsonb_array_length(p_changes) then raise exception 'Invalid receipt correction request.'; end if;
 -- Lock in stable order. The entire receipt group succeeds or rolls back together.
 perform 1 from public.goods_receipts where id in(select (v->>'id')::uuid from jsonb_array_elements(p_changes) v) order by id for update;
 perform 1 from public.products where id in(select product_id from public.goods_receipts where id in(select (v->>'id')::uuid from jsonb_array_elements(p_changes) v)) order by id for update;
 for x in select value from jsonb_array_elements(p_changes) order by value->>'id' loop
   select * into strict r from public.goods_receipts where id=(x->>'id')::uuid;
   snapshot:=to_jsonb(r);
   if r.status ~* 'void|revers|cancel' then raise exception 'Receipt % is no longer active.',r.gr_no; end if;
   if r.received_qty is distinct from (x->>'old_qty')::numeric or r.unit_cost::double precision is distinct from (x->>'old_cost')::double precision then raise exception 'Receipt % changed. Reopen AP before correcting it.',r.gr_no; end if;
   q:=(x->>'received_qty')::numeric; base:=(x->>'base_unit_cost')::numeric; landed:=(x->>'landed_unit_cost')::numeric;
   oldbase:=coalesce(nullif(r.base_unit_cost,0),r.unit_cost,0);oldcost:=coalesce(nullif(r.landed_unit_cost,0),r.unit_cost,oldbase);
   if q is null or q<=0 or base is null or base<0 or landed is null or landed<base then raise exception 'Invalid receipt quantity or cost.'; end if;
   partsdelta:=round(q*base-r.received_qty*oldbase,2);landdelta:=round(q*(landed-base)-r.received_qty*(oldcost-oldbase),2);gross:=partsdelta+landdelta;
   if q<>r.received_qty or landed<>oldcost or base<>oldbase then
     if r.product_id is null then raise exception 'Receipt % requires a Product Master link before correcting inventory.',r.gr_no;end if;
     select * into strict prod from public.products where id=r.product_id;
     if p_posting_date<r.gr_date or exists(select 1 from public.stock_movements where product_id=r.product_id and movement_date>p_posting_date) then raise exception 'Use a correction posting date on or after the latest stock movement for %.',r.sku;end if;
     if not exists(select 1 from public.stock_movements where reference_no='SM-'||r.gr_no and product_id=r.product_id and type='Goods Receipt') then raise exception 'Receipt % has no linked stock movement. No correction saved.',r.gr_no;end if;
     select coalesce(sum(quantity),0) into consumed from public.receipt_fifo_consumption(r.id);
     if q<consumed or coalesce(prod.qty,0)+q-r.received_qty<0 then raise exception 'Receipt % cannot be reduced below issued quantity.',r.gr_no;end if;
     ref:='RC-'||r.gr_no||'-'||gen_random_uuid();
     -- Paired valuation-only rows have zero net quantity and preserve every prior cutoff.
     if gross<>0 or q<>r.received_qty then
       insert into public.stock_movements(reference_no,movement_date,type,product_id,sku,product_name,qty,unit_fifo_cost,total_fifo_cost,document_no,entered_by,reason,to_warehouse,to_bin_shelf)
       values(ref||'-OLD',p_posting_date,'Inventory Revaluation',prod.id,prod.sku,prod.name,-r.received_qty,oldcost,r.received_qty*oldcost,r.gr_no,p_actor,'Reverse prior receipt valuation for dated correction',prod.warehouse,prod.bin_shelf),
             (ref||'-NEW',p_posting_date,'Inventory Revaluation',prod.id,prod.sku,prod.name,r.received_qty,oldcost+case when r.received_qty>0 then (gross-(q-r.received_qty)*landed)/r.received_qty else 0 end,r.received_qty*oldcost+gross-(q-r.received_qty)*landed,r.gr_no,p_actor,'Apply corrected receipt valuation',prod.warehouse,prod.bin_shelf);
     end if;
     if q<>r.received_qty then
       insert into public.stock_movements(reference_no,movement_date,type,product_id,sku,product_name,qty,unit_fifo_cost,total_fifo_cost,document_no,entered_by,reason,to_warehouse,to_bin_shelf)
       values(ref||'-QTY',p_posting_date,'Receipt Quantity Correction',prod.id,prod.sku,prod.name,q-r.received_qty,landed,abs(q-r.received_qty)*landed,r.gr_no,p_actor,'Dated receipt quantity correction',prod.warehouse,prod.bin_shelf);
     end if;
     for a in select * from (values('Parts Inventory',gross),('Parts Accrual',-partsdelta),('Landed Cost Accrual',-landdelta)) v(account,amount) where amount<>0 loop
       insert into public.general_ledger(entry_date,posting_date,account,debit,credit,reference,source,status,vendor,invoice_no,invoice_date,description)
       values(p_posting_date,p_posting_date,a.account,greatest(a.amount,0),greatest(-a.amount,0),ref,'Goods Receipt Correction','Posted',r.vendor,p_invoice_no,p_invoice_date,'Dated correction '||r.gr_no);
     end loop;
     -- Correct issued cost without rewriting the original issue movement.
     for c in select * from public.receipt_fifo_consumption(r.id) loop
       expense:=round(c.quantity*(landed-oldcost),2);if expense=0 then continue;end if;
       select * into strict m from public.stock_movements where id=c.movement_id;
       if exists(select 1 from public.stock_movements where reference_no='REV-'||m.reference_no) then raise exception 'Receipt % includes returned stock; review its linked return before changing cost.',r.gr_no;end if;
       account:=null;source:='Inventory Cost Correction';glref:=ref||'-ISSUE-'||m.id;
       if m.type ~* 'repair|work order' then
         select * into wo from public.work_orders where wo_no=m.document_no;
         if wo.id is null then raise exception 'Work order for stock issue % cannot be traced.',m.reference_no;end if;
         part_id:=null;
         select id into part_id from public.work_order_parts where wo_id=wo.id and product_id=m.product_id and position(id::text in coalesce(m.reason,'')||' '||m.reference_no)>0;
         if part_id is null then raise exception 'Part row for stock issue % cannot be traced.',m.reference_no;end if;
         account:=case when nullif(wo.bill_to_customer,'') is null or wo.bill_to_customer ~* 'internal' then 'Repairs & Maintenance' when nullif(wo.invoice_no,'') is not null then 'COGS - Parts' else 'Work Order Parts - WIP' end;
         source:='Work Order Parts';glref:=wo.wo_no||'-PART-'||part_id||'-'||ref||'-'||m.id;
         update public.work_order_parts set unit_cost=unit_cost+expense/nullif(accepted_qty,0) where id=part_id;
       elsif m.type ~* 'invoice issue|sale issue' then account:='COGS - Parts';
       elsif m.type='Supplies Issue' and m.reason like 'Supply issue SHOP-% | PO %' then
         select min(g.account) into account from public.general_ledger g
         where g.reference=substring(m.reason from '^Supply issue (SHOP-[^ ]+) [|]')
           and g.source='Supplies Issue' and g.debit>0 and g.account<>'Parts Inventory'
           and starts_with(g.description,'Shop supplies issuance '||m.sku||' - ')
         having count(distinct g.account)=1;

       else
         select min(g.account) into account from public.general_ledger g where g.debit>0 and g.account<>'Parts Inventory' and (g.reference=m.document_no or g.reference=m.reference_no or g.reference=regexp_replace(m.reference_no,'^SM-','')) having count(distinct g.account)=1;
       end if;
       if account is null then raise exception 'Cost account for issue % cannot be traced. No correction saved.',m.reference_no;end if;
       insert into public.stock_movements(reference_no,movement_date,type,product_id,sku,product_name,qty,unit_fifo_cost,total_fifo_cost,document_no,entered_by,reason,from_warehouse,from_bin_shelf,to_warehouse,to_bin_shelf)
       values(glref||'-OLD',p_posting_date,'Inventory Revaluation',prod.id,prod.sku,prod.name,c.quantity,oldcost,c.quantity*oldcost,m.document_no,p_actor,'[Cost issue:'||m.id||']',m.from_warehouse,m.from_bin_shelf,m.from_warehouse,m.from_bin_shelf),
             (glref||'-NEW',p_posting_date,'Inventory Revaluation',prod.id,prod.sku,prod.name,-c.quantity,oldcost+expense/c.quantity,c.quantity*oldcost+expense,m.document_no,p_actor,'[Cost issue:'||m.id||']',m.from_warehouse,m.from_bin_shelf,m.from_warehouse,m.from_bin_shelf);
       insert into public.general_ledger(entry_date,posting_date,account,debit,credit,reference,source,status,vendor,invoice_no,invoice_date,description)
       values(p_posting_date,p_posting_date,account,greatest(expense,0),greatest(-expense,0),glref,source,'Posted',r.vendor,p_invoice_no,p_invoice_date,'Issued cost correction '||r.gr_no),
             (p_posting_date,p_posting_date,'Parts Inventory',greatest(-expense,0),greatest(expense,0),glref,source,'Posted',r.vendor,p_invoice_no,p_invoice_date,'Issued cost correction '||r.gr_no);
     end loop;
     -- Stock-movement trigger already recalculates quantity; do not apply the delta twice.
     update public.products set cost=landed where id=prod.id;
     if not found then raise exception 'Inventory update not permitted.';end if;
   end if;
   update public.goods_receipts set received_qty=q,unit_cost=landed,base_unit_cost=base,landed_unit_cost=landed,landed_cost_amount=q*(landed-base),vendor_invoice_no=coalesce(p_invoice_no,vendor_invoice_no),vendor_invoice_date=coalesce(p_invoice_date,vendor_invoice_date),vendor_invoice_amount=coalesce((x->>'vendor_invoice_amount')::numeric,vendor_invoice_amount) where id=r.id returning * into r;
   if not found then raise exception 'Receipt update not permitted.';end if;
   if nullif(x->>'po_line_id','') is not null then
     update public.purchase_order_lines set unit_cost=base where id=(x->>'po_line_id')::uuid and po_id=r.po_id and product_id=r.product_id;
     if not found then raise exception 'PO line does not match the receipt.';end if;
   end if;
   insert into public.audit_log(event_type,table_name,record_ref,action,summary,before_data,after_data)
   values('Updated','goods_receipts',r.gr_no,'Atomic receipt correction','Receipt, inventory and accounting saved together',snapshot,to_jsonb(r));
   result:=result||jsonb_build_array(to_jsonb(r));
 end loop;
 return result;
end $function$
