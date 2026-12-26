-- Sharing is opt-in per sender and card. Existing alerts and transfers stay private.
create table public.capture_sharing (
 owner_id uuid not null,
 household_id uuid not null,
 account_id uuid not null references public.accounts(id) on delete cascade,
 primary key(owner_id,account_id),
 foreign key(owner_id,household_id) references public.profiles(id,household_id) on delete cascade
);
alter table public.capture_sharing enable row level security;
revoke all on public.capture_sharing from public,anon,authenticated;
grant select,insert,delete on public.capture_sharing to authenticated;
grant select on public.capture_sharing to service_role;
create policy own_capture_preferences on public.capture_sharing
using (owner_id=auth.uid() and household_id=public.current_household_id() and public.has_module_access('transactions','edit'))
with check(owner_id=auth.uid() and household_id=public.current_household_id() and public.has_module_access('transactions','edit')
 and exists(select from public.accounts a where a.id=account_id and a.household_id=public.current_household_id()
 and a.type='credit_card' and not a.is_archived and coalesce(a.card_last_four,a.extension_last_four) is not null));

alter table public.bank_captures add column shared_card uuid references public.accounts(id) on delete set null,
 add column reviewed_by uuid references public.profiles(id) on delete set null,
 add constraint share_purchases_only check(shared_card is null or kind='purchase');
create index captures_household_card on public.bank_captures(household_id,shared_card,cents,occurred) where shared_card is not null;
create index captures_household_pending on public.bank_captures(household_id,received_at desc) where state='pending';
alter policy private_capture on public.bank_captures using(
 household_id=public.current_household_id() and (owner_id=auth.uid() or shared_card is not null)
 and public.has_module_access('transactions','edit'));

create function public.shared_capture_card(p_owner uuid,p_home uuid,p_tail text,p_bank text)
returns uuid language sql stable security definer set search_path='' as $$
 with cards as (
   select a.id from public.accounts a where a.household_id=p_home and a.type='credit_card' and not a.is_archived
    and p_tail in (a.card_last_four,a.extension_last_four)
    and (p_bank='Google Wallet' or a.institution=case p_bank when 'BAC' then 'bac' when 'Banco Agrícola' then 'banco_agricola' when 'Cuscatlán' then 'cuscatlan' end)
 )
 select s.account_id from public.capture_sharing s join cards on cards.id=s.account_id
 join public.profiles p on p.id=s.owner_id and p.household_id=s.household_id
 where s.owner_id=p_owner and s.household_id=p_home and (select count(*) from cards)=1
 and (p.role='admin' or exists(select from public.module_permissions m where m.user_id=p.id and m.household_id=p_home and m.module='transactions' and m.level='edit'))
$$;
revoke all on function public.shared_capture_card(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.shared_capture_card(uuid,uuid,text,text) to service_role;

create or replace function public.merge_capture() returns trigger language plpgsql set search_path='' as $$
declare candidates uuid[]; hit public.bank_captures; detail jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended(new.household_id::text,0));
 if new.kind='purchase' and not new.standalone then
   new.shared_card:=public.shared_capture_card(new.owner_id,new.household_id,new.last4,new.bank);
 end if;
 detail:=jsonb_build_object(new.source,jsonb_build_object('sender',new.owner_id,'fingerprint',new.fingerprint,'bank',new.bank,
    'merchant',new.merchant,'clock',new.clock,'occurred',new.occurred));
 new.evidence:=detail;
 if new.standalone then return new; end if;
 if exists(select from public.bank_captures c where c.household_id=new.household_id
   and (c.owner_id=new.owner_id or c.shared_card=new.shared_card or c.evidence->new.source->>'sender'=new.owner_id::text) and c.cents=new.cents
   and c.occurred between new.occurred-1 and new.occurred+1
   and c.evidence->new.source->>'fingerprint'=new.fingerprint) then return null; end if;
 select array_agg(c.id) into candidates from public.bank_captures c
 where c.household_id=new.household_id
 and ((c.shared_card is null and new.shared_card is null and c.owner_id=new.owner_id) or c.shared_card=new.shared_card) and c.cents=new.cents
 and c.occurred between new.occurred-1 and new.occurred+1 and c.state<>'discarded' and not c.standalone
 and public.capture_matches(c,new);
 if cardinality(candidates)=1 then
   select * into hit from public.bank_captures where id=candidates[1] for update;
   if hit.state<>'discarded' and not (hit.evidence ? new.source) then
     update public.bank_captures set evidence=evidence||detail,peer_bank=coalesce(peer_bank,new.peer_bank)
       where id=hit.id;
     return null;
   end if;
 end if;
 return new;
end $$;


create or replace function public.capture_existing()
returns table(capture_id uuid, movement uuid, title text, place text, account_name text, same_shop boolean)
language sql stable security invoker set search_path='' as $$
 select c.id,t.id,t.description,t.purchase_place,a.name,
 public.capture_shop(coalesce(nullif(t.purchase_place,''),t.description))=public.capture_shop(c.merchant)
 from public.bank_captures c join public.accounts a on a.household_id=c.household_id
 and a.type='credit_card' and c.last4 in(a.card_last_four,a.extension_last_four)
 join public.transactions t on t.account_id=a.id and t.household_id=c.household_id and t.date=c.occurred
 and t.type='expense' and t.status='posted' and t.amount*100=c.cents
 where c.household_id=public.current_household_id() and (c.owner_id=auth.uid() or c.shared_card=a.id) and c.kind='purchase' and c.state='pending'
 and not exists(select from public.bank_captures other where other.household_id=c.household_id and (other.owner_id=auth.uid() or other.shared_card is not null) and other.transaction_id=t.id)
 order by 6 desc nulls last
$$;
create or replace function public.link_capture(p_id uuid,p_tx uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.has_module_access('transactions','edit') then raise exception 'Sin acceso'; end if;
 perform pg_advisory_xact_lock(hashtextextended(public.current_household_id()::text,0));
 if not exists(select from public.capture_existing() where capture_id=p_id and movement=p_tx) then raise exception 'Actualiza los movimientos'; end if;
 update public.bank_captures set transaction_id=p_tx,reviewed_by=auth.uid(),state='confirmed' where id=p_id and (owner_id=auth.uid() or shared_card is not null) and household_id=public.current_household_id() and state='pending';
 if not found then raise exception 'Captura revisada'; end if;
end $$;
revoke all on function public.link_capture(uuid,uuid),public.capture_existing() from public,anon;
grant execute on function public.link_capture(uuid,uuid),public.capture_existing() to authenticated;

create or replace function public.resolve_capture(p_id uuid,p_purchase jsonb default null,p_person uuid default null,p_due date default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 h uuid:=public.current_household_id();
 t public.transactions;
 result uuid;
begin
 if h is null or not public.has_module_access('transactions','edit') then raise exception 'Sin permiso'; end if;
 update public.bank_captures set reviewed_by=auth.uid(),state=case when p_purchase is null then 'discarded' else 'confirmed' end
 where id=p_id and household_id=h and (owner_id=auth.uid() or shared_card is not null) and state='pending';
 if not found then raise exception 'Esta captura ya se revisó o no está disponible'; end if;
 if p_purchase is null then return p_id; end if;
 t:=jsonb_populate_record(null::public.transactions,p_purchase);
 if t.type not in ('expense','income','transfer') or t.amount is null or t.amount<=0 or nullif(trim(t.description),'') is null
 or not exists(select 1 from public.accounts where id=t.account_id and household_id=h and not is_archived)
 or (t.type='transfer' and not exists(select 1 from public.accounts where id=t.destination_account_id and household_id=h and not is_archived and id<>t.account_id))
 or (t.type<>'transfer' and not exists(select 1 from public.categories where id=t.category_id and household_id=h and not is_archived and type::text=t.type::text))
 or (t.staged_at_creation and not public.has_module_access('accounts','edit'))
 then raise exception 'Revisa el título, las cuentas y la categoría'; end if;
 if p_person is not null then
   if t.type<>'expense' or t.staged_at_creation or t.split_plan is not null then raise exception 'Compra inválida'; end if;
   select id into result from public.create_purchase_as_loan(p_purchase,p_person,p_due);
 else
   insert into public.transactions(household_id,created_by,status,type,amount,date,account_id,destination_account_id,category_id,payment_method_id,description,notes,project_id,purchase_place,purchase_items,split_plan,staged_at_creation)
   values(h,auth.uid(),'posted',t.type,t.amount,t.date,t.account_id,t.destination_account_id,t.category_id,t.payment_method_id,t.description,t.notes,t.project_id,t.purchase_place,coalesce(t.purchase_items,'[]'),t.split_plan,coalesce(t.staged_at_creation,false))
   returning id into result;
 end if;
 update public.bank_captures set transaction_id=result where id=p_id;
 return result;
end $$;

create or replace function public.separate_capture(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare c public.bank_captures; item record;
begin
 if not public.has_module_access('transactions','edit') then raise exception 'Sin acceso'; end if;
 perform pg_advisory_xact_lock(hashtextextended(public.current_household_id()::text,0));
 select * into c from public.bank_captures where id=p_id and (owner_id=auth.uid() or shared_card is not null) and household_id=public.current_household_id() and state='pending' and kind='purchase' for update;
 if not found then raise exception 'Actualiza las capturas'; end if;
 for item in select * from jsonb_each(c.evidence-c.source) loop
   insert into public.bank_captures(owner_id,household_id,source,bank,kind,merchant,cents,last4,occurred,clock,fingerprint,standalone,shared_card)
   values(coalesce((item.value->>'sender')::uuid,c.owner_id),c.household_id,item.key,item.value->>'bank',c.kind,item.value->>'merchant',c.cents,c.last4,
      (item.value->>'occurred')::date,item.value->>'clock',item.value->>'fingerprint',true,c.shared_card);
 end loop;
 update public.bank_captures set evidence=jsonb_build_object(c.source,c.evidence->c.source),standalone=true where id=p_id;
end $$;
revoke all on function public.separate_capture(uuid) from public,anon;
grant execute on function public.separate_capture(uuid) to authenticated;
