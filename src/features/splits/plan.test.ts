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
import { readTicket } from "./plan";
it("reparte tres unidades entre dos personas y prorratea una propina fija", () => {
  const p: Plan = {
    people,
    tip: 10,
    fixedTip: 100,
    lines: [
      { name: "Soda", cents: 897, quantity: 3, units: [2, 1, 0], owners: [] },
    ],
  };
  expect(planSchema.safeParse(p).success).toBe(true);
  expect(distribute(p).shares.map((x) => x.total)).toEqual([665, 332, 0]);
  expect(distribute({ ...p, fixedTip: 0 }).total).toBe(897);
  expect(distribute({ ...p, fixedTip: undefined }).total).toBe(987);
  for (const units of [
    [1, 1],
    [2, 2],
    [1, 1, 0, 1],
  ])
    expect(
      planSchema.safeParse({ ...p, lines: [{ ...p.lines[0], units }] }).success,
    ).toBe(false);
});
it("lee cantidades, refills sin costo y propina fija de una precuenta", () => {
  const ticket = readTicket(
    "3 Bebida @2.99 8.97\n2 Refill 0.00 0.00\n1 Plato 813.99 13.39\nSUBTOTAL 22.96\nPropina sugerida 1.00\nTOTAL 23.96",
  );
  expect(ticket.lines.map((l) => [l.quantity, l.cents])).toEqual([
    [3, 897],
    [1, 1399],
  ]);
  expect(ticket.review).toContain(1);
  expect(ticket.free).toBe(1);
  expect(ticket.tip).toBe(100);
  expect(ticket.total).toBe(2396);
  expect(ticket.subtotal).toBe(2296);
});
it("mantiene la cifra leída cuando la corrección no está respaldada por el subtotal", () => {
  const t = readTicket("1 Plato 13.99 13.39\nSUBTOTAL 14.00");
  expect(t.lines[0].cents).toBe(1339);
  expect(t.reconcile).toBe(false);
});
it("muestra la cantidad solo cuando hay varias unidades", () => {
  const result = distribute({
    people, tip: 0,
    lines: [{ name: "Soda", quantity: 3, units: [1, 2, 0], cents: 897, owners: [] }],
  });
  expect(result.shares[0].items[0].name).toBe("Soda");
  expect(result.shares[1].items[0].name).toBe("2x Soda");
});
import { displayCents } from "./plan";
it("muestra el consumo con propina de cada invitado sin volver a cobrarlo", () => {
  const { shares } = distribute({
    people: people.map((p,i)=>({...p,guest:i>0})), tip:10,
    lines: [{name:"Cena",cents:1000,owners:[1]},{name:"Soda",cents:200,owners:[2]}]
  });
  expect(shares.map(displayCents)).toEqual([1320,1100,220]);
  expect(shares.map(s=>s.total)).toEqual([1320,0,0]);
});
