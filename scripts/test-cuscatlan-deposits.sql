begin;
do $$
declare u uuid; h uuid; cap uuid;
begin
select id, household_id into strict u,h from public.profiles where role='admin' limit 1;
set local role service_role;
insert into public.bank_captures(owner_id,household_id,source,bank,kind,merchant,cents,occurred,clock,fingerprint)
values(u,h,'sms','Cuscatlán','incoming','Transfer365 recibida',2832,'2099-12-26','13:09:00','qa-cus-sms') returning id into cap;
insert into public.bank_captures(owner_id,household_id,source,bank,peer_bank,kind,merchant,cents,occurred,clock,fingerprint)
values(u,h,'gmail','Cuscatlán','Banco Agrícola','incoming','Transfer365 recibida',2832,'2099-12-26','13:09:03','qa-cus-gmail'),
(u,h,'gmail','Cuscatlán','Banco Agrícola','incoming','Transfer365 recibida',2832,'2099-12-26','13:09:19','qa-cus-other');
if not exists(select from public.bank_captures where id=cap and evidence ?& array['sms','gmail'] and peer_bank='Banco Agrícola' and shared_card is null) then raise exception 'missed duplicate'; end if;
if (select count(*) from public.bank_captures where fingerprint like 'qa-cus-%')<>2 then raise exception 'merged distinct'; end if;
end $$;
rollback;
