// Pictures drawn by code for trying things out: nothing from a real screen gets into the repository.

type Ctx = CanvasRenderingContext2D;
const font = (px: number, bold = false) => `${bold ? 700 : 400} ${px}px -apple-system, 'Segoe UI', sans-serif`;

function sheet(w: number, h: number, k: number, draw: (c: Ctx) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w * k;
  c.height = h * k;
  const ctx = c.getContext('2d')!;
  ctx.scale(k, k);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.textBaseline = 'middle';
  draw(ctx);
  return c;
}
const say = (c: Ctx, t: string, x: number, y: number, px = 13, color = '#26282b', bold = false) => {
  c.font = font(px, bold);
  c.fillStyle = color;
  c.fillText(t, x, y);
};
const box = (c: Ctx, x: number, y: number, w: number, h: number, color: string, r = 0) => {
  c.fillStyle = color;
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
};

export const orders = (k = 1) => sheet(900, 560, k, (c) => {
  box(c, 0, 0, 900, 48, '#2f5f9e');
  say(c, 'Sample Shop', 20, 24, 17, '#ffffff', true);
  say(c, 'Orders', 24, 82, 22, '#26282b', true);
  box(c, 744, 66, 132, 34, '#1fa971', 8);
  say(c, 'New order', 777, 83, 13, '#ffffff', true);
  const rows = [['1048', 'Blue mug', 'Paid', '12.50'], ['1047', 'Desk lamp', 'Waiting', '49.00'], ['1046', 'Notebook', 'Paid', '6.20'], ['1045', 'Water bottle', 'Sent', '18.90'], ['1044', 'Card number 4111 1111 1111 1111', 'Paid', '31.00'], ['1043', 'Pencil case', 'Sent', '9.40'], ['1042', 'Wall clock', 'Waiting', '27.30']];
  box(c, 24, 120, 852, 36, '#f0f2f5', 6);
  ['Number', 'Item', 'State', 'Price'].forEach((t, i) => say(c, t, [40, 150, 560, 780][i], 138, 12, '#5b5f64', true));
  rows.forEach((r, y) => {
    r.forEach((t, i) => say(c, t, [40, 150, 560, 780][i], 182 + y * 48));
    box(c, 24, 206 + y * 48, 852, 1, '#e6e6e3');
  });
});

export const map = (k = 1) => sheet(640, 420, k, (c) => {
  box(c, 0, 0, 640, 420, '#e8eee2');
  c.strokeStyle = '#ffffff';
  c.lineWidth = 16;
  for (const [a, b, d, e] of [[0, 120, 640, 180], [180, 0, 240, 420], [0, 330, 640, 280], [450, 0, 420, 420]]) {
    c.beginPath(); c.moveTo(a, b); c.lineTo(d, e); c.stroke();
  }
  box(c, 270, 190, 120, 70, '#b9d8a8', 10);
  say(c, 'Sample park', 292, 225, 12, '#3a5a2d');
  c.fillStyle = '#d43d2a';
  c.beginPath(); c.arc(330, 160, 9, 0, 7); c.fill();
});

export const chart = (k = 1) => sheet(560, 340, k, (c) => {
  say(c, 'Visitors by day', 20, 28, 16, '#26282b', true);
  [60, 110, 90, 160, 210, 150, 230].forEach((h, i) => box(c, 40 + i * 70, 300 - h, 44, h, i === 6 ? '#1fa971' : '#4e7364', 4));
  box(c, 20, 300, 520, 1, '#d5d5d1');
});

export const phone = (k = 1) => sheet(300, 620, k, (c) => {
  box(c, 0, 0, 300, 620, '#f4f4f2');
  say(c, 'Shopping list', 20, 60, 20, '#26282b', true);
  ['Bread', 'Milk', 'Apples', 'Rice', 'Tea'].forEach((t, i) => {
    box(c, 16, 96 + i * 58, 268, 48, '#ffffff', 10);
    say(c, t, 56, 120 + i * 58, 15);
    c.strokeStyle = '#4e7364'; c.lineWidth = 2; c.strokeRect(28, 111 + i * 58, 18, 18);
  });
});

export const article = (k = 1) => sheet(1000, 6400, k, (c) => {
  box(c, 0, 0, 1000, 70, '#26282b');
  say(c, 'Sample Magazine', 40, 35, 20, '#ffffff', true);
  let y = 130;
  for (let p = 1; y < 6300; p++) {
    say(c, `Part ${p}: a long page to scroll`, 120, y, 26, '#26282b', true);
    y += 44;
    if (p % 3 === 1) { box(c, 120, y, 760, 260, ['#8ccbdc', '#f6c28b', '#b9d8cb'][Math.floor(p / 3) % 3], 8); y += 290; }
    for (let i = 0; i < 9; i++, y += 26) say(c, `Line ${i + 1}. This text was made for testing and tells nothing about anybody or anything.`, 120, y, 15, '#3b3e42');
    y += 34;
  }
});

export const samples = { orders, map, chart, phone, article };
