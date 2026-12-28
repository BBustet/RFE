-- Requires passive-members.sql and the existing rfe_accounts/rfe_member_profiles tables.
-- Ordinary active accounts only. Privileged and supporting accounts are never silently changed.
begin;
create function public.rfe_passive_protect_account() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if new.active and exists(select 1 from public.rfe_passive_members where linked_account_id=new.user_id and membership_status<>'aktiv') then
  raise exception 'Linked passive member: use the membership transfer workflow' using errcode='23514';
 end if;
 return new;
end $$;
revoke all on function public.rfe_passive_protect_account() from public,anon,authenticated;
grant execute on function public.rfe_passive_protect_account() to service_role;
create trigger rfe_passive_account_guard before update of active,roles,is_admin on public.rfe_accounts for each row execute function public.rfe_passive_protect_account();

create function public.rfe_passive_transfer_api(p_actor uuid,p_action text,p_input jsonb) returns jsonb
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
    email=coalesce(nullif(profile.email,''),m.email),joined_date=coalesce(profile.joined_date,m.joined_date),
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
revoke all on function public.rfe_passive_transfer_api(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.rfe_passive_transfer_api(uuid,text,jsonb) to service_role;
commit;
