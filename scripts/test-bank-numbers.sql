-- Test in a disposable transaction with an admin account.
begin;
do $$
declare
  u uuid; a uuid;
  payload jsonb:='{"name":"QA bank rollback","type":"checking","opening_balance":1,"color":"#FFFFFF","icon":"landmark","institution":"other"}';
begin
  select id into strict u from public.profiles where role='admin' limit 1;
  perform set_config('request.jwt.claim.sub',u::text,true);
  set local role authenticated;
  begin
    perform public.save_bank_account(payload || '{"account_number":"bad"}'::jsonb);
    raise exception 'invalid accepted';
  exception when check_violation then null;
  end;
  if exists(select from public.accounts where name='QA bank rollback') then raise exception 'partial save';end if;
  a:=public.save_bank_account(payload || '{"account_number":"00123456"}'::jsonb);
  perform public.save_bank_account(payload || '{"name":"QA bank renamed"}'::jsonb,a);
  if not exists(select from public.bank_account_numbers where account_id=a and account_number='00123456') then raise exception 'number lost';end if;
  perform public.save_bank_account(payload || '{"account_number":"00987654"}'::jsonb,a);
  if not exists(select from public.bank_account_numbers where account_id=a and account_number='00987654') then raise exception 'change failed';end if;
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  if exists(select from public.bank_account_numbers where account_id=a) then raise exception 'number exposed';end if;
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.save_bank_account(payload || '{"account_number":""}'::jsonb,a);
  if exists(select from public.bank_account_numbers where account_id=a) then raise exception 'clear failed';end if;
end $$;
rollback;
