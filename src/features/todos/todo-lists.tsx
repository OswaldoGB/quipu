"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ChevronRight,
  ListTodo,
  Plus,
  Pencil,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { Checklist } from "./checklist";
import type { ChecklistEntry } from "./schema";

export function TodoLists({
  home,
  lists,
  selected,
  edit,
}: {
  home: string;
  lists: { id: string; name: string; checklist: ChecklistEntry[] }[];
  selected?: string;
  edit: boolean;
}) {
  const router = useRouter();
  const active = lists.find((l) => l.id === selected);
  const [busy, setBusy] = useState(false);
  const [rename, setRename] = useState(false);
  useEffect(() => {
    const db = createClient();
    const channel = db
      .channel("todos-" + home)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "todo_lists",
          filter: "household_id=eq." + home,
        },
        () => router.refresh(),
      )
      .subscribe();
    return () => {
      void db.removeChannel(channel);
    };
  }, [home, router]);
  async function save(name: string, remove = false) {
    if (busy) return;
    if (!remove && !name.trim())
      return toast.error("Escribe un nombre para la lista.");
    setBusy(true);
    try {
      const db = createClient().from("todo_lists");
      const result = active
        ? (remove ? db.delete() : db.update({ name: name.trim() })).eq(
            "id",
            active.id,
          )
        : db.insert({ name: name.trim() });
      const { data, error } = await result.select("id").single();
      if (error) throw error;
      toast.success(
        remove
          ? "Lista eliminada"
          : active
            ? "Nombre actualizado"
            : "Lista creada",
      );
      setRename(false);
      if (remove) router.replace("/todos");
      else if (!active) router.push("/todos?list=" + data.id);
      router.refresh();
    } catch {
      toast.error("No se pudo guardar el cambio. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {selected && (
        <Link
          className="text-muted-foreground inline-flex items-center gap-2 text-sm"
          href="/todos"
        >
          <ArrowLeft size={16} />
          Todas las listas
        </Link>
      )}
      <header className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold wrap-anywhere">
            {active?.name ?? "Listas de pendientes"}
          </h1>
          {!active && (
            <p className="text-muted-foreground text-sm">
              Organiza tareas del hogar, trámites y todo lo que tengas por
              hacer.
            </p>
          )}
        </div>
        {active && edit && (
          <>
            <button
              className="hover:bg-muted rounded-full p-3"
              aria-label="Renombrar lista"
              onClick={() => setRename(!rename)}
            >
              <Pencil size={17} />
            </button>
            <button
              className="text-destructive hover:bg-muted rounded-full p-3"
              disabled={busy}
              aria-label="Eliminar lista"
              onClick={() =>
                confirm(
                  "¿Eliminar «" +
                    active.name +
                    "» y todos sus pendientes? Esta acción no se puede deshacer.",
                ) && save("", true)
              }
            >
              <Trash2 size={17} />
            </button>
          </>
        )}
      </header>
      {edit && (!active || rename) && (
        <form
          id={active ? undefined : "todo-add"}
          onSubmit={(e) => {
            e.preventDefault();
            void save(String(new FormData(e.currentTarget).get("name")));
          }}
          className="bg-card flex flex-wrap gap-2 rounded-2xl border p-3"
        >
          <input
            className="bg-background min-w-0 flex-auto rounded-xl border p-3"
            name="name"
            placeholder="Nombre de la lista"
            aria-label="Nombre de la lista"
            maxLength={100}
            required
            defaultValue={active?.name}
          />
          <button
            className="bg-primary text-primary-foreground flex grow items-center justify-center gap-2 rounded-xl px-4 py-2 sm:grow-0"
            disabled={busy}
          >
            {!active && <Plus size={16} />}
            {active ? "Guardar" : "Crear lista"}
          </button>
        </form>
      )}
      {active ? (
        <Checklist id={active.id} initial={active.checklist} edit={edit} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {!lists.length && (
            <p className="text-muted-foreground col-span-full rounded-2xl border border-dashed p-8 text-center">
              Aquí aparecerán tus listas y el progreso de cada una.
            </p>
          )}
          {lists.map((l) => {
            const total = l.checklist.length,
              done = l.checklist.filter((t) => t.done).length;
            return (
              <Link
                key={l.id}
                href={"/todos?list=" + l.id}
                className="bg-card hover:border-primary space-y-3 rounded-2xl border p-5 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <ListTodo className="text-primary shrink-0" />
                  <h2 className="flex-1 font-semibold wrap-anywhere">
                    {l.name}
                  </h2>
                  <ChevronRight size={16} />
                </div>
                <p className="text-muted-foreground text-sm">
                  {total
                    ? done === total
                      ? "Todo listo · " + total + " de " + total
                      : done + " de " + total + " listos"
                    : "Sin pendientes"}
                </p>
                <div className="bg-muted h-1.5 rounded-full">
                  <div
                    className="h-full rounded-full bg-emerald-500"
                    style={{ width: (total ? (100 * done) / total : 0) + "%" }}
                  />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
