create or replace function public.capture_matches(c public.bank_captures,n public.bank_captures)
returns boolean language plpgsql stable set search_path='' as $$
declare item record; a text; b text:=public.capture_shop(n.merchant); seconds numeric; found_match boolean:=false;
begin
 if c.kind<>n.kind or c.cents<>n.cents or c.last4 is distinct from n.last4 then return false; end if;
 if n.kind<>'purchase' then
   return c.bank=n.bank
     and coalesce(c.peer_bank,n.peer_bank) is not distinct from coalesce(n.peer_bank,c.peer_bank)
     and (c.fingerprint=n.fingerprint or (
       n.bank='Cuscatlán' and n.kind='incoming' and c.occurred=n.occurred
       and ((c.source='sms' and n.source='gmail') or (c.source='gmail' and n.source='sms'))
       and left(c.clock,5)=left(n.clock,5)
       and (right(c.clock,2)='00' or right(n.clock,2)='00')
     ));
 end if;
 if n.last4 is null then return false; end if;
 for item in select * from jsonb_each(c.evidence) loop
   if item.key<>'wallet' and n.source<>'wallet' and item.value->>'bank'<>n.bank then return false; end if;
   a:=public.capture_shop(item.value->>'merchant');
   if a='' or b='' or not (a=b or (least(length(a),length(b))>=10 and
     (starts_with(a,b||' ') or starts_with(b,a||' ')))) then return false; end if;
   seconds:=abs(extract(epoch from ((n.occurred+n.clock::time)-((item.value->>'occurred')::date+(item.value->>'clock')::time))));
   if seconds<=180 or (abs(seconds-21600)<=180 and a=b and
       ((item.key='wallet' and n.bank='Banco Agrícola') or
        (n.source='wallet' and item.value->>'bank'='Banco Agrícola'))) then found_match:=true; end if;
 end loop;
 return found_match;
end $$;
