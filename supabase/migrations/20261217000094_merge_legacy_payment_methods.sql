do $$
declare
  pair record;
begin
  for pair in
    select old.id as original, current_method.id as replacement, old.household_id
    from public.payment_methods old
    join (values ('EFECTIVO','Efectivo','cash'),('TARJETA DE CRÉDITO','Tarjeta de crédito','credit'),
      ('TARJETA DE DÉBITO','Tarjeta de débito','debit'),('TRANFERENCIA BANCARIA','Transferencia bancaria','transfer')) names(legacy,canonical,kind)
      on old.name = names.legacy
    join public.payment_methods current_method on current_method.household_id = old.household_id
      and current_method.name = names.canonical and current_method.type::text = names.kind
      and not current_method.is_archived and current_method.account_id is null
    where old.is_archived and old.type = 'debit'
  loop
    update public.transactions set payment_method_id = pair.replacement
      where household_id = pair.household_id and payment_method_id = pair.original;
    update public.recurring_rules set payment_method_id = pair.replacement
      where household_id = pair.household_id and payment_method_id = pair.original;
    delete from public.payment_methods where id = pair.original and is_archived;
  end loop;
end $$;
