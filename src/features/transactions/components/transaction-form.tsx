"use client";

import { SplitEditor } from "@/features/splits/editor";
import { planSchema } from "@/features/splits/plan";
import { toast } from "sonner";
import { uploadReceipt, validateReceipt } from "@/features/attachments/upload";
import { MoneyInput } from "@/components/ui/money-input";

import { useEffect, useRef, useState } from "react";
import { useConfirmedAction } from "@/components/ui/use-confirmed-action";
import type { Transaction } from "../queries";
import { formatUSD } from "@/lib/format";
import { loadTransferBalances, saveTransaction } from "../actions";
import { FormSelect } from "@/components/ui/form-select";
import { CategoryIcon } from "@/features/catalogs/components/category-icon";
import { PurchaseItemsFields } from "./purchase-items-fields";
import { readPurchaseItems } from "../purchase-items";
import { captureDefaults } from "@/features/captures/defaults";
import { methodForAccount } from "@/features/catalogs/payment-defaults";

type Options = {
  loanPeople?: { id: string; name: string }[];
  canStagePurchases?: boolean;
  today: string;
  accounts: { id: string; name: string; type?: string; is_archived: boolean }[];
  categories: {
    id: string;
    name: string;
    type: "income" | "expense";
    color: string;
    icon: string;
    is_archived: boolean;
  }[];
  methods: {
    id: string;
    name: string;
    type?: string;
    account_id?: string | null;
    is_archived: boolean;
  }[];
  projects: { id: string; name: string; status: string }[];
};

export function TransactionForm({
  transaction,
  initialAccountId,
  capture,
  options,
  quick = false,
  rememberDefaults = false,
  onSuccess,
}: {
  transaction?: Transaction;
  initialAccountId?: string;
  capture?: import("@/features/captures/parse").Capture & { categoryId?: string; otherId?:string; pair?:{id:string} };
  options: Options;
  quick?: boolean;
  rememberDefaults?: boolean;
  onSuccess?: (message: string) => void;
}) {
  const attachment = useRef<HTMLInputElement>(null);
  const [state, action, pending] = useConfirmedAction(
    async (
      previous: Awaited<ReturnType<typeof saveTransaction>>,
      form: FormData,
    ) => {
      const file = attachment.current?.files?.[0];
      if (file) {
        try {
          validateReceipt(file);
        } catch (cause) {
          return {
            error:
              cause instanceof Error ? cause.message : "Comprobante inválido.",
          };
        }
      }
      const result = await saveTransaction(previous, form);
      if (result?.transactionId && file) {
        try {
          await uploadReceipt(result.transactionId, file);
        } catch {
          toast.warning(
            "El movimiento se guardó. Puedes volver a adjuntar el comprobante desde el detalle.",
          );
        }
      }
      return result;
    },
    undefined,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const [split, setSplit] = useState(Boolean(transaction?.split_plan));
  const [items,setItems] = useState(()=>readPurchaseItems(transaction?.purchase_items));
  const [partial,setPartial] = useState(false);
  const [quantities,setQuantities] = useState<Record<string,string>>({});
  const [purchaseAmount,setPurchaseAmount] = useState(capture?capture.cents/100:0);
  const [portion,setPortion] = useState("");
  const lentCents = items.length ? items.reduce((sum,i)=>sum+Math.round(Math.round(Number(quantities[i.id]||0)*1000)*i.unitCents/1000),0) : Math.round(Number(portion)*100);
  const [asLoan, setAsLoan] = useState(false);
  const [staged, setStaged] = useState(false);
  const [person, setPerson] = useState("");
  const amountRef = useRef<HTMLInputElement>(null);
  const defaults = captureDefaults(capture?.kind, initialAccountId, capture?.otherId);
  const [type, setType] = useState<"income" | "expense" | "transfer">(
    transaction?.type === "income" || transaction?.type === "transfer"
      ? transaction.type
      : defaults.type,
  );
  const [balances, setBalances] = useState<Record<string, number>>();
  const [balancesError, setBalancesError] = useState(false);
  const transferring = type === "transfer";
  useEffect(() => {
    if (!transferring) return;
    let active = true;
    loadTransferBalances()
      .then((result) => {
        if (active) {
          setBalances(result);
          setBalancesError(false);
        }
      })
      .catch(() => {
        if (active) setBalancesError(true);
      });
    return () => {
      active = false;
    };
  }, [transferring]);
  const [accountId, setAccountId] = useState(
    transaction?.account_id ?? defaults.accountId,
  );
  const [destinationId, setDestinationId] = useState(
    transaction?.destination_account_id ?? defaults.destinationId,
  );
  const [categoryId, setCategoryId] = useState(
    transaction?.category_id ??
    options.categories.find(c => c.id === capture?.categoryId && !c.is_archived && c.type === "expense")?.id ?? "",
  );
  const [methodId, setMethodId] = useState(() => {
    if (transaction?.payment_method_id) return transaction.payment_method_id;
    if (capture) {
      const expected = capture.kind === "purchase" ? "credit" : "transfer";
      const usable = options.methods.filter(m => !m.is_archived && m.type === expected);
      const linked = initialAccountId && usable.find(m => m.account_id === initialAccountId);
      return (linked && linked.id) || usable.find(m => !m.account_id)?.id || "";
    }
    return methodForAccount(options.accounts.find(a => a.id === initialAccountId), options.methods) ?? "";
  });
  const restoredDefaults = useRef(false);
  const error = (field: string) => state?.fieldErrors?.[field]?.[0];
  const field =
    "border-input bg-background h-11 w-full rounded-lg border px-3 text-sm";
  const accounts = options.accounts.filter(
    (item) =>
      !item.is_archived ||
      item.id === transaction?.account_id ||
      item.id === transaction?.destination_account_id,
  );
  function transferBalance(account: (typeof accounts)[number]) {
    return transferring &&
      ["checking", "savings", "cash"].includes(account.type ?? "")
      ? balances?.[account.id]
      : undefined;
  }
  const source = accounts.find((account) => account.id === accountId);
  const sourceBalance = source ? transferBalance(source) : undefined;
  function accountOption(account: (typeof accounts)[number]) {
    const balance = transferBalance(account);
    return {
      value: account.id,
      label:
        balance === undefined
          ? account.name
          : `${account.name} · ${formatUSD(balance)}`,
    };
  }

  const categories = options.categories.filter(
    (item) =>
      item.type === type &&
      (!item.is_archived || item.id === transaction?.category_id),
  );
  const methods = options.methods.filter(
    (item) => !item.is_archived || item.id === transaction?.payment_method_id,
  );
  useEffect(() => {
    if (
      restoredDefaults.current ||
      !(quick || rememberDefaults) ||
      !formRef.current
    )
      return;
    restoredDefaults.current = true;
    try {
      const saved = JSON.parse(
        localStorage.getItem("transaction-quick-defaults") ?? "{}",
      ) as Record<string, string>;
      const frame = requestAnimationFrame(() => {
        if (options.accounts.some((account) => account.id === saved.account_id))
          setAccountId(saved.account_id);
        if (
          options.categories.some(
            (category) => category.id === saved.category_id,
          )
        )
          setCategoryId(saved.category_id);
        if (
          options.methods.some(
            (method) => method.id === saved.payment_method_id,
          )
        )
          setMethodId(saved.payment_method_id);
      });
      return () => cancelAnimationFrame(frame);
    } catch {
      /* Browser storage may be unavailable. */
    }
  }, [quick, rememberDefaults, options]);
  useEffect(() => {
    if (state?.ok) onSuccess?.(state.ok);
  }, [onSuccess, state]);
  return (
    <form
      ref={formRef}
      action={action}
      onSubmit={(event) => {
        if (!(quick || rememberDefaults)) return;
        try {
          const data = new FormData(event.currentTarget);
          localStorage.setItem(
            "transaction-quick-defaults",
            JSON.stringify(
              Object.fromEntries(
                ["account_id", "category_id", "payment_method_id"].map(
                  (name) => [name, String(data.get(name) ?? "")],
                ),
              ),
            ),
          );
        } catch {
          /* Browser storage may be unavailable. */
        }
      }}
      className="grid min-w-0 grid-cols-1 gap-3"
      noValidate
    >
      {capture?.pair && <input type="hidden" name="capture_pair" value={capture.pair.id} />}
      {capture && <input type="hidden" name="capture_id" value={capture.id} />}
      {transaction && <input type="hidden" name="id" value={transaction.id} />}
      <div
        className={
          quick
            ? "grid gap-3"
            : "grid grid-cols-2 items-start gap-3 sm:grid-cols-3 [&>div]:min-w-0"
        }
      >
        <div className="grid gap-1">
          <label htmlFor="transaction-amount" className="text-sm font-medium">
            Monto (USD)
          </label>
          <MoneyInput
            ref={amountRef}
            onChange={(event)=>setPurchaseAmount(Number(event.target.value))}
            id="transaction-amount"
            name="amount"
            type="number"
            inputMode="decimal"
            min="0.01"
            step="0.01"
            required
            defaultValue={transaction?.amount ?? (capture?capture.cents/100:"")}
            className={`${field} text-xl font-semibold tabular-nums`}
          />
          {error("amount") && (
            <p className="text-destructive text-xs">{error("amount")}</p>
          )}
        </div>
        <div className="grid gap-1">
          <label htmlFor="transaction-type" className="text-sm font-medium">
            Tipo
          </label>
          <FormSelect
            id="transaction-type"
            name="type"
            value={type}
            onValueChange={(value) => {
              if (capture?.kind === "incoming") {
                if (type !== "transfer" && value === "transfer") {
                  setDestinationId(accountId);
                  setAccountId(capture.otherId !== accountId ? capture.otherId ?? "" : "");
                } else if (type === "transfer" && value !== "transfer") {
                  setAccountId(destinationId);
                  setDestinationId("");
                }
              }
              setType(value as typeof type);
              setAsLoan(false);
              setSplit(false);
              setStaged(false);
              setPerson("");
              setCategoryId("");
            }}
            placeholder="Seleccionar tipo"
            options={capture?.pair ? [{value:"transfer", label:"Transferencia"}] : [
              { value: "expense", label: "Gasto" },
              { value: "income", label: "Ingreso" },
              { value: "transfer", label: "Transferencia" },
            ]}
          />
        </div>
        <div className="col-span-full grid min-w-0 gap-1 sm:col-span-1 [&>input]:min-w-0">
          <label htmlFor="transaction-date" className="text-sm font-medium">
            Fecha
          </label>
          <input
            id="transaction-date"
            name="date"
            type="date"
            required
            defaultValue={transaction?.date ?? capture?.occurred ?? options.today}
            className={field}
          />
          {error("date") && (
            <p className="text-destructive text-xs">{error("date")}</p>
          )}
        </div>
      </div>
      <div
        className={
          quick
            ? "grid gap-3"
            : `grid items-start gap-3 [&>div]:min-w-0 ${transferring ? "sm:grid-cols-2" : "sm:grid-cols-3"}`
        }
      >
        <div className="grid gap-1">
          <label htmlFor="transaction-account" className="text-sm font-medium">
            {type === "transfer" ? "Cuenta origen" : "Cuenta"}
          </label>
          <FormSelect
            id="transaction-account"
            name="account_id"
            value={accountId}
            onValueChange={(value) => {
              setAccountId(value);
              setStaged(false);
              if (value === destinationId) setDestinationId("");
              // Tarjeta → "Tarjeta de crédito", banco → "Transferencia"… (se puede cambiar).
              const method = methodForAccount(
                accounts.find((item) => item.id === value),
                options.methods,
              );
              setMethodId(method ?? "");
            }}
            placeholder="Seleccionar cuenta"
            options={accounts.map(accountOption)}
          />
          {transferring && (
            <div
              className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 text-xs"
              aria-live="polite"
            >
              {sourceBalance !== undefined ? (
                <span>
                  Saldo actual de origen:{" "}
                  <strong className="text-foreground tabular-nums">
                    {formatUSD(sourceBalance)}
                  </strong>
                </span>
              ) : balancesError ? (
                <span>No se pudieron consultar los saldos.</span>
              ) : !balances ? (
                <span>Consultando saldos…</span>
              ) : null}
              {!transaction &&
                sourceBalance !== undefined &&
                sourceBalance > 0 && (
                  <button
                    type="button"
                    className="text-primary hover:bg-muted rounded-md border px-2 py-1 font-medium"
                    onClick={() => {
                      if (amountRef.current)
                        amountRef.current.value = sourceBalance.toFixed(2);
                    }}
                  >
                    Usar saldo completo
                  </button>
                )}
            </div>
          )}
          {error("account_id") && (
            <p className="text-destructive text-xs">{error("account_id")}</p>
          )}
        </div>
        {type === "transfer" ? (
          <div className="grid gap-1">
            <label
              htmlFor="transaction-destination"
              className="text-sm font-medium"
            >
              Cuenta destino
            </label>
            <FormSelect
              id="transaction-destination"
              name="destination_account_id"
              value={destinationId}
              onValueChange={setDestinationId}
              placeholder="Seleccionar cuenta"
              options={accounts
                .filter((item) => item.id !== accountId)
                .map(accountOption)}
            />
            {error("destination_account_id") && (
              <p className="text-destructive text-xs">
                {error("destination_account_id")}
              </p>
            )}
          </div>
        ) : (
          <>
            <input type="hidden" name="destination_account_id" value="" />
            <div className="grid gap-1">
              <label
                htmlFor="transaction-category"
                className="text-sm font-medium"
              >
                Categoría
              </label>
              <FormSelect
                id="transaction-category"
                name="category_id"
                value={categoryId}
                onValueChange={setCategoryId}
                placeholder="Seleccionar categoría"
                options={categories.map((item) => ({
                  value: item.id,
                  label: item.name,
                  leading: <CategoryIcon icon={item.icon} color={item.color} />,
                }))}
              />
              {error("category_id") && (
                <p className="text-destructive text-xs">
                  {error("category_id")}
                </p>
              )}
            </div>
            <div className="grid gap-1">
              <label
                htmlFor="transaction-method"
                className="text-sm font-medium"
              >
                Método de pago
              </label>
              <FormSelect
                id="transaction-method"
                name="payment_method_id"
                value={methodId}
                onValueChange={setMethodId}
                placeholder="Sin especificar"
                options={methods.map((item) => ({
                  value: item.id,
                  label: item.name,
                }))}
              />
              {error("payment_method_id") && (
                <p className="text-destructive text-xs">
                  {error("payment_method_id")}
                </p>
              )}
            </div>
          </>
        )}
        {type === "transfer" && (
          <>
            <input type="hidden" name="category_id" value="" />
            <input type="hidden" name="payment_method_id" value="" />
          </>
        )}
      </div>
      <div className="grid gap-1">
        <label
          htmlFor="transaction-description"
          className="text-sm font-medium"
        >
          Descripción
        </label>
        <input
          id="transaction-description"
          name="description"
          maxLength={240}
          defaultValue={transaction?.description ?? capture?.merchant ?? ""}
          placeholder="¿Qué fue?"
          className={field}
        />
        {error("description") && (
          <p className="text-destructive text-xs">{error("description")}</p>
        )}
      </div>
      {type === "expense" && !asLoan && !staged && (
        <div className="rounded-xl border px-3 py-2">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="accent-primary size-4"
              checked={split}
              onChange={(e) => setSplit(e.target.checked)}
            />
            Cuenta repartida
          </label>
          {split && (
            <SplitEditor
              initial={planSchema.safeParse(transaction?.split_plan).data}
              existing={readPurchaseItems(transaction?.purchase_items)}
              onTotal={(cents) => {
                if (amountRef.current)
                  amountRef.current.value = (cents / 100).toFixed(2);
              }}
            />
          )}
        </div>
      )}
      {!split && !transaction && type === "expense" && options.loanPeople && (
        <div className="has-checked:border-primary/50 has-checked:bg-primary/5 rounded-xl border px-3 py-2">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              name="as_loan"
              checked={asLoan}
              disabled={staged || !options.loanPeople.length}
              onChange={(e) => setAsLoan(e.target.checked)}
              className="accent-primary size-4"
            />
            Prestar esta compra
          </label>
          {staged && (
            <p className="text-muted-foreground mt-1 text-xs">
              Desmarca «Dejar esta compra staged» en Más opciones para
              prestarla.
            </p>
          )}
          {!options.loanPeople.length && (
            <p className="text-muted-foreground mt-1 text-xs">
              Agrega una persona en Préstamos para usar esta opción.
            </p>
          )}
          {asLoan && (
            <>
              <div className="mt-3 flex gap-2 text-sm">
                {[false,true].map(mode=>(
                  <button key={String(mode)} type="button" aria-pressed={partial===mode}
                    className="flex-1 rounded-xl border px-3 py-2 aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                    onClick={()=>setPartial(mode)}>{mode?"Parcial":"Total (100 %)"}</button>
                ))}
              </div>
              {partial && <div className="mt-3 grid gap-2 text-sm">
                <input type="hidden" name="partial_loan" value="on"/>
                {items.length ? <>
                  <p>Indica las unidades prestadas. Deja en blanco las que son tuyas.</p>
                  {items.map((item,index)=>item.unitCents>0 && (
                    <label key={item.id} className="flex items-center justify-between gap-2">
                      <span className="min-w-0 wrap-anywhere">{item.name || "Ítem "+(index+1)} · {item.quantity} × {formatUSD(item.unitCents/100)}</span>
                      <input type="number" inputMode="decimal" name={"loan_units_"+item.id} step="0.001" min="0" max={item.quantity}
                        placeholder="0" className="w-24 shrink-0 rounded-lg border bg-background p-2"
                        value={quantities[item.id]??""} onChange={e=>setQuantities({...quantities,[item.id]:e.target.value})}/>
                    </label>
                  ))}
                </> : <label className="grid gap-1">Monto a prestar (USD)
                  <MoneyInput name="loan_amount" type="number" required min="0.01" max={purchaseAmount||undefined} inputMode="decimal" step="0.01" className={field}
                    value={portion} onChange={e=>setPortion(e.target.value)}/>
                </label>}
                <p aria-live="polite" className="text-xs font-medium">{lentCents>Math.round(purchaseAmount*100)?"El préstamo supera el monto de la compra.":"Me deben "+formatUSD(lentCents/100)+" · Mi parte "+formatUSD((Math.round(purchaseAmount*100)-lentCents)/100)}</p>
              </div>}
              <p className="text-muted-foreground mt-2 text-xs">
                Se registra la compra completa y solo la parte prestada aparece en «Me deben».
              </p>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid min-w-0 gap-1">
                  <label htmlFor="loan-person" className="text-sm">
                    ¿Quién te debe?
                  </label>
                  <FormSelect
                    id="loan-person"
                    name="loan_person_id"
                    value={person}
                    onValueChange={setPerson}
                    placeholder="Elige una persona"
                    options={options.loanPeople.map((p) => ({
                      value: p.id,
                      label: p.name,
                    }))}
                  />
                </div>
                <label className="grid min-w-0 gap-1 text-sm">
                  Cobro previsto (opcional)
                  <input
                    type="date"
                    name="loan_due"
                    className={field + " min-w-0"}
                  />
                </label>
              </div>
            </>
          )}
        </div>
      )}
      <details
        hidden={quick}
        className="min-w-0 rounded-xl border"
        onInvalidCapture={(event) => {
          event.currentTarget.open = true;
        }}
      >
        <summary className="hover:bg-muted cursor-pointer rounded-xl px-3 py-2 text-sm font-medium">
          Más opciones
          <span className="text-muted-foreground ml-2 text-xs font-normal">
            {type === "expense" ? (split ? "Lugar, " : "Ítems, lugar, ") : ""}proyecto, notas y
            comprobante
            {!transaction &&
              !asLoan &&
              !split &&
              type === "expense" &&
              source?.type === "credit_card" &&
              options.canStagePurchases &&
              " · Compra staged"}
          </span>
        </summary>
        <div className="grid grid-cols-1 gap-3 border-t p-3">
          {!quick && (
            <label className="grid gap-1 text-sm">
              Proyecto opcional
              <FormSelect
                name="project_id"
                defaultValue={transaction?.project_id ?? ""}
                placeholder="Sin proyecto"
                options={options.projects
                  .filter(
                    (item) =>
                      item.status !== "archived" ||
                      item.id === transaction?.project_id,
                  )
                  .map((item) => ({ value: item.id, label: item.name }))}
              />
            </label>
          )}
          {quick && <input type="hidden" name="project_id" value="" />}
          {!quick && (
            <div className="grid gap-1">
              <label
                htmlFor="transaction-notes"
                className="text-sm font-medium"
              >
                Notas
              </label>
              <textarea
                id="transaction-notes"
                name="notes"
                rows={3}
                defaultValue={transaction?.notes ?? ""}
                className="border-input bg-background rounded-lg border px-3 py-2 text-sm"
              />
            </div>
          )}
          {quick && <input type="hidden" name="notes" value="" />}
          {!transaction &&
            !asLoan &&
            !split &&
            !quick &&
            type === "expense" &&
            options.canStagePurchases &&
            options.accounts.some(
              (account) =>
                account.id === accountId && account.type === "credit_card",
            ) && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="stage_purchase"
                  checked={staged}
                  onChange={(e) => setStaged(e.target.checked)}
                />
                Dejar esta compra staged
              </label>
            )}
          {!quick && type === "expense" && (
            <>
              <label className="grid gap-1 text-sm font-medium">
                Lugar de compra
                <input
                  name="purchase_place"
                  maxLength={120}
                  defaultValue={transaction?.purchase_place ?? (capture?.kind==="purchase"?capture.merchant:"")}
                  className={field}
                />
              </label>
              <div hidden={split}>
                <PurchaseItemsFields
                  items={items} setItems={setItems}
                  onUseTotal={(totalCents) => {
                    if (!amountRef.current) return;
                    amountRef.current.value = (totalCents / 100).toFixed(2);
                    setPurchaseAmount(totalCents/100);
                    toast.success("El monto del movimiento se actualizó.");
                  }}
                />
              </div>
            </>
          )}
          {!quick && (
            <label className="grid gap-1 text-sm font-medium">
              Adjuntar comprobante
              <input
                ref={attachment}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                className="border-input bg-background w-full rounded-lg border p-2 text-sm"
              />
            </label>
          )}
        </div>
      </details>
      {state?.error && (
        <p role="alert" className="text-destructive text-sm">
          {state.error}
        </p>
      )}
      {state?.ok && (
        <p role="status" className="text-income text-sm">
          {state.ok}
        </p>
      )}
      <button
        disabled={pending || (asLoan && !person)}
        className="bg-primary text-primary-foreground h-11 rounded-lg px-4 text-sm font-medium disabled:opacity-50"
      >
        {pending
          ? "Guardando…"
          : transaction
            ? "Guardar cambios"
            : asLoan
              ? "Guardar compra y préstamo"
              : "Guardar movimiento"}
      </button>
    </form>
  );
}
