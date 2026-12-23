"use client";
import { useState } from "react";
import { prepareReceipt } from "./receipt";
import { Camera, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { distribute, displayCents, planSchema, readTicket, type Plan } from "./plan";
import { MoneyInput } from "@/components/ui/money-input";
import type { PurchaseItem } from "../transactions/purchase-items";
import { formatUSD } from "@/lib/format";
const field = "min-w-0 w-full rounded-lg border bg-background p-2 text-sm";
const empty = () => ({
  quantity: 1,
  name: "",
  cents: 0,
  owners: [] as number[],
});
export function SplitEditor({
  initial,
  existing,
  onTotal,
}: {
  initial?: Plan;
  existing: PurchaseItem[];
  onTotal: (n: number) => void;
}) {
  const [plan, set] = useState<Plan>(
    () =>
      initial ?? {
        people: [
          { name: "Yo", guest: false },
          { name: "", guest: false },
        ],
        tip: 10,
        lines: existing.length
          ? existing.map((i) => ({
              name: i.name,
              quantity: i.quantity,
              cents: i.unitCents * i.quantity,
              owners: [],
            }))
          : [empty()],
      },
  );
  const [expected, setExpected] = useState<number>();
  const [busy, loading] = useState(false);
  const [raw, preview] = useState("");
  const { people, tip, lines } = plan;
  const result = distribute(plan);
  function line(i: number, patch: Partial<Plan["lines"][number]>) {
    set({
      ...plan,
      lines: lines.map((x, j) => (i === j ? { ...x, ...patch } : x)),
    });
  }
  function person(i: number, patch: Partial<Plan["people"][number]>) {
    set({
      ...plan,
      people: people.map((x, j) => (i === j ? { ...x, ...patch } : x)),
    });
  }
  async function scan(file: File) {
    loading(true);
    try {
      const { createWorker, PSM } = await import("tesseract.js");
      const root = location.origin + "/ocr";
      const worker = await createWorker("spa", 1, {
        workerPath: root + "/worker.min.js",
        workerBlobURL: false,
        corePath: root + "/tesseract-core-lstm.wasm.js",
        langPath: root,
      });
      try {
        await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
        const img = await createImageBitmap(file);
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 2400 / Math.max(img.width, img.height));
        canvas.width = img.width * scale;
        canvas.height = img.height * scale;
        canvas
          .getContext("2d")!
          .drawImage(img, 0, 0, canvas.width, canvas.height);
        img.close();
        const enhanced = prepareReceipt(canvas);
        let text = (await worker.recognize(enhanced)).data.text;
        if (enhanced !== canvas && !readTicket(text).lines.length)
          text = (await worker.recognize(canvas)).data.text;
        preview(text);
        if (!text.trim())
          toast.error(
            "No se distinguió el texto. Prueba otra foto o agrega los ítems a mano.",
          );
      } finally {
        await worker.terminate();
      }
    } catch {
      toast.error("No se pudo leer el ticket. Prueba con una foto JPG o PNG.");
    } finally {
      loading(false);
    }
  }
  const ticket = readTicket(raw);
  const detected = ticket.lines;
  const scanned = detected.reduce((s, l) => s + l.cents, 0);
  const tipCents = ticket.tip;
  const delta =
    ticket.total !== undefined && tipCents !== undefined
      ? ticket.total - scanned - tipCents
      : ticket.subtotal !== undefined
        ? ticket.subtotal - scanned
        : undefined;
  return (
    <div className="mt-3 grid min-w-0 grid-cols-1 gap-3 text-sm">
      <input type="hidden" name="split_plan" value={JSON.stringify(plan)} />
      <p className="text-muted-foreground text-xs">
        Tu parte ya está pagada. Marca como invitado a quien no le vas a cobrar.
      </p>
      {people.map((p, i) => (
        <div key={i} className="flex items-center gap-2">
          <input
            className={field}
            maxLength={40}
            aria-label={i ? "Participante " + (i + 1) : "Tu nombre"}
            placeholder={i ? "Nombre" : "Tu nombre"}
            value={p.name}
            onChange={(e) => person(i, { name: e.target.value })}
          />
          {i === 0 ? (
            <span className="shrink-0 text-xs">Tú · pagaste</span>
          ) : (
            <>
              <label className="flex items-center gap-1 text-xs">
                <input
                  type="checkbox"
                  checked={p.guest}
                  onChange={(e) => person(i, { guest: e.target.checked })}
                />
                Invitado
              </label>
              <button
                type="button"
                aria-label="Quitar participante"
                disabled={people.length <= 2}
                className="p-1 disabled:opacity-30"
                onClick={() =>
                  set({
                    ...plan,
                    people: people.filter((_, j) => j !== i),
                    lines: lines.map((l) => ({
                      ...l,
                      units: l.units?.filter((_, index) => index !== i),
                      owners: l.owners
                        .filter((j) => j !== i)
                        .map((j) => (j > i ? j - 1 : j)),
                    })),
                  })
                }
              >
                <X size={16} />
              </button>
            </>
          )}
        </div>
      ))}
      <button
        type="button"
        className="text-primary flex items-center gap-1"
        disabled={people.length >= 30}
        onClick={() =>
          set({ ...plan, people: [...people, { name: "", guest: false }] })
        }
      >
        <Plus size={16} />
        Añadir participante
      </button>
      {people.some((p) => p.guest) && (
        <p className="bg-primary/10 rounded-lg p-2 text-xs">
          El consumo de los invitados, incluida su propina, se divide por igual
          entre quienes pagan.
        </p>
      )}
      <label className="bg-muted flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed p-3">
        <Camera size={18} />
        {busy ? "Leyendo en tu dispositivo…" : "Leer foto del ticket"}
        <input
          className="sr-only"
          type="file"
          accept="image/*"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void scan(f);
            e.target.value = "";
          }}
        />
      </label>
      {raw && (
        <div className="grid gap-2">
          <div className="bg-muted grid gap-1 rounded-lg p-3 text-xs">
            <strong>Consumo leído {formatUSD(scanned / 100)}</strong>
            {ticket.subtotal !== undefined && (
              <span>Subtotal impreso {formatUSD(ticket.subtotal / 100)}</span>
            )}
            {tipCents !== undefined && (
              <span>
                Propina del ticket {formatUSD(tipCents / 100)} · Se usará como
                monto fijo
              </span>
            )}
            {ticket.total !== undefined && (
              <span>Total impreso {formatUSD(ticket.total / 100)}</span>
            )}
            {delta !== undefined && (
              <strong className={delta ? "text-destructive" : "text-income"}>
                {delta
                  ? "Diferencia " + formatUSD(delta / 100)
                  : "Los importes cuadran"}
              </strong>
            )}
            {ticket.free > 0 && (
              <span>{ticket.free} filas sin costo omitidas</span>
            )}
            {ticket.reconcile && (
              <p>
                Se proponen correcciones según precios unitarios y productos
                repetidos. Verifica las filas marcadas.
              </p>
            )}
          </div>
          <div className="max-h-52 overflow-y-auto rounded-lg border p-2">
            {detected.map((l, i) => (
              <div
                key={i}
                className="flex justify-between gap-2 border-b py-1 text-xs last:border-0"
              >
                <span className="break-all">
                  {ticket.review.includes(i) && (
                    <strong className="text-warning">Revisar · </strong>
                  )}
                  {l.quantity} × {l.name}
                </span>
                <strong>{formatUSD(l.cents / 100)}</strong>
              </div>
            ))}
            {!detected.length && (
              <p>
                No se detectaron precios. Corrige el texto o agrega los ítems a
                mano.
              </p>
            )}
          </div>
          <details>
            <summary className="cursor-pointer text-xs">
              Corregir texto leído
            </summary>
            <textarea
              aria-label="Texto del ticket"
              className={field}
              rows={5}
              value={raw}
              onChange={(e) => preview(e.target.value)}
            />
          </details>
          <button
            type="button"
            className="text-muted-foreground text-xs"
            onClick={() => preview("")}
          >
            Descartar lectura
          </button>
          <button
            type="button"
            className="text-primary"
            disabled={
              !detected.length ||
              detected.length + lines.filter((l) => l.name || l.cents).length >
                100
            }
            onClick={() => {
              set({
                ...plan,
                fixedTip: tipCents ?? plan.fixedTip,
                lines: [...lines.filter((l) => l.name || l.cents), ...detected],
              });
              setExpected(ticket.total);
              preview("");
            }}
          >
            Añadir {detected.length} ítems detectados
          </button>
        </div>
      )}
      <p className="text-muted-foreground text-xs">
        Selecciona varios nombres para dividir el importe por igual o usa «Por
        unidades» para asignar cantidades distintas.
      </p>
      {lines.map((l, i) => (
        <div key={i} className="grid gap-2 rounded-xl border p-2">
          <div className="flex items-center gap-2">
            <input
              className={field}
              aria-label={"Ítem " + (i + 1)}
              placeholder="Plato o bebida"
              maxLength={120}
              value={l.name}
              onChange={(e) => line(i, { name: e.target.value })}
            />
            <button
              type="button"
              aria-label="Eliminar ítem"
              onClick={() =>
                set({ ...plan, lines: lines.filter((_, j) => j !== i) })
              }
            >
              <X size={16} />
            </button>
          </div>
          <div className="grid grid-cols-[1fr_1.6fr_1fr] items-end gap-2 text-xs">
            <label className="grid min-w-0 gap-1">
              Cantidad
              <input
                className={field + " h-10"}
                type="number"
                inputMode="numeric"
                min="1"
                max="100000"
                value={(l.quantity ?? 1) || ""}
                onChange={(e) => {
                  const quantity = Math.max(
                    0,
                    Math.min(100000, Math.trunc(Number(e.target.value))),
                  );
                  line(i, {
                    quantity,
                    cents:
                      Math.round(l.cents / (l.quantity || 1)) * (quantity || 1),
                  });
                }}
              />
            </label>
            <label className="grid min-w-0 gap-1">
              Precio unit.
              <MoneyInput
                className={field + " h-10 pr-9! pl-1!"}
                min="0.01"
                step=".01"
                placeholder="$0.00"
                value={l.cents / (l.quantity || 1) / 100 || ""}
                onChange={(e) =>
                  line(i, {
                    cents:
                      Math.round(Number(e.target.value) * 100) *
                      (l.quantity || 1),
                  })
                }
              />
            </label>
            <div className="min-w-0 text-right">
              Total
              <strong className="flex h-10 items-center justify-end text-sm tabular-nums">
                {formatUSD(l.cents / 100)}
              </strong>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              className="text-primary rounded-lg border p-2"
              onClick={() =>
                line(i, { units: undefined, owners: people.map((_, j) => j) })
              }
            >
              Entre todos
            </button>
            <button
              type="button"
              aria-pressed={!!l.units}
              className="aria-pressed:bg-primary/15 rounded-lg border p-2"
              onClick={() =>
                line(i, {
                  units: l.units ? undefined : [],
                  owners: l.units
                    ? l.units.flatMap((v, j) => (v ? [j] : []))
                    : l.owners,
                })
              }
            >
              {l.units ? "Volver a partes iguales" : "Por unidades"}
            </button>
          </div>
          {l.units ? (
            <div className="grid gap-2">
              {people.map((p, j) => (
                <div className="flex items-center gap-2" key={j}>
                  <span className="min-w-0 flex-1 truncate">
                    {p.name || "Persona " + (j + 1)}
                  </span>
                  {[-1, 1].map((d) => (
                    <button
                      key={d}
                      type="button"
                      className="size-9 rounded-lg border first-of-type:order-1 last-of-type:order-3 disabled:opacity-30"
                      aria-label={(d === 1 ? "Sumar a " : "Restar a ") + (p.name || "Persona " + (j + 1))}
                      disabled={
                        d === -1
                          ? !l.units?.[j]
                          : (l.units ?? []).reduce((a, b) => a + b, 0) >=
                            (l.quantity ?? 1)
                      }
                      onClick={() =>
                        line(i, {
                          units: people.map(
                            (_, n) => (l.units?.[n] ?? 0) + (n === j ? d : 0),
                          ),
                        })
                      }
                    >
                      {d === 1 ? "+" : "−"}
                    </button>
                  ))}
                  <span className="order-2 w-8 text-center">
                    {l.units?.[j] ?? 0}
                  </span>
                </div>
              ))}
              <span
                className="text-muted-foreground text-xs"
                aria-live="polite"
              >
                {l.units.reduce((a, b) => a + b, 0)} de {l.quantity ?? 1}{" "}
                unidades asignadas
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap gap-1">
              {people.map((p, j) => (
                <button
                  type="button"
                  key={j}
                  aria-pressed={l.owners.includes(j)}
                  className="aria-pressed:bg-primary aria-pressed:text-primary-foreground rounded-full border px-3 py-2 text-xs break-all"
                  onClick={() =>
                    line(i, {
                      owners: l.owners.includes(j)
                        ? l.owners.filter((o) => o !== j)
                        : [...l.owners, j],
                    })
                  }
                >
                  {p.name || "Persona " + (j + 1)}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
      <button
        type="button"
        className="text-primary flex items-center gap-1"
        disabled={lines.length >= 100}
        onClick={() => set({ ...plan, lines: [...lines, empty()] })}
      >
        <Plus size={16} />
        Agregar ítem
      </button>
      <div className="bg-muted grid gap-2 rounded-xl p-3">
        <div className="grid grid-cols-2 gap-2">
          <label className="col-span-2 grid gap-1">
            Propina
            <select
              aria-label="Modo de propina"
              className="bg-background min-w-0 rounded-lg border p-2"
              value={plan.fixedTip === undefined ? "percent" : "fixed"}
              onChange={(e) =>
                set({
                  ...plan,
                  fixedTip: e.target.value === "fixed" ? result.tip : undefined,
                })
              }
            >
              <option value="percent">Porcentaje (%)</option>
              <option value="fixed">Monto fijo ($)</option>
            </select>
          </label>
          {plan.fixedTip === undefined ? (
            <input
              aria-label="Porcentaje de propina"
              type="number"
              min="0"
              max="100"
              step=".01"
              className={field}
              value={tip}
              onChange={(e) => set({ ...plan, tip: Number(e.target.value) })}
            />
          ) : (
            <MoneyInput
              aria-label="Monto de propina"
              min={0}
              step=".01"
              value={plan.fixedTip / 100}
              onChange={(e) =>
                set({
                  ...plan,
                  fixedTip: Math.round(Number(e.target.value) * 100),
                })
              }
            />
          )}
          <span className="self-center text-right">
            {formatUSD(result.tip / 100)}
          </span>
        </div>
        <p>Consumo {formatUSD(result.subtotal / 100)}</p>
        {expected !== undefined && expected !== result.total && (
          <p className="text-destructive text-xs">
            Diferencia con el ticket{" "}
            {formatUSD((expected - result.total) / 100)}. Revisa los precios y
            la propina.
          </p>
        )}
        {result.shares.map((s, i) => (
          <div key={i} className="flex justify-between gap-2">
            <span className="break-all">
              {s.name}
              {s.guest ? " · Invitado · No paga" : ""}
            </span>
            <strong className={s.guest ? "bg-background/70 text-muted-foreground rounded-md px-2" : undefined}>
              {formatUSD(displayCents(s) / 100)}
            </strong>
          </div>
        ))}
        {!planSchema.safeParse(plan).success && (
          <p className="text-xs">
            Revisa los nombres, precios y cantidades. Asigna todas las unidades.
          </p>
        )}
        <button
          type="button"
          className="bg-primary text-primary-foreground rounded-lg p-2"
          onClick={() => {
            onTotal(result.total);
            toast.success("Monto actualizado con la propina.");
          }}
        >
          Usar total {formatUSD(result.total / 100)}
        </button>
      </div>
    </div>
  );
}
