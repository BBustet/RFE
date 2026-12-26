create table public.rfe_event_responses (
 event_id uuid not null references public.rfe_events(id) on delete cascade,
 user_id uuid not null references public.rfe_accounts(user_id) on delete cascade,
 answer text not null check(answer in ('yes','no','maybe')),
 reason text not null default '' check(length(reason)<=500),
 changed_at timestamptz not null default now(),
 changed_by uuid references public.rfe_accounts(user_id) on delete set null,
 primary key(event_id,user_id)
);
create index rfe_event_response_user_idx on public.rfe_event_responses(user_id,event_id);
create table public.rfe_response_requests (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.rfe_events(id) on delete cascade,
 user_id uuid not null references public.rfe_accounts(user_id) on delete cascade,
 desired text not null check(desired in ('yes','no','maybe')),
 reason text not null default '' check(length(reason)<=500),
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 created_at timestamptz not null default now(),
 decided_at timestamptz,
 decided_by uuid references public.rfe_accounts(user_id) on delete set null
);
create unique index rfe_one_pending_request on public.rfe_response_requests(event_id,user_id) where status='pending';
create index rfe_requests_event_idx on public.rfe_response_requests(event_id,status);
alter table public.rfe_event_responses enable row level security;
alter table public.rfe_response_requests enable row level security;
revoke all on public.rfe_event_responses,public.rfe_response_requests from public,anon,authenticated;
grant select,insert,update,delete on public.rfe_event_responses,public.rfe_response_requests to service_role;
create or replace function public.rfe_events_api(p_actor uuid,p_action text,p_input jsonb default '{}'::jsonb)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
 a public.rfe_accounts%rowtype;
 old_e public.rfe_events%rowtype;
 e public.rfe_events%rowtype;
 manage boolean;
 group_list text[];
 target public.rfe_accounts%rowtype;
 r public.rfe_event_responses%rowtype;
 req public.rfe_response_requests%rowtype;
 local_now timestamp := timezone('Europe/Berlin',now());
 start_at timestamp;
 maybe_cutoff timestamp;
 can_direct boolean;
 eligible boolean;
 desired text;
 reason_text text;
 pending_id uuid;
 decision text;
begin
 select * into a from public.rfe_accounts where user_id=p_actor and active and not must_change_password;
 if not found then return jsonb_build_object('error','Keine Berechtigung.','status',403); end if;
 manage := a.is_admin or 'vorstand'=any(a.roles);
 if p_action='list' then
   return jsonb_build_object('can_manage',manage,
     'events',coalesce((select jsonb_agg((to_jsonb(x)-'created_by') || jsonb_build_object('eligible',x.groups && a.roles,'my_answer',(select z.answer from public.rfe_event_responses z where z.event_id=x.id and z.user_id=a.user_id),'maybe_cutoff',x.event_date+x.starts-interval '3 days','maybe_overdue',exists(select 1 from public.rfe_event_responses z where z.event_id=x.id and z.user_id=a.user_id and z.answer='maybe' and local_now>x.event_date+x.starts-interval '3 days')) order by x.event_date,x.starts,x.id) from public.rfe_events x where manage or x.groups && a.roles),'[]'::jsonb),
     'notices',coalesce((select jsonb_agg(to_jsonb(n)-'recipient' order by n.created_at desc) from (select * from public.rfe_event_notices where recipient=a.user_id order by (read_at is not null),created_at desc limit 50) n),'[]'::jsonb),
     'overdue',case when manage then coalesce((select jsonb_agg(jsonb_build_object('event_id',x.id,'title',x.title,'name',m.first_name||' '||m.last_name) order by x.event_date,m.last_name) from public.rfe_events x join public.rfe_event_responses z on z.event_id=x.id join public.rfe_accounts m on m.user_id=z.user_id where z.answer='maybe' and m.active and m.roles&&x.groups and local_now>x.event_date+x.starts-interval '3 days' and local_now<=x.event_date+x.starts),'[]'::jsonb) else '[]'::jsonb end);
 elsif p_action='read' then
   update public.rfe_event_notices set read_at=coalesce(read_at,now()) where recipient=a.user_id and id=(p_input->>'notice_id')::uuid;
   return jsonb_build_object('ok',true);
 elsif p_action='save' then
   if not manage then return jsonb_build_object('error','Keine Berechtigung.','status',403); end if;
   select array_agg(distinct v) into group_list from jsonb_array_elements_text(p_input->'groups') v;
   if group_list is null or not(group_list <@ array['vorstand','aktiv','unterstuetzer']::text[]) then return jsonb_build_object('error','Bitte gültige Benutzergruppen auswählen.','status',400); end if;
   if nullif(p_input->>'id','') is not null then
     select * into old_e from public.rfe_events where id=(p_input->>'id')::uuid for update;
     if not found then return jsonb_build_object('error','Termin nicht gefunden.','status',404); end if;
     update public.rfe_events set title=btrim(p_input->>'title'),kind=p_input->>'kind',event_date=(p_input->>'event_date')::date,starts=(p_input->>'starts')::time,ends=nullif(p_input->>'ends','')::time,
       meeting_place=coalesce(p_input->>'meeting_place',''),meeting_time=nullif(p_input->>'meeting_time','')::time,venue=coalesce(p_input->>'venue',''),dress=coalesce(p_input->>'dress',''),details=coalesce(p_input->>'details',''),response_deadline=(p_input->>'response_deadline')::timestamp,groups=group_list,updated_at=now()
       where id=old_e.id returning * into e;
     if (to_jsonb(old_e)-'updated_at') is distinct from (to_jsonb(e)-'updated_at') then
       insert into public.rfe_event_notices(recipient,event_id,message)
       select x.user_id,e.id,'Termin geändert: '||e.title from public.rfe_accounts x where x.active and x.user_id<>p_actor and (x.roles && e.groups or x.is_admin or 'vorstand'=any(x.roles));
     end if;
   else
     insert into public.rfe_events(title,kind,event_date,starts,ends,meeting_place,meeting_time,venue,dress,details,response_deadline,groups,created_by)
     values(btrim(p_input->>'title'),p_input->>'kind',(p_input->>'event_date')::date,(p_input->>'starts')::time,nullif(p_input->>'ends','')::time,
       coalesce(p_input->>'meeting_place',''),nullif(p_input->>'meeting_time','')::time,coalesce(p_input->>'venue',''),coalesce(p_input->>'dress',''),coalesce(p_input->>'details',''),(p_input->>'response_deadline')::timestamp,group_list,p_actor) returning * into e;
   end if;
   return jsonb_build_object('event',to_jsonb(e)-'created_by');
 elsif p_action in ('detail','respond','request','managerRespond','decide') then
   -- Serialize changes for a single event so pending requests cannot race with direct edits.
   select * into e from public.rfe_events where id=(p_input->>'event_id')::uuid for update;
   if not found or not (manage or e.groups&&a.roles) then return jsonb_build_object('error','Termin nicht gefunden.','status',404); end if;
   start_at:=e.event_date+e.starts; maybe_cutoff:=start_at-interval '3 days'; eligible:=e.groups&&a.roles;
   select * into r from public.rfe_event_responses where event_id=e.id and user_id=a.user_id;
   select id into pending_id from public.rfe_response_requests where event_id=e.id and user_id=a.user_id and status='pending';
   can_direct:=eligible and local_now<start_at and pending_id is null and
     (case when r.answer='maybe' then local_now<=maybe_cutoff else local_now<=e.response_deadline end);
   if p_action='detail' then
     return jsonb_build_object('eligible',eligible,'can_manage',manage,'can_direct',can_direct,'can_request',eligible and local_now<start_at and not can_direct and pending_id is null,
       'allow_maybe',local_now<=maybe_cutoff,'maybe_cutoff',maybe_cutoff,'own_answer',r.answer,'own_reason',r.reason,'pending_id',pending_id,
       'participants',coalesce((select jsonb_agg(jsonb_build_object('user_id',m.user_id,'name',m.first_name||' '||m.last_name,'answer',z.answer,'overdue',coalesce(z.answer='maybe' and local_now>maybe_cutoff,false),'reason',case when manage or m.user_id=a.user_id then z.reason else null end) order by m.last_name,m.first_name) from public.rfe_accounts m left join public.rfe_event_responses z on z.user_id=m.user_id and z.event_id=e.id where m.active and m.roles&&e.groups),'[]'::jsonb),
       'requests',coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'user_id',q.user_id,'name',m.first_name||' '||m.last_name,'desired',q.desired,'reason',q.reason,'status',q.status,'created_at',q.created_at) order by q.created_at desc) from public.rfe_response_requests q join public.rfe_accounts m on m.user_id=q.user_id where q.event_id=e.id and ((manage and q.status='pending') or q.user_id=a.user_id)),'[]'::jsonb));
   end if;
   if p_action in ('respond','request','managerRespond') then
     desired:=p_input->>'answer'; reason_text:=btrim(coalesce(p_input->>'reason',''));
     if desired is null or desired not in ('yes','no','maybe') or length(reason_text)>500 or (desired='maybe' and local_now>maybe_cutoff) then
       return jsonb_build_object('error','Bitte eine gültige Rückmeldung wählen. Vielleicht ist nur bis drei Tage vor dem Termin möglich.','status',400);
     end if;
   end if;
   if p_action='respond' then
     if not can_direct then return jsonb_build_object('error','Die Rückmeldung ist gesperrt. Bitte stelle eine Änderungsanfrage, sofern der Termin noch bevorsteht.','status',403); end if;
     insert into public.rfe_event_responses(event_id,user_id,answer,reason,changed_by) values(e.id,a.user_id,desired,case when desired='no' then reason_text else '' end,a.user_id)
       on conflict(event_id,user_id) do update set answer=excluded.answer,reason=excluded.reason,changed_at=now(),changed_by=a.user_id;
   elsif p_action='request' then
     if not eligible or local_now>=start_at or can_direct or pending_id is not null then return jsonb_build_object('error','Eine Änderungsanfrage ist derzeit nicht möglich.','status',403); end if;
     if r.answer=desired then return jsonb_build_object('error','Die gewünschte Rückmeldung entspricht bereits der aktuellen Rückmeldung.','status',400);end if;
     insert into public.rfe_response_requests(event_id,user_id,desired,reason) values(e.id,a.user_id,desired,reason_text);
     insert into public.rfe_event_notices(recipient,event_id,message)
       select x.user_id,e.id,'Änderungsanfrage für: '||e.title from public.rfe_accounts x where x.active and (x.is_admin or 'vorstand'=any(x.roles));
   elsif p_action='managerRespond' then
     if not manage then return jsonb_build_object('error','Keine Berechtigung.','status',403);end if;
     select * into target from public.rfe_accounts where user_id=(p_input->>'user_id')::uuid and active and roles&&e.groups;
     if not found then return jsonb_build_object('error','Mitglied ist nicht für diesen Termin berechtigt.','status',404);end if;
     if exists(select 1 from public.rfe_response_requests where event_id=e.id and user_id=target.user_id and status='pending') then return jsonb_build_object('error','Bitte zuerst die offene Änderungsanfrage bearbeiten.','status',409);end if;
     insert into public.rfe_event_responses(event_id,user_id,answer,reason,changed_by) values(e.id,target.user_id,desired,case when desired='no' then reason_text else '' end,a.user_id)
       on conflict(event_id,user_id) do update set answer=excluded.answer,reason=excluded.reason,changed_at=now(),changed_by=a.user_id;
     if target.user_id<>a.user_id then insert into public.rfe_event_notices(recipient,event_id,message) values(target.user_id,e.id,'Deine Rückmeldung wurde geändert: '||e.title);end if;
   elsif p_action='decide' then
     if not manage then return jsonb_build_object('error','Keine Berechtigung.','status',403);end if;
     decision:=p_input->>'decision';if decision is null or decision not in ('approved','rejected') then return jsonb_build_object('error','Ungültige Entscheidung.','status',400);end if;
     select * into req from public.rfe_response_requests where id=(p_input->>'request_id')::uuid and event_id=e.id and status='pending' for update;
     if not found then return jsonb_build_object('error','Anfrage wurde bereits bearbeitet.','status',409);end if;
     if decision='approved' then
       select * into target from public.rfe_accounts where user_id=req.user_id and active and roles&&e.groups;
       if not found or (req.desired='maybe' and local_now>maybe_cutoff) then return jsonb_build_object('error','Die gewünschte Rückmeldung ist nicht mehr möglich. Bitte die Anfrage ablehnen.','status',400);end if;
       insert into public.rfe_event_responses(event_id,user_id,answer,reason,changed_by) values(e.id,req.user_id,req.desired,case when req.desired='no' then req.reason else '' end,a.user_id)
         on conflict(event_id,user_id) do update set answer=excluded.answer,reason=excluded.reason,changed_at=now(),changed_by=a.user_id;
     end if;
     update public.rfe_response_requests set status=decision,decided_at=now(),decided_by=a.user_id where id=req.id;
     insert into public.rfe_event_notices(recipient,event_id,message) values(req.user_id,e.id,case when decision='approved' then 'Änderungsanfrage genehmigt: ' else 'Änderungsanfrage abgelehnt: ' end||e.title);
   end if;
   return jsonb_build_object('ok',true);
 else return jsonb_build_object('error','Unbekannte Aktion.','status',400);
 end if;
exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format or datetime_field_overflow or invalid_parameter_value then
 return jsonb_build_object('error','Bitte alle Pflichtfelder korrekt ausfüllen. Die Rückmeldefrist darf nicht nach dem Terminbeginn liegen.','status',400);
end;
$$;
revoke all on function public.rfe_events_api(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.rfe_events_api(uuid,text,jsonb) to service_role;