import { type Plan, distribute } from "./plan";
const usd = (n: number) => "$" + (n / 100).toFixed(2);
export function statement(
  plan: Plan,
  tx: { description: string; date: string },
  paid: Set<number>,
) {
  const { shares, subtotal, tip, total } = distribute(plan);
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  const height =
    435 +
    shares.reduce(
      (n, s) => n + 115 + 45 * (s.items.length + Number(!!s.gift)),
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
  rect(0, 0, 1080, 214, ink);
  rect(0, 0, 1080, 10, "#e69565");
  text("QUIPU    /    CUENTA REPARTIDA", 55, 68, 24, "#f5b48d", true);
  text(tx.date, 1020, 68, 24, "white", false, true);
  text(tx.description || "Cuenta compartida", 55, 139, 44, "white", true);
  text("CONSUMO", 57, 195, 20, "#d8cee9", true);
  text("PRECIO", 650, 195, 20, "#d8cee9", true, true);
  text("PROPINA", 824, 195, 20, "#d8cee9", true, true);
  text("TOTAL", 1015, 195, 20, "#d8cee9", true, true);
  let y = 234;
  shares.forEach((s, i) => {
    const h = 100 + 45 * (s.items.length + Number(!!s.gift));
    rect(32, y, 1016, h, "white", 22);
    text(s.name, 57, y + 48, 32, ink, true, false, 475);
    text(
      i === 0
        ? "ANFITRIÓN"
        : s.guest
          ? "INVITADO"
          : paid.has(i)
            ? "PAGADO"
            : s.total
              ? "POR PAGAR"
              : "SIN CONSUMO",
      818,
      y + 46,
      20,
      paid.has(i) ? "#12775c" : muted,
      true,
      true,
    );
    text(usd(s.total), 1015, y + 48, 31, purple, true, true);
    let row = y + 96;
    for (const l of s.items) {
      text(l.name, 57, row, 25, muted, false, false, 440);
      text(usd(l.base), 650, row, 25, ink, false, true);
      text(usd(l.tip), 824, row, 25, ink, false, true);
      text(usd(l.base + l.tip), 1015, row, 25, ink, false, true);
      row += 45;
    }
    if (s.gift) {
      text("Invitación compartida", 57, row, 25, muted);
      text(usd(s.gift), 1015, row, 25, ink, false, true);
    }
    y += h + 15;
  });
  rect(32, y, 1016, 155, purple, 22);
  text(
    "Consumo " +
      usd(subtotal) +
      "    ·    Propina " +
      (plan.fixedTip === undefined ? plan.tip + "%  " : "") +
      usd(tip),
    60,
    y + 51,
    25,
    "white",
  );
  text("Total de la cuenta", 60, y + 114, 34, "white", true);
  text(usd(total), 1015, y + 114, 43, "white", true, true);
  canvas.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "Quipu-cuenta-" + tx.date + ".png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  });
}
