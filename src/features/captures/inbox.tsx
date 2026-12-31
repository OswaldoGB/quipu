"use client";
import { useEffect, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import { Inbox, Settings2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { DepositDistribution } from "./deposit-distribution";
import { TransactionForm } from "../transactions/components/transaction-form";
import type { getTransactionOptions } from "../transactions/queries";
import type { Capture } from "./parse";
import { configureCapture, discardCapture, reconcileCapture } from "./actions";
import { formatUSD } from "@/lib/format";
import { resolveAccount } from "./defaults";
import { ActionForm } from "../projects/components/action-form";
import { collectShare } from "../splits/actions";
type Row = Capture & {
  shared_card?: string | null;
  notices?: {
    sender?: string;
    channel: string;
    clock: string;
    occurred: string;
    merchant: string;
    bank: string;
  }[];
  existing?: {
    movement: string;
    title: string;
    place: string | null;
    account_name: string;
    same_shop: boolean | null;
  }[];
  pairShares?: Row["shares"];
  shares?: {
    source_id: string;
    member_name: string;
    member_index: number;
    purchase: string;
    purchased: string;
  }[];
  pair?: Capture;
  duplicate: string;
  categoryId?: string;
};
const button =
  "rounded-lg border px-3 py-2 text-xs hover:bg-muted disabled:opacity-50";
const label = (r: Capture) =>
  [
    r.bank,
    r.last4 ? "••" + r.last4 : "",
    r.source.toUpperCase(),
    r.occurred,
    r.clock,
  ]
    .filter(Boolean)
    .join(" · ");
function Connection({ channel }: { channel: "android" | "gmail" }) {
  const [key, set] = useState("");
  const [saving, start] = useTransition();
  function change(enable: boolean) {
    if (
      !window.confirm(
        enable
          ? "Si ya tenías una clave para este canal, dejará de funcionar. ¿Generar clave?"
          : "¿Desconectar este canal?",
      )
    )
      return;
    start(async () => {
      try {
        set(await configureCapture(channel, enable));
        toast.success(
          enable ? "Clave generada. Cópiala ahora." : "Canal desconectado.",
        );
      } catch {
        toast.error("No se pudo actualizar la conexión.");
      }
    });
  }
  return (
    <section className="space-y-2 rounded-xl border p-3 text-sm">
      <strong>
        {channel === "gmail" ? "Gmail" : "Android · SMS y Google Wallet"}
      </strong>
      <div className="flex gap-2">
        <button
          className={button}
          disabled={saving}
          onClick={() => change(true)}
        >
          Generar clave
        </button>
        <button
          className={button}
          disabled={saving}
          onClick={() => change(false)}
        >
          Revocar
        </button>
      </div>
      {key && (
        <button
          className="text-primary underline"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(key);
              toast.success("Clave copiada.");
            } catch {
              window.prompt("Copia la clave", key);
            }
          }}
        >
          Copiar clave privada antes de cerrar
        </button>
      )}
      {channel === "gmail" ? (
        <ol className="list-decimal space-y-2 pl-4">
          <li>
            Crea un proyecto privado en{" "}
            <a
              className="underline"
              target="_blank"
              rel="noreferrer"
              href="https://script.google.com/home"
            >
              Apps Script
            </a>
            . Pega el{" "}
            <a
              className="underline"
              href="/quipu-gmail.txt?v=transfer365-in"
              target="_blank"
              rel="noreferrer"
            >
              script de Quipu
            </a>{" "}
            en Código.gs.
          </li>
          <li>
            En Configuración activa «Mostrar appsscript.json». Sustituye ese
            archivo por el{" "}
            <a
              className="underline"
              href="/quipu-manifest.txt"
              target="_blank"
              rel="noreferrer"
            >
              manifiesto de solo lectura de Gmail
            </a>
            . En Configuración añade la propiedad de script{" "}
            <code>QUIPU_KEY</code> con tu clave.
          </li>
          <li>
            Ejecuta <code>instalar</code> una vez y autoriza la lectura de
            Gmail. El permiso permite leer el buzón. El script filtra los cuatro
            remitentes bancarios y envía solo datos de compras y transferencias
            desde las últimas 24 horas. Se repite cada cinco minutos.
          </li>
        </ol>
      ) : (
        <div className="space-y-2">
          <a
            href="/quipu.apk?v=1.1"
            download
            className="bg-primary text-primary-foreground inline-block rounded-lg px-3 py-2 font-medium"
          >
            Descargar Quipu Companion · Android 9+
          </a>
          <p>
            Instala la APK y pega la clave de Android en «Probar y vincular».
            Activa Wallet o SMS y concede acceso a notificaciones.
          </p>
          <p>
            Android permite leer todas las notificaciones. La app filtra en el
            teléfono los avisos de Google Wallet y Mensajes de Google. Necesita
            internet y avisos individuales con texto visible.
          </p>
          <p>
            Para desconectar, revoca la clave aquí y retira el acceso en Ajustes
            de Android.
          </p>
        </div>
      )}
    </section>
  );
}
export function CaptureInbox({
  rows,
  options,
}: {
  rows: Row[] | null;
  options: Awaited<ReturnType<typeof getTransactionOptions>>;
}) {
  const member = (id?: string) =>
    options.members.find((m) => m.id === id)?.full_name || "Miembro del hogar";
  function sharedLabel(row: Row) {
    const wallet = row.notices?.find((n) => n.channel === "wallet");
    return wallet?.sender
      ? "Hogar · Wallet de " + member(wallet.sender)
      : "Compra del hogar";
  }
  const [separate, setSeparate] = useState<string[]>([]);
  const visible = rows?.flatMap((r): Row[] =>
    r.pair && separate.includes(r.id)
      ? [
          { ...r, pair: undefined, merchant: "Transfer365 enviada" },
          { ...r.pair, duplicate: "", shares: r.pairShares },
        ]
      : [r],
  );
  const [mode, setMode] = useState<"income" | "loans">();
  const [current, select] = useState<Row>();
  const [settings, show] = useState(false);
  const [busy, start] = useTransition();
  const router = useRouter();
  useEffect(() => {
    function refresh() {
      if (
        document.visibilityState === "visible" &&
        !document.querySelector('[role="dialog"]')
      )
        router.refresh();
    }
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [router]);
  useEffect(() => {
    if (!rows || current || settings || options.members.length < 2) return;
    const timer = setInterval(async () => {
      if (
        document.visibilityState !== "visible" ||
        document.querySelector('[role="dialog"]')
      )
        return;
      const { data } = await createClient()
        .from("bank_captures")
        .select("id,evidence")
        .eq("state", "pending")
        .not("shared_card", "is", null);
      if (!data) return;
      const displayed = rows.filter((r) => r.shared_card);
      if (
        data.length !== displayed.length ||
        data.some(
          (d) =>
            displayed.find((r) => r.id === d.id)?.notices?.length !==
            Object.keys(d.evidence ?? {}).length,
        )
      )
        router.refresh();
    }, 20000);
    return () => clearInterval(timer);
  }, [current, settings, rows, router, options.members.length]);
  function reconcile(tx: string | null) {
    if (
      !current ||
      !window.confirm(
        tx
          ? "¿Vincular los avisos al gasto seleccionado sin modificar su saldo?"
          : "¿Revisar cada aviso por separado?",
      )
    )
      return;
    start(async () => {
      try {
        if (!(await reconcileCapture(current.id, tx))) throw Error();
        select(undefined);
        router.refresh();
        toast.success(
          tx ? "Vinculado sin crear otro gasto." : "Avisos separados.",
        );
      } catch {
        toast.error("No se pudo actualizar. Recarga la bandeja.");
      }
    });
  }
  const match = current && resolveAccount(current, options.accounts);
  const peer = current?.pair?.bank ?? current?.peer_bank;
  const other =
    current && peer
      ? resolveAccount({ ...current, bank: peer }, options.accounts)
      : undefined;
  return (
    <>
      <div className="bg-card rounded-xl border">
        <div className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
          <span className="flex items-center gap-2 font-medium">
            <Inbox size={17} />
            Por revisar{" "}
            <span className="bg-primary/15 text-primary rounded-full px-2">
              {visible?.length ?? "—"}
            </span>
          </span>
          <div className="flex gap-1">
            <button
              className="hover:bg-muted rounded-lg p-2"
              aria-label="Actualizar capturas"
              onClick={() => start(() => router.refresh())}
            >
              <RefreshCw size={15} className={busy ? "animate-spin" : ""} />
            </button>
            <button
              className="text-primary flex items-center gap-1 px-1 text-xs"
              onClick={() => show(true)}
            >
              <Settings2 size={15} />
              Conectar
            </button>
          </div>
        </div>
        {rows === null && (
          <p className="px-4 pb-3 text-xs">No se pudo cargar la bandeja.</p>
        )}
        {!!visible?.length && (
          <div className="max-h-80 divide-y overflow-auto border-t">
            {visible.map((r) => (
              <button
                key={r.id}
                className="hover:bg-muted flex w-full items-center justify-between gap-2 px-4 py-3 text-left"
                onClick={() => {
                  setMode(undefined);
                  select(r);
                }}
              >
                <span className="min-w-0">
                  <strong className="block truncate text-sm">
                    {r.merchant}
                  </strong>
                  <span className="text-muted-foreground text-xs">
                    {r.pair
                      ? "Salida y recepción · "
                      : r.kind === "incoming"
                        ? "Ingreso sugerido · "
                        : ""}
                    {label(r)}
                  </span>
                  {r.shared_card && (
                    <span className="text-primary block text-xs">
                      {sharedLabel(r)}
                    </span>
                  )}
                  {(r.notices?.length ?? 0) > 1 && (
                    <span className="text-income block text-xs">
                      {r.notices?.length} avisos unificados ·{" "}
                      {r.notices
                        ?.map((n) => n.channel.toUpperCase())
                        .join(" · ")}
                    </span>
                  )}
                  {!!r.existing?.length && (
                    <span className="text-warning block text-xs">
                      Posible gasto ya registrado
                    </span>
                  )}
                  {r.shares?.length ? (
                    <span className="text-primary block text-xs">
                      Posible cobro de cuenta repartida
                    </span>
                  ) : null}
                  {r.duplicate && (
                    <span className="text-warning block text-xs">
                      {r.duplicate}
                    </span>
                  )}
                </span>
                <span className="text-right text-sm font-semibold tabular-nums">
                  {formatUSD(r.cents / 100)}
                  <span className="text-primary block text-xs">Revisar</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
      <Dialog open={settings} onOpenChange={show}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Conectar alertas bancarias</DialogTitle>
            <DialogDescription>
              Cada persona usa su propia clave. Las compras identificadas con
              una tarjeta o extensión de Billetera aparecen automáticamente para
              quienes pueden editar Movimientos en el hogar. Los avisos de
              transferencias y las compras sin coincidencia única son privados.
              Solo se actualizan los saldos al confirmar.
            </DialogDescription>
          </DialogHeader>
          {settings && (
            <>
              <Connection channel="gmail" />
              <Connection channel="android" />
            </>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!current}
        onOpenChange={(open) => {
          if (!open) select(undefined);
        }}
      >
        <DialogContent
          className="sm:max-w-2xl"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          {current && (
            <>
              <DialogHeader>
                <DialogTitle>Revisar captura</DialogTitle>
                <DialogDescription>
                  {current.shared_card && (
                    <span className="text-primary block font-medium">
                      {sharedLabel(current)} · Se revisa una vez para todo el
                      hogar
                    </span>
                  )}
                  {label(current)} · {formatUSD(current.cents / 100)}
                </DialogDescription>
              </DialogHeader>
              {current.notices && current.notices.length > 1 && (
                <details className="rounded-xl border p-3 text-sm">
                  <summary className="text-income cursor-pointer font-semibold">
                    {current.notices.length} avisos unificados ·{" "}
                    {current.notices
                      .map((n) => n.channel.toUpperCase())
                      .join(" · ")}
                  </summary>
                  {current.notices.map((n) => (
                    <div className="my-2 text-xs" key={n.channel}>
                      <strong>
                        {n.channel.toUpperCase()}
                        {current.shared_card && n.sender
                          ? " · " + member(n.sender)
                          : ""}
                      </strong>{" "}
                      · {n.occurred} · {n.clock}
                      <p>{n.merchant}</p>
                    </div>
                  ))}
                  {current.kind === "purchase" && (
                    <button
                      className={button}
                      disabled={busy}
                      onClick={() => reconcile(null)}
                    >
                      Son compras distintas · Separar
                    </button>
                  )}
                </details>
              )}
              {!!current.existing?.length && (
                <section className="rounded-xl border p-3 text-sm">
                  <strong>¿Ya registraste esta compra?</strong>
                  <p className="text-muted-foreground text-xs">
                    Coinciden tarjeta, fecha e importe. Vincular conserva el
                    gasto original sin volver a descontarlo.
                  </p>
                  {current.existing.map((e) => (
                    <div
                      key={e.movement}
                      className="mt-2 flex items-center justify-between gap-2 border-t pt-2"
                    >
                      <div className="min-w-0 break-words">
                        {e.title}
                        <p className="text-muted-foreground text-xs">
                          {e.account_name} · {formatUSD(current.cents / 100)}
                          {e.same_shop
                            ? " · Mismo comercio"
                            : e.place
                              ? " · " + e.place
                              : ""}
                        </p>
                      </div>
                      <button
                        disabled={busy}
                        className={button}
                        onClick={() => reconcile(e.movement)}
                      >
                        Vincular
                      </button>
                    </div>
                  ))}
                </section>
              )}
              <div className="bg-muted flex items-center justify-between gap-2 rounded-xl p-3 text-xs">
                <div>
                  {current.pair && (
                    <strong className="block">
                      Recepción · {label(current.pair)}. Al guardar se confirman
                      ambos avisos.
                      <button
                        type="button"
                        className="text-primary mt-2 block underline"
                        onClick={() => {
                          setSeparate((prev) => [...prev, current.id]);
                          select(undefined);
                        }}
                      >
                        Revisar por separado
                      </button>
                    </strong>
                  )}
                  {match?.note && (
                    <strong className="mb-1 block">{match.note}</strong>
                  )}
                  {!match && current.last4 && (
                    <strong className="mb-1 block">
                      Sin coincidencia única. Elige la cuenta y revisa las
                      terminaciones en Billetera.
                    </strong>
                  )}
                  {current.duplicate && (
                    <strong className="text-warning block">
                      {current.duplicate}. Comprueba antes de guardar.
                    </strong>
                  )}
                  {current.kind === "purchase"
                    ? "Revisa el comercio y edita la descripción para darle un título."
                    : current.kind === "incoming"
                      ? "¿Qué tipo de abono recibiste? Si es entre tus cuentas, elige Ingreso y cambia el tipo a Transferencia."
                      : current.pair
                        ? "Confirma las cuentas de origen y destino."
                        : "Si pagaste a un tercero, cambia el tipo a Gasto."}
                </div>
                <button
                  className={button}
                  disabled={busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        current.shared_card
                          ? "¿Descartar la compra para todo el hogar?"
                          : "¿Descartar este aviso sin crear un movimiento? Si hay un segundo aviso vinculado, quedará pendiente.",
                      )
                    )
                      start(async () => {
                        if (await discardCapture(current.id)) {
                          select(undefined);
                          toast.success("Captura descartada.");
                        } else toast.error("Actualiza la bandeja.");
                      });
                  }}
                >
                  Descartar
                </button>
              </div>
              {current.kind === "incoming" && !!current.shares?.length && (
                <details className="rounded-xl border p-3 text-sm">
                  <summary className="text-primary cursor-pointer font-semibold">
                    Cobrar cuenta repartida · {current.shares.length}{" "}
                    coincidencias
                  </summary>
                  <p className="my-2 text-xs">
                    Coinciden por importe. Verifica quién pagó. Se registrará un
                    único ingreso y se marcará su parte como pagada.
                  </p>
                  {current.shares.map((s) => (
                    <details
                      key={s.source_id + s.member_index}
                      className="border-t py-2"
                    >
                      <summary className="cursor-pointer">
                        {s.member_name} · {s.purchase} · {s.purchased}
                      </summary>
                      <ActionForm
                        action={collectShare}
                        label="Confirmar cobro"
                        className="grid gap-2 pt-2"
                        onSuccess={() => {
                          select(undefined);
                          router.refresh();
                        }}
                      >
                        <input
                          type="hidden"
                          name="capture"
                          value={current.id}
                        />
                        <input
                          type="hidden"
                          name="source"
                          value={s.source_id}
                        />
                        <input
                          type="hidden"
                          name="member"
                          value={s.member_index}
                        />
                        <input
                          type="hidden"
                          name="name"
                          value={s.member_name}
                        />
                        <input
                          type="hidden"
                          name="total"
                          value={current.cents}
                        />
                        <input
                          type="hidden"
                          name="date"
                          value={current.occurred}
                        />
                        <select
                          name="account"
                          aria-label="Cuenta receptora"
                          required
                          defaultValue={match?.id ?? ""}
                          className="bg-background rounded-lg border p-2"
                        >
                          <option value="">Cuenta receptora</option>
                          {options.accounts
                            .filter(
                              (a) => !a.is_archived && a.type !== "credit_card",
                            )
                            .map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                        </select>
                        <select
                          name="category"
                          aria-label="Categoría del ingreso"
                          required
                          defaultValue=""
                          className="bg-background rounded-lg border p-2"
                        >
                          <option value="">Categoría de ingreso</option>
                          {options.categories
                            .filter(
                              (a) => !a.is_archived && a.type === "income",
                            )
                            .map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                        </select>
                      </ActionForm>
                    </details>
                  ))}
                </details>
              )}
              {current.kind === "incoming" && options.loanPeople && (
                <div
                  className="grid grid-cols-2 gap-2"
                  role="group"
                  aria-label="Tipo de abono"
                >
                  {(["income", "loans"] as const).map((key) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={mode === key}
                      onClick={() => setMode(key)}
                      className="aria-pressed:bg-primary aria-pressed:text-primary-foreground rounded-xl border px-2 py-3 text-sm font-medium"
                    >
                      {key === "income" ? "Ingreso" : "Abono a préstamos"}
                    </button>
                  ))}
                </div>
              )}
              {current.kind === "incoming" &&
                options.loanPeople &&
                mode === "loans" && (
                  <DepositDistribution
                    capture={current}
                    accounts={options.accounts}
                    initial={match?.id}
                    onSuccess={() => {
                      select(undefined);
                      router.refresh();
                    }}
                  />
                )}
              {(current.kind !== "incoming" ||
                !options.loanPeople ||
                mode === "income") && (
                <TransactionForm
                  capture={{ ...current, otherId: other?.id }}
                  options={options}
                  initialAccountId={match?.id}
                  onSuccess={() => {
                    select(undefined);
                    router.refresh();
                  }}
                />
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
