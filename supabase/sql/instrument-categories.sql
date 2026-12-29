-- Merge the instrument category without deleting inventory or member assignments.
alter table public.rfe_member_profiles drop constraint rfe_member_fixed_instruments;
alter table public.rfe_member_profiles drop constraint rfe_member_profiles_check;
alter table rfe_private.instruments drop constraint instruments_kind_check;
alter table rfe_private.event_instrument_changes drop constraint event_instrument_changes_approved_instrument_check;
alter table rfe_private.event_instrument_changes drop constraint event_instrument_changes_desired_check;

update public.rfe_member_profiles p set instruments = array(select v from (select case when u.instrument in ('Fanfare','kleines Horn','großes Horn') then 'Fanfare + Horn' else u.instrument end as v, min(u.ord) as first_ord from unnest(p.instruments) with ordinality u(instrument,ord) group by 1) q order by first_ord), fixed_instrument = case when fixed_instrument in ('Fanfare','kleines Horn','großes Horn') then 'Fanfare + Horn' else fixed_instrument end
where instruments && array['Fanfare','kleines Horn','großes Horn'] or fixed_instrument in ('Fanfare','kleines Horn','großes Horn');
update rfe_private.instruments set kind = case when kind in ('Fanfare','kleines Horn','großes Horn') then 'Fanfare + Horn' else kind end where kind in ('Fanfare','kleines Horn','großes Horn');
update rfe_private.event_instrument_changes set desired = case when desired in ('Fanfare','kleines Horn','großes Horn') then 'Fanfare + Horn' else desired end, approved_instrument = case when approved_instrument in ('Fanfare','kleines Horn','großes Horn') then 'Fanfare + Horn' else approved_instrument end where desired in ('Fanfare','kleines Horn','großes Horn') or approved_instrument in ('Fanfare','kleines Horn','großes Horn');

alter table public.rfe_member_profiles add constraint rfe_member_fixed_instruments CHECK (((cardinality(instruments) <= 6) AND (instruments <@ ARRAY['Fanfare + Horn'::text, 'Lanze'::text, 'Marschtrommel'::text, 'Snare'::text, 'Trompete'::text, 'Posaune'::text])));
alter table public.rfe_member_profiles add constraint rfe_member_profiles_check CHECK (((fixed_instrument IS NULL) OR ((fixed_instrument = ANY (instruments)) AND (fixed_instrument = ANY (ARRAY['Fanfare + Horn'::text, 'Lanze'::text, 'Marschtrommel'::text, 'Snare'::text, 'Trompete'::text, 'Posaune'::text])))));
alter table rfe_private.instruments add constraint instruments_kind_check CHECK ((kind = ANY (ARRAY['Fanfare + Horn'::text, 'Lanze'::text, 'Marschtrommel'::text, 'Snare'::text, 'Trompete'::text, 'Posaune'::text])));
alter table rfe_private.event_instrument_changes add constraint event_instrument_changes_approved_instrument_check CHECK ((approved_instrument = ANY (ARRAY['Fanfare + Horn'::text, 'Lanze'::text, 'Marschtrommel'::text, 'Snare'::text, 'Trompete'::text, 'Posaune'::text])));
alter table rfe_private.event_instrument_changes add constraint event_instrument_changes_desired_check CHECK ((desired = ANY (ARRAY['Fanfare + Horn'::text, 'Lanze'::text, 'Marschtrommel'::text, 'Snare'::text, 'Trompete'::text, 'Posaune'::text])));

CREATE OR REPLACE FUNCTION public.rfe_members_api(p_actor uuid, p_action text, p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a public.rfe_accounts%rowtype; t public.rfe_accounts%rowtype; manager boolean; target uuid; fixed text; inst text[]; allowed constant text[]:=array['Fanfare + Horn','Lanze','Marschtrommel','Snare','Trompete','Posaune']::text[]; b date; j date; result jsonb;
begin
 select * into a from public.rfe_accounts where user_id=p_actor;
 if not found or not a.active or a.must_change_password then return jsonb_build_object('error','Keine Berechtigung.','status',403); end if;
 manager:=a.is_admin or 'vorstand'=any(a.roles);
 if p_action in ('list','export') then
  if p_action='export' and not a.is_admin then return jsonb_build_object('error','Keine Exportberechtigung.','status',403); end if;
  select coalesce(jsonb_agg(
    jsonb_build_object('user_id',u.user_id,'first_name',u.first_name,'last_name',u.last_name,'roles',u.roles,'instruments',coalesce(m.instruments,'{}'::text[]),'fixed_instrument',m.fixed_instrument,'board_function',case when 'vorstand'=any(u.roles) then coalesce(m.board_function,'') else '' end,'own',u.user_id=a.user_id)
    || case when manager or u.user_id=a.user_id then jsonb_build_object('phone',coalesce(m.phone,''),'email',coalesce(m.email,''),'birth_date',m.birth_date,'joined_date',m.joined_date,'address',coalesce(m.address,''),'active',u.active) else '{}'::jsonb end
    order by lower(u.last_name),lower(u.first_name),u.user_id),'[]'::jsonb) into result
  from public.rfe_accounts u left join public.rfe_member_profiles m on m.user_id=u.user_id where u.active or manager;
  return jsonb_build_object('members',result,'can_manage',manager,'can_export',a.is_admin);
 end if;
 if p_action<>'save' then return jsonb_build_object('error','Unbekannte Aktion.','status',400); end if;
 target:=(p_input->>'user_id')::uuid;
 if target is null or (target<>a.user_id and not manager) then return jsonb_build_object('error','Keine Berechtigung.','status',403); end if;
 select * into t from public.rfe_accounts where user_id=target for update;
 if not found then return jsonb_build_object('error','Mitglied nicht gefunden.','status',404); end if;
 if not manager and (p_input ? 'joined_date' or p_input ? 'board_function' or p_input ? 'roles' or p_input ? 'active' or p_input ? 'is_admin') then return jsonb_build_object('error','Verwaltungsdaten dürfen nur Verantwortliche bearbeiten.','status',403); end if;
 if coalesce(length(btrim(p_input->>'first_name')),0) not between 1 and 100 or coalesce(length(btrim(p_input->>'last_name')),0) not between 1 and 100 then return jsonb_build_object('error','Bitte Vor- und Nachnamen eingeben.','status',400); end if;
 if jsonb_typeof(p_input->'instruments') is distinct from 'array' then return jsonb_build_object('error','Bitte Instrumente aus der Auswahlliste wählen.','status',400); end if;
 if jsonb_array_length(p_input->'instruments')>6 or exists(select 1 from jsonb_array_elements(p_input->'instruments') v where jsonb_typeof(v)<>'string' or not ((v#>>'{}')=any(allowed))) then return jsonb_build_object('error','Bitte nur die vorgesehenen Instrumente auswählen.','status',400); end if;
 select coalesce(array_agg(x order by ord),'{}') into inst from unnest(allowed) with ordinality as a2(x,ord) where p_input->'instruments' ? x;
 if p_input ? 'fixed_instrument' then
  fixed:=nullif(p_input->>'fixed_instrument','');
  if fixed is not null and not (fixed=any(inst)) then return jsonb_build_object('error','Das feste Instrument muss in den spielbaren Instrumenten enthalten sein.','status',400);end if;
 else
  select m.fixed_instrument into fixed from public.rfe_member_profiles m where m.user_id=target;
  if fixed is not null and not (fixed=any(inst)) then fixed:=null;end if;
 end if;
 b:=nullif(p_input->>'birth_date','')::date;
 if b>current_date or b<'1900-01-01' then return jsonb_build_object('error','Ungültiges Geburtsdatum.','status',400); end if;
 if manager then j:=nullif(p_input->>'joined_date','')::date; if j>current_date or j<'1900-01-01' or (b is not null and j<b) then return jsonb_build_object('error','Ungültiges Eintrittsdatum.','status',400); end if; end if;
 if length(coalesce(p_input->>'email',''))>254 or (coalesce(p_input->>'email','')<>'' and (p_input->>'email') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$') then return jsonb_build_object('error','Ungültige E-Mail-Adresse.','status',400); end if;
 update public.rfe_accounts set first_name=btrim(p_input->>'first_name'),last_name=btrim(p_input->>'last_name') where user_id=target;
 insert into public.rfe_member_profiles(user_id,instruments,fixed_instrument,phone,email,birth_date,address,joined_date,board_function)
 values(target,inst,fixed,btrim(coalesce(p_input->>'phone','')),btrim(coalesce(p_input->>'email','')),b,btrim(coalesce(p_input->>'address','')),j,case when manager and 'vorstand'=any(t.roles) then btrim(coalesce(p_input->>'board_function','')) else '' end)
 on conflict(user_id) do update set instruments=excluded.instruments,fixed_instrument=excluded.fixed_instrument,phone=excluded.phone,email=excluded.email,birth_date=excluded.birth_date,address=excluded.address,joined_date=case when manager then excluded.joined_date else rfe_member_profiles.joined_date end,board_function=case when manager then excluded.board_function else rfe_member_profiles.board_function end;
 return jsonb_build_object('ok',true);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or check_violation then return jsonb_build_object('error','Bitte überprüfe deine Angaben.','status',400);
end $function$;

CREATE OR REPLACE FUNCTION public.rfe_planning_api(p_actor uuid, p_action text, p_input jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 a public.rfe_accounts%rowtype; e public.rfe_events%rowtype; target public.rfe_accounts%rowtype; req rfe_private.event_instrument_changes%rowtype;
 manager boolean; eligible boolean; local_now timestamp:=timezone('Europe/Berlin',now()); allowed constant text[]:=array['Fanfare + Horn','Lanze','Marschtrommel','Snare','Trompete','Posaune'];
 ident uuid; target_id uuid; inst text[]; fixed text; desired text; decision text; f jsonb; groups text[]; name_text text; title_text text; kind_text text; start_time time; end_time time; meeting time; whole boolean; days integer; duration integer; year_num integer; yr_start date; yr_end date; stats jsonb;
begin
 select * into a from public.rfe_accounts where user_id=p_actor and active and not must_change_password;
 if not found then return jsonb_build_object('error','Keine Berechtigung.','status',403);end if;
 manager:=a.is_admin or 'vorstand'=any(a.roles);
 if p_action='templates' then
  if not manager then return jsonb_build_object('error','Keine Berechtigung.','status',403);end if;
  return jsonb_build_object('can_edit',a.is_admin,'templates',(select coalesce(jsonb_agg(to_jsonb(t) order by lower(t.name)),'[]') from rfe_private.event_templates t));
 elsif p_action in ('templateSave','templateDelete') then
  if not a.is_admin then return jsonb_build_object('error','Keine Berechtigung.','status',403);end if;
  ident:=nullif(p_input->>'id','')::uuid;
  if p_action='templateDelete' then
   delete from rfe_private.event_templates where id=ident;
   if not found then return jsonb_build_object('error','Vorlage nicht gefunden.','status',404);end if;
   return jsonb_build_object('ok',true);
  end if;
  name_text:=btrim(p_input->>'name'); f:=p_input->'fields'; title_text:=btrim(f->>'title');kind_text:=f->>'kind';
  whole:=coalesce((f->>'all_day')::boolean,false);
  start_time:=case when whole then time '00:00' else nullif(f->>'starts','')::time end;
  end_time:=case when whole then null else nullif(f->>'ends','')::time end;
  meeting:=nullif(f->>'meeting_time','')::time;days:=(f->>'deadline_days')::integer;duration:=nullif(f->>'duration_days','')::integer;
  if jsonb_typeof(f->'groups') is distinct from 'array' or jsonb_array_length(f->'groups') not between 1 and 3 then raise exception 'Bitte Benutzergruppen wählen.';end if;
  select array_agg(distinct v) into groups from jsonb_array_elements_text(f->'groups') v;
  if coalesce(length(name_text),0) not between 1 and 100 or coalesce(length(title_text),0) not between 1 and 150 or kind_text is null or kind_text not in ('probe','auftritt','veranstaltung','sonstiges') or start_time is null or days is null or days not between 0 and 365 or (duration is not null and duration not between 0 and 365) or (duration is not null and not whole and end_time is null) or (duration=0 and end_time<start_time) or not(groups<@array['aktiv','vorstand','unterstuetzer']::text[]) then raise exception 'Bitte Vorlagendaten prüfen.';end if;
  f:=jsonb_build_object('title',title_text,'kind',kind_text,'starts',start_time,'ends',end_time,'all_day',whole,'duration_days',duration,'meeting_place',left(coalesce(f->>'meeting_place',''),200),'meeting_time',meeting,'venue',left(coalesce(f->>'venue',''),200),'dress',left(coalesce(f->>'dress',''),200),'details',left(coalesce(f->>'details',''),4000),'deadline_days',days,'groups',groups);
  if ident is null then insert into rfe_private.event_templates(name,fields) values(name_text,f) returning id into ident;
  else update rfe_private.event_templates set name=name_text,fields=f,updated_at=now() where id=ident;if not found then return jsonb_build_object('error','Vorlage nicht gefunden.','status',404);end if;end if;
  return jsonb_build_object('ok',true,'id',ident);
 elsif p_action='pending' then
  return jsonb_build_object('requests',case when manager then (select coalesce(jsonb_agg(jsonb_build_object('event_id',x.event_id,'title',ev.title,'name',m.first_name||' '||m.last_name,'desired',x.desired) order by x.requested_at),'[]') from rfe_private.event_instrument_changes x join public.rfe_events ev on ev.id=x.event_id join public.rfe_accounts m on m.user_id=x.user_id where x.status='pending' and ev.event_date+ev.starts>local_now and m.active and ev.groups&&m.roles) else '[]'::jsonb end);
 elsif p_action in ('year','yearExport') then
  if p_action='yearExport' and not manager then return jsonb_build_object('error','Keine Exportberechtigung.','status',403);end if;
  year_num:=coalesce((p_input->>'year')::integer,extract(year from local_now)::integer);
  if year_num not between 1900 and extract(year from local_now)::integer then raise exception 'Ungültiges Jahr.';end if;
  yr_start:=make_date(year_num,1,1);yr_end:=make_date(year_num+1,1,1);
  with events as (
   select x.* from public.rfe_events x where x.event_date>=yr_start and x.event_date<yr_end and
    case when x.all_day or x.ends is null then coalesce(x.end_date,x.event_date)<local_now::date
         else coalesce(x.end_date,x.event_date+case when x.ends<x.starts then 1 else 0 end)+x.ends<=local_now end
  ), records as (select r.event_id,r.user_id,r.status from public.rfe_attendance r join events x on x.id=r.event_id)
  select jsonb_build_object('year',year_num,'can_export',manager,'total',(select count(*) from events),'probe',(select count(*) from events where kind='probe'),'auftritt',(select count(*) from events where kind='auftritt'),'veranstaltung',(select count(*) from events where kind='veranstaltung'),'sonstiges',(select count(*) from events where kind='sonstiges'),
   'recorded_events',(select count(distinct event_id) from records),'present',(select count(*) from records where status='present'),'absent',(select count(*) from records where status='absent'),'own_present',(select count(*) from records where user_id=p_actor and status='present'),'own_absent',(select count(*) from records where user_id=p_actor and status='absent'),
   'own_by_kind',(select coalesce(jsonb_agg(jsonb_build_object('kind',k,'present',pr,'absent',ab) order by k),'[]') from (select x.kind k,count(*) filter(where r.status='present') pr,count(*) filter(where r.status='absent') ab from records r join events x on x.id=r.event_id where r.user_id=p_actor group by x.kind) zz),
   'joined',(select count(*) from public.rfe_member_profiles where joined_date>=yr_start and joined_date<yr_end),
   'months',(select jsonb_agg(jsonb_build_object('month',mon,'count',(select count(*) from events where extract(month from event_date)=mon)) order by mon) from generate_series(1,12) mon),
   'years',(select jsonb_agg(y order by y desc) from (select extract(year from local_now)::integer y union select extract(year from event_date)::integer from public.rfe_events where event_date<=local_now::date union select year_num) ys))
  into stats;
  return stats;
 elsif p_action in ('lineup','instrumentRequest','instrumentDecide') then
  select * into e from public.rfe_events where id=(p_input->>'event_id')::uuid for update;
  if not found or not (manager or e.groups&&a.roles) then return jsonb_build_object('error','Termin nicht gefunden.','status',404);end if;
  eligible:=e.groups&&a.roles;
  select coalesce(m.instruments,'{}'),m.fixed_instrument into inst,fixed from public.rfe_member_profiles m where m.user_id=p_actor;
  select * into req from rfe_private.event_instrument_changes where event_id=e.id and user_id=p_actor;
  if p_action='lineup' then
   return jsonb_build_object('can_manage',manager,'can_request',eligible and e.event_date+e.starts>local_now and req.status is distinct from 'pending',
    'own_instruments',coalesce(inst,'{}'::text[]),'own_fixed',fixed,'own_effective',coalesce(req.approved_instrument,fixed),'own_request',case when req.event_id is null then null else jsonb_build_object('desired',req.desired,'status',req.status) end,
    'participants',(select coalesce(jsonb_agg(jsonb_build_object('name',m.first_name||' '||m.last_name,'instrument',coalesce(c.approved_instrument,p.fixed_instrument),'answer',r.answer) order by m.last_name,m.first_name),'[]') from public.rfe_accounts m left join public.rfe_member_profiles p on p.user_id=m.user_id left join rfe_private.event_instrument_changes c on c.event_id=e.id and c.user_id=m.user_id left join public.rfe_event_responses r on r.event_id=e.id and r.user_id=m.user_id where m.active and m.roles&&e.groups),
    'requests',case when manager then (select coalesce(jsonb_agg(jsonb_build_object('user_id',c.user_id,'name',m.first_name||' '||m.last_name,'desired',c.desired,'current',coalesce(c.approved_instrument,p.fixed_instrument),'requested_at',c.requested_at) order by c.requested_at),'[]') from rfe_private.event_instrument_changes c join public.rfe_accounts m on m.user_id=c.user_id left join public.rfe_member_profiles p on p.user_id=m.user_id where c.event_id=e.id and c.status='pending') else '[]'::jsonb end);
  end if;
  if e.event_date+e.starts<=local_now then return jsonb_build_object('error','Der Termin hat bereits begonnen.','status',403);end if;
  if p_action='instrumentRequest' then
   desired:=p_input->>'instrument';
   if not eligible or req.status='pending' then return jsonb_build_object('error','Eine Instrumentenanfrage ist derzeit nicht möglich.','status',403);end if;
   if desired is null or not(desired=any(coalesce(inst,'{}'::text[]))) or not(desired=any(allowed)) or desired is not distinct from coalesce(req.approved_instrument,fixed) then raise exception 'Bitte ein anderes spielbares Instrument auswählen.';end if;
   insert into rfe_private.event_instrument_changes(event_id,user_id,desired,status) values(e.id,p_actor,desired,'pending') on conflict(event_id,user_id) do update set desired=excluded.desired,status='pending',requested_at=now(),decided_at=null;
   insert into public.rfe_event_notices(recipient,event_id,message) select x.user_id,e.id,'Instrumentenwechsel angefragt: '||e.title from public.rfe_accounts x where x.active and (x.is_admin or 'vorstand'=any(x.roles));
  else
   if not manager then return jsonb_build_object('error','Keine Berechtigung.','status',403);end if;
   target_id:=(p_input->>'user_id')::uuid;decision:=p_input->>'decision';
   select * into req from rfe_private.event_instrument_changes where event_id=e.id and user_id=target_id and status='pending';
   if not found or decision is null or decision not in ('approved','rejected') then raise exception 'Keine offene Instrumentenanfrage.';end if;
   if decision='approved' and not exists(select 1 from public.rfe_accounts m join public.rfe_member_profiles p on p.user_id=m.user_id where m.user_id=target_id and m.active and e.groups&&m.roles and req.desired=any(p.instruments)) then raise exception 'Mitglied oder Instrument ist nicht mehr berechtigt.';end if;
   update rfe_private.event_instrument_changes set status=decision,approved_instrument=case when decision='approved' then req.desired else approved_instrument end,decided_at=now() where event_id=e.id and user_id=target_id;
   insert into public.rfe_event_notices(recipient,event_id,message) values(target_id,e.id,'Instrumentenwechsel '||case when decision='approved' then 'genehmigt: ' else 'abgelehnt: ' end||e.title);
  end if;
  return jsonb_build_object('ok',true);
 end if;
 return jsonb_build_object('error','Unbekannte Aktion.','status',400);
exception when unique_violation then return jsonb_build_object('error','Vorlagenname bereits vergeben.','status',409);
 when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or check_violation or not_null_violation or numeric_value_out_of_range or invalid_parameter_value then return jsonb_build_object('error','Bitte Eingaben prüfen.','status',400);
 when raise_exception then return jsonb_build_object('error',SQLERRM,'status',400);
end $function$;
