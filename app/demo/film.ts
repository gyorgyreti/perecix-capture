// A made up video for the cutter: somebody scrolls in a magazine and clicks. It is recorded here by the browser, in real time.
import { samples } from './samples';

const W = 1920, H = 1200, FPS = 30;

export async function film(seconds: number) {
  const page = samples.article(1), chart = samples.chart(2), sheet = document.createElement('canvas'), c = sheet.getContext('2d')!;
  [sheet.width, sheet.height] = [W, H];
  const ease = (x: number) => ((x = Math.max(0, Math.min(1, x))), x * x * (3 - 2 * x));

  function draw(s: number) {
    const down = ease((s - 1) / 2.5) * 900 + ease((s - 5) / 2) * 1100, open = ease((s - 8.3) / 0.5);
    c.fillStyle = '#7d978c';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#e9e9e7';
    c.fillRect(150, 90, 1620, 60);
    for (const [i, color] of ['#d9685b', '#dcb14a', '#6fae6a'].entries()) {
      c.fillStyle = color;
      c.beginPath();
      c.arc(184 + i * 30, 120, 9, 0, 7);
      c.fill();
    }
    c.drawImage(page, 0, down, 1000, 600, 150, 150, 1620, 972);
    if (open) {
      c.globalAlpha = open;
      c.fillStyle = '#ffffff';
      c.shadowColor = 'rgba(0,0,0,.35)';
      c.shadowBlur = 50;
      c.fillRect(480, 260 + 30 * (1 - open), 960, 590);
      c.shadowBlur = 0;
      c.drawImage(chart, 500, 275 + 30 * (1 - open), 920, 558);
      c.globalAlpha = 1;
    }
    const x = 1300 - 420 * ease((s - 7) / 1), y = 520 + 160 * ease((s - 7) / 1) + 30 * Math.sin(s), ring = 1 - Math.abs(s - 8.2) / 0.35;
    if (ring > 0) {
      c.strokeStyle = c.fillStyle = `rgba(245,179,1,${ring})`;
      c.lineWidth = 6;
      c.beginPath();
      c.arc(x, y, 42, 0, 7);
      c.stroke();
      c.globalAlpha = 0.3;
      c.fill();
      c.globalAlpha = 1;
    }
    c.fillStyle = '#141414';
    c.strokeStyle = '#ffffff';
    c.lineWidth = 3;
    const pointer = new Path2D('M0 0V34L8 27L14 41L20 38L14 25H25Z');
    c.save();
    c.translate(x, y);
    c.fill(pointer);
    c.stroke(pointer);
    c.restore();
  }

  const frames = new Map<number, string>();
  const frame = (n: number) => {
    if (!frames.has(n)) {
      draw(n / FPS);
      const small = document.createElement('canvas');
      [small.width, small.height] = [Math.round((140 * W) / H), 140];
      small.getContext('2d')!.drawImage(sheet, 0, 0, small.width, small.height);
      frames.set(n, small.toDataURL());
    }
    return frames.get(n)!;
  };

  const type = ['video/mp4;codecs=avc1.640033', 'video/webm;codecs=vp9'].find((t) => MediaRecorder.isTypeSupported(t));
  const parts: Blob[] = [], recorder = new MediaRecorder(sheet.captureStream(FPS), { mimeType: type, videoBitsPerSecond: 12e6 });
  recorder.ondataavailable = (e) => parts.push(e.data);
  draw(0);
  recorder.start();
  const from = performance.now();
  await new Promise<void>((ok) => {
    const timer = setInterval(() => {
      const s = (performance.now() - from) / 1000;
      draw(s);
      if (s < seconds + 0.1) return;
      clearInterval(timer);
      recorder.onstop = () => ok();
      recorder.stop();
    }, 1000 / FPS);
  });
  return { url: URL.createObjectURL(new Blob(parts, { type })), w: W, h: H, frame };
}
