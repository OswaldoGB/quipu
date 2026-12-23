create or replace function public.edit_loan_repayment(
  p_id uuid,p_amount numeric,p_date date,p_account_id uuid,p_notes text,p_items jsonb default null
) returns void language plpgsql security definer set search_path='' as $$
declare h uuid:=public.current_household_id(); movement public.transactions; loan public.loans;
  item record; known record; total bigint:=0;
begin
  if h is null or not (public.has_module_access('loans','edit') and public.has_module_access('transactions','edit')) then
    raise exception 'Sin permiso para editar abonos';
  end if;
  select * into movement from public.transactions where id=p_id and household_id=h and status='posted'
    and (created_by=auth.uid() or public.is_admin());
  if not found then raise exception 'Abono no disponible'; end if;
  select * into loan from public.loans where id=movement.loan_id and household_id=h for update;
  if not found or (loan.direction='lent' and movement.type<>'loan_repayment')
    or (loan.direction='borrowed' and movement.type<>'loan_out') then raise exception 'Abono no disponible'; end if;
  select * into movement from public.transactions where id=p_id and household_id=h and status='posted' for update;
  if not found then raise exception 'Abono no disponible'; end if;
  if p_items is not null then
    if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 100 then
      raise exception 'Revisa las partidas del abono';
    end if;
    -- Release this payment only. The loan lock serializes changes, and errors roll everything back.
    if not exists(select 1 from public.loan_item_repayments where transaction_id=p_id)
      and not exists(select 1 from public.loan_reference_item_payments where transaction_id=p_id)
      then raise exception 'Este abono no tiene partidas'; end if;
    delete from public.loan_item_repayments where transaction_id=p_id;
    delete from public.loan_reference_item_payments where transaction_id=p_id;
    for item in select loan_item_id,amount_cents as cents
      from jsonb_to_recordset(p_items) v(loan_item_id uuid,amount_cents bigint)
    loop
      select round(i.quantity*i.unit_cents)-coalesce((select sum(r.amount_cents)
        from public.loan_item_repayments r where r.loan_item_id=i.id),0) as available,
        false as reference into known
      from public.loan_purchase_items i where i.loan_id=loan.id and i.id=item.loan_item_id;
      if not found then
        select (v->>'pendingCents')::numeric as available,true as reference into known
        from jsonb_array_elements(public.loan_reference_items(loan.id)) v
        where v->>'id'=item.loan_item_id::text;
      end if;
      if not found or item.cents is null or item.cents<=0 or item.cents>known.available then
        raise exception 'Revisa el importe pendiente de cada ítem';
      end if;
      if known.reference then
        insert into public.loan_reference_item_payments(item_id,transaction_id,amount_cents)
          values(item.loan_item_id,p_id,item.cents);
      else
        insert into public.loan_item_repayments(loan_item_id,transaction_id,amount_cents)
          values(item.loan_item_id,p_id,item.cents);
      end if;
      total:=total+item.cents;
    end loop;
    p_amount:=total/100.0;
    perform set_config('casa_finanzas.edit_item_payment',p_id::text,true);
  end if;
  if p_date is null or p_date<loan.date or not isfinite(p_date) or p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2) then
    raise exception 'Revisa la fecha y el importe del abono';
  end if;
  if not exists(select 1 from public.accounts a where a.id=p_account_id and a.household_id=h
    and a.type<>'credit_card' and (not a.is_archived or a.id=movement.account_id)) then raise exception 'Cuenta no disponible'; end if;
  update public.transactions set amount=p_amount,date=p_date,account_id=p_account_id,notes=nullif(trim(p_notes),'')
    where id=p_id and household_id=h;
  perform set_config('casa_finanzas.edit_item_payment','',true);
end $$;
