// Locate the paper from continuous light runs, ignoring short interruptions from printed text.
export function prepareReceipt(input: HTMLCanvasElement) {
  const { width: w, height: h } = input;
  if (w < 180 || h < 180) return input;
  const pixels = input.getContext("2d")!.getImageData(0, 0, w, h).data;
  const runs = Array.from({ length: h }, (_, y) => {
    let start = -1,
      last = -1,
      left = 0,
      right = 0;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (pixels[i + 1] < 165 || pixels[i + 2] < 135) continue;
      if (start < 0 || x - last > w * 0.035) start = x;
      last = x;
      if (x - start > right - left) {
        left = start;
        right = x;
      }
    }
    return { left, right, width: right - left };
  });
  const median = (a: number[]) =>
    a.sort((a, b) => a - b)[Math.floor(a.length / 2)];
  const paper = median(runs.map((r) => r.width));
  if (paper < w * 0.25 || paper > w * 0.94) return input;
  const rows = runs
    .map((r, i) => (r.width > paper * 0.72 && r.width < paper * 1.3 ? i : -1))
    .filter((i) => i >= 0);
  if (rows.length < h * 0.3) return input;
  const top = rows[Math.floor(rows.length * 0.005)],
    end = rows[Math.floor(rows.length * 0.995)];
  const width = Math.round(paper),
    height = end - top;
  const ink = new Uint8Array(width * height);
  const pad = Math.floor(width * 0.024);
  const edges = Array.from({ length: height }, (_, y) => {
    const near = runs.slice(Math.max(0, top + y - 45), top + y + 46);
    return [median(near.map((r) => r.left)), median(near.map((r) => r.right))];
  });
  for (let y = 0; y < height; y++) {
    const area = edges.slice(Math.max(0, y - 15), y + 16);
    const left = area.reduce((s, r) => s + r[0], 0) / area.length,
      right = area.reduce((s, r) => s + r[1], 0) / area.length;
    const row = new Uint8Array(width);

    for (let x = 0; x < width; x++) {
      const at = left + (x * (right - left)) / width;
      const pos = ((top + y) * w + Math.floor(at)) * 4;
      const f = at - Math.floor(at);
      row[x] = pixels[pos + 1] * (1 - f) + pixels[pos + 5] * f;
    }
    // Sliding local maximum keeps the contrast pass linear even on large photos.
    const queue = new Int32Array(width);
    let head = 0,
      tail = 0;
    for (let j = 0; j < width; j++) {
      while (head < tail && row[queue[tail - 1]] <= row[j]) tail--;
      queue[tail++] = j;
      const x = j - pad + 1;
      if (x < pad || x >= width - pad) continue;
      while (queue[head] < x - pad) head++;
      const contrast = row[queue[head]] - row[x];
      ink[y * width + x] = Math.max(0, Math.min(255, (contrast - 3) * 5));
    }
  }
  // Find local baselines using the horizontal projection of the ink. Thermal paper often curls.
  const step = Math.max(16, Math.floor(width * 0.09));
  const angles: number[] = [];
  for (let mid = 0; mid < height + step; mid += step) {
    let best = 0,
      slope = 0;
    for (let a = -12; a <= 12; a++) {
      let score = 0;
      for (let y = mid - step; y < mid + step; y++) {
        let sum = 0;
        for (let x = pad; x < width - pad; x += 3) {
          const v =
            ink[(y + Math.round(((x - width / 2) * a) / 100)) * width + x] || 0;
          sum += v;
        }
        score += sum * sum;
      }
      if (score > best) {
        best = score;
        slope = a / 100;
      }
    }
    angles.push(slope);
  }
  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  const ctx = out.getContext("2d")!,
    data = ctx.createImageData(width, height);
  for (let y = 0; y < height; y++) {
    const k = Math.floor(y / step),
      f = y / step - k;
    const smooth = (n: number) =>
      median(angles.slice(Math.max(0, n - 3), n + 4));
    const slope = smooth(k) * (1 - f) + smooth(k + 1) * f;
    for (let x = 0; x < width; x++) {
      const j = (y * width + x) * 4;
      const sy = y + slope * (x - width / 2),
        lo = Math.floor(sy),
        d = sy - lo;
      const color =
        255 -
        ((ink[lo * width + x] || 0) * (1 - d) +
          (ink[(lo + 1) * width + x] || 0) * d);
      data.data[j] = data.data[j + 1] = data.data[j + 2] = color;
      data.data[j + 3] = 255;
    }
  }
  ctx.putImageData(data, 0, 0);
  const scaled = document.createElement("canvas");
  const scale = Math.min(2.4, 1500 / width, 3200 / height);
  scaled.width = width * scale * 1.28;
  scaled.height = height * scale;
  scaled.getContext("2d")!.drawImage(out, 0, 0, scaled.width, scaled.height);
  return scaled;
}
