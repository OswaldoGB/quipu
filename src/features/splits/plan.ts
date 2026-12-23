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
    lines: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(120),
          cents: z.number().int().positive().max(100000000000),
          owners: ids,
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
        (x) => !x.owners.length || x.owners.some((i) => !p.people[i]),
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
  for (const line of p.lines) {
    subtotal += line.cents;
    const extra = Math.round((subtotal * p.tip) / 100) - tip;
    tip += extra;
    const owners = [...line.owners].sort((a, b) => a - b);
    owners.forEach((id, i) => {
      const base = part(line.cents, owners.length, i),
        fee = part(extra, owners.length, owners.length - 1 - i);
      shares[id].items.push({ name: line.name, base, tip: fee });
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
export function ticketLines(text: string): Plan["lines"] {
  return text
    .split(/\r?\n/)
    .flatMap((raw) => {
      const m = raw.trim().match(/^(.+?)\s+\$?\s*(\d{1,7})[.,](\d{2})\s*$/);
      if (
        !m ||
        /\b(sub\s*total|total|propina|servicio|iva|cambio|efectivo|tarjeta|descuento|vuelto|saldo|impuesto|pago|recibido)\b/i.test(
          m[1],
        )
      )
        return [];
      const name = m[1].replace(/\s+\$?\d+[.,]\d{2}$/, "").trim();
      const cents = Number(m[2]) * 100 + Number(m[3]);
      return cents && /[a-záéíóúñ]/i.test(name)
        ? [{ name: name.slice(0, 120), cents, owners: [] }]
        : [];
    })
    .slice(0, 100);
}
