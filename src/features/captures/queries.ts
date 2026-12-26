import { categoryFor, pairTransfers } from "./defaults";
import { requireModule } from "@/features/permissions/queries";
import { canAccess } from "@/features/permissions/modules";
import { similar } from "./parse";
export async function inbox() {
  const { supabase, profile, permissions } =
    await requireModule("transactions");
  if (!canAccess(profile.role, permissions, "transactions", "edit")) return [];
  const base = () =>
    supabase
      .from("bank_captures")
      .select(
        "id,shared_card,evidence,bank,peer_bank,source,kind,cents,last4,merchant,occurred,clock",
      )
      .eq("household_id", profile.household_id);
  const { data, error } = await base()
    .eq("state", "pending")
    .order("received_at", { ascending: false });
  if (error) return null;
  if (!data.length) return [];
  const [{ data: confirmed }, { data: history }, matches, existing] =
    await Promise.all([
      base()
        .eq("state", "confirmed")
        .order("received_at", { ascending: false })
        .limit(300),
      supabase
        .from("transactions")
        .select("category_id,purchase_place,description")
        .eq("household_id", profile.household_id)
        .eq("type", "expense")
        .eq("status", "posted")
        .order("date", { ascending: false })
        .limit(500),
      data.some((r) => r.kind === "incoming")
        ? supabase.rpc("capture_shares", {})
        : null,
      data.some((r) => r.kind === "purchase")
        ? supabase.rpc("capture_existing", {})
        : null,
    ]);
  const byId = new Map(data.map((r) => [r.id, r.evidence]));
  return pairTransfers(
    data.map(({ evidence, ...rest }) => {
      void evidence;
      return rest;
    }),
  ).map((c) => ({
    ...c,
    notices: Object.entries(byId.get(c.id) ?? {}).map(([channel, v]) => ({
      channel,
      sender: v.sender,
      clock: v.clock,
      occurred: v.occurred,
      merchant: v.merchant,
      bank: v.bank,
    })),
    existing: existing?.data?.filter((e) => e.capture_id === c.id),
    pairShares: c.pair
      ? matches?.data?.filter((m) => m.capture_id === c.pair?.id)
      : undefined,
    shares: matches?.data?.filter((m) => m.capture_id === c.id),
    categoryId:
      c.kind === "purchase"
        ? categoryFor(c.merchant, history ?? [])
        : undefined,
    duplicate: confirmed?.some((x) => similar(c, x))
      ? "Ya confirmaste una captura similar"
      : data.some((x) => x.id !== c.id && similar(c, x))
        ? "Hay otra captura similar"
        : "",
  }));
}

export async function sharingSettings() {
  const { supabase, profile, permissions } =
    await requireModule("transactions");
  if (!canAccess(profile.role, permissions, "transactions", "edit")) return [];
  const { data, error } = await supabase
    .from("capture_sharing")
    .select("account_id")
    .eq("owner_id", profile.id);
  return error ? null : data.map((s) => s.account_id);
}
