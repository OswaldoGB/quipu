import { createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseAlert } from "../../../features/captures/parse";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export async function POST(request: Request) {
  const key = request.headers
    .get("authorization")
    ?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!key) return new Response(null, { status: 401 });
  const admin = createAdminClient();
  const { data: owner, error } = await admin
    .from("capture_keys")
    .select("owner_id,household_id,channel")
    .eq("digest", hash(key))
    .maybeSingle();
  if (error || !owner) return new Response(null, { status: error ? 503 : 401 });
  const source = request.headers.get("x-quipu-source");
  if (
    (source !== "gmail" && source !== "sms" && source !== "wallet") ||
    (source === "gmail") !== (owner.channel === "gmail")
  )
    return new Response(null, { status: 403 });
  const size = Number(request.headers.get("content-length"));
  if (size < 1 || size > 8192) return new Response(null, { status: 413 });
  const raw = await request.text();
  if (raw.length > 8192) return new Response(null, { status: 413 });
  if (source === "wallet" && raw === "QUIPU_CHECK")
    return new Response(null, { status: 204 });
  const alert = parseAlert(source, raw);
  if (!alert) return new Response(null, { status: 422 });
  const fingerprint = hash(
    [
      alert.kind,
      alert.last4 ?? alert.bank,
      alert.occurred,
      source === "wallet" ? alert.clock.slice(0, 5) : alert.clock,
      alert.cents,
      alert.merchant.toLowerCase().replace(/\s+/g, " "),
    ].join("|"),
  );
  const { error: insert } = await admin.from("bank_captures").insert({
    ...alert,
    owner_id: owner.owner_id,
    household_id: owner.household_id,
    fingerprint,
  });
  return new Response(null, {
    status: insert && insert.code !== "23505" ? 503 : 204,
  });
}
