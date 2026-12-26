import { expect, test, vi } from "vitest";
import { POST } from "./route";
const insert = vi.hoisted(() => vi.fn().mockResolvedValue({ error: null }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select() {
        return this;
      },
      eq() {
        return this;
      },
      maybeSingle: async () => ({
        data: { channel: "android", owner_id: "u", household_id: "h" },
      }),
      insert,
    }),
  }),
}));
function post(body: string, source = "sms", auth = "Bearer " + "a".repeat(64)) {
  return POST(
    new Request("https://example.org/api/captures", {
      method: "POST",
      headers: {
        authorization: auth,
        "x-quipu-source": source,
        "content-length": String(body.length),
      },
      body,
    }),
  );
}
test("rejects missing credentials, cross-channel keys, codes and oversized bodies", async () => {
  expect((await post("x", "sms", "")).status).toBe(401);
  expect((await post("x", "gmail")).status).toBe(403);
  expect((await post("OTP 123456")).status).toBe(422);
  expect((await post("x".repeat(8193))).status).toBe(413);
  expect(insert).not.toHaveBeenCalled();
});
test("stores structured fields and acknowledges a duplicate", async () => {
  const body =
    "BAC: Ha enviado Transfer365 AHORRO xxxx a PERSONA por USD 12.00 fue completada el 15/12/2026 09:08:42 PM";
  expect((await post(body)).status).toBe(204);
  insert.mockResolvedValueOnce({ error: { code: "23505" } });
  expect((await post(body)).status).toBe(204);
  expect(insert.mock.calls[0][0]).toMatchObject({
    kind: "outgoing",
    cents: 1200,
    owner_id: "u",
  });
  expect(insert.mock.calls[0]).toEqual(insert.mock.calls[1]);
  expect(JSON.stringify(insert.mock.calls)).not.toContain("PERSONA");
});
