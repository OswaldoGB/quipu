"use client";

import { Check, Copy, Eye, EyeOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { toast } from "sonner";

export function BankNumber({
  value,
  name,
  compact = false,
}: {
  value: string;
  name: string;
  compact?: boolean;
}) {
  const [visible, show] = useState(false);
  const [copied, mark] = useState(false);
  const [manual, fallback] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    function hide() {
      if (document.hidden) {
        show(false);
        fallback(false);
      }
    }
    document.addEventListener("visibilitychange", hide);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      mark(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => mark(false), 2000);
      toast.success("Número de cuenta copiado.");
    } catch {
      fallback(true);
    }
  }
  const style =
    "inline-flex min-h-10 min-w-10 items-center justify-center gap-1.5 rounded-xl text-primary hover:bg-primary/10 active:scale-95 transition focus-visible:ring-2";
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
      {!compact && (
        <>
          <span className="font-mono break-all tabular-nums select-text">
            {visible ? value : "•••• " + value.slice(-4)}
          </span>
          <button
            type="button"
            className={style}
            aria-label={
              visible ? "Ocultar número de cuenta" : "Ver número de cuenta"
            }
            onClick={() => show(!visible)}
          >
            {visible ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </>
      )}
      <button
        type="button"
        onClick={copy}
        title="Copiar número de cuenta"
        aria-label={"Copiar número de cuenta de " + name}
        className={style}
      >
        {copied ? <Check size={17} /> : <Copy size={16} />}
        {!compact && (copied ? "Copiado" : "Copiar")}
      </button>
      {manual && (
        <Dialog open={manual} onOpenChange={fallback}>
          <DialogContent className="sm:max-w-sm">
            <DialogTitle>{name}</DialogTitle>
            <DialogDescription>
              El navegador bloqueó la copia automática. Selecciona el número y
              pulsa Copiar.
            </DialogDescription>
            <input
              readOnly
              value={value}
              aria-label="Número de cuenta"
              onFocus={(e) => e.target.select()}
              onClick={(e) => e.currentTarget.select()}
              className="bg-background w-full rounded-lg border p-2"
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
