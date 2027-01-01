import { useState } from "react";
import { Plus, X } from "lucide-react";
import { FormSelect } from "@/components/ui/form-select";
import { MoneyInput } from "@/components/ui/money-input";
import { formatUSD } from "@/lib/format";
import type { PurchaseItem } from "../purchase-items";

function newRow(key: string, person = "") {
  return { key, person, amount: "", units: {} as Record<string, string> };
}
export function PartialLoans({
  people,
  items,
  amount,
  initialPerson,
}: {
  people: { id: string; name: string }[];
  items: PurchaseItem[];
  amount: number;
  initialPerson: string;
}) {
  const [rows, setRows] = useState(() => [newRow("first", initialPerson)]);
  const prices = rows.map((r) =>
    items.length
      ? items.reduce(
          (sum, i) =>
            sum +
            Math.round(
              (Math.round(Number(r.units[i.id] || 0) * 1000) * i.unitCents) /
                1000,
            ),
          0,
        )
      : Math.round(Number(r.amount) * 100),
  );
  const total = prices.reduce((a, b) => a + b, 0);
  const rest = Math.round(amount * 100) - total;
  const excess = items.find(
    (i) =>
      rows.reduce(
        (n, r) => n + Math.round(Number(r.units[i.id] || 0) * 1000),
        0,
      ) >
      i.quantity * 1000,
  );
  const field = "min-w-0 w-full rounded-lg border bg-background p-2 text-sm";
  return (
    <div className="mt-3 grid gap-3 text-sm">
      <input type="hidden" name="partial_loan" value="on" />
      {items.length > 0 && (
        <p>
          Reparte las unidades entre las personas. Deja en blanco las que son
          tuyas.
        </p>
      )}
      {rows.map((row, index) => {
        const prefix = index ? index + "_" : "";
        function patch(change: Partial<typeof row>) {
          setRows((current) =>
            current.map((r) => (r.key === row.key ? { ...r, ...change } : r)),
          );
        }
        return (
          <fieldset
            key={row.key}
            className="min-w-0 space-y-2 rounded-xl border p-3"
          >
            <legend className="px-1 text-xs font-medium">
              Persona {index + 1} · {formatUSD(prices[index] / 100)}
            </legend>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <FormSelect
                  name="loan_person_id"
                  id={"loan-person-" + index}
                  placeholder="¿Quién te debe?"
                  value={row.person}
                  onValueChange={(person) => patch({ person })}
                  options={people.map((p) => ({
                    value: p.id,
                    label: p.name,
                    disabled: rows.some(
                      (r) => r.key !== row.key && r.person === p.id,
                    ),
                  }))}
                />
              </div>
              {rows.length > 1 && (
                <button
                  type="button"
                  aria-label={"Quitar persona " + (index + 1)}
                  className="hover:bg-muted rounded-lg p-2"
                  onClick={() => setRows(rows.filter((r) => r.key !== row.key))}
                >
                  <X size={16} />
                </button>
              )}
            </div>
            <div className="grid min-w-0 gap-2 sm:grid-cols-2">
              {items.length ? (
                <div className="grid min-w-0 gap-2 sm:col-span-2">
                  {items.map(
                    (i, n) =>
                      i.unitCents > 0 && (
                        <label
                          key={i.id}
                          className="flex items-center justify-between gap-2"
                        >
                          <span className="min-w-0 wrap-anywhere">
                            {i.name || "Ítem " + (n + 1)} · {i.quantity} ×{" "}
                            {formatUSD(i.unitCents / 100)}
                          </span>
                          <input
                            className="bg-background w-24 shrink-0 rounded-lg border p-2"
                            name={prefix + "loan_units_" + i.id}
                            type="number"
                            inputMode="decimal"
                            min="0"
                            max={i.quantity}
                            step="0.001"
                            placeholder="0"
                            value={row.units[i.id] ?? ""}
                            onChange={(e) =>
                              patch({
                                units: { ...row.units, [i.id]: e.target.value },
                              })
                            }
                          />
                        </label>
                      ),
                  )}
                </div>
              ) : (
                <label className="grid min-w-0 gap-1 text-xs">
                  Monto a prestar (USD)
                  <MoneyInput
                    className={field}
                    type="number"
                    name={prefix + "loan_amount"}
                    min="0.01"
                    max={amount || undefined}
                    step="0.01"
                    required
                    inputMode="decimal"
                    value={row.amount}
                    onChange={(e) => patch({ amount: e.target.value })}
                  />
                </label>
              )}
              <label className="grid min-w-0 gap-1 text-xs">
                Cobro previsto (opcional)
                <input name="loan_due" type="date" className={field} />
              </label>
            </div>
          </fieldset>
        );
      })}
      {rows.length < Math.min(100, people.length) && (
        <button
          type="button"
          className="hover:bg-muted flex items-center justify-center gap-2 rounded-xl border border-dashed p-2"
          onClick={() => setRows([...rows, newRow(crypto.randomUUID())])}
        >
          <Plus size={16} />
          Añadir persona
        </button>
      )}
      <div
        aria-live="polite"
        className="bg-muted rounded-xl p-3 text-sm font-medium"
      >
        {excess || rest < 0 ? (
          <span className="text-destructive">
            {excess
              ? "Demasiadas unidades de " + excess.name
              : "El reparto supera la compra por " + formatUSD(-rest / 100)}
          </span>
        ) : (
          <div className="flex flex-wrap justify-between gap-2">
            <span>Me deben {formatUSD(total / 100)}</span>
            <span>Mi parte {formatUSD(rest / 100)}</span>
          </div>
        )}
      </div>
    </div>
  );
}
