-- Preserve date precision without inventing a day. Existing exact dates remain unchanged.
begin;
alter table public.rfe_passive_members
 add column joined_year integer,
 add column joined_month integer,
 add constraint passive_join_precision check (
   (joined_date is null or (joined_year is null and joined_month is null))
   and (joined_year is null or joined_year between 1900 and 9999)
   and (joined_month is null or (joined_year is not null and joined_month between 1 and 12))
   and (joined_year is null or birthday is null or
     (case when joined_month is null then make_date(joined_year,12,31)
       else (make_date(joined_year,joined_month,1)+interval '1 month - 1 day')::date end)>=birthday)
   and (joined_year is null or passive_start_date is null or
     make_date(joined_year,coalesce(joined_month,1),1)<=passive_start_date)
   and (joined_year is null or end_year is null or
     (joined_year,coalesce(joined_month,1))<=(end_year,coalesce(end_month,12)))
 );
alter table public.rfe_passive_periods
 add column start_year integer,
 add column start_month integer,
 add constraint passive_period_start_precision check (
   (started_on is null or (start_year is null and start_month is null))
   and (start_year is null or start_year between 1900 and 9999)
   and (start_month is null or (start_year is not null and start_month between 1 and 12))
   and (start_year is null or end_year is null or (start_year,coalesce(start_month,1))<=(end_year,coalesce(end_month,12)))
 );
create or replace function public.rfe_passive_track_period() returns trigger
language plpgsql security invoker set search_path='' as $$
declare p public.rfe_passive_periods%rowtype; t date:=(now() at time zone 'Europe/Berlin')::date;
begin
 if tg_op='INSERT' then
  insert into public.rfe_passive_periods(member_id,started_on,start_year,start_month,source,closed,end_reason,end_year,end_month,end_day,society_id,society_other)
  values(new.id,coalesce(new.passive_start_date,new.joined_date),case when new.passive_start_date is null then new.joined_year end,case when new.passive_start_date is null then new.joined_month end,case when new.linked_account_id is null then 'initial' else 'transfer' end,
   new.membership_status<>'passiv',case when new.membership_status<>'passiv' then new.membership_status end,new.end_year,new.end_month,new.end_day,new.society_id,new.society_other)
  returning * into p;
 elsif old.membership_status<>'passiv' and new.membership_status='passiv' then
  insert into public.rfe_passive_periods(member_id,started_on,source,society_id,society_other)
   values(new.id,coalesce(new.passive_start_date,t),'reactivation',new.society_id,new.society_other) returning * into p;
 else
  select * into p from public.rfe_passive_periods where member_id=new.id order by (not closed) desc,episode_number desc limit 1 for update;
  if not found then raise exception 'Missing passive membership history'; end if;
  update public.rfe_passive_periods set
   started_on=case when p.source='initial' then coalesce(new.passive_start_date,new.joined_date) else p.started_on end,
   start_year=case when p.source='initial' then case when new.passive_start_date is null then new.joined_year end else p.start_year end,
   start_month=case when p.source='initial' then case when new.passive_start_date is null then new.joined_month end else p.start_month end,
   closed=new.membership_status<>'passiv',end_reason=case when new.membership_status<>'passiv' then new.membership_status end,
   end_year=new.end_year,end_month=new.end_month,end_day=new.end_day
  where id=p.id returning * into p;
  if old.society_id is not distinct from new.society_id and old.society_other=new.society_other then return new; end if;
 end if;
 insert into public.rfe_passive_period_societies(period_id,effective_on,society_id,society_other)
 values(p.id,case when tg_op='INSERT' or (tg_op='UPDATE' and old.membership_status<>'passiv' and new.membership_status='passiv') then coalesce(p.started_on,'1900-01-01'::date) else t end,new.society_id,new.society_other)
 on conflict(period_id,effective_on) do update set society_id=excluded.society_id,society_other=excluded.society_other;
 return new;
end $$;
create or replace function public.rfe_passive_year_possible(mid uuid,yr int) returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.rfe_passive_periods p where p.member_id=mid
 and (coalesce(extract(year from p.started_on)::int,p.start_year) is null or coalesce(extract(year from p.started_on)::int,p.start_year)<=yr)
 and (p.end_year is null or p.end_year>=yr))
$$;
create or replace function public.rfe_passive_write_api(p_actor uuid,p_action text,p_input jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare mid uuid; pid uuid; sid uuid; yr integer; amount integer; donation integer; expected integer; already bigint;
 old_row jsonb; new_row jsonb; m public.rfe_passive_members%rowtype;
 st text; today date:=(now() at time zone 'Europe/Berlin')::date;
begin
 if not public.rfe_passive_can_manage(p_actor) then
  return jsonb_build_object('error','Keine Berechtigung.','status',403);
 end if;
 if p_action='saveMember' then
  mid:=nullif(p_input->>'id','')::uuid;
  if mid is not null then
   select to_jsonb(x) into old_row from public.rfe_passive_members x where id=mid for update;
   if not found then return jsonb_build_object('error','Mitglied nicht gefunden.','status',404); end if;
  end if;
  st:=coalesce(p_input->>'membership_status','passiv');
  if st='aktiv' or old_row->>'membership_status'='aktiv' then
   return jsonb_build_object('error','Bitte den Mitgliedschaftswechsel verwenden.','status',409);
  end if;
  if nullif(p_input->>'birthday','')::date>today or nullif(p_input->>'joined_date','')::date>today
     or (nullif(p_input->>'joined_year','')::int,coalesce(nullif(p_input->>'joined_month','')::int,1))>(extract(year from today)::int,extract(month from today)::int)
     or nullif(p_input->>'passive_start_date','')::date>today
     or nullif(p_input->>'end_year','')::int>extract(year from today)
     or (st<>'passiv' and nullif(p_input->>'end_year','')::int=extract(year from today)
        and nullif(p_input->>'end_month','')::int>extract(month from today))
     or (st<>'passiv' and nullif(p_input->>'end_day','')::int is not null
        and make_date((p_input->>'end_year')::int,(p_input->>'end_month')::int,(p_input->>'end_day')::int)>today) then
   return jsonb_build_object('error','Datum liegt in der Zukunft.','status',400);
  end if;
  if coalesce(p_input->>'email','')<>'' and (p_input->>'email') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
   return jsonb_build_object('error','Ungültige E-Mail-Adresse.','status',400);
  end if;
  if length(btrim(coalesce(p_input->>'first_name','')))=0 or length(btrim(coalesce(p_input->>'last_name','')))=0 then
   return jsonb_build_object('error','Vor- und Nachname sind erforderlich.','status',400);
  end if;
  insert into public.rfe_passive_members as target(id,first_name,last_name,address,postal_code,city,birthday,phone,mobile,email,joined_date,joined_year,joined_month,society_id,society_other,annual_fee_cents,membership_status,end_year,end_month,end_day,notes,passive_start_date)
  values(coalesce(mid,gen_random_uuid()),btrim(p_input->>'first_name'),btrim(p_input->>'last_name'),
    btrim(coalesce(p_input->>'address','')),btrim(coalesce(p_input->>'postal_code','')),btrim(coalesce(p_input->>'city','')),
    nullif(p_input->>'birthday','')::date,btrim(coalesce(p_input->>'phone','')),btrim(coalesce(p_input->>'mobile','')),btrim(coalesce(p_input->>'email','')),
    nullif(p_input->>'joined_date','')::date,nullif(p_input->>'joined_year','')::int,nullif(p_input->>'joined_month','')::int,nullif(p_input->>'society_id','')::uuid,btrim(coalesce(p_input->>'society_other','')),
    coalesce(nullif(p_input->>'annual_fee_cents','')::int,2500),st,
    case when st<>'passiv' then nullif(p_input->>'end_year','')::int end,
    case when st<>'passiv' then nullif(p_input->>'end_month','')::int end,
    case when st<>'passiv' then nullif(p_input->>'end_day','')::int end,btrim(coalesce(p_input->>'notes','')),nullif(p_input->>'passive_start_date','')::date)
  on conflict(id) do update set first_name=excluded.first_name,last_name=excluded.last_name,address=excluded.address,
    postal_code=excluded.postal_code,city=excluded.city,birthday=excluded.birthday,phone=excluded.phone,mobile=excluded.mobile,email=excluded.email,
    joined_date=excluded.joined_date,joined_year=excluded.joined_year,joined_month=excluded.joined_month,society_id=excluded.society_id,society_other=excluded.society_other,annual_fee_cents=excluded.annual_fee_cents,
    passive_start_date=case when target.membership_status<>'passiv' and excluded.membership_status='passiv' then today when p_input ? 'passive_start_date' and (select count(*)=1 and bool_and(source='initial') from public.rfe_passive_periods where member_id=target.id) then excluded.passive_start_date else target.passive_start_date end,
    membership_status=excluded.membership_status,end_year=excluded.end_year,end_month=excluded.end_month,end_day=excluded.end_day,notes=excluded.notes
  returning to_jsonb(target),target.id into new_row,mid;
  perform public.rfe_passive_ensure_current_dues();
  insert into public.rfe_passive_history(actor_id,entity,entity_id,operation,previous,current_value)
  values(p_actor,'member',mid::text,case when old_row is null then 'create' else 'update' end,old_row,new_row);
  return jsonb_build_object('ok',true,'id',mid);
 elsif p_action='saveSociety' then
  sid:=nullif(p_input->>'id','')::uuid;
  if sid is not null then
   select to_jsonb(x) into old_row from public.rfe_passive_societies x where id=sid for update;
   if not found then return jsonb_build_object('error','Gesellschaft nicht gefunden.','status',404); end if;
  end if;
  insert into public.rfe_passive_societies as target(id,name,archived)
  values(coalesce(sid,gen_random_uuid()),btrim(p_input->>'name'),coalesce((p_input->>'archived')::boolean,false))
  on conflict(id) do update set name=excluded.name,archived=excluded.archived
  returning to_jsonb(target),target.id into new_row,sid;
  insert into public.rfe_passive_history(actor_id,entity,entity_id,operation,previous,current_value)
  values(p_actor,'society',sid::text,case when old_row is null then 'create' else 'update' end,old_row,new_row);
  return jsonb_build_object('ok',true,'id',sid);
 elsif p_action='saveDue' then
  mid:=(p_input->>'member_id')::uuid;yr:=(p_input->>'year')::int;expected:=(p_input->>'due_cents')::int;
  select * into m from public.rfe_passive_members where id=mid for update;
  if not found then return jsonb_build_object('error','Mitglied nicht gefunden.','status',404); end if;
  if yr>extract(year from today) or (not public.rfe_passive_year_possible(mid,yr) and not exists(select 1 from public.rfe_passive_dues where member_id=mid and year=yr)) then
   return jsonb_build_object('error','Ungültiges Beitragsjahr.','status',400);
  end if;
  select to_jsonb(x) into old_row from public.rfe_passive_dues x where member_id=mid and year=yr for update;
  select coalesce(sum(contribution_cents),0) into already from public.rfe_passive_payments where member_id=mid and year=yr and not voided;
  if expected<already then return jsonb_build_object('error','Der Beitrag darf nicht unter den bereits verbuchten Beitragszahlungen liegen.','status',400); end if;
  insert into public.rfe_passive_dues as target(member_id,year,due_cents) values(mid,yr,expected)
  on conflict(member_id,year) do update set due_cents=excluded.due_cents returning to_jsonb(target) into new_row;
  insert into public.rfe_passive_history(actor_id,entity,entity_id,operation,previous,current_value)
  values(p_actor,'due',mid::text||':'||yr,case when old_row is null then 'create' else 'update' end,old_row,new_row);
  return jsonb_build_object('ok',true);
 elsif p_action='savePayment' or p_action='voidPayment' then
  mid:=(p_input->>'member_id')::uuid;yr:=(p_input->>'year')::int;pid:=nullif(p_input->>'id','')::uuid;
  select due_cents into expected from public.rfe_passive_dues where member_id=mid and year=yr for update;
  if not found then return jsonb_build_object('error','Jahresbeitrag nicht vorhanden.','status',404); end if;
  if pid is not null then
   select to_jsonb(x) into old_row from public.rfe_passive_payments x where id=pid and member_id=mid and year=yr for update;
   if not found then return jsonb_build_object('error','Zahlung nicht gefunden.','status',404); end if;
  end if;
  if p_action='voidPayment' then
   if pid is null then return jsonb_build_object('error','Zahlung fehlt.','status',400); end if;
   update public.rfe_passive_payments x set voided=true where id=pid returning to_jsonb(x) into new_row;
  else
   if nullif(p_input->>'paid_on','')::date>today then return jsonb_build_object('error','Das Zahlungsdatum liegt in der Zukunft.','status',400); end if;
   amount:=(p_input->>'amount_cents')::int;
   if amount is null or amount<=0 or amount>100000000 then return jsonb_build_object('error','Ungültiger Betrag.','status',400); end if;
   select coalesce(sum(contribution_cents),0) into already from public.rfe_passive_payments where member_id=mid and year=yr and not voided and id is distinct from pid;
   donation:=greatest(0,amount-greatest(0,expected-already)); 
   insert into public.rfe_passive_payments as target(id,member_id,year,contribution_cents,donation_cents,paid_on,method,notes)
   values(coalesce(pid,gen_random_uuid()),mid,yr,amount-donation,donation,nullif(p_input->>'paid_on','')::date,btrim(coalesce(p_input->>'method','')),btrim(coalesce(p_input->>'notes','')))
   on conflict(id) do update set contribution_cents=excluded.contribution_cents,donation_cents=excluded.donation_cents,
    paid_on=excluded.paid_on,method=excluded.method,notes=excluded.notes,voided=false
   returning to_jsonb(target),target.id into new_row,pid;
  end if;
  insert into public.rfe_passive_history(actor_id,entity,entity_id,operation,previous,current_value)
  values(p_actor,'payment',pid::text,case when p_action='voidPayment' then 'void' when old_row is null then 'create' else 'update' end,old_row,new_row);
  return jsonb_build_object('ok',true,'id',pid);
 elsif p_action='preferences' then
  if jsonb_typeof(p_input->'columns') is distinct from 'array' or jsonb_array_length(p_input->'columns')>30 then
   return jsonb_build_object('error','Ungültige Spaltenauswahl.','status',400);
  end if;
  insert into public.rfe_passive_preferences(user_id,columns) values(p_actor,array(select jsonb_array_elements_text(p_input->'columns')))
  on conflict(user_id) do update set columns=excluded.columns;
  return jsonb_build_object('ok',true);
 elsif p_action='history' then
  mid:=(p_input->>'id')::uuid;
  return jsonb_build_object('payments',coalesce((select jsonb_agg(to_jsonb(p) order by p.year desc,p.paid_on desc nulls last) from public.rfe_passive_payments p where p.member_id=mid),'[]'::jsonb),
   'audit',coalesce((select jsonb_agg(to_jsonb(h) order by h.occurred_at desc) from public.rfe_passive_history h where (h.entity='member' and h.entity_id=mid::text) or (h.entity='due' and split_part(h.entity_id,':',1)=mid::text) or (h.entity in ('payment','document') and h.current_value->>'member_id'=mid::text)),'[]'::jsonb));
 end if;
 return jsonb_build_object('error','Unbekannte Aktion.','status',400);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or check_violation or not_null_violation or foreign_key_violation or unique_violation or numeric_value_out_of_range then
 return jsonb_build_object('error','Bitte überprüfe deine Angaben.','status',400);
end $$;
create or replace function public.rfe_passive_transfer_api(p_actor uuid,p_action text,p_input jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
#variable_conflict use_column
declare mid uuid; aid uuid; m public.rfe_passive_members%rowtype; a public.rfe_accounts%rowtype;
 profile public.rfe_member_profiles%rowtype; prior jsonb; result jsonb;
 t date:=(now() at time zone 'Europe/Berlin')::date; addr text;
begin
 if not public.rfe_passive_can_manage(p_actor) then return jsonb_build_object('error','Keine Berechtigung.','status',403);end if;
 mid:=nullif(p_input->>'member_id','')::uuid;
 if p_action='toPassiveCandidates' then
  return jsonb_build_object('accounts',coalesce((select jsonb_agg(jsonb_build_object('id',a.user_id,'first_name',a.first_name,'last_name',a.last_name,'username',a.username,'member_id',m.id) order by a.last_name,a.first_name)
   from public.rfe_accounts a left join public.rfe_passive_members m on m.linked_account_id=a.user_id
   where a.active and not a.is_admin and not a.is_owner and a.roles=array['aktiv']::text[] and (m.id is null or m.membership_status='aktiv')),'[]'::jsonb));
 end if;
 if p_action='toActiveCandidates' then
  select * into m from public.rfe_passive_members where id=mid and membership_status='passiv';
  if not found then return jsonb_build_object('error','Passives Mitglied nicht gefunden.','status',404);end if;
  return jsonb_build_object('accounts',coalesce((select jsonb_agg(jsonb_build_object('id',a.user_id,'first_name',a.first_name,'last_name',a.last_name,'username',a.username,'active',a.active) order by a.last_name,a.first_name)
   from public.rfe_accounts a where not a.is_admin and not a.is_owner and a.roles=array['aktiv']::text[]
   and (a.user_id=m.linked_account_id or (m.linked_account_id is null and a.active and lower(a.first_name)=lower(m.first_name) and lower(a.last_name)=lower(m.last_name) and not exists(select 1 from public.rfe_passive_members x where x.linked_account_id=a.user_id)))
  ),'[]'::jsonb));
 end if;
 aid:=(p_input->>'account_id')::uuid;
 select * into a from public.rfe_accounts where user_id=aid for update;
 if not found or a.is_admin or a.is_owner or a.roles<>array['aktiv']::text[] or aid=p_actor then
  return jsonb_build_object('error','Nur gewöhnliche aktive Mitgliedskonten ohne zusätzliche Rollen können gewechselt werden.','status',403);
 end if;
 if p_action='toPassivePreview' then
  if not a.active then return jsonb_build_object('error','Konto ist nicht aktiv.','status',409);end if;
  select * into m from public.rfe_passive_members where linked_account_id=aid;
  if found and m.membership_status<>'aktiv' then return jsonb_build_object('error','Konto ist bereits verknüpft.','status',409);end if;
  select * into profile from public.rfe_member_profiles where user_id=aid;
  return jsonb_build_object('first_name',a.first_name,'last_name',a.last_name,'address',coalesce(profile.address,''),'phone',coalesce(profile.phone,''),'email',coalesce(profile.email,''),'birthday',profile.birth_date,'joined_date',profile.joined_date,'previous',case when m.id is not null then to_jsonb(m) end);
 end if;
 if p_input->>'confirmed' is distinct from 'true' then return jsonb_build_object('error','Bitte den Wechsel ausdrücklich bestätigen.','status',400);end if;
 if p_action='toPassive' then
  if not a.active then return jsonb_build_object('error','Das Konto ist bereits deaktiviert.','status',409);end if;
  select * into m from public.rfe_passive_members where linked_account_id=aid for update;
  if found and m.membership_status<>'aktiv' then return jsonb_build_object('error','Das Mitglied ist bereits im Passivbereich vorhanden.','status',409);end if;
  select * into profile from public.rfe_member_profiles where user_id=aid;
  addr:=btrim(coalesce(p_input->>'address',profile.address,''));
  if m.id is null then
   -- Avoid a second membership number when a matching passive/archived record exists.
   if exists(select 1 from public.rfe_passive_members x where lower(x.first_name)=lower(a.first_name) and lower(x.last_name)=lower(a.last_name)) then
    return jsonb_build_object('error','Namensgleiches passives Mitglied vorhanden. Bitte die Zuordnung vor dem Wechsel prüfen.','status',409);
   end if;
   insert into public.rfe_passive_members(first_name,last_name,address,postal_code,city,birthday,phone,mobile,email,joined_date,linked_account_id,passive_start_date)
   values(a.first_name,a.last_name,addr,btrim(coalesce(p_input->>'postal_code','')),btrim(coalesce(p_input->>'city','')),profile.birth_date,coalesce(profile.phone,''),btrim(coalesce(p_input->>'mobile','')),coalesce(profile.email,''),profile.joined_date,aid,t)
   returning * into m;
  else
   prior:=to_jsonb(m);
   update public.rfe_passive_members set first_name=a.first_name,last_name=a.last_name,address=addr,
    postal_code=btrim(coalesce(p_input->>'postal_code',m.postal_code)),city=btrim(coalesce(p_input->>'city',m.city)),
    mobile=btrim(coalesce(p_input->>'mobile',m.mobile)),birthday=coalesce(profile.birth_date,m.birthday),phone=coalesce(nullif(profile.phone,''),m.phone),
    email=coalesce(nullif(profile.email,''),m.email),joined_date=coalesce(profile.joined_date,m.joined_date),joined_year=case when profile.joined_date is null then m.joined_year end,joined_month=case when profile.joined_date is null then m.joined_month end,
    membership_status='passiv',end_year=null,end_month=null,end_day=null,passive_start_date=t
   where id=m.id returning * into m;
  end if;
  update public.rfe_accounts set active=false,session_cutoff=now() where user_id=aid;
  perform public.rfe_passive_ensure_current_dues();
 elsif p_action='toActive' then
  select * into m from public.rfe_passive_members where id=mid for update;
  if not found or m.membership_status<>'passiv' then return jsonb_build_object('error','Passives Mitglied nicht gefunden.','status',404);end if;
  if m.linked_account_id is distinct from aid and
   (m.linked_account_id is not null or not a.active or lower(a.first_name)<>lower(m.first_name) or lower(a.last_name)<>lower(m.last_name)
    or exists(select 1 from public.rfe_passive_members x where x.linked_account_id=aid)) then
   return jsonb_build_object('error','Nur ein eindeutig zugeordnetes eigenes Mitgliedskonto ist zulässig.','status',409);
  end if;
  prior:=to_jsonb(m);
  update public.rfe_passive_members set linked_account_id=aid,membership_status='aktiv',
   end_year=extract(year from t),end_month=extract(month from t),end_day=extract(day from t)
   where id=mid returning * into m;
  update public.rfe_accounts set first_name=m.first_name,last_name=m.last_name,active=true,
   session_cutoff=case when not a.active then now() else a.session_cutoff end,
   must_change_password=case when not a.active then true else a.must_change_password end
   where user_id=aid;
  addr:=concat_ws(', ',nullif(m.address,''),nullif(concat_ws(' ',nullif(m.postal_code,''),nullif(m.city,'')),''));
  insert into public.rfe_member_profiles(user_id,phone,email,birth_date,address,joined_date)
   values(aid,coalesce(nullif(m.phone,''),m.mobile),m.email,m.birthday,addr,m.joined_date)
   on conflict(user_id) do update set
    phone=coalesce(nullif(excluded.phone,''),rfe_member_profiles.phone),
    email=coalesce(nullif(excluded.email,''),rfe_member_profiles.email),
    birth_date=coalesce(excluded.birth_date,rfe_member_profiles.birth_date),
    address=coalesce(nullif(excluded.address,''),rfe_member_profiles.address),
    joined_date=coalesce(excluded.joined_date,rfe_member_profiles.joined_date);
 else return jsonb_build_object('error','Unbekannte Aktion.','status',400);
 end if;
 insert into public.rfe_passive_history(actor_id,entity,entity_id,operation,previous,current_value)
 values(p_actor,'member',m.id::text,p_action,prior,to_jsonb(m));
 return jsonb_build_object('ok',true,'id',m.id);
exception when invalid_text_representation or check_violation or not_null_violation or foreign_key_violation or unique_violation or numeric_value_out_of_range or datetime_field_overflow then
 return jsonb_build_object('error','Wechsel nicht möglich. Bitte Stammdaten und Kontozuordnung prüfen.','status',409);
end $$;
commit;
