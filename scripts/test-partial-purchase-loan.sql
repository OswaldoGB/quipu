begin;
do $$ declare second_person uuid; parts jsonb; u uuid; person uuid; a uuid; cat uuid; purchase jsonb; tx uuid; item uuid:=gen_random_uuid(); cap uuid; h uuid;
begin
 select pr.id,lp.id,ac.id,ca.id,pr.household_id into strict u,person,a,cat,h from public.profiles pr
 join public.loan_people lp on lp.household_id=pr.household_id
 join public.accounts ac on ac.household_id=pr.household_id and not ac.is_archived and ac.type='credit_card'
 join public.categories ca on ca.household_id=pr.household_id and not ca.is_archived and ca.type='expense'
 where pr.role='admin' limit 1;
 perform set_config('request.jwt.claim.sub',u::text,true);
 purchase:=jsonb_build_object('account_id',a,'category_id',cat,'date',current_date,'type','expense','amount',100,'description','QA partial','loan_amount',32.45);
 insert into public.bank_captures(owner_id,household_id,source,bank,kind,merchant,cents,last4,occurred,clock,fingerprint)
 values(u,h,'wallet','Google Wallet','purchase','QA partial',10000,'9999',current_date,'10:10:18',gen_random_uuid()::text) returning id into cap;
 set local role authenticated;
 tx:=public.resolve_capture(cap,purchase,person,null);
 if not exists(select from public.loan_purchase_references r join public.loans l on l.id=r.loan_id join public.transactions t on t.id=r.purchase_id where t.id=tx and t.amount=100 and l.amount=32.45 and r.amount=32.45) then raise exception 'partial';end if;
 begin
 perform public.create_purchase_as_loan(purchase||'{"loan_amount":101}',person,null);
 raise exception 'unexpected success';
 exception when others then if sqlerrm not like 'Importe de préstamo%' then raise;end if;end;
 purchase:=purchase||jsonb_build_object('purchase_items',jsonb_build_array(jsonb_build_object('id',item,'name','QA item','quantity',4,'unitCents',2500)),'loan_units',jsonb_build_object(item::text,1.5),'loan_amount',37.50);
 select id into strict tx from public.create_purchase_as_loan(purchase,person,null);
 if not exists(select from public.loan_purchase_items i join public.loans l on l.id=i.loan_id where i.purchase_id=tx and i.quantity=1.5 and l.amount=37.50) then raise exception 'units';end if;
 select id into strict tx from public.create_purchase_as_loan(purchase-'loan_amount'-'loan_units',person,null);
 if not exists(select from public.loan_purchase_items i join public.loans l on l.id=i.loan_id where i.purchase_id=tx and i.quantity=4 and l.amount=100) then raise exception 'full';end if;
 select id into strict second_person from public.loan_people where household_id=h and id<>person limit 1;
 parts:=jsonb_build_array(jsonb_build_object('person_id',person,'due',current_date+2,'loan_amount',25),
   jsonb_build_object('person_id',second_person,'due',current_date+5,'loan_amount',35));
 purchase:=(purchase-'loan_amount'-'loan_units'-'purchase_items')||jsonb_build_object('loan_parts',parts);
 select id into strict tx from public.create_purchase_as_loan(purchase,person,null);
 if (select count(*) from public.loan_purchase_references r join public.loans l on l.id=r.loan_id
   where r.purchase_id=tx and l.already_recorded and
   ((l.person_id=person and l.amount=25 and l.expected_payment_date=current_date+2)
   or (l.person_id=second_person and l.amount=35 and l.expected_payment_date=current_date+5)))<>2
   then raise exception 'multi amount'; end if;
 begin
   perform public.create_purchase_as_loan(jsonb_set(purchase,'{loan_parts,1,loan_amount}','90'),person,null);
   raise exception 'overallocated';
 exception when others then if sqlerrm not like 'El reparto supera%' then raise;end if;end;
 begin
   perform public.create_purchase_as_loan(jsonb_set(purchase,'{loan_parts,1,person_id}',to_jsonb(person)),person,null);
   raise exception 'repeat';
 exception when others then if sqlerrm not like 'Revisa las personas%' then raise;end if;end;
 parts:=jsonb_build_array(jsonb_build_object('person_id',person,'loan_amount',25,'loan_units',jsonb_build_object(item::text,1)),
 jsonb_build_object('person_id',second_person,'loan_amount',37.50,'loan_units',jsonb_build_object(item::text,1.5)));
 purchase:=purchase||jsonb_build_object('loan_parts',parts,'purchase_items',jsonb_build_array(jsonb_build_object('id',item,'name','QA','quantity',4,'unitCents',2500)));
 select id into strict tx from public.create_purchase_as_loan(purchase,person,null);
 if (select count(distinct loan_id) from public.loan_purchase_items where purchase_id=tx)<>2
   or (select sum(quantity) from public.loan_purchase_items where purchase_id=tx)<>2.5 then raise exception 'multi units';end if;
end $$;
rollback;
