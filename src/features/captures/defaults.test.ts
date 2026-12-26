import { expect, it } from "vitest";
import { categoryFor, resolveAccount } from "./defaults";
import { accountSchema } from "../accounts/schemas";
const card = {
  id: "main",
  type: "credit_card" as const,
  institution: "bac",
  name: "Walmart",
  card_last_four: "1111",
  extension_last_four: "0123",
  is_archived: false,
};
const draft = {
  kind: "purchase" as const,
  source: "sms" as const,
  last4: "0123",
  bank: "BAC",
  cents: 123,
  merchant: "Tienda",
  occurred: "2026-12-24",
  clock: "08:00:00",
};
it("maps additional and primary purchases to a single line", () => {
  expect(resolveAccount(draft, [card])).toMatchObject({
    id: "main",
    note: expect.stringContaining("Extensión"),
  });
  expect(resolveAccount({ ...draft, last4: "1111" }, [card])?.id).toBe("main");
  expect(resolveAccount({ ...draft, bank: "Google Wallet" }, [card])?.id).toBe(
    "main",
  );
});
it("avoids ambiguous and archived lines and warns on bank-only suggestions", () => {
  expect(
    resolveAccount(draft, [card, { ...card, id: "second" }]),
  ).toBeUndefined();
  expect(
    resolveAccount(draft, [{ ...card, is_archived: true }]),
  ).toBeUndefined();
  expect(resolveAccount({ ...draft, last4: "9999" }, [card])?.note).toContain(
    "no coincide",
  );
  expect(
    resolveAccount({ ...draft, bank: "Cuscatlán" }, [card]),
  ).toBeUndefined();
});
it("only suggests a consistent merchant category", () => {
  const row = {
    purchase_place: "Tienda",
    description: "Cena",
    category_id: "1",
  };
  expect(categoryFor("TIENDA.", [row])).toBe("1");
  expect(
    categoryFor("Tienda", [row, { ...row, category_id: "2" }]),
  ).toBeUndefined();
});
it("accepts leading zeroes but rejects repeated and full numbers", () => {
  const input = {
    ...card,
    opening_balance: "0",
    icon: "wallet",
    color: "#122345",
    credit_limit: "300",
    statement_closing_day: "7",
    payment_due_day: "30",
  };
  expect(accountSchema.parse(input).extension_last_four).toBe("0123");
  for (const extension_last_four of ["1111", "1234567890123456"])
    expect(
      accountSchema.safeParse({ ...input, extension_last_four }).success,
    ).toBe(false);
});
