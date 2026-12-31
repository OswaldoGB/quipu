"use client";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { MoneyInput } from "@/components/ui/money-input";
import { createClient } from "@/lib/supabase/client";
import { formatUSD } from "@/lib/format";
import type { Database } from "@/lib/supabase/database.types";
import type { Capture } from "./parse";

type Loans = Database["public"]["Functions"]["deposit_loans"]["Returns"];
const money = (cents: number) => formatUSD(cents / 100);
const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

export function DepositDistribution({
  capture,
  accounts,
  initial,
  onSuccess,
}: {
  capture: Capture;
  accounts: { id: string; name: string; type: string; is_archived: boolean }[];
  initial?: string;
  onSuccess: () => void;
}) {
  const eligible = accounts.filter(
    (a) => !a.is_archived && a.type !== "credit_card",
  );
  const [account, setAccount] = useState(
    eligible.find((a) => a.id === initial)?.id ?? "",
  );
  const [loans, setLoans] = useState<Loans | null>();
  const [values, setValues] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    createClient()
      .rpc("deposit_loans", { p_id: capture.id })
      .then(({ data }) => {
        if (live) setLoans(data);
      });
    return () => {
      live = false;
    };
  }, [capture.id, retry]);
  if (loans === undefined)
    return <p role="status">Buscando préstamos pendientes…</p>;
  if (!loans)
    return (
      <button onClick={() => setRetry(retry + 1)}>
        No se pudieron cargar los préstamos. Reintentar
      </button>
    );
  if (!loans.length)
    return (
      <p className="text-muted-foreground text-sm">
        No hay préstamos por cobrar con fecha igual o anterior al abono.
      </p>
    );
  const cents = (id: string) => Math.round(Number(values[id] || 0) * 100);
  const rows = loans.map((l) => {
    const items = l.items.filter((i) => i.pendingCents > 0);
    const parts = items
      .map((i) => ({ loan_item_id: i.id, amount_cents: cents(i.id) }))
      .filter((i) => i.amount_cents > 0);
    const amount = items.length
      ? parts.reduce((s, i) => s + i.amount_cents, 0)
      : cents(l.id);
    return { ...l, items, parts, amount };
  });
  const chosen = rows.filter((r) => r.amount > 0);
  const remaining = capture.cents - chosen.reduce((s, l) => s + l.amount, 0);
  const invalid = rows.some(
    (r) =>
      r.amount > r.balance || r.items.some((i) => cents(i.id) > i.pendingCents),
  );
  const visible = rows.filter((r) =>
    normalize(r.person + " " + r.detail).includes(normalize(search.trim())),
  );
  function input(id: string, name: string, limit: number) {
    const available = Math.max(0, Math.min(remaining + cents(id), limit));
    return (
      <div key={id} className="flex flex-wrap items-center gap-2">
        <span className="min-w-24 flex-1 text-xs wrap-anywhere">
          {name} · {money(limit)}
        </span>
        <MoneyInput
          wrapperClassName="w-32"
          className="bg-background w-full rounded-lg border p-2"
          aria-label={"Abonar a " + name}
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          max={limit / 100}
          placeholder="0.00"
          value={values[id] ?? ""}
          onChange={(e) => setValues({ ...values, [id]: e.target.value })}
        />
        <button
          type="button"
          className="hover:bg-muted rounded-lg border px-2 py-2 text-xs"
          disabled={!available && !cents(id)}
          onClick={() =>
            setValues({
              ...values,
              [id]: cents(id) ? "" : (available / 100).toFixed(2),
            })
          }
        >
          {cents(id) ? "Quitar" : "Asignar"}
        </button>
      </div>
    );
  }
  return (
    <form
      className="grid min-w-0 gap-3 text-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || remaining || invalid || !account || !chosen.length) return;
        setBusy(true);
        try {
          const { error } = await createClient().rpc("apply_deposit", {
            p_id: capture.id,
            p_account: account,
            p_parts: chosen.map((l) => ({
              loan_id: l.id,
              cents: l.amount,
              items: l.parts,
            })),
          });
          if (error) throw error;
          toast.success("Abono distribuido · " + money(capture.cents));
          onSuccess();
        } catch {
          toast.error(
            "No se pudo confirmar el reparto. Vuelve a abrir la captura para revisar los saldos.",
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="grid gap-1">
        Cuenta que recibió el abono
        <select
          className="bg-background w-full rounded-xl border p-2"
          required
          value={account}
          onChange={(e) => setAccount(e.target.value)}
        >
          <option value="">Elige una cuenta</option>
          {eligible.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      <input
        type="search"
        aria-label="Buscar persona o préstamo"
        placeholder="Buscar persona o préstamo"
        className="bg-background rounded-xl border p-2"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div className="max-h-[35dvh] space-y-2 overflow-y-auto overscroll-contain">
        {visible.length === 0 && <p>Sin coincidencias</p>}
        {visible.map((l) => (
          <section key={l.id} className="grid gap-2 rounded-xl border p-3">
            <div className="flex justify-between gap-2">
              <strong>{l.person}</strong>
              {l.amount > 0 && (
                <span className="text-primary">
                  {money(l.amount)}{" "}
                  {l.amount === l.balance ? "· Saldado" : "· Parcial"}
                </span>
              )}
            </div>
            <p className="text-muted-foreground text-xs wrap-anywhere">
              {l.issued} · {l.detail}
            </p>
            {l.items.length
              ? l.items.map((i) => input(i.id, i.name, i.pendingCents))
              : input(l.id, "Pendiente de " + l.person, l.balance)}
          </section>
        ))}
      </div>
      <div
        aria-live="polite"
        className="bg-muted flex flex-wrap justify-between gap-1 rounded-xl p-3"
      >
        <span>Asignado {money(capture.cents - remaining)}</span>
        <strong className={remaining < 0 || invalid ? "text-destructive" : ""}>
          {invalid
            ? "Revisa los saldos"
            : remaining < 0
              ? "Exceso " + money(-remaining)
              : "Falta " + money(remaining)}
        </strong>
      </div>
      {chosen.length > 0 && (
        <p className="text-xs wrap-anywhere">
          {chosen.map((l) => l.person + " " + money(l.amount)).join(" · ")}
        </p>
      )}
      <button
        className="bg-primary text-primary-foreground rounded-xl p-3 disabled:opacity-50"
        disabled={
          busy || remaining !== 0 || invalid || !account || !chosen.length
        }
      >
        {busy ? "Guardando…" : "Confirmar reparto · " + money(capture.cents)}
      </button>
    </form>
  );
}
