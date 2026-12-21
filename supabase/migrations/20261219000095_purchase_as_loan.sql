-- Keep the expense and its full receivable in the same transaction.
create function public.create_purchase_as_loan(
  p_purchase jsonb, p_person_id uuid, p_due date
) returns table(id uuid) language plpgsql security invoker set search_path = '' as $$
declare
  h uuid := public.current_household_id();
  t public.transactions;
  units jsonb;
  cents numeric;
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
  if p_due < t.date then raise exception 'Revisa la fecha de cobro'; end if;
  if jsonb_array_length(t.purchase_items) = 0 then
    perform public.loan_create_with_purchase_references(p_person_id,t.date,p_due,nullif(t.description,''),'[]',
      jsonb_build_array(jsonb_build_object('purchase_id',t.id,'amount',t.amount)));
  else
    select jsonb_agg(jsonb_build_object('purchase_id',t.id,'item_id',i->>'id','quantity',i->'quantity')),
      sum((i->>'quantity')::numeric * (i->>'unitCents')::numeric)
      into units,cents from jsonb_array_elements(t.purchase_items) i where (i->>'unitCents')::numeric > 0;
    if cents is distinct from t.amount * 100 then raise exception 'Los ítems deben cubrir el total'; end if;
    perform public.loan_create_from_purchases(p_person_id,t.date,p_due,nullif(t.description,''),units);
  end if;
  return query select t.id;
end $$;
revoke all on function public.create_purchase_as_loan(jsonb,uuid,date) from public,anon;
grant execute on function public.create_purchase_as_loan(jsonb,uuid,date) to authenticated;
