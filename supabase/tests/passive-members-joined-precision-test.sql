-- Synthetic data only, transaction rolled back.
begin;
set local role service_role;
do $$
declare board uuid:='00000000-0000-4000-8000-000000000001'; result jsonb; mid uuid; yr int:=extract(year from (now() at time zone 'Europe/Berlin'))::int; payload jsonb;
begin
 payload:=jsonb_build_object('mode','new','member',jsonb_build_object('first_name','Precision','last_name','Synthetic','joined_year',yr-1,'joined_month',7),'periods','[]'::jsonb);
 result:=public.rfe_passive_import_row(board,payload);
 if result->>'ok' is distinct from 'true' then raise exception 'Partial date import failed: %',result;end if;
 mid:=(result->>'id')::uuid;
 if not exists(select 1 from public.rfe_passive_members where id=mid and joined_date is null and joined_year=yr-1 and joined_month=7) then raise exception 'Month precision lost';end if;
 if not exists(select 1 from public.rfe_passive_periods where member_id=mid and started_on is null and start_year=yr-1 and start_month=7) then raise exception 'Initial period lost precision';end if;
 if public.rfe_passive_year_possible(mid,yr-2) or not public.rfe_passive_year_possible(mid,yr-1) then raise exception 'Contribution year bounds incorrect';end if;
 payload:=payload||jsonb_build_object('mode','update','existing_id',mid,'member',jsonb_build_object('joined_date',make_date(yr-1,7,15),'joined_year',null,'joined_month',null));
 result:=public.rfe_passive_import_row(board,payload);
 if result->>'ok' is distinct from 'true' then raise exception 'Exact date correction failed: %',result;end if;
 if not exists(select 1 from public.rfe_passive_periods where member_id=mid and started_on=make_date(yr-1,7,15) and start_year is null and start_month is null) then raise exception 'Exact correction not propagated';end if;
 payload:=payload||jsonb_build_object('member',jsonb_build_object('joined_date',null,'joined_year',yr-2,'joined_month',null));
 result:=public.rfe_passive_import_row(board,payload);
 if result->>'ok' is distinct from 'true' then raise exception 'Year-only correction failed: %',result;end if;
 if not public.rfe_passive_year_possible(mid,yr-2) or public.rfe_passive_year_possible(mid,yr-3) then raise exception 'Year-only contribution bounds incorrect';end if;
 payload:=payload||jsonb_build_object('member',jsonb_build_object('joined_year',yr+1));
 result:=public.rfe_passive_import_row(board,payload);
 if result->>'ok'='true' then raise exception 'Future year accepted';end if;
end $$;
rollback;
