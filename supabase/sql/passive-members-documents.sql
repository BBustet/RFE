-- Private attachments, independent of the portal UI. Requires passive-members.sql.
begin;
create table public.rfe_passive_documents (
 id uuid primary key default gen_random_uuid(),
 member_id uuid not null references public.rfe_passive_members(id),
 name text not null check(length(name) between 1 and 180),
 mime text not null check(mime in ('application/pdf','image/jpeg','image/png','image/webp')),
 size_bytes integer not null check(size_bytes between 1 and 5242880),
 state text not null default 'pending' check(state in ('pending','ready','deleting','removed')),
 created_by uuid not null,
 created_at timestamptz not null default now()
);
create index rfe_passive_documents_member on public.rfe_passive_documents(member_id,state);
alter table public.rfe_passive_documents enable row level security;
revoke all on public.rfe_passive_documents from public,anon,authenticated,service_role;
grant select,insert,update on public.rfe_passive_documents to service_role;
create function public.rfe_passive_documents_api(p_actor uuid,p_action text,p_input jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare mid uuid; d public.rfe_passive_documents%rowtype; prior jsonb;
begin
 if not public.rfe_passive_can_manage(p_actor) then
  return jsonb_build_object('error','Keine Berechtigung.','status',403);
 end if;
 if p_action in ('list','reserve') then
  mid:=(p_input->>'member_id')::uuid;
  perform 1 from public.rfe_passive_members where id=mid for update;
  if not found then return jsonb_build_object('error','Mitglied nicht gefunden.','status',404); end if;
  if p_action='list' then
   return jsonb_build_object('documents',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from public.rfe_passive_documents x where x.member_id=mid and (x.state in ('ready','deleting') or (x.state='pending' and x.created_at<now()-interval '15 minutes'))),'[]'::jsonb));
  end if;
  -- Serialize reservations across the module to enforce a global quota.
  perform pg_advisory_xact_lock(26674,102);
  if (select count(*) from public.rfe_passive_documents where member_id=mid and state<>'removed')>=20
     or (select coalesce(sum(size_bytes),0) from public.rfe_passive_documents where state<>'removed')+coalesce((p_input->>'size_bytes')::int,0)>104857600 then
   return jsonb_build_object('error','Dokumentenspeicher ist voll (20 Dateien je Mitglied, insgesamt 100 MB).','status',409);
  end if;
  insert into public.rfe_passive_documents(member_id,name,mime,size_bytes,created_by)
   values(mid,p_input->>'name',p_input->>'mime',(p_input->>'size_bytes')::int,p_actor) returning * into d;
  return to_jsonb(d)||jsonb_build_object('path',d.member_id::text||'/'||d.id::text);
 end if;
 select * into d from public.rfe_passive_documents where id=(p_input->>'file_id')::uuid for update;
 if not found then return jsonb_build_object('error','Dokument nicht gefunden.','status',404); end if;
 prior:=to_jsonb(d);
 if p_action='ready' and d.state='pending' and d.created_by=p_actor then
  update public.rfe_passive_documents set state='ready' where id=d.id returning * into d;
  insert into public.rfe_passive_history(actor_id,entity,entity_id,operation,current_value)
   values(p_actor,'document',d.id::text,'create',to_jsonb(d));
 elsif p_action='pending' and d.state='pending' and d.created_by=p_actor then
  null;
 elsif p_action='info' and d.state='ready' then
  null;
 elsif p_action='deletePrepare' and (d.state in ('ready','deleting') or (d.state='pending' and d.created_at<now()-interval '15 minutes')) and p_input->>'confirmed'='true' then
  update public.rfe_passive_documents set state='deleting' where id=d.id returning * into d;
 elsif p_action='deleteFinish' and d.state='deleting' then
  update public.rfe_passive_documents set state='removed' where id=d.id returning * into d;
  insert into public.rfe_passive_history(actor_id,entity,entity_id,operation,previous,current_value)
   values(p_actor,'document',d.id::text,'void',prior,to_jsonb(d));
 elsif p_action='abort' and d.state='pending' and d.created_by=p_actor then
  update public.rfe_passive_documents set state='removed' where id=d.id returning * into d;
 else
  return jsonb_build_object('error','Dokument ist nicht verfügbar oder Aktion unzulässig.','status',409);
 end if;
 return to_jsonb(d)||jsonb_build_object('path',d.member_id::text||'/'||d.id::text);
exception when invalid_text_representation or check_violation or not_null_violation or numeric_value_out_of_range then
 return jsonb_build_object('error','Ungültige Dokumentendaten.','status',400);
end $$;
revoke all on function public.rfe_passive_documents_api(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.rfe_passive_documents_api(uuid,text,jsonb) to service_role;
commit;
