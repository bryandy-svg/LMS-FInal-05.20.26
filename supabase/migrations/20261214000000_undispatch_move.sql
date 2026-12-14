create or replace function public.undispatch_move(p_ticket text) returns text language plpgsql security invoker set search_path=public,pg_temp as $$
declare m trucking_moves%rowtype;
begin
 if not exists(select 1 from app_profiles where id=auth.uid() and to_jsonb(modules) ?| array['all','trucking']) then raise exception 'Scheduler access required'; end if;
 select * into strict m from trucking_moves where ticket_no=p_ticket for update;
 if m.status is distinct from 'Scheduled' or m.finalized_at is not null or m.accepted_at is not null or m.billed_at is not null or coalesce(m.billing_status,'Unbilled') <> 'Unbilled' or m.driver_signed_at is not null or m.customer_signed_at is not null or coalesce(m.driver_signature,'')<>'' or coalesce(m.customer_signature,'')<>'' then raise exception 'Only unsigned, unbilled scheduled tickets can be undispatched.'; end if;
 perform 1 from trucking_requests where request_no=m.request_no and status in ('Dispatched','Partially Dispatched','Scheduled','Requested') for update;
 if not found then raise exception 'No active move request found.'; end if;
 update trucking_request_lines set ticket_no=null,status='Requested' where request_no=m.request_no and line_no=m.request_line_no and ticket_no=p_ticket and status='Dispatched';
 if not found then raise exception 'The request line has changed. Refresh the scheduler.'; end if;
 update trucking_moves set status='Cancelled',cancelled_at=now(),cancellation_reason='Undispatched to '||m.request_no||' by '||auth.uid() where id=m.id;
 if not found then raise exception 'Ticket update failed'; end if;
 update trucking_requests set status=case when exists(select 1 from trucking_request_lines where request_no=m.request_no and ticket_no is not null and status<>'Cancelled') then 'Partially Dispatched' else 'Requested' end where request_no=m.request_no;
 if not found then raise exception 'Request update failed'; end if;
 return m.request_no;
end $$;
revoke all on function public.undispatch_move(text) from public,anon;
grant execute on function public.undispatch_move(text) to authenticated;
