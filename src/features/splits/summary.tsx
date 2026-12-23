"use client";
import { useRouter } from "next/navigation";
import { Download } from "lucide-react";
import { ActionForm } from "../projects/components/action-form";
import { FormSelect } from "@/components/ui/form-select";
import { formatUSD } from "@/lib/format";
import { distribute, displayCents, type Plan } from "./plan";
import { collectShare } from "./actions";
import { statement } from "./statement";
type Entry = { id: string; name: string };
export function SplitSummary({
  plan,
  transaction,
  accounts,
  categories,
  today,
  canEdit,
  paid,
}: {
  plan: Plan;
  transaction: { id: string; date: string; description: string };
  accounts: Entry[];
  categories: Entry[];
  today: string;
  canEdit: boolean;
  paid: { id: string; split_member: number | null; date: string }[];
}) {
  const router = useRouter();
  const result = distribute(plan);
  const collected = new Set(paid.map((p) => p.split_member ?? -1));
  const pending = result.shares.reduce(
    (n, s, i) => (i && !collected.has(i) ? n + s.total : n),
    0,
  );
  return (
    <section className="bg-card grid min-w-0 gap-3 rounded-2xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Cuenta repartida</h2>
        <button
          type="button"
          className="text-primary flex items-center gap-2 text-sm"
          onClick={() => statement(plan, transaction, collected)}
        >
          <Download size={16} />
          Estado en PNG
        </button>
      </div>
      <p className="text-muted-foreground text-xs">
        Consumo {formatUSD(result.subtotal / 100)} · Propina{" "}
        {plan.fixedTip === undefined ? plan.tip + "%" : ""} (
        {formatUSD(result.tip / 100)})
      </p>
      <p className="text-lg font-semibold">
        Por cobrar {formatUSD(pending / 100)}
      </p>
      {result.shares.map((s, i) => {
        const payment = paid.find((p) => p.split_member === i);
        return (
          <details key={i} className="min-w-0 border-t pt-3">
            <summary className="cursor-pointer text-sm">
              <strong className="break-all">{s.name}</strong> ·{" "}
              <span className={s.guest ? "bg-muted text-muted-foreground rounded-md px-2 py-1" : undefined}>
                {formatUSD(displayCents(s) / 100)}
              </span>{" "}
              <span
                className={payment ? "text-income" : "text-muted-foreground"}
              >
                {i === 0
                  ? "Tu parte"
                  : s.guest
                    ? "Invitado · No paga"
                    : payment
                      ? "Pagó · " + payment.date
                      : s.total
                        ? "Pendiente"
                        : "Sin consumo"}
              </span>
            </summary>
            <div className="my-2 grid gap-1 text-xs">
              {s.items.map((item, j) => (
                <div key={j} className="flex justify-between gap-2">
                  <span className="break-all">{item.name}</span>
                  <span className="shrink-0">
                    {formatUSD(item.base / 100)} + {formatUSD(item.tip / 100)}{" "}
                    propina
                  </span>
                </div>
              ))}
              {s.gift > 0 && (
                <p>Invitación compartida · {formatUSD(s.gift / 100)}</p>
              )}
            </div>
            {payment && (
              <a
                href={"/transactions/" + payment.id}
                className="text-primary text-sm"
              >
                Ver ingreso
              </a>
            )}
            {canEdit && i > 0 && s.total > 0 && !payment && (
              <ActionForm
                action={collectShare}
                onSuccess={() => router.refresh()}
                label={"Registrar cobro de " + formatUSD(s.total / 100)}
                className="grid grid-cols-1 gap-2 text-sm"
              >
                {Object.entries({
                  source: transaction.id,
                  member: i,
                  name: s.name,
                  total: s.total,
                }).map(([name, value]) => (
                  <input key={name} type="hidden" name={name} value={value} />
                ))}
                <FormSelect
                  name="account"
                  placeholder="Cuenta donde recibiste el pago"
                  options={accounts.map((a) => ({
                    value: a.id,
                    label: a.name,
                  }))}
                />
                <FormSelect
                  name="category"
                  placeholder="Categoría del ingreso"
                  options={categories.map((a) => ({
                    value: a.id,
                    label: a.name,
                  }))}
                />
                <label>
                  Fecha del cobro
                  <input
                    className="bg-background w-full rounded-lg border p-2"
                    name="date"
                    type="date"
                    required
                    min={transaction.date}
                    defaultValue={today}
                  />
                </label>
              </ActionForm>
            )}
          </details>
        );
      })}
    </section>
  );
}
