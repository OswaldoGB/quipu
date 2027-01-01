"use server";

import { confirmSaved } from "@/lib/save-confirmation";

import { planSchema, distribute } from "@/features/splits/plan";
import { z } from "zod";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { processRecurringForHousehold } from "@/features/recurring/process-due";
import { redirect } from "next/navigation";
import { canAccess } from "@/features/permissions/modules";
import { requireModule } from "@/features/permissions/queries";
import type { FormState } from "@/features/auth/schemas";
import { transactionIdSchema, transactionSchema } from "./schemas";
import { purchaseItemsSchema, purchaseTotalCents } from "./purchase-items";
import { bulkSelectionSchema, canRecategorize } from "./bulk";

export async function loadTransferBalances() {
  const { supabase } = await requireModule("transactions");
  const { data, error } = await supabase.rpc("account_balances");
  if (error) throw new Error("No se pudieron consultar los saldos.");
  return Object.fromEntries(data.map(({ account_id, balance }) => [account_id, Number(balance)]));
}

function parsePlan(raw:string) {
  try { return JSON.parse(raw); } catch { return null; }
}
export async function saveTransaction(
  _: FormState,
  formData: FormData,
): Promise<FormState> {
  const { supabase, profile, permissions } = await requireModule("transactions", "edit");
  const parsed = transactionSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success)
    return { fieldErrors: parsed.error.flatten().fieldErrors };
  const id = formData.get("id");
  if (
    id &&
    (typeof id !== "string" || !transactionIdSchema.safeParse(id).success)
  )
    return { error: "Movimiento inválido." };
  const place = formData.get("purchase_place");
  const rawItems = formData.get("purchase_items");
  let items: unknown;
  try {
    items = rawItems === null ? [] : JSON.parse(String(rawItems));
  } catch {
    return { error: "La lista de ítems no es válida." };
  }
  const validatedItems = purchaseItemsSchema.safeParse(items);
  if (!validatedItems.success)
    return { error: "Revisa el nombre, la cantidad y el precio de cada ítem." };
  if (
    place !== null &&
    (typeof place !== "string" || place.trim().length > 120)
  )
    return { error: "El lugar de compra admite hasta 120 caracteres." };
  if (
    validatedItems.data.reduce(
      (sum, item) => sum + purchaseTotalCents(item),
      0,
    ) > Math.round(parsed.data.amount * 100)
  )
    return { error: "El total de los ítems supera el monto del movimiento." };
  const values = {
    ...parsed.data,
    ...(place !== null || parsed.data.type !== "expense"
      ? {
          purchase_place:
            parsed.data.type === "expense"
              ? String(place).trim() || null
              : null,
        }
      : {}),
    ...(rawItems !== null || parsed.data.type !== "expense"
      ? {
          purchase_items:
            parsed.data.type === "expense" ? validatedItems.data : [],
        }
      : {}),
  };
  const existing = id
    ? await supabase
        .from("transactions")
        .select(
          "status,type,account_id,destination_account_id,category_id,payment_method_id,project_id,card_payment_id",
        )
        .eq("id", id)
        .eq("household_id", profile.household_id)
        .maybeSingle()
    : null;
  if (id && (existing?.error || !existing?.data))
    return { error: "Movimiento no encontrado." };
  if (existing?.data?.card_payment_id)
    return {
      error: "Corrige el pago completo desde el historial de la tarjeta.",
    };
  if (existing?.data?.status === "pending")
    return { error: "Confirma el movimiento pendiente antes de editarlo." };
  if (
    existing?.data &&
    !["income", "expense", "transfer"].includes(existing.data.type)
  )
    return { error: "Este tipo de movimiento no se edita aquí." };
  const accountIds = [values.account_id, values.destination_account_id].filter(
    (value): value is string => Boolean(value),
  );
  const [accounts, category, method, project] = await Promise.all([
    supabase
      .from("accounts")
      .select("id,is_archived,type")
      .eq("household_id", profile.household_id)
      .in("id", accountIds),
    values.category_id
      ? supabase
          .from("categories")
          .select("id,is_archived,type")
          .eq("household_id", profile.household_id)
          .eq("id", values.category_id)
          .maybeSingle()
      : Promise.resolve(null),
    values.payment_method_id
      ? supabase
          .from("payment_methods")
          .select("id,is_archived")
          .eq("household_id", profile.household_id)
          .eq("id", values.payment_method_id)
          .maybeSingle()
      : Promise.resolve(null),
    values.project_id
      ? supabase
          .from("projects")
          .select("id,status")
          .eq("id", values.project_id)
          .eq("household_id", profile.household_id)
          .maybeSingle()
      : Promise.resolve(null),
  ]);
  if (
    values.project_id &&
    (!project ||
      project.error ||
      !project.data ||
      (project.data.status === "archived" &&
        project.data.id !== existing?.data?.project_id))
  )
    return { error: "Selecciona un proyecto activo del hogar." };
  if (
    accounts.error ||
    accounts.data?.length !== accountIds.length ||
    accounts.data.some(
      (account) =>
        account.is_archived &&
        account.id !== existing?.data?.account_id &&
        account.id !== existing?.data?.destination_account_id,
    )
  )
    return { error: "Selecciona cuentas activas del hogar." };
  if (
    values.category_id &&
    (!category ||
      category.error ||
      !category.data ||
      category.data.type !== values.type ||
      (category.data.is_archived &&
        category.data.id !== existing?.data?.category_id))
  )
    return { error: "La categoría no corresponde al tipo de movimiento." };
  if (
    values.payment_method_id &&
    (!method ||
      method.error ||
      !method.data ||
      (method.data.is_archived &&
        method.data.id !== existing?.data?.payment_method_id))
  )
    return { error: "El método de pago no está disponible." };
  const staged = !id && formData.get("stage_purchase") === "on";
  if (staged && (values.type !== "expense" ||
    accounts.data.find((item) => item.id === values.account_id)?.type !== "credit_card" ||
    !canAccess(profile.role, permissions, "accounts", "edit")))
    return { error: "Solo puedes dejar staged una compra en una tarjeta que puedes editar." };
  const asLoan = formData.get("as_loan") === "on";
  const person = z.string().uuid().safeParse(formData.get("loan_person_id"));
  const due = String(formData.get("loan_due") ?? "");
  const partial = asLoan && formData.get("partial_loan") === "on";
  const parts: {person_id:string; due:string|null; loan_amount:number; loan_units:Record<string,number>}[] = [];
  if (asLoan) {
    if (id || staged || values.type !== "expense" || !canAccess(profile.role, permissions, "loans", "edit"))
      return { error: "Solo puedes prestar una compra nueva sin programar abonos." };
    if (!person.success) return { error: "Elige a quién le prestaste el dinero." };
    if (due && (!z.string().date().safeParse(due).success || due < values.date))
      return { error: "El cobro debe ser el día de la compra o después." };
    if (partial) {
      const people = formData.getAll("loan_person_id");
      const dates = formData.getAll("loan_due");
      if (people.length > 100 || new Set(people).size !== people.length)
        return { error: "Elige personas distintas para cada parte." };
      const used: Record<string, number> = {};
      let total = 0;
      for (const [index, borrower] of people.entries()) {
        const who = z.string().uuid().safeParse(borrower);
        if (!who.success) return { error: "Elige una persona para cada parte." };
        const date = String(dates[index] ?? "");
        if (date && (!z.string().date().safeParse(date).success || date < values.date))
          return { error: "El cobro debe ser el día de la compra o después." };
        const prefix = index ? index + "_" : "";
        const loanUnits: Record<string, number> = {};
        let portionCents = 0;
        if (validatedItems.data.length) {
          for (const item of validatedItems.data) {
            const raw = String(formData.get(prefix + "loan_units_" + item.id) ?? "");
            if (!raw) continue;
            const units = Number(raw);
            if (!/^\d+(?:\.\d{1,3})?$/.test(raw) || units > item.quantity)
              return { error: "Revisa las unidades prestadas de " + item.name };
            if (!units) continue;
            used[item.id] = (used[item.id] ?? 0) + Math.round(units * 1000);
            if (used[item.id] > item.quantity * 1000)
              return { error: "Repartiste más unidades de las disponibles de " + item.name };
            const cents = Math.round(Math.round(units * 1000) * item.unitCents / 1000);
            if (!cents) return { error: "Cada ítem prestado debe sumar al menos un centavo." };
            portionCents += cents;
            loanUnits[item.id] = units;
          }
        } else {
          const raw = String(formData.get(prefix + "loan_amount") ?? "");
          if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) return { error: "Revisa el monto del préstamo." };
          portionCents = Math.round(Number(raw) * 100);
        }
        if (portionCents < 1 || portionCents > Math.round(values.amount * 100))
          return { error: "La parte prestada debe ser positiva y no superar la compra." };
        total += portionCents;
        if (total > Math.round(values.amount * 100))
          return { error: "La suma de los préstamos supera la compra." };
        parts.push({person_id:who.data, due:date || null, loan_amount:portionCents/100, loan_units:loanUnits});
      }
    }
    if (!partial && validatedItems.data.length && validatedItems.data.reduce((sum, item) => sum + purchaseTotalCents(item), 0) !== Math.round(values.amount * 100))
      return { error: "Para prestar el 100 %, el desglose debe sumar el monto de la compra. Revisa los ítems en Más opciones." };
  }
  let split = null;
  if (formData.has("split_plan")) {
    if (values.type !== "expense" || asLoan || staged) return {error:"El reparto requiere un gasto sin préstamo ni programación."};
    const plan = planSchema.safeParse(parsePlan(String(formData.get("split_plan"))));
    if (!plan.success) return {error:"Completa los nombres sin repetir, los precios y la asignación de cada ítem."};
    const summary = distribute(plan.data);
    if(summary.total !== Math.round(values.amount*100)) return {error:"El monto debe coincidir con el reparto. Usa el total con propina."};
    split = {...plan.data, shares:summary.shares};
  }
  const savedValues = {...values, split_plan:split};
  const loanFields = partial ? {loan_parts: parts} : {};
  const capture=formData.get("capture_id");
  if(capture && (id||typeof capture!=="string"||!transactionIdSchema.safeParse(capture).success||!values.description.trim()))return {error:"Escribe un título para confirmar la captura."};
  const pair=formData.get("capture_pair");
  if(pair && (!capture||values.type!=="transfer"||!transactionIdSchema.safeParse(pair).success))return {error:"Revisa la transferencia."};
  const resolved=pair?await supabase.rpc("resolve_transfer_pair",{p_id:String(capture),p_incoming:String(pair),p_purchase:savedValues}):capture?await supabase.rpc("resolve_capture",{
    p_id:String(capture),p_purchase:{...savedValues,...loanFields,staged_at_creation:staged},
    ...(asLoan&&person.success?{p_person:person.data,p_due:due||undefined}:{})
  }):null;
  const result = resolved ? {data:resolved.data?{id:resolved.data}:null,error:resolved.error} : asLoan && person.success
    ? await supabase.rpc("create_purchase_as_loan", {
        p_purchase: {...values,...loanFields},
        p_person_id: person.data,
        p_due: due || null,
      }).single()
    : id
    ? await supabase
        .from("transactions")
        .update(savedValues)
        .eq("id", id)
        .eq("household_id", profile.household_id)
        .select("id")
        .maybeSingle()
    : await supabase
        .from("transactions")
        .insert({
          ...savedValues,
          household_id: profile.household_id,
          created_by: profile.id,
          status: "posted",
          staged_at_creation: staged,
        })
        .select("id")
        .single();
  if (result.error || !result.data)
    return {
      error: capture ? "No se pudo confirmar. Revisa los datos o actualiza la bandeja si ya la confirmaste." : asLoan ? "No se guardaron la compra ni el préstamo. Revisa la persona y los datos de la compra." : result.error?.message.startsWith("Quita primero")
        ? result.error.message
        : "No se pudo guardar el movimiento.",
    };
  if (asLoan) {
    revalidatePath("/loans");
    revalidatePath("/reports");
    revalidatePath("/projections");
  }
  revalidatePath("/transactions");
  revalidatePath("/accounts");
  revalidatePath("/dashboard");
  revalidatePath("/projects");
  return {
    ok: parts.length > 1 ? "Compra y préstamos registrados." : asLoan ? "Compra y préstamo registrados." : id ? "Movimiento actualizado." : "Movimiento creado.",
    transactionId: result.data.id,
  };
}

export async function deleteTransaction(formData: FormData) {
  const { supabase, profile } = await requireModule("transactions", "edit");
  const parsed = transactionIdSchema.safeParse(formData.get("id"));
  if (!parsed.success) throw new Error("Movimiento inválido.");
  const payment = await supabase
    .from("transactions")
    .select("card_payment_id")
    .eq("id", parsed.data)
    .eq("household_id", profile.household_id)
    .maybeSingle();
  if (payment.error) throw new Error("No se pudo revisar el movimiento.");
  if (payment.data?.card_payment_id)
    throw new Error(
      "Corrige el pago completo desde el historial de la tarjeta.",
    );
  const payments = await supabase.from("transactions").select("id").eq("household_id", profile.household_id).eq("split_source", parsed.data).limit(1);
  if (payments.error || payments.data.length) throw new Error("Comprueba y elimina primero los cobros del reparto.");
  const linked = await supabase.rpc("assert_loan_purchases_removable", {
    p_ids: [parsed.data],
  });
  if (linked.error) throw new Error(linked.error.message);
  const { data: attachments, error: attachmentsError } = await supabase
    .from("attachments")
    .select("storage_path")
    .eq("household_id", profile.household_id)
    .eq("transaction_id", parsed.data);
  if (attachmentsError)
    throw new Error("No se pudieron revisar los comprobantes.");
  const paths = (attachments ?? []).map((item) => item.storage_path);
  for (let offset = 0; offset < paths.length; offset += 100) {
    const { error } = await supabase.storage
      .from("receipts")
      .remove(paths.slice(offset, offset + 100));
    if (error) throw new Error("No se pudieron borrar los comprobantes.");
  }
  const deleted = await supabase.rpc("delete_transaction_with_dependencies", {
    p_transaction_id: parsed.data,
  });
  if (deleted.error) throw new Error(deleted.error.message);
  revalidatePath("/transactions");
  revalidatePath("/accounts");
  revalidatePath("/loans");
  await confirmSaved("Movimiento eliminado.");
  redirect("/transactions");
}

export async function confirmTransaction(
  _: FormState,
  formData: FormData,
): Promise<FormState> {
  const { supabase, profile } = await requireModule("transactions", "edit");
  const parsed = z
    .object({
      id: transactionIdSchema,
      date: z.string().date().optional(),
      amount: z
        .string()
        .regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/)
        .transform(Number)
        .pipe(z.number().positive())
        .optional(),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Revisa la fecha y el importe." };
  const { id, date, amount } = parsed.data;
  const query = supabase
    .from("transactions")
    .update({ status: "posted", date, amount })
    .eq("id", id)
    .eq("household_id", profile.household_id)
    .eq("status", "pending")
    .not("recurring_rule_id", "is", null)
    .select("id");
  const { data, error } = await (
    date || amount ? query.in("type", ["income", "expense", "transfer"]) : query
  ).maybeSingle();
  if (error || !data) return { error: "No se pudo confirmar el movimiento." };
  for (const path of [
    "/transactions",
    "/accounts",
    "/dashboard",
    "/reports",
    "/projections",
  ])
    revalidatePath(path);
  after(async () => {
    try { await processRecurringForHousehold(profile.household_id); }
    catch (error) { console.error("No se pudieron preparar las provisiones.", error); }
  });
  return { ok: "Movimiento confirmado." };
}

export async function bulkTransactions(
  _: FormState,
  formData: FormData,
): Promise<FormState> {
  const { supabase, profile } = await requireModule("transactions", "edit");
  const ids = bulkSelectionSchema.safeParse(formData.getAll("ids"));
  if (!ids.success)
    return { error: "Selecciona entre 1 y 100 movimientos válidos." };
  const mode = formData.get("mode");
  if (mode !== "delete" && mode !== "recategorize")
    return { error: "Acción inválida." };
  const selected = await supabase
    .from("transactions")
    .select("id,type,status,card_payment_id")
    .eq("household_id", profile.household_id)
    .in("id", ids.data);
  if (selected.error || selected.data?.length !== ids.data.length)
    return { error: "Algunos movimientos ya no están disponibles." };
  if (mode === "delete" && selected.data.some((item) => item.card_payment_id))
    return {
      error:
        "La selección contiene pagos de tarjeta. Corrígelos completos desde el historial de la tarjeta.",
    };

  if (mode === "recategorize") {
    const categoryId = transactionIdSchema.safeParse(
      formData.get("category_id"),
    );
    if (!categoryId.success) return { error: "Elige una categoría válida." };
    const category = await supabase
      .from("categories")
      .select("id,type,is_archived")
      .eq("household_id", profile.household_id)
      .eq("id", categoryId.data)
      .eq("is_archived", false)
      .maybeSingle();
    if (
      category.error ||
      !category.data ||
      !canRecategorize(selected.data, category.data.type)
    )
      return {
        error:
          "Selecciona solo ingresos o solo gastos publicados y una categoría del mismo tipo.",
      };
    const result = await supabase
      .from("transactions")
      .update({ category_id: categoryId.data })
      .eq("household_id", profile.household_id)
      .in("id", ids.data)
      .select("id");
    if (result.error || result.data?.length !== ids.data.length)
      return { error: "No se pudieron recategorizar todos los movimientos." };
    revalidatePath("/transactions");
    return { ok: `${ids.data.length} movimientos recategorizados.` };
  }

  const linkedPayments = await supabase.from("transactions").select("id").eq("household_id", profile.household_id).in("split_source", ids.data).limit(1);
  if (linkedPayments.error || linkedPayments.data.length) return {error:"Comprueba y elimina primero los cobros del reparto."};
  const financed = await supabase.rpc("assert_transactions_unfinanced", {
    p_ids: ids.data,
  });
  if (financed.error) return { error: financed.error.message };
  const linked = await supabase.rpc("assert_loan_purchases_removable", {
    p_ids: ids.data,
  });
  if (linked.error) return { error: linked.error.message };
  const attachments = await supabase
    .from("attachments")
    .select("storage_path")
    .eq("household_id", profile.household_id)
    .in("transaction_id", ids.data);
  if (attachments.error)
    return { error: "No se pudieron revisar los comprobantes." };
  const paths = (attachments.data ?? []).map((item) => item.storage_path);
  for (let offset = 0; offset < paths.length; offset += 100) {
    const { error } = await supabase.storage
      .from("receipts")
      .remove(paths.slice(offset, offset + 100));
    if (error) return { error: "No se pudieron borrar los comprobantes." };
  }
  const result = await supabase
    .from("transactions")
    .delete()
    .eq("household_id", profile.household_id)
    .in("id", ids.data)
    .select("id");
  if (result.error || result.data?.length !== ids.data.length)
    return { error: "No se pudieron borrar todos los movimientos." };
  revalidatePath("/transactions");
  revalidatePath("/accounts");
  revalidatePath("/loans");
  return { ok: `${ids.data.length} movimientos borrados.` };
}
