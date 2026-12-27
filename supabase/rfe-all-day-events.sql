alter table public.rfe_events add column all_day boolean not null default false, add column end_date date, add column import_key text unique;
alter table public.rfe_events add constraint rfe_event_range_valid check ((not all_day or (starts=time '00:00' and ends is null)) and (end_date is null or (end_date>=event_date and (all_day or (ends is not null and (end_date>event_date or ends>=starts))))));
CREATE OR REPLACE FUNCTION public.rfe_events_api(p_actor uuid, p_action text, p_input jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 a public.rfe_accounts%rowtype;
 old_e public.rfe_events%rowtype;
 e public.rfe_events%rowtype;
 manage boolean;
 group_list text[];
 whole_day boolean;
 finish_date date;
 begin_time time;
 finish_time time;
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
 if p_action='calendarConfig' then
   return jsonb_build_object('enabled',exists(select 1 from public.rfe_calendar_tokens t where t.user_id=a.user_id and t.created_at>=a.session_cutoff));
 elsif p_action='calendarGenerate' then
   if length(coalesce(p_input->>'hash',''))<>64 or p_input->>'hash' ~ '[^0-9a-f]' then return jsonb_build_object('error','Ungültiger Kalenderschlüssel.','status',400);end if;
   insert into public.rfe_calendar_tokens(user_id,token_hash) values(a.user_id,p_input->>'hash') on conflict(user_id) do update set token_hash=excluded.token_hash,created_at=now();return jsonb_build_object('ok',true);
 elsif p_action='calendarRevoke' then
   delete from public.rfe_calendar_tokens where user_id=a.user_id;return jsonb_build_object('ok',true);
 elsif p_action='calendarExport' then
   if nullif(p_input->>'event_id','') is not null and not exists(select 1 from public.rfe_events x where x.id=(p_input->>'event_id')::uuid and x.groups&&a.roles) then return jsonb_build_object('error','Termin nicht gefunden.','status',404);end if;
   return jsonb_build_object('ics',public.rfe_calendar_ics(a.user_id,nullif(p_input->>'event_id','')::uuid));
 elsif p_action in ('attendanceStats','attendanceDetail','attendanceSave') then
   return public.rfe_attendance_api(p_actor,p_action,p_input);
 elsif p_action='list' then
   return jsonb_build_object('can_manage',manage,
     'events',coalesce((select jsonb_agg((to_jsonb(x)-'created_by'-'import_key') || jsonb_build_object('eligible',x.groups && a.roles,'my_answer',(select z.answer from public.rfe_event_responses z where z.event_id=x.id and z.user_id=a.user_id),'my_pending',exists(select 1 from public.rfe_response_requests q where q.event_id=x.id and q.user_id=a.user_id and q.status='pending'),'maybe_cutoff',x.event_date+x.starts-interval '3 days','maybe_overdue',exists(select 1 from public.rfe_event_responses z where z.event_id=x.id and z.user_id=a.user_id and z.answer='maybe' and local_now>x.event_date+x.starts-interval '3 days')) order by x.event_date,x.starts,x.id) from public.rfe_events x where manage or x.groups && a.roles),'[]'::jsonb),
     'notices',coalesce((select jsonb_agg(to_jsonb(n)-'recipient' order by n.created_at desc) from public.rfe_event_notices n where n.recipient=a.user_id and (n.read_at is null or n.created_at>=now()-interval '30 days')),'[]'::jsonb),
     'pending_requests',case when manage then coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'event_id',x.id,'title',x.title,'name',m.first_name||' '||m.last_name,'desired',q.desired) order by q.created_at) from public.rfe_response_requests q join public.rfe_events x on x.id=q.event_id join public.rfe_accounts m on m.user_id=q.user_id where q.status='pending'),'[]'::jsonb) else '[]'::jsonb end,
     'overdue',case when manage then coalesce((select jsonb_agg(jsonb_build_object('event_id',x.id,'title',x.title,'name',m.first_name||' '||m.last_name) order by x.event_date,m.last_name) from public.rfe_events x join public.rfe_event_responses z on z.event_id=x.id join public.rfe_accounts m on m.user_id=z.user_id where z.answer='maybe' and m.active and m.roles&&x.groups and local_now>x.event_date+x.starts-interval '3 days' and local_now<=x.event_date+x.starts),'[]'::jsonb) else '[]'::jsonb end);
 elsif p_action='notificationsRead' then
   if p_input->>'kind' not in ('all','event','announcement') or p_input->>'kind' is null or (p_input->>'kind'<>'all' and nullif(p_input->>'id','') is null) then return jsonb_build_object('error','Ungültige Benachrichtigung.','status',400);end if;
   if p_input->>'kind' in ('all','event') then
     update public.rfe_event_notices set read_at=now() where recipient=a.user_id and read_at is null and (p_input->>'kind'='all' or id=(p_input->>'id')::uuid);
   end if;
   if p_input->>'kind' in ('all','announcement') then
     insert into public.rfe_announcement_reads(announcement_id,user_id)
       select x.id,a.user_id from public.rfe_announcements x where not x.deleting and x.publish_at<=now() and (x.audience_all or x.groups&&a.roles or a.user_id=any(x.recipients)) and (p_input->>'kind'='all' or x.id=(p_input->>'id')::uuid)
       and not exists(select 1 from public.rfe_announcement_reads rr where rr.announcement_id=x.id and rr.user_id=a.user_id)
       on conflict(announcement_id,user_id) do nothing;
   end if;
   return jsonb_build_object('ok',true);
 elsif p_action='read' then
   update public.rfe_event_notices set read_at=coalesce(read_at,now()) where recipient=a.user_id and id=(p_input->>'notice_id')::uuid;
   return jsonb_build_object('ok',true);
 elsif p_action='save' then
   if not manage then return jsonb_build_object('error','Keine Berechtigung.','status',403); end if;
   whole_day:=coalesce((p_input->>'all_day')::boolean,false);
   finish_date:=nullif(p_input->>'end_date','')::date;
   begin_time:=case when whole_day then time '00:00' else (p_input->>'starts')::time end;
   finish_time:=case when whole_day then null else nullif(p_input->>'ends','')::time end;
   select array_agg(distinct v) into group_list from jsonb_array_elements_text(p_input->'groups') v;
   if group_list is null or not(group_list <@ array['vorstand','aktiv','unterstuetzer']::text[]) then return jsonb_build_object('error','Bitte gültige Benutzergruppen auswählen.','status',400); end if;
   if nullif(p_input->>'id','') is not null then
     select * into old_e from public.rfe_events where id=(p_input->>'id')::uuid for update;
     if not found then return jsonb_build_object('error','Termin nicht gefunden.','status',404); end if;
     if not (p_input ? 'all_day') then whole_day:=old_e.all_day; if whole_day then begin_time:=time '00:00';finish_time:=null;end if;end if;
     if not (p_input ? 'end_date') then finish_date:=old_e.end_date;end if;
     update public.rfe_events set title=btrim(p_input->>'title'),kind=p_input->>'kind',event_date=(p_input->>'event_date')::date,starts=begin_time,ends=finish_time,all_day=whole_day,end_date=finish_date,
       meeting_place=coalesce(p_input->>'meeting_place',''),meeting_time=nullif(p_input->>'meeting_time','')::time,venue=coalesce(p_input->>'venue',''),dress=coalesce(p_input->>'dress',''),details=coalesce(p_input->>'details',''),response_deadline=(p_input->>'response_deadline')::timestamp,groups=group_list,updated_at=now()
       where id=old_e.id returning * into e;
     if (to_jsonb(old_e)-'updated_at') is distinct from (to_jsonb(e)-'updated_at') then
       insert into public.rfe_event_notices(recipient,event_id,message)
       select x.user_id,e.id,'Termin geändert: '||e.title from public.rfe_accounts x where x.active and x.user_id<>p_actor and (x.roles && e.groups or x.is_admin or 'vorstand'=any(x.roles));
     end if;
   else
     insert into public.rfe_events(title,kind,event_date,starts,ends,all_day,end_date,meeting_place,meeting_time,venue,dress,details,response_deadline,groups,created_by)
     values(btrim(p_input->>'title'),p_input->>'kind',(p_input->>'event_date')::date,begin_time,finish_time,whole_day,finish_date,
       coalesce(p_input->>'meeting_place',''),nullif(p_input->>'meeting_time','')::time,coalesce(p_input->>'venue',''),coalesce(p_input->>'dress',''),coalesce(p_input->>'details',''),(p_input->>'response_deadline')::timestamp,group_list,p_actor) returning * into e;
   end if;
   return jsonb_build_object('event',to_jsonb(e)-'created_by'-'import_key');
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
$function$;
CREATE OR REPLACE FUNCTION public.rfe_calendar_ics(p_user uuid, p_event uuid DEFAULT NULL::uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare a public.rfe_accounts%rowtype;e public.rfe_events%rowtype;s text;nl text:=chr(13)||chr(10);
begin
 select * into a from public.rfe_accounts where user_id=p_user and active and not must_change_password;if not found then return null;end if;
 if p_event is not null and not exists(select 1 from public.rfe_events x where x.id=p_event and x.groups&&a.roles) then return null;end if;
 s:='BEGIN:VCALENDAR'||nl||'VERSION:2.0'||nl||'PRODID:-//RFE//Mitgliederportal//DE'||nl||'CALSCALE:GREGORIAN'||nl||'X-WR-CALNAME:RFE Portal'||nl;
 for e in select * from public.rfe_events x where x.groups&&a.roles and (p_event is null or x.id=p_event) order by x.event_date,x.starts loop
 s:=s||'BEGIN:VEVENT'||nl||'UID:'||e.id||'@rfe-portal'||nl||'DTSTAMP:'||to_char(timezone('UTC',e.updated_at),'YYYYMMDD"T"HH24MISS"Z"')||nl||'LAST-MODIFIED:'||to_char(timezone('UTC',e.updated_at),'YYYYMMDD"T"HH24MISS"Z"')||nl;
 if e.all_day then
  s:=s||'DTSTART;VALUE=DATE:'||to_char(e.event_date,'YYYYMMDD')||nl||'DTEND;VALUE=DATE:'||to_char(coalesce(e.end_date,e.event_date)+1,'YYYYMMDD')||nl;
 else
  s:=s||'DTSTART:'||to_char(timezone('UTC',(e.event_date+e.starts) at time zone 'Europe/Berlin'),'YYYYMMDD"T"HH24MISS"Z"')||nl;
  if e.ends is not null then s:=s||'DTEND:'||to_char(timezone('UTC',(coalesce(e.end_date,e.event_date+case when e.ends<e.starts then 1 else 0 end)+e.ends) at time zone 'Europe/Berlin'),'YYYYMMDD"T"HH24MISS"Z"')||nl;end if;
 end if;
 s:=s||public.rfe_ical_fold('SUMMARY:'||public.rfe_ical_value(e.title))||public.rfe_ical_fold('LOCATION:'||public.rfe_ical_value(e.venue))||public.rfe_ical_fold('DESCRIPTION:'||public.rfe_ical_value(concat_ws(chr(10),case when e.meeting_place<>'' then 'Treffpunkt: '||e.meeting_place end,case when e.meeting_time is not null then 'Treffzeit: '||to_char(e.meeting_time,'HH24:MI') end,case when e.dress<>'' then 'Kleidung: '||e.dress end,nullif(e.details,''))))||'END:VEVENT'||nl;
 end loop;return s||'END:VCALENDAR'||nl;
end;$function$;
CREATE OR REPLACE FUNCTION public.rfe_push_claim()
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
 with subs as (
 select s.*,a.roles,(a.is_admin or 'vorstand'=any(a.roles)) as manager
 from public.rfe_push_subscriptions s join public.rfe_accounts a on a.user_id=s.user_id
 where a.active and not a.must_change_password and s.registered_at>=coalesce(a.session_cutoff,'-infinity'::timestamptz)
 ), candidates as (
 select s.id sid,'new:'||e.id as event_key,'new_event' as kind,e.created_at as at
 from subs s join public.rfe_events e on e.groups&&s.roles
 where 'new_event'=any(s.categories) and e.import_key is null and e.created_at>=greatest(s.created_at,now()-interval '2 days') and (e.event_date+e.starts) at time zone 'Europe/Berlin'>now()
 union all
 select s.id,'change:'||n.id,'event_change',n.created_at from subs s join public.rfe_event_notices n on n.recipient=s.user_id join public.rfe_events e on e.id=n.event_id
 where 'event_change'=any(s.categories) and n.message like 'Termin geändert:%' and n.read_at is null and n.created_at>=greatest(s.created_at,now()-interval '2 days') and (e.groups&&s.roles or s.manager)
 union all
 select s.id,'ann:'||n.id,'announcement',n.publish_at from subs s join public.rfe_announcements n on (n.audience_all or n.groups&&s.roles or s.user_id=any(n.recipients))
 where 'announcement'=any(s.categories) and not n.deleting and n.publish_at<=now() and n.publish_at>=greatest(s.created_at,now()-interval '2 days') and not exists(select 1 from public.rfe_announcement_reads r where r.announcement_id=n.id and r.user_id=s.user_id)
 union all
 select s.id,'response:'||e.id||':'||e.response_deadline,'response_reminder',(e.response_deadline at time zone 'Europe/Berlin')-interval '24 hours' from subs s join public.rfe_events e on e.groups&&s.roles
 where 'response_reminder'=any(s.categories) and e.response_deadline at time zone 'Europe/Berlin' between now() and now()+interval '24 hours' and not exists(select 1 from public.rfe_event_responses r where r.event_id=e.id and r.user_id=s.user_id) and not exists(select 1 from public.rfe_response_requests q where q.event_id=e.id and q.user_id=s.user_id and q.status='pending')
 union all
 select s.id,'maybe:'||e.id||':'||e.event_date||':'||e.starts,'maybe_reminder',((e.event_date+e.starts-interval '3 days') at time zone 'Europe/Berlin')-interval '24 hours' from subs s join public.rfe_event_responses r on r.user_id=s.user_id join public.rfe_events e on e.id=r.event_id and e.groups&&s.roles
 where 'maybe_reminder'=any(s.categories) and r.answer='maybe' and (e.event_date+e.starts-interval '3 days') at time zone 'Europe/Berlin' between now() and now()+interval '24 hours' and not exists(select 1 from public.rfe_response_requests q where q.event_id=e.id and q.user_id=s.user_id and q.status='pending')
 union all
 select s.id,'decision:'||q.id,'decision',q.decided_at from subs s join public.rfe_response_requests q on q.user_id=s.user_id
 where 'decision'=any(s.categories) and q.status in ('approved','rejected') and q.decided_at>=greatest(s.created_at,now()-interval '2 days')
 union all
 select s.id,'request:'||q.id,'board_request',q.created_at from subs s cross join public.rfe_response_requests q
 where s.manager and 'board_request'=any(s.categories) and q.status='pending' and q.created_at>=greatest(s.created_at,now()-interval '2 days')
 union all
 select s.id,'overdue:'||e.id||':'||r.user_id||':'||e.event_date||':'||e.starts,'board_overdue',(e.event_date+e.starts-interval '3 days') at time zone 'Europe/Berlin' from subs s cross join public.rfe_event_responses r join public.rfe_events e on e.id=r.event_id join public.rfe_accounts a on a.user_id=r.user_id and a.active and a.roles&&e.groups
 where s.manager and 'board_overdue'=any(s.categories) and r.answer='maybe' and (e.event_date+e.starts-interval '3 days') at time zone 'Europe/Berlin'<now() and (e.event_date+e.starts) at time zone 'Europe/Berlin'>now()
 ), selected as (
 select c.sid,c.event_key,c.kind from candidates c where not exists(select 1 from public.rfe_push_deliveries d where d.subscription_id=c.sid and d.event_key=c.event_key) order by c.at,c.sid,c.event_key limit 80
 ), claimed as (
 insert into public.rfe_push_deliveries(subscription_id,event_key,kind) select sid,event_key,kind from selected on conflict do nothing returning subscription_id,event_key,kind
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth,'key',c.event_key,'kind',c.kind)),'[]'::jsonb) from claimed c join subs s on s.id=c.subscription_id;
$function$;