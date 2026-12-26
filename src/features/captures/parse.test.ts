import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { parseAlert, similar } from "./parse";
const script = readFileSync("public/quipu-gmail.txt", "utf8");
function email(index: number, text: string) {
  const body = runInNewContext(script + "\nextracto(senders[index],text)", {
    index,
    text,
  });
  return parseAlert("gmail", body);
}
it("reconoce BAC adicional en correo y SMS", () => {
  const mail = email(
    2,
    "tarjeta adicional MASTERCARD terminada en 1234 a nombre de Persona Detalles del movimiento: Comercio Monto Fecha y hora GASOLINERA 15.00 2026/12/24-07:43:25 Estado Aprobada",
  );
  const sms = parseAlert(
    "sms",
    "Alertas PRF MASTERCARD Adicional 1234: se ha realizado una compra USD 15.00 en GASOLINERA 2026/12/24 07:43:25 Inf. https://example.com",
  );
  expect(mail).toMatchObject({
    last4: "1234",
    merchant: "GASOLINERA",
    cents: 1500,
    occurred: "2026-12-24",
  });
  expect(sms).toEqual({ ...mail, source: "sms" });
});
it("compara Wallet y Agrícola aunque el nombre y hora difieran", () => {
  const a = email(
    0,
    "su tarjeta de crédito 1234 ha realizado una COMPRA por USD 5.7 en TIENDA CENTRO SAN SALVADOR SV. Fecha/Hora: 25/12/2026 04:10:01",
  );
  const b = parseAlert(
    "wallet",
    "TIENDA CENTRO $5.70 with Crédito Dorada ••1234",
    new Date("2026-12-26T04:10:00Z"),
  );
  expect(a).toMatchObject({
    bank: "Banco Agrícola",
    cents: 570,
    merchant: "TIENDA CENTRO SAN SALVADOR SV",
  });
  expect(similar(a!, b!)).toBe(true);
});
it("reconoce Cuscatlán", () => {
  expect(
    email(
      1,
      "compra con su tarjeta titular de Banco CUSCATLAN XXXXXXXXXX1234 por USD 2.99 en GOOGLE *ONE el día 2026-12-17 23:15.",
    ),
  ).toMatchObject({ merchant: "GOOGLE *ONE", last4: "1234" });
  expect(
    parseAlert(
      "sms",
      "Alerta de compra B.CUSCATLAN con su Tarjeta de Credito Adicional 1234 por USD7.45 en PEDIDOS el 2026-12-19 8:15.",
    ),
  ).toMatchObject({ bank: "Cuscatlán", clock: "08:15:00", cents: 745 });
});
it.each([
  [
    "BAC: Ha recibido Transfer365 AHORRO de Persona por USD 3.50 aplicada el 30/11/2026 11:09:28 PM",
    "BAC",
    "incoming",
    "23:09:28",
  ],
  [
    "BAC: Ha enviado Transfer365 AHORRO xxxx a Persona por USD 450.00 fue completada el 15/12/2026 09:08:42 PM",
    "BAC",
    "outgoing",
    "21:08:42",
  ],
  [
    "Su Op. Transfer365 a Cuenta De Ahorro a nombre de Persona por $7.86 el 20/12/2026 10:21:12 AM ha sido aplicada.",
    "MultiMoney",
    "outgoing",
    "10:21:12",
  ],
  [
    "Has recibido un abono a Cuenta De Ahorro de Banco de Persona por $95.66 el 21/12/2026 01:59:17 PM a traves de Transfer365.",
    "MultiMoney",
    "incoming",
    "13:59:17",
  ],
])("interpreta dirección y hora %s", (body, bank, kind, clock) =>
  expect(parseAlert("sms", body)).toMatchObject({ bank, kind, clock }),
);
it.each([
  "Promo hasta $1140",
  "Código 123456 para compra",
  "compra denegada USD 1.00",
  "PIN 1234",
  "OTP 777777",
])("ignora avisos ajenos %s", (s) => expect(parseAlert("sms", s)).toBeNull());

it("lee bytes, base64 y base64url sin relleno y recupera texto si el HTML falla", () => {
  const text = "Café 💳";
  const bytes = Buffer.from(text);
  const part = (data: unknown, mimeType = "text/plain") => ({ mimeType, body: { data } });
  const read = (payload: unknown) => runInNewContext(script + "\ncuerpo(payload)", {
    payload,
    console: { warn() {} },
    Utilities: {
      base64Decode: (s: string) => Array.from(atob(s), c => c.charCodeAt(0)),
      newBlob: (b: number[]) => ({ getDataAsString: () => Buffer.from(b).toString("utf8") }),
    },
  });
  for (const data of [Array.from(bytes), bytes.toString("base64"), bytes.toString("base64url")]) {
    expect(read(part(data))).toBe(text);
  }
  expect(read({ parts: [part("!", "text/html"), part(Array.from(bytes))] })).toBe(text);
  expect(read(part("!"))).toBe("");
});
