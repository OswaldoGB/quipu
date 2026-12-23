"use client";
import { useState } from "react";
import { Camera, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { distribute, planSchema, ticketLines, type Plan } from "./plan";
import { MoneyInput } from "@/components/ui/money-input";
import type { PurchaseItem } from "../transactions/purchase-items";
import { formatUSD } from "@/lib/format";
const field = "min-w-0 w-full rounded-lg border bg-background p-2 text-sm";
const empty = () => ({ name: "", cents: 0, owners: [] as number[] });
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
              cents: i.unitCents * i.quantity,
              owners: [],
            }))
          : [empty()],
      },
  );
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
        const text = (await worker.recognize(canvas)).data.text;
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
  const detected = ticketLines(raw);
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
          <p>
            Revisa la lectura. Usa una línea por ítem con el precio al final.
          </p>
          <textarea
            aria-label="Texto del ticket"
            className={field}
            rows={5}
            value={raw}
            onChange={(e) => preview(e.target.value)}
          />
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
                lines: [...lines.filter((l) => l.name || l.cents), ...detected],
              });
              preview("");
            }}
          >
            Añadir {detected.length} ítems detectados
          </button>
        </div>
      )}
      <p className="text-muted-foreground text-xs">
        Usa el precio total de cada renglón antes de propina. Selecciona varias
        personas para compartir un plato.
      </p>
      {lines.map((l, i) => (
        <div key={i} className="grid gap-2 rounded-xl border p-2">
          <div className="grid grid-cols-[1fr_6rem_auto] items-center gap-1">
            <input
              className={field}
              aria-label={"Ítem " + (i + 1)}
              placeholder="Plato o bebida"
              maxLength={120}
              value={l.name}
              onChange={(e) => line(i, { name: e.target.value })}
            />
            <MoneyInput
              className={field+" h-10 pl-1! pr-9!"}
              aria-label={"Precio " + (i + 1)}
              type="number"
              inputMode="decimal"
              min="0.01"
              step=".01"
              placeholder="$0.00"
              value={l.cents / 100 || ""}
              onChange={(e) =>
                line(i, { cents: Math.round(Number(e.target.value) * 100) })
              }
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
        <label className="flex items-center gap-2">
          Propina (%)
          <input
            type="number"
            step=".01"
            min="0"
            max="100"
            className="bg-background w-20 rounded-lg border p-2"
            value={tip}
            onChange={(e) => set({ ...plan, tip: Number(e.target.value) })}
          />
          <span className="ml-auto">{formatUSD(result.tip / 100)}</span>
        </label>
        {result.shares.map((s, i) => (
          <div key={i} className="flex justify-between gap-2">
            <span className="break-all">
              {s.name}
              {s.guest ? " · Invitado" : ""}
            </span>
            <strong>{formatUSD(s.total / 100)}</strong>
          </div>
        ))}
        {!planSchema.safeParse(plan).success && (
          <p className="text-xs">
            Completa los nombres sin repetir y asigna cada ítem con su precio.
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
