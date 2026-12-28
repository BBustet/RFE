-- Requires passive-members.sql. No production deployment until the UI and security tests pass.
begin;
create function public.rfe_passive_write_api(p_actor uuid,p_action text,p_input jsonb) returns jsonb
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
  insert into public.rfe_passive_members as target(id,first_name,last_name,address,postal_code,city,birthday,phone,mobile,email,joined_date,society_id,society_other,annual_fee_cents,membership_status,end_year,end_month,end_day,notes,passive_start_date)
  values(coalesce(mid,gen_random_uuid()),btrim(p_input->>'first_name'),btrim(p_input->>'last_name'),
    btrim(coalesce(p_input->>'address','')),btrim(coalesce(p_input->>'postal_code','')),btrim(coalesce(p_input->>'city','')),
    nullif(p_input->>'birthday','')::date,btrim(coalesce(p_input->>'phone','')),btrim(coalesce(p_input->>'mobile','')),btrim(coalesce(p_input->>'email','')),
    nullif(p_input->>'joined_date','')::date,nullif(p_input->>'society_id','')::uuid,btrim(coalesce(p_input->>'society_other','')),
    coalesce(nullif(p_input->>'annual_fee_cents','')::int,2500),st,
    case when st<>'passiv' then nullif(p_input->>'end_year','')::int end,
    case when st<>'passiv' then nullif(p_input->>'end_month','')::int end,
    case when st<>'passiv' then nullif(p_input->>'end_day','')::int end,btrim(coalesce(p_input->>'notes','')),nullif(p_input->>'passive_start_date','')::date)
  on conflict(id) do update set first_name=excluded.first_name,last_name=excluded.last_name,address=excluded.address,
    postal_code=excluded.postal_code,city=excluded.city,birthday=excluded.birthday,phone=excluded.phone,mobile=excluded.mobile,email=excluded.email,
    joined_date=excluded.joined_date,society_id=excluded.society_id,society_other=excluded.society_other,annual_fee_cents=excluded.annual_fee_cents,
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
revoke all on function public.rfe_passive_write_api(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.rfe_passive_write_api(uuid,text,jsonb) to service_role;
commit;
