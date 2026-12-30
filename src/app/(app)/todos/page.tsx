import { requireModule } from "@/features/permissions/queries";
import { canAccess } from "@/features/permissions/modules";
import { checklistSchema } from "@/features/todos/schema";
import { TodoLists } from "@/features/todos/todo-lists";

export const metadata = { title: "Listas de pendientes" };
export default async function Todos({
  searchParams,
}: {
  searchParams: Promise<{ list?: string }>;
}) {
  const { supabase, profile, permissions } =
    await requireModule("shopping_lists");
  const { list } = await searchParams;
  const { data, error } = await supabase
    .from("todo_lists")
    .select("id,name,checklist")
    .eq("household_id", profile.household_id)
    .order("updated_at", { ascending: false });
  if (error) throw new Error("No se pudieron cargar las listas.");
  return (
    <TodoLists
      key={list ?? "all"}
      selected={list}
      home={profile.household_id}
      edit={canAccess(profile.role, permissions, "shopping_lists", "edit")}
      lists={data.map((row) => ({
        ...row,
        checklist: checklistSchema.parse(row.checklist),
      }))}
    />
  );
}
