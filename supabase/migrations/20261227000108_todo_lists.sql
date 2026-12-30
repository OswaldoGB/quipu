create table public.todo_lists (
 id uuid primary key default gen_random_uuid(),
 household_id uuid not null default public.current_household_id() references public.households(id) on delete cascade,
 name text not null check(length(trim(name)) between 1 and 100),
 checklist jsonb not null default '[]',
 updated_at timestamptz not null default now()
);
create index todo_lists_home on public.todo_lists(household_id,updated_at desc);
create trigger todo_updated before update on public.todo_lists for each row execute function public.set_updated_at();
alter table public.todo_lists enable row level security;
revoke all on public.todo_lists from public,anon,authenticated;
grant select,insert(name),update(name),delete on public.todo_lists to authenticated;
create policy todo_read on public.todo_lists for select to authenticated
 using(household_id=public.current_household_id() and public.has_module_access('shopping_lists','view'));
create policy todo_write on public.todo_lists for all to authenticated
 using(household_id=public.current_household_id() and public.has_module_access('shopping_lists','edit'))
 with check(household_id=public.current_household_id() and public.has_module_access('shopping_lists','edit'));
alter publication supabase_realtime add table public.todo_lists;

-- Both checklists apply the same operations under a row lock.
create function public.checklist_change(entries jsonb, op text,item uuid,label text,section text,note text,checked boolean)
returns jsonb language plpgsql set search_path='' as $$
declare idx int;
begin
 if op='add' then
   if length(trim(label)) not between 1 and 100 or length(trim(section)) not between 1 and 60
     or length(note)>300 or label is null or section is null or note is null or jsonb_array_length(entries)>=500
     then raise exception 'Revisa los datos o el límite de pendientes'; end if;
   entries:=entries||jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'label',trim(label),'section',trim(section),'note',trim(note),'done',false));
 elsif op in ('check','remove') then
   select ord-1 into strict idx from jsonb_array_elements(entries) with ordinality e(val,ord)
     where val->>'id'=item::text and not (val ? 'removed');
   if op='check' and checked is not null then
     entries:=jsonb_set(entries,array[idx::text,'done'],to_jsonb(checked));
   elsif op='remove' then
     entries:=case when entries->idx ? 'original' then jsonb_set(entries,array[idx::text,'removed'],'true') else entries-idx end;
   else raise exception 'Estado inválido'; end if;
 elsif op='clear' then
   select coalesce(jsonb_agg(case when val->>'done'='true' then val||'{"removed":true}' else val end order by ord),'[]')
     into entries from jsonb_array_elements(entries) with ordinality e(val,ord)
     where val->>'done'='false' or val ? 'original';
 elsif op='reset' then
   select coalesce(jsonb_agg((val-'removed')||'{"done":false}' order by ord),'[]') into entries
     from jsonb_array_elements(entries) with ordinality e(val,ord) where val ? 'original';
 else raise exception 'Acción inválida'; end if;
 return entries;
end $$;
revoke all on function public.checklist_change(jsonb,text,uuid,text,text,text,boolean) from public,anon,authenticated;

create or replace function public.trip_check(p_project uuid, op text, item uuid default null,
  label text default '', section text default '', note text default '', checked boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare entries jsonb;
begin
 if public.has_module_access('projects','edit') is not true then raise exception 'Sin acceso'; end if;
 select checklist into strict entries from public.trip_details
 where project_id=p_project and household_id=public.current_household_id() for update;
 entries:=public.checklist_change(entries,op,item,label,section,note,checked);
 update public.trip_details set checklist=entries where project_id=p_project and household_id=public.current_household_id();
 return entries;
end $$;

create function public.todo_check(p_list uuid, op text, item uuid default null,
 label text default '', section text default '', note text default '', checked boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare entries jsonb;
begin
 if public.has_module_access('shopping_lists','edit') is not true or op='reset' then raise exception 'Sin acceso';end if;
 update public.todo_lists set checklist=public.checklist_change(checklist,op,item,label,section,note,checked)
 where id=p_list and household_id=public.current_household_id() returning checklist into strict entries;
 return entries;
end $$;
revoke all on function public.todo_check(uuid,text,uuid,text,text,text,boolean) from public,anon;
grant execute on function public.todo_check(uuid,text,uuid,text,text,text,boolean) to authenticated;
