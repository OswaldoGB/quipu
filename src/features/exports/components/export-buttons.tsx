"use client";

import { useState } from "react";
import { Download, LoaderCircle } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { csvText, type ExportRow } from "../format";


async function fetchExport(
  target: string,
  format: string,
  filters: Record<string, string> = {},
) {
  const params = new URLSearchParams(window.location.search);
  Object.entries(filters).forEach(([key, value]) => params.set(key, value));
  params.set("table", target);
  params.set("format", format);
  const response = await fetch(`/api/export?${params}`);
  if (!response.ok || !response.headers.get("content-disposition")) {
    const detail = await response.json().catch(() => null);
    throw new Error(detail?.error ?? "No se pudo descargar. Revisa tu sesión.");
  }
  return response.blob();
}

function saveFile(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Descarga desde fuera de ExportButtons (p. ej. un menú), con aviso si falla. */
export async function downloadExport(target: string, format: "csv" | "xlsx") {
  try {
    saveFile(await fetchExport(target, format), `quipu-${target}.${format}`);
  } catch (error) {
    toast.error(error instanceof Error ? error.message : "No se pudo descargar.");
  }
}

export function ExportButtons({
  compact = false,
  target,
  filters = {},
  rows,
}: {
  target: string;
  filters?: Record<string, string>;
  rows?: ExportRow[];
  compact?: boolean;
}) {
  const [pending, setPending] = useState(false);
  async function download(format: string) {
    setPending(true);
    try {
      let file: Blob;
      if (rows) {
        file =
          format === "csv"
            ? new Blob([csvText(rows)], { type: "text/csv;charset=utf-8" })
            : new Blob(
                [
                  await (
                    await import("../workbook")
                  ).excelFile([{ name: "Proyecciones", rows }]),
                ],
                {
                  type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                },
              );
      } else {
        file = await fetchExport(target, format, filters);
      }
      saveFile(file, `quipu-${target}.${format}`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "No se pudo descargar.",
      );
    } finally {
      setPending(false);
    }
  }
  if (compact) {
    const label = pending ? "Preparando descarga…" : "Exportar movimientos";
    return (
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            disabled={pending}
            title={label}
            aria-label={label}
            className="text-muted-foreground hover:bg-muted hover:text-foreground data-[state=open]:bg-muted inline-flex size-10 items-center justify-center rounded-lg transition-colors sm:size-8"
          >
            {pending ? <LoaderCircle className="size-4 animate-spin" /> : <Download className="size-4" />}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-40">
          <DropdownMenuItem onSelect={() => download("csv")}>Descargar CSV</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => download("xlsx")}>Descargar Excel</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }
  return (
    <div className="flex flex-wrap gap-2" aria-label="Exportar datos">
      {["csv", "xlsx"].map((format) => (
        <button
          key={format}
          type="button"
          disabled={pending}
          onClick={() => download(format)}
          className="bg-secondary text-secondary-foreground rounded-lg px-3 py-2 text-xs font-medium disabled:opacity-50"
        >
          {pending
            ? "Preparando…"
            : format === "csv"
              ? "Descargar CSV"
              : "Descargar Excel"}
        </button>
      ))}
    </div>
  );
}
