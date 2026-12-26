alter table public.bank_captures add column peer_bank text;

create function public.resolve_transfer_pair(p_id uuid,p_incoming uuid,p_purchase jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare h uuid:=public.current_household_id();
begin
 if h is null or not public.has_module_access('transactions','edit') or p_purchase->>'type' is distinct from 'transfer'
 then raise exception 'Transferencia inválida'; end if;
 perform 1 from public.bank_captures o join public.bank_captures i
 on i.owner_id=o.owner_id and i.household_id=o.household_id and i.cents=o.cents
 where o.owner_id=auth.uid() and o.household_id=h and o.id=p_id and i.id=p_incoming
 and o.state='pending' and i.state='pending' and o.kind='outgoing' and i.kind='incoming'
 and o.bank<>i.bank and (o.peer_bank=i.bank or i.peer_bank=o.bank)
 and coalesce(o.peer_bank,i.bank)=i.bank and coalesce(i.peer_bank,o.bank)=o.bank
 and abs(extract(epoch from ((o.occurred+o.clock::time)-(i.occurred+i.clock::time))))<=600
 for update of o,i;
 if not found then raise exception 'Actualiza las capturas';end if;
 update public.bank_captures set state='confirmed' where id=p_incoming;
 return public.resolve_capture(p_id,p_purchase);
end $$;
revoke all on function public.resolve_transfer_pair(uuid,uuid,jsonb) from public,anon;
grant execute on function public.resolve_transfer_pair(uuid,uuid,jsonb) to authenticated;

create function public.capture_shares()
returns table(capture_id uuid,source_id uuid,member_index int,member_name text,purchase text,purchased date)
language sql stable security invoker set search_path='' as $$
 select c.id,t.id,(s.n-1)::int,s.v->>'name',t.description,t.date
 from public.bank_captures c join public.transactions t on t.household_id=c.household_id
 cross join lateral jsonb_array_elements(t.split_plan->'shares') with ordinality s(v,n)
 where c.state='pending' and c.kind='incoming' and t.type='expense' and t.status='posted'
 and t.date<=c.occurred and t.split_plan is not null and s.n>1 and (s.v->>'total')::bigint=c.cents
 and not exists(select 1 from public.transactions p where p.split_source=t.id and p.split_member=s.n-1)
 order by t.date desc
$$;
create function public.capture_share(p_id uuid,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare h uuid:=public.current_household_id(); c public.bank_captures; t public.transactions; result uuid;
begin
 if h is null or not public.has_module_access('transactions','edit') then raise exception 'Sin permiso'; end if;
 t:=jsonb_populate_record(null::public.transactions,p_data);
 update public.bank_captures set state='confirmed' where id=p_id and state='pending' and owner_id=auth.uid() and household_id=h and kind='incoming' returning * into c;
 if not found or t.amount*100 is distinct from c.cents or c.occurred is distinct from t.date or t.split_member is null or t.split_source is null
 or not exists(select 1 from public.accounts where id=t.account_id and household_id=h and not is_archived and type<>'credit_card')
 or not exists(select 1 from public.categories where id=t.category_id and household_id=h and not is_archived and type='income')
 then raise exception 'Revisa la captura'; end if;
 insert into public.transactions(type,status,household_id,created_by,date,amount,account_id,category_id,description,notes,split_source,split_member,payment_method_id)
 values('income','posted',h,auth.uid(),t.date,t.amount,t.account_id,t.category_id,t.description,t.notes,t.split_source,t.split_member,
 (select id from public.payment_methods where household_id=h and not is_archived and type='transfer' and account_id is null limit 1))
 returning id into result;
 return result;
end $$;
revoke all on function public.capture_shares(), public.capture_share(uuid,jsonb) from public,anon;
grant execute on function public.capture_shares(), public.capture_share(uuid,jsonb) to authenticated;
