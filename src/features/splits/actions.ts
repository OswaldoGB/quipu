"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireModule } from "@/features/permissions/queries";
import type { FormState } from "@/features/auth/schemas";
import { planSchema, distribute } from "./plan";
export async function collectShare(
  _: FormState,
  form: FormData,
): Promise<FormState> {
  const { supabase, profile } = await requireModule("transactions", "edit");
  const data = z
    .object({
      source: z.string().uuid(),
      member: z.coerce.number().int().min(1).max(29),
      account: z.string().uuid(),
      category: z.string().uuid(),
      date: z.string().date(),
      name: z.string(),
      total: z.coerce.number().int().positive(),
    })
    .safeParse(Object.fromEntries(form));
  if (!data.success)
    return { error: "Elige cuenta, categoría de ingreso y fecha." };
  const v = data.data,
    h = profile.household_id;
  const [purchase, account, category] = await Promise.all([
    supabase
      .from("transactions")
      .select("split_plan,date,description")
      .eq("household_id", h)
      .eq("id", v.source)
      .single(),
    supabase
      .from("accounts")
      .select("id")
      .eq("household_id", h)
      .eq("id", v.account)
      .eq("is_archived", false)
      .neq("type", "credit_card")
      .single(),
    supabase
      .from("categories")
      .select("id")
      .eq("household_id", h)
      .eq("id", v.category)
      .eq("is_archived", false)
      .eq("type", "income")
      .single(),
  ]);
  const plan = planSchema.safeParse(purchase.data?.split_plan).data;
  if (
    !plan ||
    !purchase.data ||
    !account.data ||
    !category.data ||
    v.date < purchase.data.date
  )
    return { error: "Revisa la compra, fecha y cuenta de destino." };
  const s = distribute(plan).shares[v.member];
  if (!s || s.total !== v.total || s.name !== v.name)
    return { error: "La cuenta cambió. Vuelve a abrir el detalle." };
  const notes = s.items.map(
    (i) => i.name + " · $" + ((i.base + i.tip) / 100).toFixed(2),
  );
  if (s.gift) notes.push("Invitación · $" + (s.gift / 100).toFixed(2));
  const payment = {
    type: "income",
    status: "posted",
    household_id: h,
    created_by: profile.id,
    date: v.date,
    amount: s.total / 100,
    account_id: v.account,
    category_id: v.category,
    description: (
      "Reparto · " +
      s.name +
      " · " +
      purchase.data.description
    ).slice(0, 240),
    notes: notes.join("\n").slice(0, 2000),
    split_source: v.source,
    split_member: v.member,
  } as const;
  const capture = form.get("capture");
  const { error } = capture
    ? await supabase.rpc("capture_share", {
        p_id: String(capture),
        p_data: payment,
      })
    : await supabase.from("transactions").insert(payment);
  if (error)
    return {
      error:
        error.code === "23505"
          ? "Esta persona ya pagó."
          : "No se pudo registrar el cobro. Revisa la cuenta.",
    };
  for (const path of [
    "/transactions",
    "/transactions/" + v.source,
    "/accounts",
    "/dashboard",
    "/reports",
  ])
    revalidatePath(path);
  return { ok: "Cobro de " + s.name + " registrado." };
}
