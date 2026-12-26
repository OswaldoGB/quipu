-- Seeded test household with two editors, credit card and expense category. Rolls back.
begin;

do $$ declare u uuid; v uuid; h uuid; a uuid; cat uuid; cap uuid; tx uuid; private_id uuid; begin
select pr.id,other.id,pr.household_id,ac.id,ca.id into strict u,v,h,a,cat from public.profiles pr join public.profiles other on pr.household_id=other.household_id and other.id<>pr.id
join public.accounts ac on ac.household_id=pr.household_id and not ac.is_archived and ac.type='credit_card' join public.categories ca on ca.household_id=pr.household_id and not ca.is_archived and ca.type='expense' where pr.role='admin' limit 1;
update public.accounts set institution='banco_agricola',extension_last_four='0199' where id=a;
delete from public.capture_sharing where account_id=a;
perform set_config('request.jwt.claim.sub',u::text,true); set local role authenticated;
insert into public.capture_sharing values(u,h,a);
reset role;
perform set_config('request.jwt.claim.sub',v::text,true); set local role authenticated;
if exists(select from public.capture_sharing where owner_id=u) then raise exception 'private settings';end if;
insert into public.capture_sharing values(v,h,a);
reset role;set local role service_role;
insert into public.bank_captures(owner_id,household_id,source,bank,kind,merchant,cents,last4,occurred,clock,fingerprint)
values(v,h,'wallet','Google Wallet','purchase','PRONTO SAN MARCOS',570,'0199',current_date,'10:10:18','hhw') returning id into cap;
insert into public.bank_captures(owner_id,household_id,source,bank,kind,merchant,cents,last4,occurred,clock,fingerprint)
values(u,h,'gmail','Banco Agrícola','purchase','PRONTO SAN MARCOS SAN SALVADOR SV.',570,'0199',current_date,'04:10:01','hhm');
insert into public.bank_captures(owner_id,household_id,source,bank,kind,merchant,cents,occurred,clock,fingerprint)
values(v,h,'sms','BAC','incoming','Transfer365',870,current_date,'11:00','hhp') returning id into private_id;
reset role;perform set_config('request.jwt.claim.sub',u::text,true); set local role authenticated;
if not exists(select from public.bank_captures where id=cap and shared_card=a and evidence->'gmail'->>'sender'=u::text and evidence->'wallet'->>'sender'=v::text) then raise exception 'missing grouped'; end if;
if exists(select from public.bank_captures where id=private_id) then raise exception 'private leaked';end if;
begin perform public.resolve_capture(private_id);raise exception 'unexpected private'; exception when others then if sqlerrm not like 'Esta captura%' then raise;end if;end;
tx:=public.resolve_capture(cap,jsonb_build_object('type','expense','amount',5.7,'date',current_date,'account_id',a,'category_id',cat,'description','QA rollback'));
reset role;perform set_config('request.jwt.claim.sub',v::text,true); set local role authenticated;
if not exists(select from public.bank_captures where id=cap and transaction_id=tx and reviewed_by=u and state='confirmed') then raise exception 'wrong reviewer';end if;
begin perform public.resolve_capture(cap);raise exception 'double'; exception when others then if sqlerrm not like 'Esta captura%' then raise;end if;end;
reset role;set local role service_role;
insert into public.bank_captures(owner_id,household_id,source,bank,kind,merchant,cents,last4,occurred,clock,fingerprint)
values(u,h,'sms','Banco Agrícola','purchase','PRONTO SAN MARCOS',570,'0199',current_date,'04:10:01','hhs');
if not exists(select from public.bank_captures where id=cap and evidence ? 'sms') then raise exception 'late';end if;
insert into public.bank_captures(owner_id,household_id,source,bank,kind,merchant,cents,last4,occurred,clock,fingerprint)
values(u,h,'gmail','Banco Agrícola','purchase','TEST SUPERMERCADO',1240,'0199',current_date,'13:00:01','hhm2') returning id into cap;
insert into public.bank_captures(owner_id,household_id,source,bank,kind,merchant,cents,last4,occurred,clock,fingerprint)
values(v,h,'wallet','Google Wallet','purchase','TEST SUPERMERCADO',1240,'0199',current_date,'13:00:24','hhw2');
reset role;set local role authenticated;
perform public.separate_capture(cap);
if not exists(select from public.bank_captures where fingerprint='hhw2' and owner_id=v and shared_card=a) then raise exception 'split provenance';end if;
delete from public.capture_sharing where owner_id=v and account_id=a;
reset role;set local role service_role;
insert into public.bank_captures(owner_id,household_id,source,bank,kind,merchant,cents,last4,occurred,clock,fingerprint)
values(v,h,'wallet','Google Wallet','purchase','TEST SHOP',500,'0199',current_date,'14:00:24','hhw3') returning id into cap;
if not exists(select from public.bank_captures where id=cap and shared_card is null) then raise exception 'opt out'; end if;
reset role;perform set_config('request.jwt.claim.sub',u::text,true);set local role authenticated;
if exists(select from public.bank_captures where id=cap) then raise exception 'private card';end if;
end $$;
rollback;
