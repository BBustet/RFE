begin;
set local role service_role;
do $$
declare board uuid:='00000000-0000-4000-8000-000000000001'; normal uuid:='00000000-0000-4000-8000-000000000003';
 result jsonb; mid uuid; yr int:=extract(year from (now() at time zone 'Europe/Berlin'))::int; rowdata jsonb;
begin
 rowdata:=jsonb_build_object('mode','new','member',jsonb_build_object('first_name','Import','last_name','Test','joined_date',make_date(yr-2,1,1),'annual_fee_cents',2500),'periods',jsonb_build_array(jsonb_build_object('year',yr-1,'due_cents',2500,'paid_cents',1000,'donation_cents',500)));
 if (public.rfe_passive_import_row(normal,rowdata)->>'status')::int<>403 then raise exception 'Ordinary account can import';end if;
 result:=public.rfe_passive_import_row(board,rowdata);
 if result->>'ok' is distinct from 'true' then raise exception 'Import failed: %',result;end if;
 mid:=(result->>'id')::uuid;
 if not exists(select 1 from public.rfe_passive_payments where member_id=mid and contribution_cents=1000 and donation_cents=500 and paid_on is null) then raise exception 'Imported donation/partial payment incorrect';end if;
 if public.rfe_passive_import_row(board,rowdata)->>'status' is distinct from '409' then raise exception 'Duplicate detection failed';end if;
 rowdata:=rowdata||jsonb_build_object('mode','update','existing_id',mid,'member',jsonb_build_object('address','Synthetic address'));
 result:=public.rfe_passive_import_row(board,rowdata);
 if result->>'periods_unchanged' is distinct from '1' then raise exception 'Repeated import not idempotent: %',result;end if;
 rowdata:=rowdata||jsonb_build_object('member',jsonb_build_object('address','Should not persist'),'periods',jsonb_build_array(jsonb_build_object('year',yr-1,'due_cents',2500,'paid_cents',2500)));
 if public.rfe_passive_import_row(board,rowdata)->>'status' is distinct from '409' then raise exception 'Payment overwrite not refused';end if;
 if not exists(select 1 from public.rfe_passive_members where id=mid and address='Synthetic address') then raise exception 'Failed row was partially saved';end if;
end $$;
reset role;
rollback;
