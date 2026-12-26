"use server";
import { randomBytes, createHash } from "node:crypto";
import { requireModule } from "@/features/permissions/queries";
import { createAdminClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";
export async function configureCapture(
  channel: "android" | "gmail",
  enable: boolean,
) {
  const { profile } = await requireModule("transactions", "edit");
  if (channel !== "gmail" && channel !== "android") throw new Error();
  const admin = createAdminClient(),
    key = randomBytes(32).toString("hex");
  const { error } = enable
    ? await admin.from("capture_keys").upsert(
        {
          owner_id: profile.id,
          household_id: profile.household_id,
          channel,
          digest: createHash("sha256").update(key).digest("hex"),
        },
        { onConflict: "owner_id,channel" },
      )
    : await admin
        .from("capture_keys")
        .delete()
        .eq("owner_id", profile.id)
        .eq("channel", channel);
  if (error) throw new Error("No se pudo configurar.");
  return enable ? key : "";
}
export async function discardCapture(id: string) {
  const { supabase } = await requireModule("transactions", "edit");
  const { error } = await supabase.rpc("resolve_capture", { p_id: id });
  revalidatePath("/transactions");
  return !error;
}

export async function reconcileCapture(id: string, movement: string | null) {
  const { supabase } = await requireModule("transactions", "edit");
  const { error } = movement
    ? await supabase.rpc("link_capture", { p_id: id, p_tx: movement })
    : await supabase.rpc("separate_capture", { p_id: id });
  revalidatePath("/transactions");
  return !error;
}

export async function setCaptureSharing(accountId: string, enabled: boolean) {
  const { supabase, profile } = await requireModule("transactions", "edit");
  const { error } = enabled
    ? await supabase
        .from("capture_sharing")
        .insert({
          account_id: accountId,
          owner_id: profile.id,
          household_id: profile.household_id,
        })
    : await supabase
        .from("capture_sharing")
        .delete()
        .eq("account_id", accountId)
        .eq("owner_id", profile.id);
  if (error && error.code !== "23505") return false;
  revalidatePath("/transactions");
  return true;
}
