// SMF real: format 1, PPQ 960. t0 tempo · t1 melodía/bajo/fx (GM) · t2 percusión (canal 10 = ch9)
import { NOTES, GM_PERC, FX_NOTES } from './audio.js';
const PPQ = 960;
const vlq = (n) => { const b = [n & 0x7f]; while ((n >>= 7)) b.unshift((n & 0x7f) | 0x80); return b; };
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const str = (s) => [...new TextEncoder().encode(s)];
function track(events) { // events: [{tick, data:[...]}]
  events.sort((a, b) => a.tick - b.tick || (a.off ? -1 : 1) - (b.off ? -1 : 1));
  const out = []; let last = 0;
  for (const e of events) { out.push(...vlq(e.tick - last), ...e.data); last = e.tick; }
  out.push(0, 0xff, 0x2f, 0);
  return [...str('MTrk'), ...u32(out.length), ...out];
}
const meta = (type, bytes) => [0xff, type, ...vlq(bytes.length), ...bytes];

// pattern: [{s: paso de 16vo, i: 'perc'|'bass'|'melody'|'fx', p: pad}]
export function buildMidi(pattern, bpm, title = 'PixelBand') {
  const T = PPQ / 4; // ticks por 16vo
  const t0 = [{ tick: 0, data: meta(0x03, str('Tempo')) },
    { tick: 0, data: meta(0x51, [(6e7 / bpm >> 16) & 255, (6e7 / bpm >> 8) & 255, (6e7 / bpm) & 255]) },
    { tick: 0, data: meta(0x58, [4, 2, 24, 8]) }, { tick: 0, data: meta(0x01, str(title)) }];
  const t1 = [{ tick: 0, data: meta(0x03, str('Melodia')) },
    { tick: 0, data: [0xc0, 80] },  // ch0 Lead 1 (square)
    { tick: 0, data: [0xc1, 38] },  // ch1 Synth Bass 1
    { tick: 0, data: [0xc2, 98] }]; // ch2 FX 3 (crystal)
  const t2 = [{ tick: 0, data: meta(0x03, str('Percusion')) }];
  const s0 = pattern.length ? Math.min(...pattern.map((e) => e.s)) : 0;
  for (const e of pattern) {
    const tick = (e.s - s0) * T;
    if (e.i === 'perc') {
      const n = GM_PERC[e.p]; t2.push({ tick, data: [0x99, n, 110] }, { tick: tick + T, off: 1, data: [0x89, n, 0] });
    } else {
      const ch = e.i === 'melody' ? 0 : e.i === 'bass' ? 1 : 2;
      const n = e.i === 'fx' ? FX_NOTES[e.p] : NOTES[e.i][e.p];
      const len = e.i === 'bass' ? T * 2 : T * 2;
      t1.push({ tick, data: [0x90 | ch, n, 100] }, { tick: tick + len, off: 1, data: [0x80 | ch, n, 0] });
    }
  }
  const header = [...str('MThd'), ...u32(6), 0, 1, 0, 3, PPQ >> 8, PPQ & 255];
  return new Uint8Array([...header, ...track(t0), ...track(t1), ...track(t2)]);
}
export function downloadMidi(pattern, bpm, title) {
  const blob = new Blob([buildMidi(pattern, bpm, title)], { type: 'audio/midi' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = (title || 'pixelband').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() + '.mid';
  document.body.appendChild(a); a.click(); a.remove();
}
