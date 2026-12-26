-- Run against a seeded test database with an admin, credit card and expense category.
begin;

do $$ declare u uuid;h uuid; a uuid; cat uuid; cap uuid; tx uuid; n int; begin
select pr.id,pr.household_id,ac.id,ca.id into strict u,h,a,cat from public.profiles pr join public.accounts ac on ac.household_id=pr.household_id and not ac.is_archived and ac.type='credit_card' join public.categories ca on ca.household_id=pr.household_id and not ca.is_archived and ca.type='expense' where pr.role='admin' limit 1;
update public.accounts set extension_last_four='0199' where id=a;
set local role service_role;
insert into public.bank_captures(owner_id,household_id,source,bank,kind,merchant,cents,last4,occurred,clock,fingerprint)
values(u,h,'wallet','Google Wallet','purchase','PRONTO SAN MARCOS',570,'0199',current_date,'10:10:18','w') returning id into cap;
insert into public.bank_captures(owner_id,household_id,source,bank,kind,merchant,cents,last4,occurred,clock,fingerprint)
values(u,h,'gmail','Banco Agrícola','purchase','PRONTO SAN MARCOS SAN SALVADOR SV.',570,'0199',current_date,'04:10:01','m');
if not exists(select from public.bank_captures where id=cap and evidence ? 'gmail') then raise exception 'missing gmail'; end if;
reset role;
perform set_config('request.jwt.claim.sub',u::text,true); set local role authenticated;
tx:=public.resolve_capture(cap,jsonb_build_object('type','expense','amount',5.7,'date',current_date,'account_id',a,'category_id',cat,'description','QA rollback'));
reset role;
insert into public.bank_captures(owner_id,household_id,source,bank,kind,merchant,cents,last4,occurred,clock,fingerprint)
values(u,h,'sms','Banco Agrícola','purchase','PRONTO SAN MARCOS',570,'0199',current_date,'04:10:01','s'),
(u,h,'sms','Banco Agrícola','purchase','PRONTO SAN MARCOS',570,'0199',current_date,'04:10:01','s'),
(u,h,'sms','Banco Agrícola','purchase','PRONTO SAN MARCOS',570,'0199',current_date,'04:11:05','s2');
if not exists(select from public.bank_captures where id=cap and transaction_id=tx and evidence ?& array['gmail','sms','wallet']) or (select count(*) from public.bank_captures where owner_id=u and fingerprint in('w','m','s','s2'))<>2 then raise exception 'repeat error';end if;
insert into public.transactions(type,status,household_id,created_by,date,amount,account_id,category_id,description) values ('expense','posted',h,u,current_date,5.7,a,cat,'QA manual') returning id into tx;
select id into cap from public.bank_captures where owner_id=u and fingerprint='s2';
set local role authenticated;
perform public.link_capture(cap,tx);
if not exists(select from public.bank_captures where transaction_id=tx and state='confirmed') then raise exception 'manual';end if;
reset role;
insert into public.bank_captures(owner_id,household_id,source,bank,kind,merchant,cents,last4,occurred,clock,fingerprint)
values(u,h,'gmail','BAC','purchase','TEST SHOP',901,'0199',current_date,'14:10:01','same'),
(u,h,'sms','BAC','purchase','TEST SHOP',901,'0199',current_date,'14:10:01','same');
select id into strict cap from public.bank_captures where owner_id=u and fingerprint='same';
set local role authenticated;
perform public.separate_capture(cap);
if (select count(*) from public.bank_captures where owner_id=u and fingerprint='same' and standalone)<>2 then raise exception 'split';end if;
reset role;
insert into public.bank_captures(owner_id,household_id,source,bank,kind,merchant,cents,last4,occurred,clock,fingerprint)
values(u,h,'gmail','BAC','purchase','TEST SHOP',803,'0199',current_date,'15:10:01','amb1'),
(u,h,'gmail','BAC','purchase','TEST SHOP',803,'0199',current_date,'15:11:01','amb2'),
(u,h,'wallet','Google Wallet','purchase','TEST SHOP',803,'0199',current_date,'15:10:55','amb3'),
(u,h,'sms','BAC','purchase','TEST SHOP',803,'0299',current_date,'15:10:01','amb4');
if (select count(*) from public.bank_captures where owner_id=u and fingerprint like 'amb%')<>4 then raise exception 'ambiguous';end if;
end $$;
rollback;
