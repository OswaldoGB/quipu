create or replace function public.create_purchase_as_loan(
  p_purchase jsonb, p_person_id uuid, p_due date
) returns table(id uuid) language plpgsql security invoker set search_path = '' as $$
declare
  h uuid := public.current_household_id();
  t public.transactions;
  units jsonb;
  cents numeric;
  portion numeric;
  total numeric := 0;
  part jsonb;
  borrower uuid;
  due_on date;
  parts jsonb := coalesce(p_purchase->'loan_parts',
    jsonb_build_array(p_purchase || jsonb_build_object('person_id',p_person_id,'due',p_due)));
begin
  if h is null or not (public.has_module_access('transactions','edit')
    and public.has_module_access('loans','edit')) then
    raise exception 'Sin permiso para registrar préstamos';
  end if;
  insert into public.transactions as tx (
    household_id,created_by,type,status,amount,date,account_id,category_id,payment_method_id,
    project_id,description,notes,purchase_place,purchase_items,staged_at_creation
  ) values (
    h,auth.uid(),'expense','posted',(p_purchase->>'amount')::numeric,(p_purchase->>'date')::date,
    (p_purchase->>'account_id')::uuid,(p_purchase->>'category_id')::uuid,
    (p_purchase->>'payment_method_id')::uuid,(p_purchase->>'project_id')::uuid,
    p_purchase->>'description',p_purchase->>'notes',p_purchase->>'purchase_place',
    coalesce(p_purchase->'purchase_items','[]'::jsonb),false
  ) returning tx.* into t;
  if jsonb_typeof(parts) is distinct from 'array' or jsonb_array_length(parts) not between 1 and 100
     or (parts->0->>'person_id')::uuid is distinct from p_person_id
     or (select count(distinct (v->>'person_id')::uuid) from jsonb_array_elements(parts) v) <> jsonb_array_length(parts)
  then raise exception 'Revisa las personas del reparto'; end if;
  -- One expense, one linked receivable per person. Any failure rolls back the whole purchase.
  for part in select value from jsonb_array_elements(parts) loop
    borrower := (part->>'person_id')::uuid;
    due_on := (part->>'due')::date;
    if due_on < t.date then raise exception 'Revisa la fecha de cobro'; end if;
    portion := coalesce((part->>'loan_amount')::numeric,t.amount);
    if portion <= 0 or portion > t.amount or portion <> round(portion,2) then
      raise exception 'Importe de préstamo inválido';
    end if;
    total := total + portion;
    if total > t.amount then raise exception 'El reparto supera el importe de la compra'; end if;
    if jsonb_array_length(t.purchase_items) = 0 then
      perform public.loan_create_with_purchase_references(borrower,t.date,due_on,nullif(t.description,''),'[]',
        jsonb_build_array(jsonb_build_object('purchase_id',t.id,'amount',portion)));
    else
      with chosen as (
        select i->>'id' as item_id, (i->>'unitCents')::numeric as price,
          case when part ? 'loan_amount' then (part->'loan_units'->>(i->>'id'))::numeric
            else (i->>'quantity')::numeric end as qty
        from jsonb_array_elements(t.purchase_items) i
      )
      select jsonb_agg(jsonb_build_object('purchase_id',t.id,'item_id',item_id,'quantity',qty)),
        sum(round(qty*price)) into units,cents from chosen where price>0 and qty is not null;
      if cents is distinct from portion * 100 then raise exception 'Revisa los ítems del préstamo'; end if;
      perform public.loan_create_from_purchases(borrower,t.date,due_on,nullif(t.description,''),units);
    end if;
  end loop;
  return query select t.id;
end $$;
revoke all on function public.create_purchase_as_loan(jsonb,uuid,date) from public,anon;
grant execute on function public.create_purchase_as_loan(jsonb,uuid,date) to authenticated;
