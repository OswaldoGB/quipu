alter table public.bank_captures
 drop constraint bank_captures_owner_id_fingerprint_key,
 add unique(owner_id,source,fingerprint),
 add column standalone boolean not null default false,
 add column evidence jsonb not null default '{}',
 add column transaction_id uuid references public.transactions(id) on delete set null;

update public.bank_captures c set evidence=jsonb_build_object(c.source,
  jsonb_build_object('fingerprint',c.fingerprint,'bank',c.bank,'merchant',c.merchant,'clock',c.clock,'occurred',c.occurred));

create index captures_matching on public.bank_captures(owner_id,cents,occurred);
create index captures_transaction on public.bank_captures(owner_id,transaction_id) where transaction_id is not null;

create function public.capture_shop(shop text) returns text language sql immutable set search_path='' as $$
 select trim(regexp_replace(regexp_replace(translate(lower(shop),'áéíóúñ','aeioun'),'[^a-z0-9]+',' ','g'),
 '( san salvador)? sv *$','','i'))
$$;

create function public.capture_matches(c public.bank_captures,n public.bank_captures)
returns boolean language plpgsql stable set search_path='' as $$
declare item record; a text; b text:=public.capture_shop(n.merchant); seconds numeric; found_match boolean:=false;
begin
 if c.kind<>n.kind or c.cents<>n.cents or c.last4 is distinct from n.last4 then return false; end if;
 if n.kind<>'purchase' then
   return c.fingerprint=n.fingerprint and c.bank=n.bank and coalesce(c.peer_bank,n.peer_bank) is not distinct from coalesce(n.peer_bank,c.peer_bank);
 end if;
 if n.last4 is null then return false; end if;
 for item in select * from jsonb_each(c.evidence) loop
   if item.key<>'wallet' and n.source<>'wallet' and item.value->>'bank'<>n.bank then return false; end if;
   a:=public.capture_shop(item.value->>'merchant');
   if a='' or b='' or not (a=b or (least(length(a),length(b))>=10 and
     (starts_with(a,b||' ') or starts_with(b,a||' ')))) then return false; end if;
   seconds:=abs(extract(epoch from ((n.occurred+n.clock::time)-((item.value->>'occurred')::date+(item.value->>'clock')::time))));
   if seconds<=180 or (abs(seconds-21600)<=180 and a=b and
       ((item.key='wallet' and n.bank='Banco Agrícola') or
        (n.source='wallet' and item.value->>'bank'='Banco Agrícola'))) then found_match:=true; end if;
 end loop;
 return found_match;
end $$;

create function public.merge_capture() returns trigger language plpgsql set search_path='' as $$
declare candidates uuid[]; hit public.bank_captures; detail jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text,0));
 detail:=jsonb_build_object(new.source,jsonb_build_object('fingerprint',new.fingerprint,'bank',new.bank,
    'merchant',new.merchant,'clock',new.clock,'occurred',new.occurred));
 new.evidence:=detail;
 if new.standalone then return new; end if;
 if exists(select from public.bank_captures c where c.owner_id=new.owner_id and c.cents=new.cents
   and c.occurred between new.occurred-1 and new.occurred+1
   and c.evidence->new.source->>'fingerprint'=new.fingerprint) then return null; end if;
 select array_agg(c.id) into candidates from public.bank_captures c
 where c.owner_id=new.owner_id and c.household_id=new.household_id and c.cents=new.cents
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
create trigger reconcile_alert before insert on public.bank_captures for each row execute function public.merge_capture();

create function public.capture_existing()
returns table(capture_id uuid, movement uuid, title text, place text, account_name text, same_shop boolean)
language sql stable security invoker set search_path='' as $$
 select c.id,t.id,t.description,t.purchase_place,a.name,
 public.capture_shop(coalesce(nullif(t.purchase_place,''),t.description))=public.capture_shop(c.merchant)
 from public.bank_captures c join public.accounts a on a.household_id=c.household_id
 and a.type='credit_card' and c.last4 in(a.card_last_four,a.extension_last_four)
 join public.transactions t on t.account_id=a.id and t.household_id=c.household_id and t.date=c.occurred
 and t.type='expense' and t.status='posted' and t.amount*100=c.cents
 where c.owner_id=auth.uid() and c.kind='purchase' and c.state='pending'
 and not exists(select from public.bank_captures other where other.owner_id=c.owner_id and other.transaction_id=t.id)
 order by 6 desc nulls last
$$;
create function public.link_capture(p_id uuid,p_tx uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.has_module_access('transactions','edit') then raise exception 'Sin acceso'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
 if not exists(select from public.capture_existing() where capture_id=p_id and movement=p_tx) then raise exception 'Actualiza los movimientos'; end if;
 update public.bank_captures set transaction_id=p_tx,state='confirmed' where id=p_id and owner_id=auth.uid() and household_id=public.current_household_id() and state='pending';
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
 update public.bank_captures set state=case when p_purchase is null then 'discarded' else 'confirmed' end
 where id=p_id and household_id=h and owner_id=auth.uid() and state='pending';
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

create function public.separate_capture(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare c public.bank_captures; item record;
begin
 if not public.has_module_access('transactions','edit') then raise exception 'Sin acceso'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
 select * into c from public.bank_captures where id=p_id and owner_id=auth.uid() and household_id=public.current_household_id() and state='pending' and kind='purchase' for update;
 if not found then raise exception 'Actualiza las capturas'; end if;
 for item in select * from jsonb_each(c.evidence-c.source) loop
   insert into public.bank_captures(owner_id,household_id,source,bank,kind,merchant,cents,last4,occurred,clock,fingerprint,standalone)
   values(c.owner_id,c.household_id,item.key,item.value->>'bank',c.kind,item.value->>'merchant',c.cents,c.last4,
      (item.value->>'occurred')::date,item.value->>'clock',item.value->>'fingerprint',true);
 end loop;
 update public.bank_captures set evidence=jsonb_build_object(c.source,c.evidence->c.source),standalone=true where id=p_id;
end $$;
revoke all on function public.separate_capture(uuid) from public,anon;
grant execute on function public.separate_capture(uuid) to authenticated;
