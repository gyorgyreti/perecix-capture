// A small PDF writer: every page is one picture, stored without loss. No library is needed for this much.

export interface Page {
  canvas: HTMLCanvasElement;
  /** Size of the page in points (1/72 inch). */
  w: number;
  h: number;
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const s = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

/** RGB rows as the difference from the row above (PNG's "Up" filter): screenshots get many times smaller this way. */
export function filtered(rgba: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const row = w * 3 + 1, out = new Uint8Array(row * h);
  for (let y = 0; y < h; y++) {
    let o = y * row, i = y * w * 4;
    out[o++] = 2;
    for (let x = 0; x < w; x++, i += 4) {
      for (let c = 0; c < 3; c++) out[o++] = rgba[i + c] - (y ? rgba[i + c - w * 4] : 0);
    }
  }
  return out;
}

const text = (s: string) => {
  // UTF-16 with a byte order mark, so that every letter of a title stays.
  let hex = 'FEFF';
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, '0');
  return `<${hex.toUpperCase()}>`;
};
const num = (v: number) => (Math.round(v * 100) / 100).toString();

export async function makePdf(pages: Page[], title: string, date = new Date()): Promise<Blob> {
  const parts: (string | Uint8Array)[] = [], at: number[] = [], enc = new TextEncoder();
  let size = 0;
  const add = (p: string | Uint8Array) => {
    const b = typeof p === 'string' ? enc.encode(p) : p;
    parts.push(b);
    size += b.length;
  };
  const object = (n: number, body: string, stream?: Uint8Array) => {
    at[n] = size;
    add(`${n} 0 obj\n${body}`);
    if (stream) {
      add('\nstream\n');
      add(stream);
      add('\nendstream');
    }
    add('\nendobj\n');
  };
  add('%PDF-1.5\n');
  add(new Uint8Array([37, 200, 201, 202, 203, 10]));
  const page = (i: number) => 4 + i * 3;
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${page(i)} 0 R`).join(' ')}] >>`);
  const two = (n: number) => String(n).padStart(2, '0');
  const when = `D:${date.getUTCFullYear()}${two(date.getUTCMonth() + 1)}${two(date.getUTCDate())}${two(date.getUTCHours())}${two(date.getUTCMinutes())}${two(date.getUTCSeconds())}Z`;
  object(3, `<< /Title ${text(title)} /Producer (Perecix Capture) /CreationDate (${when}) >>`);
  for (const [i, p] of pages.entries()) {
    const n = page(i), { width: w, height: h } = p.canvas;
    const pixels = p.canvas.getContext('2d')!.getImageData(0, 0, w, h).data;
    const image = await deflate(filtered(pixels, w, h)), draw = enc.encode(`q ${num(p.w)} 0 0 ${num(p.h)} 0 0 cm /P Do Q`);
    object(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(p.w)} ${num(p.h)}] /Contents ${n + 1} 0 R /Resources << /XObject << /P ${n + 2} 0 R >> >> >>`);
    object(n + 1, `<< /Length ${draw.length} >>`, draw);
    object(n + 2, `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`
      + ` /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ${w} >> /Length ${image.length} >>`, image);
  }
  const start = size, count = 4 + pages.length * 3;
  add(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let n = 1; n < count; n++) add(`${String(at[n]).padStart(10, '0')} 00000 n \n`);
  add(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}
