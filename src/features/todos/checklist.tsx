"use client";
import { useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { X, Plus } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import type { ChecklistEntry } from "./schema";

export function Checklist({
  initial,
  edit,
  id,
  trip = false,
}: {
  initial: ChecklistEntry[];
  edit: boolean;
  id: string;
  trip?: boolean;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [entries, change] = useOptimistic(
    initial,
    (rows, patch: { item: string; checked: boolean }) =>
      rows.map((r) =>
        r.id === patch.item ? { ...r, done: patch.checked } : r,
      ),
  );
  const visible = entries.filter((r) => !r.removed);
  const groups = Array.from(new Set(visible.map((r) => r.section)));
  const [choice, choose] = useState<string | null>(null);
  const selected =
    choice === null || (choice && !groups.includes(choice))
      ? (groups[0] ?? "")
      : choice;
  const count = visible.filter((r) => r.done).length;
  const pct = visible.length ? Math.round((count * 100) / visible.length) : 0;

  function save(
    args: {
      op: string;
      item?: string;
      checked?: boolean;
      section?: string;
      label?: string;
      note?: string;
    },
    form?: HTMLFormElement,
  ) {
    start(async () => {
      if (args.item && args.checked !== undefined)
        change({ item: args.item, checked: args.checked });
      try {
        const db = createClient();
        const { error } = trip
          ? await db.rpc("trip_check", { p_project: id, ...args })
          : await db.rpc("todo_check", { p_list: id, ...args });
        if (error) throw error;
        if (form) {
          form.reset();
          choose(args.section ?? null);
        }
        if (args.op !== "check") toast.success("Lista actualizada");
      } catch {
        toast.error(
          "No se pudo guardar el cambio. Revisa la lista e inténtalo de nuevo.",
        );
      }
      router.refresh();
    });
  }
  const field =
    "min-w-0 w-full rounded-xl border bg-background p-2.5 text-base";
  return (
    <div className="space-y-5">
      {trip && (
        <header className="text-center">
          <h2 className="font-serif text-3xl font-semibold">
            Que no se nos quede nada ✨
          </h2>
          <p className="text-muted-foreground mt-1 text-sm">
            {visible.length && count === visible.length
              ? "¡Todo listo para salir!"
              : "Preparen juntos lo que van a llevar."}
          </p>
        </header>
      )}
      <div className="bg-card rounded-2xl border p-4">
        <div
          className="mb-2 flex justify-between text-sm font-semibold"
          aria-live="polite"
        >
          <span>
            {count} de {visible.length} listos
          </span>
          <span>
            {busy ? "Guardando… " : null}
            {pct}%
          </span>
        </div>
        <div className="bg-muted h-2 overflow-hidden rounded-full">
          <div
            className="h-full rounded-full bg-emerald-500 motion-safe:transition-all"
            style={{ width: pct + "%" }}
          />
        </div>
      </div>
      {edit && (
        <form
          id="todo-add"
          className="bg-card grid gap-2 rounded-2xl border p-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget;
            const data = new FormData(f);
            const label = String(data.get("label")).trim(),
              section =
                selected || String(data.get("section")).trim() || "General";
            if (!label || !section)
              return toast.error("Escribe el pendiente y el grupo.");
            save(
              { op: "add", label, section, note: String(data.get("note")) },
              f,
            );
          }}
        >
          <input
            className={field}
            name="label"
            aria-label="Nuevo pendiente"
            required
            maxLength={100}
            placeholder={
              trip ? "¿Qué más hace falta?" : "¿Qué tienes pendiente?"
            }
          />
          <div className="flex min-w-0 gap-2">
            {groups.length > 0 && (
              <select
                className={field}
                aria-label="Grupo"
                value={selected}
                onChange={(e) => choose(e.target.value)}
              >
                {groups.map((g) => (
                  <option key={g}>{g}</option>
                ))}
                <option value="">Nuevo grupo</option>
              </select>
            )}
            {!selected && (
              <input
                className={field}
                maxLength={60}
                name="section"
                aria-label="Nombre del grupo"
                placeholder="Grupo (opcional)"
              />
            )}
          </div>
          <input
            className={field}
            name="note"
            maxLength={300}
            aria-label="Nota"
            placeholder="Nota opcional"
          />
          <button
            disabled={busy}
            className="bg-primary text-primary-foreground flex items-center justify-center gap-2 rounded-xl p-2 disabled:opacity-60"
          >
            <Plus size={16} /> Añadir a la lista
          </button>
        </form>
      )}
      <div className="grid items-start gap-4 md:grid-cols-2">
        {groups.map((group, i) => {
          const rows = visible.filter((r) => r.section === group);
          return (
            <section
              key={group}
              className="bg-card min-w-0 overflow-hidden rounded-2xl border"
            >
              <h3
                className={
                  "flex items-center justify-between gap-3 px-4 py-3 font-semibold " +
                  (i % 2 ? "bg-orange-400/15" : "bg-emerald-500/15")
                }
              >
                <span className="wrap-anywhere">{group}</span>
                <span className="bg-background rounded-full px-2 py-1 text-xs">
                  {rows.filter((r) => r.done).length}/{rows.length}
                </span>
              </h3>
              <div className="divide-y px-3">
                {rows.map((r) => (
                  <div key={r.id} className="flex items-center">
                    <label className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2">
                      <input
                        type="checkbox"
                        className="size-5 shrink-0 accent-emerald-600"
                        checked={r.done}
                        disabled={!edit}
                        onChange={(e) =>
                          save({
                            op: "check",
                            item: r.id,
                            checked: e.target.checked,
                          })
                        }
                      />
                      <span
                        className={
                          "text-sm wrap-anywhere " +
                          (r.done ? "text-muted-foreground line-through" : "")
                        }
                      >
                        {r.label}
                        {r.note && (
                          <small className="text-muted-foreground block text-xs">
                            {r.note}
                          </small>
                        )}
                      </span>
                    </label>
                    {edit && (
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={"Quitar " + r.label}
                        className="text-muted-foreground hover:text-destructive p-3"
                        onClick={() =>
                          confirm("¿Quitar «" + r.label + "»?") &&
                          save({ op: "remove", item: r.id })
                        }
                      >
                        <X size={16} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>
      {!visible.length && (
        <p className="text-muted-foreground text-center">
          Todavía no hay pendientes en la lista.
        </p>
      )}
      {edit && (
        <div className="text-muted-foreground flex flex-wrap justify-center gap-4 text-sm">
          {count > 0 && (
            <button
              disabled={busy}
              onClick={() =>
                confirm("¿Quitar los pendientes completados?") &&
                save({ op: "clear" })
              }
            >
              Quitar los completados
            </button>
          )}
          {entries.some((r) => r.original) && (
            <button
              disabled={busy}
              onClick={() =>
                confirm(
                  "¿Restaurar la lista original? Se eliminarán los añadidos y se desmarcará todo.",
                ) && save({ op: "reset" })
              }
            >
              Restaurar lista original
            </button>
          )}
        </div>
      )}
    </div>
  );
}
