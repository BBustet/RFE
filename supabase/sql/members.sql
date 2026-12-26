create table public.rfe_member_profiles (
 user_id uuid primary key references public.rfe_accounts(user_id) on delete cascade,
 instruments text[] not null default '{}' check(cardinality(instruments)<=20),
 phone text not null default '' check(length(phone)<=80),
 email text not null default '' check(length(email)<=254),
 birth_date date,
 joined_date date,
 address text not null default '' check(length(address)<=500),
 board_function text not null default '' check(length(board_function)<=150)
);
alter table public.rfe_member_profiles enable row level security;
revoke all on public.rfe_member_profiles from public,anon,authenticated;
grant select,insert,update,delete on public.rfe_member_profiles to service_role;
create function public.rfe_members_api(p_actor uuid,p_action text,p_input jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare a public.rfe_accounts%rowtype; t public.rfe_accounts%rowtype; manager boolean; target uuid; inst text[]; b date; j date; result jsonb;
begin
 select * into a from public.rfe_accounts where user_id=p_actor;
 if not found or not a.active or a.must_change_password then return jsonb_build_object('error','Keine Berechtigung.','status',403); end if;
 manager:=a.is_admin or 'vorstand'=any(a.roles);
 if p_action in ('list','export') then
  if p_action='export' and not a.is_admin then return jsonb_build_object('error','Keine Exportberechtigung.','status',403); end if;
  select coalesce(jsonb_agg(
    jsonb_build_object('user_id',u.user_id,'first_name',u.first_name,'last_name',u.last_name,'roles',u.roles,'instruments',coalesce(m.instruments,'{}'::text[]),'board_function',case when 'vorstand'=any(u.roles) then coalesce(m.board_function,'') else '' end,'own',u.user_id=a.user_id)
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
 if jsonb_typeof(p_input->'instruments') is distinct from 'array' or jsonb_array_length(p_input->'instruments')>20 then return jsonb_build_object('error','Maximal 20 Instrumente.','status',400); end if;
 if exists(select 1 from jsonb_array_elements(p_input->'instruments') v where jsonb_typeof(v)<>'string' or length(btrim(v#>>'{}')) not between 1 and 80) then return jsonb_build_object('error','Ungültiges Instrument.','status',400); end if;
 select coalesce(array_agg(distinct btrim(x)),'{}') into inst from jsonb_array_elements_text(p_input->'instruments') x;
 b:=nullif(p_input->>'birth_date','')::date;
 if b>current_date or b<'1900-01-01' then return jsonb_build_object('error','Ungültiges Geburtsdatum.','status',400); end if;
 if manager then j:=nullif(p_input->>'joined_date','')::date; if j>current_date or j<'1900-01-01' or (b is not null and j<b) then return jsonb_build_object('error','Ungültiges Eintrittsdatum.','status',400); end if; end if;
 if length(coalesce(p_input->>'email',''))>254 or (coalesce(p_input->>'email','')<>'' and (p_input->>'email') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$') then return jsonb_build_object('error','Ungültige E-Mail-Adresse.','status',400); end if;
 update public.rfe_accounts set first_name=btrim(p_input->>'first_name'),last_name=btrim(p_input->>'last_name') where user_id=target;
 insert into public.rfe_member_profiles(user_id,instruments,phone,email,birth_date,address,joined_date,board_function)
 values(target,inst,btrim(coalesce(p_input->>'phone','')),btrim(coalesce(p_input->>'email','')),b,btrim(coalesce(p_input->>'address','')),j,case when manager and 'vorstand'=any(t.roles) then btrim(coalesce(p_input->>'board_function','')) else '' end)
 on conflict(user_id) do update set instruments=excluded.instruments,phone=excluded.phone,email=excluded.email,birth_date=excluded.birth_date,address=excluded.address,joined_date=case when manager then excluded.joined_date else rfe_member_profiles.joined_date end,board_function=case when manager then excluded.board_function else rfe_member_profiles.board_function end;
 return jsonb_build_object('ok',true);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or check_violation then return jsonb_build_object('error','Bitte überprüfe deine Angaben.','status',400);
end $$;
revoke all on function public.rfe_members_api(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.rfe_members_api(uuid,text,jsonb) to service_role;