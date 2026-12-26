-- Applied to the RFE Supabase project via migration rfe_event_planning.\ncreate table public.rfe_events (
 id uuid primary key default gen_random_uuid(),
 title text not null check(length(btrim(title)) between 1 and 150),
 kind text not null check(kind in ('probe','auftritt','veranstaltung','sonstiges')),
 event_date date not null,
 starts time not null,
 ends time not null,
 meeting_place text not null default '' check(length(meeting_place)<=200),
 meeting_time time,
 venue text not null default '' check(length(venue)<=200),
 dress text not null default '' check(length(dress)<=200),
 details text not null default '' check(length(details)<=4000),
 response_deadline timestamp not null,
 groups text[] not null check(cardinality(groups) between 1 and 3 and groups <@ array['vorstand','aktiv','unterstuetzer']::text[]),
 created_by uuid references public.rfe_accounts(user_id) on delete set null,
 updated_at timestamptz not null default now(),
 created_at timestamptz not null default now(),
 check(response_deadline <= event_date+starts)
);
create index rfe_events_date_idx on public.rfe_events(event_date,starts);
create table public.rfe_event_notices (
 id uuid primary key default gen_random_uuid(),
 recipient uuid not null references public.rfe_accounts(user_id) on delete cascade,
 event_id uuid not null references public.rfe_events(id) on delete cascade,
 message text not null check(length(message)<=400),
 created_at timestamptz not null default now(),
 read_at timestamptz
);
create index rfe_event_notices_recipient_idx on public.rfe_event_notices(recipient,created_at desc);
alter table public.rfe_events enable row level security;
alter table public.rfe_event_notices enable row level security;
revoke all on public.rfe_events,public.rfe_event_notices from public,anon,authenticated;
grant select,insert,update,delete on public.rfe_events,public.rfe_event_notices to service_role;
create function public.rfe_events_api(p_actor uuid,p_action text,p_input jsonb default '{}'::jsonb)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
 a public.rfe_accounts%rowtype;
 old_e public.rfe_events%rowtype;
 e public.rfe_events%rowtype;
 manage boolean;
 group_list text[];
begin
 select * into a from public.rfe_accounts where user_id=p_actor and active and not must_change_password;
 if not found then return jsonb_build_object('error','Keine Berechtigung.','status',403); end if;
 manage := a.is_admin or 'vorstand'=any(a.roles);
 if p_action='list' then
   return jsonb_build_object('can_manage',manage,
     'events',coalesce((select jsonb_agg(to_jsonb(x)-'created_by' order by x.event_date,x.starts,x.id) from public.rfe_events x where manage or x.groups && a.roles),'[]'::jsonb),
     'notices',coalesce((select jsonb_agg(to_jsonb(n)-'recipient' order by n.created_at desc) from (select * from public.rfe_event_notices where recipient=a.user_id order by created_at desc limit 50) n),'[]'::jsonb));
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
     update public.rfe_events set title=btrim(p_input->>'title'),kind=p_input->>'kind',event_date=(p_input->>'event_date')::date,starts=(p_input->>'starts')::time,ends=(p_input->>'ends')::time,
       meeting_place=coalesce(p_input->>'meeting_place',''),meeting_time=nullif(p_input->>'meeting_time','')::time,venue=coalesce(p_input->>'venue',''),dress=coalesce(p_input->>'dress',''),details=coalesce(p_input->>'details',''),response_deadline=(p_input->>'response_deadline')::timestamp,groups=group_list,updated_at=now()
       where id=old_e.id returning * into e;
     if (to_jsonb(old_e)-'updated_at') is distinct from (to_jsonb(e)-'updated_at') then
       insert into public.rfe_event_notices(recipient,event_id,message)
       select x.user_id,e.id,'Termin geändert: '||e.title from public.rfe_accounts x where x.active and x.user_id<>p_actor and (x.roles && e.groups or x.is_admin or 'vorstand'=any(x.roles));
     end if;
   else
     insert into public.rfe_events(title,kind,event_date,starts,ends,meeting_place,meeting_time,venue,dress,details,response_deadline,groups,created_by)
     values(btrim(p_input->>'title'),p_input->>'kind',(p_input->>'event_date')::date,(p_input->>'starts')::time,(p_input->>'ends')::time,
       coalesce(p_input->>'meeting_place',''),nullif(p_input->>'meeting_time','')::time,coalesce(p_input->>'venue',''),coalesce(p_input->>'dress',''),coalesce(p_input->>'details',''),(p_input->>'response_deadline')::timestamp,group_list,p_actor) returning * into e;
   end if;
   return jsonb_build_object('event',to_jsonb(e)-'created_by');
 else return jsonb_build_object('error','Unbekannte Aktion.','status',400);
 end if;
exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format or datetime_field_overflow or invalid_parameter_value then
 return jsonb_build_object('error','Bitte alle Pflichtfelder korrekt ausfüllen. Die Rückmeldefrist darf nicht nach dem Terminbeginn liegen.','status',400);
end;
$$;
revoke all on function public.rfe_events_api(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.rfe_events_api(uuid,text,jsonb) to service_role;