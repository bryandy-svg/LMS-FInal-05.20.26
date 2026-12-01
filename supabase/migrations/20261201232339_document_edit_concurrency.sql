-- Document revisions and short save leases live outside the exposed API schema.
create schema if not exists lms_edit_private;
revoke all on schema lms_edit_private from public, anon;
grant usage on schema lms_edit_private to authenticated;
create table lms_edit_private.revisions (
  table_name text not null, record_id uuid not null, revision bigint not null default 0,
  active_token uuid, primary key(table_name,record_id)
);
create table lms_edit_private.sessions (
  token uuid primary key, owner_id uuid not null, table_name text not null, record_id uuid not null,
  expires_at timestamptz not null, finished boolean not null default false
);
alter table lms_edit_private.revisions enable row level security;
alter table lms_edit_private.sessions enable row level security;
revoke all on all tables in schema lms_edit_private from public, anon, authenticated;

create function lms_edit_private.edit_state(p_action text,p_table text,p_id uuid,p_revision bigint default null,p_token uuid default null)
returns bigint language plpgsql security definer set search_path=pg_catalog,lms_edit_private as $$
declare r lms_edit_private.revisions; s lms_edit_private.sessions;
begin
  if auth.uid() is null then raise exception 'Sign in before editing records.'; end if;
  if not p_table=any(array['purchase_orders','sales_orders','work_orders','quotations','products','assets','outside_customer_fleet','customers','vendors']) then raise exception 'Unsupported document type'; end if;
  insert into lms_edit_private.revisions(table_name,record_id) values(p_table,p_id) on conflict do nothing;
  select * into r from lms_edit_private.revisions where table_name=p_table and record_id=p_id for update;
  if p_action='read' then return r.revision; end if;
  if p_action='begin' then
    select * into s from lms_edit_private.sessions where token=r.active_token;
    if s.token is not null and not s.finished and s.expires_at>clock_timestamp() then
      raise exception using errcode='P0001',message='Another user is saving this record. Your entries are still in the form. Wait, then review the latest record before saving.';
    end if;
    if p_revision is null or p_revision<>r.revision then
      raise exception using errcode='P0001',message='This record was updated after you opened it. Your save was blocked and your entries remain in the form. Review the latest record before saving.';
    end if;
    if p_token is null then raise exception 'Save token required'; end if;
    insert into lms_edit_private.sessions(token,owner_id,table_name,record_id,expires_at) values(p_token,auth.uid(),p_table,p_id,clock_timestamp()+interval '2 minutes');
    update lms_edit_private.revisions set active_token=p_token where table_name=p_table and record_id=p_id;
  elsif p_action in ('renew','end') then
    select * into s from lms_edit_private.sessions where token=p_token and owner_id=auth.uid() and table_name=p_table and record_id=p_id for update;
    if not found or s.finished or r.active_token is distinct from p_token then raise exception 'Save session is no longer active. Reopen the record before saving.'; end if;
    if p_action='renew' then
      if s.expires_at<=clock_timestamp() then raise exception 'Save session expired. Reopen the record before saving.'; end if;
      update lms_edit_private.sessions set expires_at=clock_timestamp()+interval '2 minutes' where token=p_token;
    else
      update lms_edit_private.sessions set finished=true where token=p_token;
      update lms_edit_private.revisions set active_token=null where table_name=p_table and record_id=p_id;
    end if;
  else raise exception 'Unsupported edit action'; end if;
  return r.revision;
end $$;
revoke all on function lms_edit_private.edit_state(text,text,uuid,bigint,uuid) from public,anon;
grant execute on function lms_edit_private.edit_state(text,text,uuid,bigint,uuid) to authenticated;

-- INVOKER preserves the caller's existing table privileges and row-level policies.
create function public.document_edit(p_action text,p_table text,p_id uuid,p_revision bigint default null,p_token uuid default null)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare header jsonb; version bigint; children jsonb; spec text[];
begin
  if auth.uid() is null then raise exception 'Sign in before editing records.'; end if;
  if not p_table=any(array['purchase_orders','sales_orders','work_orders','quotations','products','assets','outside_customer_fleet','customers','vendors']) then raise exception 'Unsupported document type'; end if;
  if not has_table_privilege(current_user,format('public.%I',p_table),'SELECT') then raise exception 'Record access denied'; end if;
  execute format('select to_jsonb(t) from public.%I t where id=$1',p_table) into header using p_id;
  if header is null then raise exception 'Record is no longer available to you. Reopen the list.'; end if;
  if p_action<>'read' and not has_table_privilege(current_user,format('public.%I',p_table),'UPDATE') then raise exception 'Record update access denied'; end if;
  version:=lms_edit_private.edit_state(p_action,p_table,p_id,p_revision,p_token);
  if p_action<>'read' then return jsonb_build_object('revision',version); end if;
  -- Revision row remains locked until this snapshot transaction finishes.
  execute format('select to_jsonb(t) from public.%I t where id=$1',p_table) into header using p_id;
  foreach spec slice 1 in array array[
    ['purchase_orders','purchase_order_lines','po_id','_lines'],
    ['sales_orders','sales_order_lines','order_id','_lines'],
    ['quotations','quotation_lines','quote_id','_lines'],
    ['work_orders','work_order_parts','wo_id','_parts'],
    ['work_orders','work_order_issues','wo_id','_issues'],
    ['work_orders','work_order_labor','wo_id','_labor']
  ] loop
    if spec[1]=p_table then
      execute format('select coalesce(jsonb_agg(to_jsonb(t) order by id),''[]''::jsonb) from public.%I t where %I=$1',spec[2],spec[3]) into children using p_id;
      header:=header||jsonb_build_object(spec[4],children);
    end if;
  end loop;
  return jsonb_build_object('record',header,'revision',version);
end $$;
revoke all on function public.document_edit(text,text,uuid,bigint,uuid) from public,anon;
grant execute on function public.document_edit(text,text,uuid,bigint,uuid) to authenticated;

create function lms_edit_private.guard_document_write()
returns trigger language plpgsql security definer set search_path=pg_catalog,lms_edit_private as $$
declare payload jsonb; old_payload jsonb; doc_id uuid; ids uuid[]; r lms_edit_private.revisions; lease lms_edit_private.sessions; incoming uuid; token_text text;
begin
  if tg_op='UPDATE' and to_jsonb(new)=to_jsonb(old) then return new; end if;
  payload:=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
  old_payload:=case when tg_op='UPDATE' then to_jsonb(old) else payload end;
  ids:=array[(payload->>tg_argv[1])::uuid,(old_payload->>tg_argv[1])::uuid];
  token_text:=coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb->>'x-lms-edit-token';
  if token_text is not null then
    incoming:=token_text::uuid;
    select * into lease from lms_edit_private.sessions where token=incoming and owner_id=auth.uid();
    if not found or lease.finished or lease.expires_at<=clock_timestamp() then raise exception 'Save session expired or ended. Reopen the record before saving. Your entries remain in the form.'; end if;
  end if;
  for doc_id in select distinct id from unnest(ids) id where id is not null order by id loop
    insert into lms_edit_private.revisions(table_name,record_id) values(tg_argv[0],doc_id) on conflict do nothing;
    select * into r from lms_edit_private.revisions where table_name=tg_argv[0] and record_id=doc_id for update;
    select * into lease from lms_edit_private.sessions where token=r.active_token;
    if lease.token is not null and not lease.finished and lease.expires_at>clock_timestamp() and r.active_token is distinct from incoming then
      raise exception 'Another user is saving this document. Retry this operation after their save completes.';
    end if;
    update lms_edit_private.revisions set revision=revision+1 where table_name=tg_argv[0] and record_id=doc_id;
  end loop;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function lms_edit_private.guard_document_write() from public,anon,authenticated;
do $$ declare t text; spec text[]; begin
  foreach t in array array['purchase_orders','sales_orders','work_orders','quotations','products','assets','outside_customer_fleet','customers','vendors'] loop
    execute format('create trigger document_edit_revision before insert or update or delete on public.%I for each row execute function lms_edit_private.guard_document_write(%L,%L)',t,t,'id');
  end loop;
  foreach spec slice 1 in array array[
    ['purchase_order_lines','purchase_orders','po_id'],['sales_order_lines','sales_orders','order_id'],['quotation_lines','quotations','quote_id'],
    ['work_order_parts','work_orders','wo_id'],['work_order_issues','work_orders','wo_id'],['work_order_labor','work_orders','wo_id'],
    ['product_alternates','products','product_id'],['product_cross_references','products','product_id'],['product_bins','products','product_id'],['product_mother_components','products','mother_product_id']
  ] loop
    execute format('create trigger document_edit_revision before insert or update or delete on public.%I for each row execute function lms_edit_private.guard_document_write(%L,%L)',spec[1],spec[2],spec[3]);
  end loop;
end $$;
notify pgrst,'reload schema';
