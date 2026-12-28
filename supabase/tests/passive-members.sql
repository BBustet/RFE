-- Run AFTER passive-members.sql and passive-members-write.sql in a disposable database.
-- Synthetic records only; all test changes are rolled back.
begin;
do $$
declare t text; a text; mid uuid; s uuid; yr integer:=extract(year from (now() at time zone 'Europe/Berlin'))::int;
begin
 foreach t in array array['rfe_passive_societies','rfe_passive_members','rfe_passive_periods','rfe_passive_period_societies','rfe_passive_dues','rfe_passive_payments','rfe_passive_history','rfe_passive_preferences'] loop
  foreach a in array array['anon','authenticated'] loop
   if has_table_privilege(a,'public.'||t,'SELECT,INSERT,UPDATE,DELETE') then
    raise exception 'Unexpected client grant on % for %',t,a;
   end if;
  end loop;
  if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname=t and c.relrowsecurity) then
   raise exception 'RLS missing for %',t;
  end if;
 end loop;
 foreach a in array array['anon','authenticated'] loop
  if has_function_privilege(a,'public.rfe_passive_api(uuid,text,jsonb)','EXECUTE') or has_function_privilege(a,'public.rfe_passive_write_api(uuid,text,jsonb)','EXECUTE') or has_function_privilege(a,'public.rfe_passive_transfer_api(uuid,text,jsonb)','EXECUTE') or has_function_privilege(a,'public.rfe_passive_ensure_current_dues()','EXECUTE') then
   raise exception 'Unexpected RPC grant for %',a;
  end if;
 end loop;
 if public.rfe_passive_api(null,'list','{}')->>'status' is distinct from '403' then raise exception 'List accepted unknown actor'; end if;
 if public.rfe_passive_write_api(null,'saveMember','{}')->>'status' is distinct from '403' then raise exception 'Write accepted unknown actor'; end if;
 insert into public.rfe_passive_societies(name) values('Synthetic test society '||gen_random_uuid()) returning id into s;
 insert into public.rfe_passive_members(first_name,last_name,joined_date,society_id) values('Synthetic','Test',make_date(yr,1,1),s) returning id into mid;
 perform public.rfe_passive_ensure_current_dues();
 perform public.rfe_passive_ensure_current_dues();
 if (select count(*) from public.rfe_passive_dues where member_id=mid and year=yr and due_cents=2500)<>1 then raise exception 'Annual contribution must be idempotent and default to 25 EUR'; end if;
 update public.rfe_passive_members set membership_status='ausgetreten',end_year=yr where id=mid;
 if not exists(select 1 from public.rfe_passive_members where id=mid and end_year=yr and end_month is null and end_day is null) then raise exception 'Year-only end date lost'; end if;
 update public.rfe_passive_members set membership_status='verstorben',end_year=yr,end_month=1 where id=mid;
 if not exists(select 1 from public.rfe_passive_members where id=mid and end_month=1 and end_day is null) then raise exception 'Month-only end date lost'; end if;
end $$;
rollback;

