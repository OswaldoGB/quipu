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
        "id,bank,peer_bank,source,kind,cents,last4,merchant,occurred,clock",
      )
      .eq("owner_id", profile.id);
  const { data, error } = await base()
    .eq("state", "pending")
    .order("received_at", { ascending: false });
  if (error) return null;
  if (!data.length) return [];
  const [{ data: confirmed }, { data: history }, matches] = await Promise.all([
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
  ]);
  return pairTransfers(data).map((c) => ({
    ...c,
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
