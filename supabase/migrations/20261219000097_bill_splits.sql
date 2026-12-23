alter table public.transactions
  add column split_plan jsonb,
  add column split_source uuid,
  add column split_member integer,
  add constraint split_parent foreign key(split_source,household_id) references public.transactions(id,household_id),
  add constraint split_kind check (
    (split_plan is null or (type='expense' and status='posted' and jsonb_typeof(split_plan)='object')) and
    ((split_source is null and split_member is null) or
     (split_source is not null and split_member is not null and split_member>0 and type='income' and status='posted'))
  );
create unique index split_payment_once on public.transactions(split_source,split_member) where split_source is not null;

create function public.guard_bill_split() returns trigger language plpgsql security invoker set search_path='' as $$
declare parent public.transactions;
begin
  if tg_op='UPDATE' then
    if (old.split_source,old.split_member) is distinct from (new.split_source,new.split_member) then
      raise exception 'No puedes cambiar el origen del cobro';
    end if;
    if old.split_plan is not null and
      (new.split_plan,new.amount,new.purchase_items) is distinct from (old.split_plan,old.amount,old.purchase_items)
      and exists(select 1 from public.transactions where split_source=old.id) then
      raise exception 'Quita primero los cobros registrados para cambiar el reparto';
    end if;
  end if;
  if new.split_plan is not null and (
    jsonb_array_length(new.split_plan->'shares') not between 2 and 30 or
    (select sum((v->>'total')::bigint) from jsonb_array_elements(new.split_plan->'shares') v) is distinct from new.amount*100
    or exists(select 1 from jsonb_array_elements(new.split_plan->'shares') v where (v->>'total')::bigint<0)
  ) then raise exception 'El reparto debe coincidir con el total'; end if;
  if new.split_source is not null then
    select * into parent from public.transactions where id=new.split_source and household_id=new.household_id for update;
    if not found or (parent.split_plan->'shares'->new.split_member->>'total')::bigint is distinct from new.amount*100
      or new.date<parent.date then raise exception 'El cobro no coincide con la cuenta'; end if;
  end if;
  return new;
end $$;
create trigger guard_bill_split before insert or update on public.transactions
for each row execute function public.guard_bill_split();
