-- No real accounts or member records; verify role boundaries, repeated transfers and history.
begin;
insert into public.rfe_accounts(user_id,roles,first_name,last_name,username) values
 ('00000000-0000-4000-8000-000000000006',array['aktiv'],'Synthetic','Transfer','synthetic.transfer'),
 ('00000000-0000-4000-8000-000000000007',array['aktiv','vorstand'],'Synthetic','Protected','synthetic.protected');
insert into public.rfe_member_profiles(user_id,phone,email,birth_date,address,joined_date) values
 ('00000000-0000-4000-8000-000000000006','012345','synthetic@example.invalid','1980-01-01','Teststr. 1','2000-01-01');
set local role service_role;
do $$
declare board uuid:='00000000-0000-4000-8000-000000000001'; ordinary uuid:='00000000-0000-4000-8000-000000000003';
 aid uuid:='00000000-0000-4000-8000-000000000006'; protected uuid:='00000000-0000-4000-8000-000000000007';
 mid uuid; mnum bigint; resp jsonb; opts jsonb; t date:=(now() at time zone 'Europe/Berlin')::date; yr int:=extract(year from t);
begin
 if public.rfe_passive_transfer_api(ordinary,'toPassiveCandidates','{}')->>'status' is distinct from '403' then raise exception 'Ordinary account can see transfer candidates';end if;
 if public.rfe_passive_transfer_api(board,'toPassive',jsonb_build_object('account_id',protected,'confirmed',true))->>'status' is distinct from '403' then raise exception 'Privileged account not protected';end if;
 resp:=public.rfe_passive_transfer_api(board,'toPassivePreview',jsonb_build_object('account_id',aid));
 if resp->>'address' is distinct from 'Teststr. 1' then raise exception 'Wrong profile: %',resp;end if;
 opts:=jsonb_build_object('account_id',aid,'confirmed',true,'address','Teststr. 1','postal_code','01234','city','Testort');
 resp:=public.rfe_passive_transfer_api(board,'toPassive',opts);
 if resp->>'ok' is distinct from 'true' then raise exception 'Transfer failed %',resp;end if;
 mid:=(resp->>'id')::uuid;
 select member_number into mnum from public.rfe_passive_members where id=mid;
 if not exists(select 1 from public.rfe_accounts where user_id=aid and not active) then raise exception 'Portal not deactivated';end if;
 if not exists(select 1 from public.rfe_passive_members where id=mid and joined_date='2000-01-01' and passive_start_date=t and postal_code='01234') then raise exception 'Stammdaten not transferred';end if;
 if public.rfe_passive_year_possible(mid,yr-1) then raise exception 'Active time counted as passive';end if;
 begin
  update public.rfe_accounts set active=true where user_id=aid;
  raise exception 'Direct account reactivation bypass';
 exception when check_violation then null;end;
 resp:=public.rfe_passive_write_api(board,'savePayment',jsonb_build_object('member_id',mid,'year',yr,'amount_cents',2500));
 if resp->>'ok' is distinct from 'true' then raise exception 'Payment failed %',resp;end if;
 resp:=public.rfe_passive_transfer_api(board,'toActiveCandidates',jsonb_build_object('member_id',mid));
 if jsonb_array_length(resp->'accounts')<>1 then raise exception 'Linked account not listed %',resp;end if;
 resp:=public.rfe_passive_transfer_api(board,'toActive',jsonb_build_object('member_id',mid,'account_id',aid,'confirmed',true));
 if resp->>'ok' is distinct from 'true' then raise exception 'Reverse transfer failed %',resp;end if;
 if not exists(select 1 from public.rfe_accounts where user_id=aid and active and must_change_password) then raise exception 'Account not reactivated';end if;
 if not exists(select 1 from public.rfe_passive_periods where member_id=mid and closed and end_reason='aktiv' and end_year=yr) then raise exception 'Passive phase not closed';end if;
 resp:=public.rfe_passive_transfer_api(board,'toPassive',opts);
 if resp->>'id' is distinct from mid::text or not exists(select 1 from public.rfe_passive_members where id=mid and member_number=mnum and membership_status='passiv') then raise exception 'Membership duplicated or lost %',resp;end if;
 if (select count(*) from public.rfe_passive_periods where member_id=mid)<>2 or (select count(*) from public.rfe_passive_periods where member_id=mid and not closed)<>1 then raise exception 'Incorrect period history';end if;
 if (select count(*) from public.rfe_passive_dues where member_id=mid and year=yr)<>1 or not exists(select 1 from public.rfe_passive_payments where member_id=mid and contribution_cents=2500) then raise exception 'Prior payment not retained';end if;
 if public.rfe_passive_write_api(board,'saveMember',jsonb_build_object('id',mid,'first_name','Synthetic','last_name','Transfer','membership_status','aktiv'))->>'status' is distinct from '409' then raise exception 'Direct status bypass';end if;
end $$;
reset role;
rollback;
