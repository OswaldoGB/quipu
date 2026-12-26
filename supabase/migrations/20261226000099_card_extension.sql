alter table public.accounts add column extension_last_four text
 check (extension_last_four is null or (
   type='credit_card' and extension_last_four ~ '^[0-9]{4}$'
   and extension_last_four is distinct from card_last_four
 ));
