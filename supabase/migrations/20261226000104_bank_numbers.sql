create table public.bank_account_numbers (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  account_number text not null check (account_number ~ '^[0-9]{4,34}$')
);
alter table public.bank_account_numbers enable row level security;
revoke all on public.bank_account_numbers from public,anon,authenticated;
grant select,insert,update,delete on public.bank_account_numbers to authenticated;

create policy bank_numbers_read on public.bank_account_numbers for select to authenticated
using (public.has_module_access('accounts','view') and exists (
  select from public.accounts a where a.id=account_id and a.household_id=public.current_household_id()
  and a.type in ('checking','savings')
));
create policy bank_numbers_edit on public.bank_account_numbers for all to authenticated
using (public.has_module_access('accounts','edit') and exists (
  select from public.accounts a where a.id=account_id and a.household_id=public.current_household_id()
  and a.type in ('checking','savings') and not a.is_archived
));

-- Both writes succeed or fail together, under the caller's RLS policies.
create function public.save_bank_account(p_data jsonb,p_id uuid default null)
returns uuid language plpgsql security invoker set search_path='' as $$
declare a public.accounts; saved uuid;
begin
  a:=jsonb_populate_record(null::public.accounts,p_data);
  if a.type not in ('checking','savings') or not public.has_module_access('accounts','edit')
    then raise exception 'Cuenta bancaria inválida'; end if;
  if p_id is null then
    insert into public.accounts(household_id,created_by,name,type,opening_balance,color,icon,institution)
      values(public.current_household_id(),auth.uid(),a.name,a.type,a.opening_balance,a.color,a.icon,a.institution)
      returning id into saved;
  else
    update public.accounts set name=a.name,opening_balance=a.opening_balance,color=a.color,icon=a.icon,institution=a.institution
      where id=p_id and type=a.type and household_id=public.current_household_id() and not is_archived
      returning id into saved;
    if not found then raise exception 'Cuenta no disponible'; end if;
  end if;
  if p_data ? 'account_number' then
    if nullif(p_data->>'account_number','') is null then
      delete from public.bank_account_numbers where account_id=saved;
    else
      insert into public.bank_account_numbers(account_id,account_number) values(saved,p_data->>'account_number')
      on conflict(account_id) do update set account_number=excluded.account_number;
    end if;
  end if;
  return saved;
end $$;
revoke all on function public.save_bank_account(jsonb,uuid) from public,anon;
grant execute on function public.save_bank_account(jsonb,uuid) to authenticated;
