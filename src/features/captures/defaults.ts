import type { Draft } from "./parse";
import type { getTransactionOptions } from "../transactions/queries";
const issuers: Record<string, string> = {
  "Banco Agrícola": "banco_agricola",
  BAC: "bac",
  Cuscatlán: "cuscatlan",
};
export function resolveAccount(
  c: Draft,
  accounts: Awaited<ReturnType<typeof getTransactionOptions>>["accounts"],
) {
  const issuer = issuers[c.bank];
  const active = accounts.filter((a) => !a.is_archived);
  if (c.kind !== "purchase") {
    const banks = active.filter(
      (a) =>
        ["checking", "savings"].includes(a.type) &&
        (issuer
          ? a.institution === issuer
          : a.name.toLowerCase().includes(c.bank.toLowerCase())),
    );
    return banks.length === 1 ? { id: banks[0].id, note: "" } : undefined;
  }
  if (!c.last4) return;
  const cards = active.filter(
    (a) =>
      a.type === "credit_card" &&
      (!issuer || a.institution === issuer || a.institution === "other"),
  );
  const exact = cards.filter(
    (a) => a.card_last_four === c.last4 || a.extension_last_four === c.last4,
  );
  if (exact.length === 1) {
    const a = exact[0];
    return {
      id: a.id,
      note:
        a.extension_last_four === c.last4
          ? "Extensión ••" + c.last4 + " · Línea de " + a.name
          : "Titular · " + a.name,
    };
  }
  const suggested = cards.filter((a) => a.institution === issuer);
  if (!exact.length && issuer && suggested.length === 1)
    return {
      id: suggested[0].id,
      note: "Cuenta sugerida por banco. La terminación no coincide. Verifica la tarjeta antes de guardar.",
    };
}
export function categoryFor(
  merchant: string,
  history: {
    purchase_place: string | null;
    description: string | null;
    category_id: string | null;
  }[],
) {
  const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9áéíóúñ]/g, "");
  const key = clean(merchant);
  if (!key) return;
  const ids = new Set(
    history
      .filter((t) => clean(t.purchase_place || t.description || "") === key)
      .map((t) => t.category_id),
  );
  return ids.size === 1 ? ([...ids][0] ?? undefined) : undefined;
}

import type { Capture } from "./parse";
export function pairTransfers(rows: Capture[]) {
  const time = (r: Capture) => Date.parse(r.occurred + "T" + r.clock + "Z");
  const pairs = new Map<string, Capture[]>();
  function add(a: Capture, b: Capture) {
    pairs.set(a.id, [...(pairs.get(a.id) ?? []), b]);
  }
  const incoming = rows.filter((r) => r.kind === "incoming");
  for (const a of rows.filter((r) => r.kind === "outgoing")) {
    for (const b of incoming) {
      if (
        a.cents !== b.cents ||
        a.bank === b.bank ||
        (!a.peer_bank && !b.peer_bank) ||
        (a.peer_bank && a.peer_bank !== b.bank) ||
        (b.peer_bank && b.peer_bank !== a.bank) ||
        !(Math.abs(time(a) - time(b)) <= 600000)
      )
        continue;
      add(a, b);
      add(b, a);
    }
  }
  return rows.flatMap((row) => {
    const hits = pairs.get(row.id);
    const pair =
      hits?.length === 1 && pairs.get(hits[0].id)?.length === 1
        ? hits[0]
        : undefined;
    if (pair && row.kind === "incoming") return [];
    const from = row.kind === "incoming" ? row.peer_bank : row.bank;
    const to =
      row.kind === "incoming" ? row.bank : (pair?.bank ?? row.peer_bank);
    return [
      { ...row, pair, merchant: from && to ? from + " → " + to : row.merchant },
    ];
  });
}
