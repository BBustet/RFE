-- All data is synthetic; rollback at end.
begin;
set local role service_role;
do $$
declare admin uuid:='00000000-0000-4000-8000-000000000002'; board uuid:='00000000-0000-4000-8000-000000000001'; ordinary uuid:='00000000-0000-4000-8000-000000000003'; mid uuid; protected_member uuid; documented uuid; period uuid; pid uuid; fid uuid; num bigint; yr int:=extract(year from (now() at time zone 'Europe/Berlin'))::int;
begin
 mid:=(public.rfe_passive_write_api(board,'saveMember','{"first_name":"Synthetic","last_name":"Mistake"}')->>'id')::uuid;
 select member_number into num from public.rfe_passive_members where id=mid;
 select id into period from public.rfe_passive_periods where member_id=mid;
 if public.rfe_passive_delete_mistake(board,mid,true)->>'status' is distinct from '403' or public.rfe_passive_delete_mistake(ordinary,mid,true)->>'status' is distinct from '403' then raise exception 'Non-admin delete allowed';end if;
 if public.rfe_passive_delete_mistake(admin,mid,false)->>'eligible' is distinct from 'true' or not exists(select 1 from public.rfe_passive_members where id=mid) then raise exception 'Preview altered member';end if;
 if public.rfe_passive_delete_mistake(admin,mid,true)->>'deleted' is distinct from 'true' then raise exception 'Mistake deletion failed';end if;
 if exists(select 1 from public.rfe_passive_members where id=mid)
 or exists(select 1 from public.rfe_passive_dues where member_id=mid)
 or exists(select 1 from public.rfe_passive_periods where member_id=mid)
 or exists(select 1 from public.rfe_passive_period_societies where period_id=period)
 or exists(select 1 from public.rfe_passive_history where entity_id=mid::text or split_part(entity_id,':',1)=mid::text) then raise exception 'Mistaken data retained';end if;
 protected_member:=(public.rfe_passive_write_api(board,'saveMember','{"first_name":"Synthetic","last_name":"Paid"}')->>'id')::uuid;
 if not exists(select 1 from public.rfe_passive_members where id=protected_member and member_number>num) then raise exception 'Member number reused';end if;
 pid:=(public.rfe_passive_write_api(board,'savePayment',jsonb_build_object('member_id',protected_member,'year',yr,'amount_cents',2500))->>'id')::uuid;
 if public.rfe_passive_delete_mistake(admin,protected_member,true)->>'status' is distinct from '409' then raise exception 'Paid member deleted';end if;
 perform public.rfe_passive_write_api(board,'voidPayment',jsonb_build_object('member_id',protected_member,'year',yr,'id',pid));
 if public.rfe_passive_delete_mistake(admin,protected_member,true)->>'status' is distinct from '409' then raise exception 'Voided payment ignored';end if;
 documented:=(public.rfe_passive_write_api(board,'saveMember','{"first_name":"Synthetic","last_name":"Documented"}')->>'id')::uuid;
 fid:=(public.rfe_passive_documents_api(board,'reserve',jsonb_build_object('member_id',documented,'name','test.pdf','mime','application/pdf','size_bytes',20))->>'id')::uuid;
 if fid is null or public.rfe_passive_delete_mistake(admin,documented,true)->>'status' is distinct from '409' then raise exception 'Pending document ignored';end if;
 perform public.rfe_passive_documents_api(board,'ready',jsonb_build_object('file_id',fid));
 if public.rfe_passive_delete_mistake(admin,documented,true)->>'status' is distinct from '409' then raise exception 'Ready document ignored';end if;
 perform public.rfe_passive_documents_api(board,'deletePrepare',jsonb_build_object('file_id',fid,'confirmed',true));
 perform public.rfe_passive_documents_api(board,'deleteFinish',jsonb_build_object('file_id',fid));
 if public.rfe_passive_delete_mistake(admin,documented,true)->>'status' is distinct from '409' then raise exception 'Removed document history ignored';end if;
 if not exists(select 1 from public.rfe_passive_members where id=protected_member) or not exists(select 1 from public.rfe_passive_members where id=documented) then raise exception 'Protected entries lost';end if;
end $$;
reset role;
do $$ begin
 if has_function_privilege('authenticated','public.rfe_passive_delete_mistake(uuid,uuid,boolean)','EXECUTE') or has_function_privilege('anon','public.rfe_passive_delete_mistake(uuid,uuid,boolean)','EXECUTE') then raise exception 'Public delete RPC grant';end if;
end $$;
rollback;
