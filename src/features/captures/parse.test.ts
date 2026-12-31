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
  const part = (data: unknown, mimeType = "text/plain") => ({
    mimeType,
    body: { data },
  });
  const read = (payload: unknown) =>
    runInNewContext(script + "\ncuerpo(payload)", {
      payload,
      console: { warn() {} },
      Utilities: {
        base64Decode: (s: string) =>
          Array.from(atob(s), (c) => c.charCodeAt(0)),
        newBlob: (b: number[]) => ({
          getDataAsString: () => Buffer.from(b).toString("utf8"),
        }),
      },
    });
  for (const data of [
    Array.from(bytes),
    bytes.toString("base64"),
    bytes.toString("base64url"),
  ]) {
    expect(read(part(data))).toBe(text);
  }
  expect(
    read({ parts: [part("!", "text/html"), part(Array.from(bytes))] }),
  ).toBe(text);
  expect(read(part("!"))).toBe("");
});

import { pairTransfers } from "./defaults";
it("reads MultiMoney successful outgoing and pairs only reciprocal, unique notices", () => {
  const out = email(
    3,
    "Te informamos que tu Operación Transfer365 enviada a BANCO AGRICOLA por un valor de $ 10 el día 26/12/2026 10:24:34 A.M. fue realizada con éxito.",
  );
  expect(out).toMatchObject({
    kind: "outgoing",
    bank: "MultiMoney",
    peer_bank: "Banco Agrícola",
    cents: 1000,
    clock: "10:24:34",
  });
  const a = { ...out!, id: "a" };
  const b = {
    ...a,
    id: "b",
    bank: "Banco Agrícola",
    peer_bank: "MultiMoney",
    kind: "incoming" as const,
    clock: "10:29:30",
  };
  expect(pairTransfers([b, a])).toMatchObject([{ id: "a", pair: { id: "b" } }]);
  expect(pairTransfers([a, b, { ...b, id: "c" }])).toHaveLength(3);
  for (const patch of [
    { clock: "10:35:00" },
    { cents: 200 },
    { peer_bank: "BAC" },
  ])
    expect(pairTransfers([a, { ...b, ...patch }])).toHaveLength(2);
});
it("uses Cuscatlán bank time and joins the MultiMoney receipt", () => {
  const out = email(
    1,
    "TRANSACCIÓN EXITOSA Transfer365 Banco Destino: MULTIMONEY Beneficiario: Persona Producto Destino: AHORRO XXXX1111 Monto: 558.53 Fecha y hora: 25/12/2026 02:01:40 P.M. Concepto: Transfer365",
  );
  const incoming = email(
    3,
    "Has recibido una Operación Transfer365 Información del origen Banco origen : BANCO CUSCATLAN Monto recibido : $558.53 Fecha y hora : 25/12/2026 14:01:44",
  );
  expect(out).toMatchObject({
    bank: "Cuscatlán",
    peer_bank: "MultiMoney",
    clock: "14:01:40",
    cents: 55853,
  });
  expect(incoming).toMatchObject({
    bank: "MultiMoney",
    peer_bank: "Cuscatlán",
    kind: "incoming",
  });
  expect(
    pairTransfers([
      { ...out!, id: "a" },
      { ...incoming!, id: "b" },
    ]),
  ).toHaveLength(1);
  expect(
    email(
      1,
      "se ha recibido un crédito en su cuenta XXXXX1234 por USD563.56 el día 2026-12-18 10:30.",
    ),
  ).toMatchObject({ kind: "incoming", cents: 56356, bank: "Cuscatlán" });
});

it("reconoce abonos Transfer 365 de Cuscatlán con banco origen y hora de 12 horas", () => {
  const sample =
    "TRANSACCIÓN EXITOSA Le informamos que ha recibido un abono a su CUENTA DE AHORRO X1234 en concepto de Transfer 365. Banco origen: B. AGRICOLA Originado por: EJEMPLO Producto Origen: X1234 Monto: USD28.32 Fecha y hora: 26/12/2026 01:09:3 PM No Referencia: 1234567890123456 Concepto: EJEMPLO";
  expect(email(1, sample)).toMatchObject({
    kind: "incoming",
    bank: "Cuscatlán",
    peer_bank: "Banco Agrícola",
    cents: 2832,
    occurred: "2026-12-26",
    clock: "13:09:03",
  });
  expect(email(1, sample.replace("01:09:3 PM", "12:01:30 A.M."))?.clock).toBe(
    "00:01:30",
  );
  expect(email(1, sample.replace("EXITOSA", "RECHAZADA"))).toBeNull();
  expect(email(1, sample.replace("USD28.32", "USD2…"))).toBeNull();
});
it("recibe el extracto de Companion sin atribuirlo a MultiMoney", () => {
  expect(
    parseAlert(
      "sms",
      "Transfer365 Cuscatlán recibida Otro por USD 28.32 aplicada el 2026-12-26 13:09:00",
    ),
  ).toMatchObject({
    kind: "incoming",
    bank: "Cuscatlán",
    clock: "13:09:00",
    cents: 2832,
  });
});

it("unifica la tabla móvil del BAC con el SMS reducido de Companion", () => {
  const sms=parseAlert("sms","1234: se ha realizado una compra USD 21.94 en DESP FAMILIAR SAN JACI 2026/12/31 13:50:34");
  expect(sms).toMatchObject({bank:"BAC",cents:2194,clock:"13:50:34"});
  const body="tarjeta adicional MASTERCARD terminada en 1234 Detalles del movimiento: Comercio Monto DESP FAMILIAR SAN JACI 21.94 Fecha y hora 2026/12/31-13:50:34 Estado Aprobada";
  expect(email(2,body)).toEqual({...sms,source:"gmail"});
  expect(email(2,body.replace("Aprobada","No aprobada"))).toBeNull();
  expect(email(2,body.replace("Aprobada",""))).toBeNull();
});
