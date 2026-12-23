import { expect, it } from "vitest";
import { distribute, planSchema, ticketLines, type Plan } from "./plan";
const people = ["Yo", "Robin", "Fer"].map((name) => ({ name, guest: false }));
it("cuadra el ticket de cinco personas con propina global", () => {
  const prices = [895, 295, 895, 350, 895, 295, 950, 295, 1125, 295];
  const r = distribute({
    people: [...people, ...people.slice(0, 2)],
    tip: 10,
    lines: prices.map((cents, i) => ({
      name: "Consumo",
      cents,
      owners: [Math.floor(i / 2)],
    })),
  });
  expect(r.total).toBe(6919);
  expect(r.shares.reduce((n, x) => n + x.total, 0)).toBe(6919);
});
it("divide un combo y cubre a la persona invitada sin perder centavos", () => {
  const p: Plan = {
    people: [people[0], people[1], { ...people[2], guest: true }],
    tip: 0,
    lines: [
      { name: "Combo", cents: 999, owners: [1, 0] },
      { name: "Postre", cents: 301, owners: [2] },
    ],
  };
  const r = distribute(p);
  expect(r.shares.map((x) => x.total)).toEqual([651, 649, 0]);
  expect(r.shares[2].items[0].base).toBe(301);
  expect(
    planSchema.safeParse({ ...p, lines: [{ ...p.lines[0], owners: [] }] })
      .success,
  ).toBe(false);
  expect(
    planSchema.safeParse({ ...p, lines: [{ ...p.lines[0], owners: [0, 0] }] })
      .success,
  ).toBe(false);
});
it("lee precios por renglón sin duplicar totales ni propina", () => {
  expect(
    ticketLines(
      "2 Tacos 3.00 6.00\nSoda $2,95\nSUB TOTAL 8.95\nPropina 0.90\nTotal 9.85",
    ).map((l) => l.cents),
  ).toEqual([600, 295]);
});
