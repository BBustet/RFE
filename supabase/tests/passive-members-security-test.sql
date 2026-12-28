-- Real PostgreSQL roles, synthetic data and transactional assertions.
begin;
set local role service_role;
do $$
declare board uuid:='00000000-0000-4000-8000-000000000001'; ordinary uuid:='00000000-0000-4000-8000-000000000003';
 mid uuid; other uuid; pid1 uuid; pid2 uuid; resp jsonb; yr int:=extract(year from (now() at time zone 'Europe/Berlin'))::int; rowdata jsonb;
begin
 if public.rfe_passive_documents_api(ordinary,'list','{}')->>'status' is distinct from '403'
 or public.rfe_passive_import_row(ordinary,'{}')->>'status' is distinct from '403'
 or public.rfe_passive_transfer_api(ordinary,'toPassiveCandidates','{}')->>'status' is distinct from '403' then
 raise exception 'Restricted RPC accepted an ordinary actor';end if;
 mid:=(public.rfe_passive_write_api(board,'saveMember','{"first_name":"Synthetic","last_name":"Multiple payments"}')->>'id')::uuid;
 other:=(public.rfe_passive_write_api(board,'saveMember','{"first_name":"Synthetic","last_name":"Other"}')->>'id')::uuid;
 pid1:=(public.rfe_passive_write_api(board,'savePayment',jsonb_build_object('member_id',mid,'year',yr,'amount_cents',1000))->>'id')::uuid;
 pid2:=(public.rfe_passive_write_api(board,'savePayment',jsonb_build_object('member_id',mid,'year',yr,'amount_cents',2000))->>'id')::uuid;
 if not exists(select 1 from public.rfe_passive_payments where id=pid2 and contribution_cents=1500 and donation_cents=500) then raise exception 'Multi-payment split incorrect';end if;
 resp:=public.rfe_passive_write_api(board,'saveDue',jsonb_build_object('member_id',mid,'year',yr,'due_cents',2000));
 if resp->>'status' is distinct from '400' then raise exception 'Due reduced below existing bookings';end if;
 resp:=public.rfe_passive_write_api(board,'savePayment',jsonb_build_object('member_id',other,'year',yr,'id',pid1,'amount_cents',1000));
 if resp->>'status' is distinct from '404' then raise exception 'Cross-member payment correction';end if;
 resp:=public.rfe_passive_write_api(board,'voidPayment',jsonb_build_object('member_id',mid,'year',yr,'id',pid1));
 if resp->>'ok' is distinct from 'true' then raise exception 'Void failed';end if;
 select value into rowdata from jsonb_array_elements(public.rfe_passive_api(board,'list','{}')->'dues') where value->>'member_id'=mid::text and (value->>'year')::int=yr;
 if rowdata->>'status' is distinct from 'offen' or (rowdata->>'paid_cents')::int<>1500 or (rowdata->>'donation_cents')::int<>500 then
 raise exception 'Separate donation or payment data lost';end if;
 if exists(select 1 from public.rfe_passive_dues where member_id=mid and year=yr-1) then raise exception 'Missing prior year falsely populated';end if;
 if public.rfe_passive_write_api(board,'saveDue',jsonb_build_object('member_id',mid,'year',yr+1,'due_cents',2500))->>'status' is distinct from '400' then raise exception 'Future due allowed';end if;
end $$;
reset role;
do $$
declare role_name text; t text; p regprocedure;
begin
 foreach role_name in array array['anon','authenticated'] loop
  for t in select tablename from pg_tables where schemaname='public' and tablename like 'rfe_passive_%' loop
   if has_table_privilege(role_name,'public.'||t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then raise exception 'Direct table privilege on %',t;end if;
  end loop;
  for p in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname like 'rfe_passive_%' loop
   if has_function_privilege(role_name,p,'EXECUTE') then raise exception 'Direct RPC privilege on %',p;end if;
  end loop;
 end loop;
end $$;
rollback;
