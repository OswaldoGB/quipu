create table public.capture_keys(
 owner_id uuid not null, household_id uuid not null, channel text not null check(channel in ('gmail','android')),
 digest text unique not null, primary key(owner_id,channel),
 foreign key(owner_id,household_id) references public.profiles(id,household_id) on delete cascade
);
create table public.bank_captures(
 id uuid primary key default gen_random_uuid(), owner_id uuid not null, household_id uuid not null,
 foreign key(owner_id,household_id) references public.profiles(id,household_id) on delete cascade,
 fingerprint text not null, source text not null check(source in ('gmail','sms','wallet')),
 bank text not null, kind text not null check(kind in ('purchase','incoming','outgoing')),
 merchant text not null, last4 text, cents bigint not null check(cents>0),
 occurred date not null, clock text not null, received_at timestamptz not null default now(),
 state text not null default 'pending' check(state in ('pending','discarded','confirmed')),
 unique(owner_id,fingerprint)
);
create index capture_pending on public.bank_captures(owner_id,state,received_at desc);
alter table public.capture_keys enable row level security;
alter table public.bank_captures enable row level security;
revoke all on public.capture_keys,public.bank_captures from anon,authenticated,public;
grant select,insert,update,delete on public.capture_keys to service_role;
grant select,insert,update,delete on public.bank_captures to service_role;
grant select on public.bank_captures to authenticated;
create policy private_capture on public.bank_captures for select to authenticated
using(owner_id=auth.uid() and household_id=public.current_household_id() and public.has_module_access('transactions','edit'));

create function public.resolve_capture(p_id uuid,p_purchase jsonb default null,p_person uuid default null,p_due date default null)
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
 return result;
end $$;
revoke all on function public.resolve_capture(uuid,jsonb,uuid,date) from public,anon;
grant execute on function public.resolve_capture(uuid,jsonb,uuid,date) to authenticated;
