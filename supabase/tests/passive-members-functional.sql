-- Synthetic accounts and members only; rollback after assertions.
begin;
set local role service_role;
do $$
declare board uuid:='00000000-0000-4000-8000-000000000001'; admin uuid:='00000000-0000-4000-8000-000000000002';
 normal uuid:='00000000-0000-4000-8000-000000000003'; blocked uuid:='00000000-0000-4000-8000-000000000004';
 temporary uuid:='00000000-0000-4000-8000-000000000005'; response jsonb;
 mid uuid; pid uuid; yr int:=extract(year from (now() at time zone 'Europe/Berlin'))::int; base jsonb;
begin
 if not public.rfe_passive_can_manage(board) or not public.rfe_passive_can_manage(admin) or public.rfe_passive_can_manage(normal) or public.rfe_passive_can_manage(blocked) or public.rfe_passive_can_manage(temporary) then
  raise exception 'Portal role boundary failed'; end if;
 if public.rfe_passive_api(normal,'list','{}')->>'status' is distinct from '403' then raise exception 'Ordinary account can read private data'; end if;
 if public.rfe_passive_write_api(normal,'saveMember','{}')->>'status' is distinct from '403' then raise exception 'Ordinary account can write'; end if;
 base:=jsonb_build_object('first_name','Synthetic','last_name','Member','joined_date',make_date(yr,1,1),'annual_fee_cents',2500);
 response:=public.rfe_passive_write_api(board,'saveMember',base);
 if response->>'ok' is distinct from 'true' then raise exception 'Member creation failed: %',response; end if;
 mid:=(response->>'id')::uuid;
 if not exists(select 1 from public.rfe_passive_dues where member_id=mid and year=yr and due_cents=2500) then raise exception 'Missing annual contribution'; end if;
 response:=public.rfe_passive_write_api(board,'savePayment',jsonb_build_object('member_id',mid,'year',yr,'amount_cents',5000,'method','Bar'));
 if response->>'ok' is distinct from 'true' then raise exception 'Payment failed: %',response; end if;
 pid:=(response->>'id')::uuid;
 if not exists(select 1 from public.rfe_passive_payments where id=pid and contribution_cents=2500 and donation_cents=2500 and not voided) then raise exception 'Contribution and donation were not separated correctly'; end if;
 if not exists(select 1 from jsonb_array_elements(public.rfe_passive_api(admin,'list','{}')->'dues') d where d->>'member_id'=mid::text and d->>'status'='bezahlt') then raise exception 'Paid status was not returned'; end if;
 response:=public.rfe_passive_write_api(admin,'savePayment',jsonb_build_object('id',pid,'member_id',mid,'year',yr,'amount_cents',1000,'method','Bar'));
 if response->>'ok' is distinct from 'true' then raise exception 'Payment correction failed: %',response; end if;
 if not exists(select 1 from jsonb_array_elements(public.rfe_passive_api(board,'list','{}')->'dues') d where d->>'member_id'=mid::text and d->>'status'='offen') then raise exception 'Partial payment must remain open'; end if;
 response:=public.rfe_passive_write_api(board,'voidPayment',jsonb_build_object('id',pid,'member_id',mid,'year',yr));
 if response->>'ok' is distinct from 'true' or not exists(select 1 from public.rfe_passive_payments where id=pid and voided) then raise exception 'Payment cancellation failed'; end if;
 if (select count(*) from public.rfe_passive_history where entity='payment' and entity_id=pid::text)<>3 then raise exception 'Payment audit missing'; end if;
 response:=public.rfe_passive_write_api(board,'saveMember',base||jsonb_build_object('id',mid,'membership_status','ausgetreten','end_year',yr,'end_month',1));
 if response->>'ok' is distinct from 'true' or not exists(select 1 from public.rfe_passive_members where id=mid and end_year=yr and end_month=1 and end_day is null) then raise exception 'Partial archival date failed'; end if;
 response:=public.rfe_passive_write_api(admin,'saveMember',base||jsonb_build_object('id',mid,'membership_status','passiv'));
 if response->>'ok' is distinct from 'true' or not exists(select 1 from public.rfe_passive_members where id=mid and membership_status='passiv' and end_year is null) then raise exception 'Reactivation failed'; end if;
 if not exists(select 1 from public.rfe_passive_payments where id=pid and voided) then raise exception 'Historical records lost'; end if;
end $$;
reset role;
rollback;
