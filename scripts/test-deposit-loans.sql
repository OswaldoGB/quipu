begin;
do $$ declare u uuid; h uuid; a uuid; p uuid; q uuid; cap uuid; x uuid; y uuid; parts jsonb; cat uuid; tx uuid; item uuid;
begin
 select pr.id,pr.household_id,ac.id,lp.id,other.id,ca.id into strict u,h,a,p,q,cat from public.profiles pr
 join public.accounts ac on ac.household_id=pr.household_id and not ac.is_archived and ac.type<>'credit_card'
 join public.loan_people lp on lp.household_id=pr.household_id
 join public.loan_people other on other.household_id=pr.household_id and other.id<>lp.id
 join public.categories ca on ca.household_id=pr.household_id and ca.type='expense' and not ca.is_archived
 where pr.role='admin' limit 1;
 perform set_config('request.jwt.claim.sub',u::text,true);
 insert into public.bank_captures(owner_id,household_id,source,bank,kind,merchant,cents,occurred,clock,fingerprint)
 values(u,h,'sms','BAC','incoming','QA deposit',2832,current_date,'12:10:18',gen_random_uuid()::text) returning id into cap;
 set local role authenticated;
 x:=public.loan_create_for_person(p,'lent',10,current_date,null,'First',a,true);
 select id into strict tx from public.create_purchase_as_loan(jsonb_build_object('account_id',a,'category_id',cat,'date',current_date,'amount',30,'description','Second','purchase_items',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'name','QA','quantity',1,'unitCents',3000))),q,null);
 select loan_id,id into strict y,item from public.loan_purchase_items where purchase_id=tx;
 if (select count(*) from public.deposit_loans(cap) where id in(x,y))<>2 then raise exception 'lookup';end if;
 parts:=jsonb_build_array(jsonb_build_object('loan_id',x,'cents',1000));
 begin
 perform public.apply_deposit(cap,a,parts);
 raise exception 'incomplete accepted';
 exception when others then if sqlerrm not like 'El reparto%' then raise;end if;end;
 if exists(select from public.transactions where loan_id=x and type='loan_repayment') then raise exception 'partial commit';end if;
 parts:=parts||jsonb_build_array(jsonb_build_object('loan_id',y,'cents',1832,'items',jsonb_build_array(jsonb_build_object('loan_item_id',item,'amount_cents',1832))));
 if public.apply_deposit(cap,a,parts)<>2 then raise exception 'count';end if;
 if (select sum(amount) from public.transactions where loan_id in(x,y) and type='loan_repayment' and account_id=a) is distinct from 28.32
 or (select recovered_amount from public.loans where id=y) is distinct from 18.32
 or (select recovered_amount from public.loans where id=x) is distinct from 10
 then raise exception 'balances';end if;
 begin
 perform public.apply_deposit(cap,a,parts);
 raise exception 'duplicate';
 exception when others then if sqlerrm not like 'Captura no disponible%' then raise;end if;end;
 reset role;
 if (select count(*) from public.capture_repayments where capture_id=cap)<>2 then raise exception 'links';end if;
end $$;
rollback;
