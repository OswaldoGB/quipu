-- Only an active, unambiguous household card qualifies. Wallet provides no issuer.
create or replace function public.shared_capture_card(p_owner uuid,p_home uuid,p_tail text,p_bank text)
returns uuid language sql stable security definer set search_path='' as $$
  select (array_agg(a.id))[1]
  from public.accounts a
  join public.profiles p on p.id=p_owner and p.household_id=a.household_id
  where a.household_id=p_home and a.type='credit_card' and not a.is_archived
    and p_tail ~ '^[0-9]{4}$' and p_tail in (a.card_last_four,a.extension_last_four)
    and (p_bank='Google Wallet' or a.institution=case p_bank
      when 'BAC' then 'bac' when 'Banco Agrícola' then 'banco_agricola' when 'Cuscatlán' then 'cuscatlan' end)
    and (p.role='admin' or exists (
      select from public.module_permissions m where m.user_id=p.id and m.household_id=p_home
      and m.module='transactions' and m.level='edit'))
  having count(*)=1
$$;

-- Keep the original evidence and the reviewed history untouched.
update public.bank_captures c set shared_card=public.shared_capture_card(c.owner_id,c.household_id,c.last4,c.bank)
where c.shared_card is null and c.kind='purchase' and c.state='pending' and not c.standalone;

drop table public.capture_sharing;
