// Escenario procedural: cielo nocturno, estrellas, reflectores de colores y público en silueta que brinca al beat
export function startBg(canvas, get = () => ({ beat: 0, ea: 0, eb: 0, mode: 'AB' })) {
  const ctx = canvas.getContext('2d');
  const PX = 4; // píxel lógico
  let W, H, stars, crowd;
  function resize() {
    W = Math.ceil(innerWidth / PX); H = Math.ceil(innerHeight / PX);
    canvas.width = W; canvas.height = H; canvas.style.imageRendering = 'pixelated';
    stars = Array.from({ length: Math.floor(W * H / 260) }, () => ({ x: Math.random() * W, y: Math.random() * H * 0.6, p: Math.random() * 6.28, s: Math.random() < 0.15 ? 2 : 1 }));
    crowd = Array.from({ length: Math.ceil(W / 7) }, (_, i) => ({ x: i * 7 + (Math.random() * 4 - 2), h: 10 + Math.random() * 9, ph: Math.random(), arm: Math.random() < 0.3 }));
  }
  addEventListener('resize', resize); resize();
  const pal = { A: [44, 232, 245], B: [255, 0, 68], E: [255, 210, 63] };
  function frame(t) {
    const s = get(); const ts = t / 1000;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#07081a'); g.addColorStop(0.6, '#181425'); g.addColorStop(1, '#262b44');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    for (const st of stars) {
      const a = 0.35 + 0.65 * Math.abs(Math.sin(ts * 1.3 + st.p));
      ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.fillRect(st.x | 0, st.y | 0, st.s, st.s);
    }
    // reflectores
    ctx.globalCompositeOperation = 'lighter';
    const beams = s.mode === 'E' ? ['E', 'E', 'A', 'B', 'E'] : ['A', 'A', 'B', 'B'];
    beams.forEach((k, i) => {
      const n = beams.length; const ox = W * (i + 0.5) / n;
      const ang = Math.sin(ts * (0.6 + i * 0.13) + i * 1.7) * 0.55;
      const en = k === 'A' ? s.ea : k === 'B' ? s.eb : Math.max(s.ea, s.eb, 0.5);
      const [r, gg, b] = pal[k]; const alpha = 0.06 + 0.16 * en + 0.08 * (1 - s.beat);
      const len = H * 1.1, wdt = W * 0.07;
      const tx = ox + Math.sin(ang) * len, ty = H - Math.cos(ang) * len;
      const gr = ctx.createLinearGradient(ox, H, tx, ty);
      gr.addColorStop(0, `rgba(${r},${gg},${b},${alpha})`); gr.addColorStop(1, `rgba(${r},${gg},${b},0)`);
      ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(ox - 3, H); ctx.lineTo(tx - wdt, ty); ctx.lineTo(tx + wdt, ty); ctx.lineTo(ox + 3, H); ctx.fill();
    });
    ctx.globalCompositeOperation = 'source-over';
    // público en silueta
    const jump = Math.pow(1 - s.beat, 3);
    ctx.fillStyle = '#05050c';
    for (const c of crowd) {
      const side = c.x < W / 2 ? s.ea : s.eb;
      const y = H - c.h - jump * (2 + 6 * side) * (0.5 + c.ph);
      ctx.fillRect(c.x | 0, y | 0, 5, c.h + 10);
      ctx.fillRect((c.x + 1) | 0, (y - 4) | 0, 3, 4);
      if (c.arm) ctx.fillRect((c.x + (c.ph > .5 ? 4 : -1)) | 0, (y - 7 - jump * 3) | 0, 2, 8);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// Confeti del color ganador
export function confetti(canvas, colors, ms = 4500) {
  const ctx = canvas.getContext('2d');
  canvas.width = innerWidth; canvas.height = innerHeight;
  const parts = Array.from({ length: 260 }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 200, y: innerHeight * 0.45, vx: (Math.random() - 0.5) * 26, vy: -Math.random() * 26 - 6,
    s: 6 + Math.random() * 10, c: colors[(Math.random() * colors.length) | 0], r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
  }));
  const t0 = performance.now();
  (function f(t) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of parts) {
      p.vy += 0.55; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
    }
    if (t - t0 < ms) requestAnimationFrame(f); else ctx.clearRect(0, 0, canvas.width, canvas.height);
  })(t0);
}
