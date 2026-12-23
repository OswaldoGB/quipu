import { z } from "zod";
const ids = z
  .array(z.number().int().min(0).max(29))
  .max(30)
  .refine((a) => new Set(a).size === a.length);
export const planSchema = z
  .object({
    people: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(40),
          guest: z.boolean(),
        }),
      )
      .min(2)
      .max(30),
    tip: z.number().min(0).max(100),
    fixedTip: z.number().int().min(0).max(100000000000).optional(),
    lines: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(120),
          cents: z.number().int().positive().max(100000000000),
          owners: ids,
          quantity: z.number().int().positive().max(100000).optional(),
          units: z
            .array(z.number().int().nonnegative().max(100000))
            .max(30)
            .optional(),
        }),
      )
      .min(1)
      .max(100),
  })
  .superRefine((p, ctx) => {
    if (
      p.people[0]?.guest ||
      new Set(p.people.map((x) => x.name.toLowerCase())).size !==
        p.people.length ||
      p.lines.some(
        (x) =>
          x.cents % (x.quantity ?? 1) !== 0 ||
          (x.units
            ? x.units.length > p.people.length ||
              x.units.reduce((a, b) => a + b, 0) !== (x.quantity ?? 1)
            : !x.owners.length || x.owners.some((i) => !p.people[i])),
      )
    )
      ctx.addIssue({ code: "custom", message: "Revisa participantes e ítems" });
  });
export type Plan = z.infer<typeof planSchema>;
function part(total: number, n: number, i: number) {
  return Math.floor(total / n) + (i < total % n ? 1 : 0);
}
export function distribute(p: Plan) {
  const shares = p.people.map(({ name, guest }) => ({
    name,
    guest,
    items: [] as { name: string; base: number; tip: number }[],
    gift: 0,
    total: 0,
  }));
  let subtotal = 0,
    tip = 0;
  const full = p.lines.reduce((s, l) => s + l.cents, 0);
  for (const line of p.lines) {
    subtotal += line.cents;
    const extra =
      Math.round(
        p.fixedTip === undefined
          ? (subtotal * p.tip) / 100
          : (subtotal / (full || 1)) * p.fixedTip,
      ) - tip;
    tip += extra;
    const quantity = line.quantity ?? 1;
    const owners = line.units
      ? line.units.flatMap((v, id) => (v ? [id] : []))
      : [...line.owners].sort((a, b) => a - b);
    let assigned = 0;
    owners.forEach((id, i) => {
      const count = line.units?.[id] ?? 0;
      const base = line.units
        ? Math.round((line.cents * count) / (quantity || 1))
        : part(line.cents, owners.length, i);
      const fee = line.units
        ? Math.round((extra * (assigned + count)) / (quantity || 1)) -
          Math.round((extra * assigned) / (quantity || 1))
        : part(extra, owners.length, owners.length - 1 - i);
      assigned += count;
      const units = line.units ? count : quantity;
      const label = units > 1 ? units + "x " : "";
      shares[id].items.push({
        name:
          label +
          line.name +
          (!line.units && owners.length > 1 ? " (compartido)" : ""),
        base,
        tip: fee,
      });
      shares[id].total += base + fee;
    });
  }
  const payers = shares.filter((x) => !x.guest);
  const gift = shares.reduce((s, x) => (x.guest ? s + x.total : s), 0);
  shares.filter((x) => x.guest).forEach((x) => (x.total = 0));
  payers.forEach((x, i) => {
    x.gift = part(gift, payers.length, i);
    x.total += x.gift;
  });
  return { shares, subtotal, tip, total: subtotal + tip };
}
// Guest consumption is informational only. Their collectible total remains zero.
export function displayCents(share: ReturnType<typeof distribute>["shares"][number]) {
  return share.guest
    ? share.items.reduce((sum, item) => sum + item.base + item.tip, 0)
    : share.total;
}

// Keep the printed amount as the default. Only suggest alternatives supported by
// a unit price or another occurrence and a matching printed subtotal.
export function readTicket(text: string) {
  const rows = text.split(/\r?\n/).map((s) => s.trim());
  let subtotal: number | undefined,
    total: number | undefined,
    tip: number | undefined;
  let free = 0,
    footer = false;
  const products: {
    name: string;
    quantity: number;
    printed: number;
    unit?: number;
    uncertain: boolean;
  }[] = [];
  for (const raw of rows) {
    const m = raw.match(/^(.+?)\s+\$?\s*(\d{1,7})([., ]?)\s*(\d{2})\s*$/);
    if (!m) continue;
    let name = m[1].trim();
    const printed = Number(m[2]) * 100 + Number(m[4]);
    if (/^(?:sub.?[to]?[ot]?tal|sub.?otal|consumo)\b/i.test(name)) {
      subtotal = printed;
      footer = true;
      continue;
    }
    if (/^(?:pr[o0]pina|p[a-z]{2,4}ina|servicio|tip)\b/i.test(name)) {
      tip = printed;
      footer = true;
      continue;
    }
    if (/^(?:t[o0u]tal|[ij]utal|total a pagar)\b/i.test(name)) {
      total = printed;
      footer = true;
      continue;
    }
    if (
      footer ||
      /\b(total|consumo|propina|servicio|iva|cambio|efectivo|tarjeta|descuento[s]?|vuelto|saldo|impuesto|pago|recibido|mesa|cliente|fecha|cuenta|orden|factura|caja|tel)\b/i.test(
        name,
      )
    )
      continue;
    const q = name.match(/^(\d{1,3}|[AIl|])\s*(?:[xX×]\s*|\s+)/);
    if (!q && (!m[3] || m[3] === " ")) continue;
    let quantity = Number(q?.[1]) || 1;
    if (q) name = name.slice(q[0].length);
    const unitMatch = name.match(/(?:\s+|[@$©])([0-9]{1,6})[.,](\d\d)$/);
    let unit: number | undefined;
    if (unitMatch) {
      const digits = unitMatch[1];
      const price = Number(digits) * 100 + Number(unitMatch[2]);
      const short = Number(digits.slice(1)) * 100 + Number(unitMatch[2]);
      unit =
        digits.length > 1 &&
        Math.abs(short * quantity - printed) <
          Math.abs(price * quantity - printed)
          ? short
          : price;
      name = name.slice(0, unitMatch.index);
    } else name = name.replace(/[@©A-Z]?\d*[.,]\d\d$/i, "");
    name = name
      .replace(/^[^a-záéíóúñ]+/i, "")
      .trim()
      .slice(0, 120);
    if (!name) continue;
    if (!printed) {
      free++;
      continue;
    }
    if (printed % quantity !== 0 && unit === undefined) quantity = 1;
    products.push({
      name,
      quantity,
      printed,
      unit,
      uncertain: !/[.,]/.test(m[3]) || (!!q && !Number(q[1])),
    });
  }
  const sum = products.reduce((n, l) => n + l.printed, 0);
  const proposed = products.map((l) => {
    const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
    const same = products.find(
      (o) =>
        o !== l &&
        (key(o.name) === key(l.name) ||
          (key(l.name).length >= 12 &&
            key(l.name).slice(0, 7) === key(o.name).slice(0, 7) &&
            Math.abs(key(l.name).length - key(o.name).length) <= 2)) &&
        o.printed % o.quantity === 0 &&
        !o.uncertain,
    );
    const candidate =
      (l.unit ?? (same ? same.printed / same.quantity : 0)) * l.quantity;
    return candidate > 0 &&
      Math.abs(l.printed - candidate) <= Math.max(100, l.printed * 0.15)
      ? candidate
      : l.printed;
  });
  const reconcile =
    subtotal !== undefined &&
    sum !== subtotal &&
    proposed.reduce((a, b) => a + b, 0) === subtotal;
  const review: number[] = [];
  const lines: Plan["lines"] = products.map((l, i) => {
    const cents = reconcile ? proposed[i] : l.printed;
    if (
      l.uncertain ||
      cents !== l.printed ||
      (l.unit !== undefined && l.unit * l.quantity !== cents) ||
      cents % l.quantity
    )
      review.push(i);
    return {
      name: l.name,
      cents,
      quantity: cents % l.quantity ? 1 : l.quantity,
      owners: [],
    };
  });
  return { lines, review, subtotal, total, tip, free, reconcile };
}
export function ticketLines(text: string) {
  return readTicket(text).lines;
}
