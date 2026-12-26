export type Capture = {
  id: string;
  source: "gmail" | "wallet" | "sms";
  bank: string;
  peer_bank?: string | null;
  kind: "incoming" | "outgoing" | "purchase";
  merchant: string;
  last4: string | null;
  cents: number;
  occurred: string;
  clock: string;
};
export type Draft = Omit<Capture, "id">;
export function parseAlert(
  source: Capture["source"],
  raw: string,
  received = new Date(),
): Draft | null {
  const text = raw.replace(/\s+/g, " ").trim();
  if (
    !text ||
    /\b(otp|pin|cvv|contrase[nñ]a|c[oó]digo|clave|rechazad[ao]|denegad[ao]|revers[ao]|no aprobad[ao]|declinad[ao]|fallida|verification|password)\b/i.test(
      text,
    ) ||
    /(?:\d[ -]?){13,19}/.test(text)
  )
    return null;
  let peer_bank: string | undefined;
  let bank = "",
    merchant = "",
    amount = "",
    last4: string | null = null,
    kind: Draft["kind"] = "purchase";
  const date = text.match(
    /\b(\d{4}|\d{2})[-/](\d{2})[-/](\d{4}|\d{2})[ -](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i,
  );
  let occurred = "",
    clock = "";
  if (source === "wallet") {
    const match = text.match(
      /^(.{1,100}?)\s+(?:USD|\$)\s*([\d,.]+)\s+(?:with|con)\s+.{1,70}?[•*·x]{2,}\s*(\d{4})$/i,
    );
    if (!match) return null;
    [, merchant, amount, last4] = match;
    bank = "Google Wallet";
    const local = new Date(received.getTime() - 6 * 3600000).toISOString();
    occurred = local.slice(0, 10);
    clock = local.slice(11, 19);
  } else {
    if (!date) return null;
    const [, a, b, c, h, m, s, ampm] = date;
    occurred = a.length === 4 ? [a, b, c].join("-") : [c, b, a].join("-");
    const hour = ampm
      ? (Number(h) % 12) + (ampm.toLowerCase() === "pm" ? 12 : 0)
      : Number(h);
    clock = String(hour).padStart(2, "0") + ":" + m + ":" + (s || "00");
    const stamp = new Date(occurred + "T" + clock + "Z");
    if (
      !Number.isFinite(stamp.getTime()) ||
      stamp.toISOString().slice(0, 10) !== occurred ||
      hour > 23
    )
      return null;
    const before = text.slice(0, date.index).trim();
    const card = before.match(
      /(?:cr[eé]dito|adicional|titular|terminada en|[x*]{2,}|^)\s*(\d{4})\b/i,
    );
    last4 = card?.[1] ?? null;
    if (/transfer365/i.test(text)) {
      const transfer = before.match(/por\s*(?:USD|\$)\s*([\d,.]+)/i);
      if (
        !transfer ||
        !/(?:aplicada|completada|has recibido un abono)/i.test(text)
      )
        return null;
      const transferNotice =
        (source === "gmail" ||
          (source === "sms" &&
            before.startsWith("Transfer365 Cuscatlán recibida Otro "))) &&
        before.match(
          /^Transfer365 (MultiMoney|Cuscatlán) (enviada|recibida) (Banco Agrícola|BAC|Cuscatlán|MultiMoney|Otro) por USD /,
        );
      if (transferNotice) {
        bank = transferNotice[1];
        if (transferNotice[3] !== "Otro") peer_bank = transferNotice[3];
        kind = transferNotice[2] === "recibida" ? "incoming" : "outgoing";
      } else {
        bank = /\bBAC:/i.test(text) ? "BAC" : "MultiMoney";
        if (bank === "MultiMoney" && /recibido/i.test(text)) {
          if (/Banco Cuscatl[aá]n/i.test(text)) peer_bank = "Cuscatlán";
          if (/Banco Agr[ií]cola/i.test(text)) peer_bank = "Banco Agrícola";
        }
        if (/recibido/i.test(text)) kind = "incoming";
        else if (/enviado|su op\.\s*transfer365/i.test(text)) kind = "outgoing";
        else return null;
      }
      amount = transfer[1];
      merchant =
        kind === "incoming" ? "Transfer365 recibida" : "Transfer365 enviada";
      last4 = null;
    } else if (/comercio\s+monto\s+fecha/i.test(before)) {
      if (!/\baprobada\b/i.test(text)) return null;
      const bac = before.match(
        /comercio\s+monto\s+fecha y hora\s+(.{1,120}?)\s+(?:USD|\$)?\s*([\d,.]+)$/i,
      );
      if (!bac) return null;
      [, merchant, amount] = bac;
      bank = "BAC";
    } else {
      const purchase = before.match(
        /(?:por|compra)\s*USD\s*([\d,.]+)\s+en\s+(.+?)$/i,
      );
      if (!purchase || !/compra/i.test(before)) return null;
      [, amount, merchant] = purchase;
      bank = /cuscatl[aá]n/i.test(before)
        ? "Cuscatlán"
        : /ha realizado una compra por USD/i.test(before)
          ? "Banco Agrícola"
          : "BAC";
      merchant = merchant
        .replace(/(?:\.?\s*fecha\/hora:|\s+el(?: d[ií]a)?)$/i, "")
        .trim();
    }
    if (kind === "purchase" && !last4) return null;
  }
  if (
    !/^(?:\d{1,9}|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(amount) ||
    !merchant ||
    merchant.length > 120 ||
    /https?:|@|\d{8,}/i.test(merchant)
  )
    return null;
  const cents = Math.round(Number(amount.replaceAll(",", "")) * 100);
  if (!cents) return null;
  return {
    bank,
    peer_bank,
    merchant,
    kind,
    source,
    last4,
    cents,
    occurred,
    clock,
  };
}
export function similar(a: Draft, b: Draft) {
  if (a.cents !== b.cents || a.last4 !== b.last4 || a.occurred !== b.occurred)
    return false;
  const clean = (m: string) => m.toLowerCase().replace(/[^a-z0-9]/g, "");
  return (
    a.kind !== "purchase" ||
    clean(a.merchant).startsWith(clean(b.merchant)) ||
    clean(b.merchant).startsWith(clean(a.merchant))
  );
}
