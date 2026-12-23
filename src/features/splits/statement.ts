import { type Plan, distribute, displayCents } from "./plan";
const usd = (n: number) => "$" + (n / 100).toFixed(2);
export function statement(
  plan: Plan,
  tx: { description: string; date: string },
  paid: Set<number>,
) {
  const { shares, subtotal, tip, total } = distribute(plan);
  const canvas = document.createElement("canvas");
  const rowHeight = 36;
  const gap = 10;
  const blockHeight = (share: (typeof shares)[number]) =>
    65 + rowHeight * (share.items.length + Number(!!share.gift));
  const height =
    310 +
    shares.reduce(
      (n, s) => n + blockHeight(s) + gap,
      0,
    );
  const scale = Math.min(1, 14000 / height);
  canvas.width = Math.ceil(1080 * scale);
  canvas.height = Math.ceil(height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  const ink = "#232039",
    purple = "#6542ac",
    muted = "#716d83";
  function rect(
    x: number,
    y: number,
    w: number,
    h: number,
    color: string,
    r = 0,
  ) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  }
  function text(
    str: string,
    x: number,
    y: number,
    size = 26,
    color = ink,
    bold = false,
    right = false,
    width = 930,
  ) {
    ctx.font = (bold ? "700 " : "400 ") + size + "px Arial, sans-serif";
    ctx.fillStyle = color;
    ctx.textAlign = right ? "right" : "left";
    ctx.fillText(str, x, y, width);
  }
  rect(0, 0, 1080, height, "#f5f3fa");
  rect(0, 0, 1080, 165, ink);
  rect(0, 0, 1080, 10, "#e69565");
  text("QUIPU    /    CUENTA REPARTIDA", 55, 48, 24, "#f5b48d", true);
  text(tx.date, 1020, 48, 24, "white", false, true);
  text(tx.description || "Cuenta compartida", 55, 102, 40, "white", true);
  text("CONSUMO", 57, 146, 20, "#d8cee9", true);
  text("PRECIO", 650, 146, 20, "#d8cee9", true, true);
  text("PROPINA", 824, 146, 20, "#d8cee9", true, true);
  text("TOTAL", 1015, 146, 20, "#d8cee9", true, true);
  let y = 177;
  shares.forEach((s, i) => {
    const h = blockHeight(s);
    rect(32, y, 1016, h, "white", 22);
    text(s.name, 57, y + 37, 32, ink, true, false, 475);
    text(
      i === 0
        ? "ANFITRIÓN"
        : s.guest
          ? "INVITADO · NO PAGA"
          : paid.has(i)
            ? "PAGADO"
            : s.total
              ? "POR PAGAR"
              : "SIN CONSUMO",
      818,
      y + 36,
      20,
      paid.has(i) ? "#12775c" : muted,
      true,
      true,
    );
    if (s.guest) rect(840, y + 6, 191, 42, "#eeedf3", 12);
    text(usd(displayCents(s)), 1015, y + 37, 31, s.guest ? "#68657a" : purple, true, true, 160);
    let row = y + 74;
    for (const l of s.items) {
      text(l.name, 57, row, 25, muted, false, false, 465);
      text(usd(l.base), 650, row, 25, ink, false, true);
      text(usd(l.tip), 824, row, 25, ink, false, true);
      text(usd(l.base + l.tip), 1015, row, 25, ink, false, true);
      row += rowHeight;
    }
    if (s.gift) {
      text("Invitación compartida", 57, row, 25, muted);
      text(usd(s.gift), 1015, row, 25, ink, false, true);
    }
    y += h + gap;
  });
  rect(32, y, 1016, 113, purple, 22);
  text(
    "Consumo " +
      usd(subtotal) +
      "    ·    Propina " +
      (plan.fixedTip === undefined ? plan.tip + "%  " : "") +
      usd(tip),
    60,
    y + 38,
    25,
    "white",
  );
  text("Total de la cuenta", 60, y + 88, 34, "white", true);
  text(usd(total), 1015, y + 88, 43, "white", true, true);
  canvas.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "Quipu-cuenta-" + tx.date + ".png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  });
}
