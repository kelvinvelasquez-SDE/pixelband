// PixelBand — PANTALLA = HOST: beat clock, cuantización, bots, puntaje, ganador, encore
import { sb, ensureAuth, room, uuid } from './sb.js';
import { BANDS, INSTRUMENTS, INST_ORDER, avatarsFor, ROUND_SECONDS, ENCORE_SECONDS, BPM, SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { Synth } from './audio.js';
import { Sprite } from './sprite.js';
import { startBg, confetti } from './bg.js';
import { downloadMidi } from './midi.js';

const $ = (id) => document.getElementById(id);
const synth = new Synth();
let user = null, chan = null, audioOn = false;

// ---------- estado ----------
const S = {
  phase: 'lobby', endsAt: 0, scores: { A: 0, B: 0 }, winner: null, song: null,
  votes: new Map(), bpm: BPM, roundId: null, voteId: 0,
};
const HOST_ID = uuid();            // los celulares siguen a UNA sola pantalla
const players = new Map();      // id -> info de presence
const pstats = new Map();       // id -> {taps:[], lastPad}
let pattern = { A: [], B: [], E: [] };
let stepHits = new Map();       // `${band}:${step}` -> Set(ids)
let bandStats = { A: {}, B: {} };
const energy = { A: 0, B: 0 };

// ---------- beat clock ----------
let t0 = 0, stepIdx = 0, nextStep = 0;
const stepDur = () => 60 / S.bpm / 4; // 16vo
function startClock() { t0 = nextStep = synth.now + 0.1; stepIdx = 0; setInterval(scheduler, 25); }
function rebaseClock(bpm) { S.bpm = bpm; synth.setBpm(bpm); t0 = nextStep; stepIdx = 0; }
function scheduler() {
  while (nextStep < synth.now + 0.12) { scheduleStep(stepIdx, nextStep); stepIdx++; nextStep = t0 + stepIdx * stepDur(); }
}
// Patrones de los bots (16 pasos)
const BOT = {
  perc:   [0, -1, 2, -1, 1, -1, 2, -1, 0, -1, 2, 0, 1, -1, 2, 2],
  bass:   [0, -1, -1, -1, -1, -1, 0, -1, 1, -1, -1, -1, 2, -1, 3, -1],
  melody: [-1, -1, 0, -1, -1, -1, 1, -1, -1, -1, 2, -1, 3, -1, 2, -1],
  fx:     [-1, -1, -1, -1, 2, -1, -1, -1, -1, -1, -1, -1, 0, -1, 3, -1],
};
const BOT_B = { // variación para la banda B
  perc:   [0, -1, 2, 2, 1, -1, 2, -1, -1, 0, 2, -1, 1, -1, 2, -1],
  bass:   [3, -1, -1, 3, -1, -1, 2, -1, 1, -1, -1, -1, 0, -1, -1, -1],
  melody: [3, -1, -1, -1, 2, -1, -1, -1, 1, -1, 2, -1, 0, -1, -1, -1],
  fx:     [-1, -1, -1, -1, -1, -1, 2, -1, -1, -1, 1, -1, -1, -1, 3, -1],
};
const panOf = (b) => (b === 'A' ? -0.45 : b === 'B' ? 0.45 : 0);
function scheduleStep(i, t) {
  if (i % 4 === 0) synth.click(t, i % 16 === 0);
  const live = S.phase === 'live' || S.phase === 'encore';
  if (!(live || S.phase === 'lobby')) return;
  const vel = S.phase === 'lobby' ? 0.28 : 0.45;
  const bands = S.phase === 'encore' ? ['E'] : ['A', 'B'];
  for (const b of bands) for (const inst of INST_ORDER) {
    if (humans(b, inst).length) continue;
    const pad = (b === 'B' ? BOT_B : BOT)[inst][i % 16];
    if (pad < 0) continue;
    synth.play(inst, pad, t, vel, panOf(b));
    later(t, () => hitVisual(b, inst, null, 0));
  }
}
const later = (t, fn) => setTimeout(fn, Math.max(0, (t - synth.now) * 1000));
const humans = (band, inst) => [...players.values()].filter((p) => (band === 'E' || p.band === band) && p.inst === inst);

// ---------- cuantización + puntaje ----------
function onTap(p) {
  if (!audioOn || !INSTRUMENTS[p.inst]) return;
  if (!players.has(p.id)) { players.set(p.id, { ...p }); renderSlots(); }
  const band = S.phase === 'encore' ? 'E' : p.band;
  const grid = INSTRUMENTS[p.inst].grid;                 // 1 = 16vos (perc/fx), 2 = 8vos (bajo/melodía)
  const g = grid * stepDur();
  const k = Math.ceil((synth.now - t0 + 0.012) / g);     // SNAP a la siguiente subdivisión
  const time = t0 + k * g, step = k * grid;
  synth.play(p.inst, p.pad, time, 1, panOf(band));

  let pts = 0;
  const st = pstats.get(p.id) || { taps: [], lastPad: -1 };
  pstats.set(p.id, st);
  const nowMs = performance.now();
  st.taps = st.taps.filter((x) => nowMs - x < 1000); st.taps.push(nowMs);
  if (S.phase === 'live') {
    const bs = bandStats[band];
    if (st.taps.length <= 4) {                           // >4 toques/s no suma
      pts = 1;                                           // ritmo
      if (st.lastPad !== -1 && st.lastPad !== p.pad) pts += 2; // sonido nuevo
      const key = band + ':' + step; const set = stepHits.get(key) || new Set();
      if ([...set].some((id) => id !== p.id)) { pts *= 2; bs.sync = (bs.sync || 0) + 1; } // sincronía ×2
      set.add(p.id); stepHits.set(key, set);
      S.scores[band] += pts;
    } else bs.spam = (bs.spam || 0) + 1;
    bs.taps = (bs.taps || 0) + 1;
    bs.pads = bs.pads || {}; bs.pads[p.inst + p.pad] = 1;
    bs.inst = bs.inst || {}; bs.inst[p.inst] = (bs.inst[p.inst] || 0) + 1;
    if (pattern[band].length < 1500) pattern[band].push({ s: step, i: p.inst, p: p.pad });
  } else if (S.phase === 'encore' && pattern.E.length < 1500) pattern.E.push({ s: step, i: p.inst, p: p.pad });
  st.lastPad = p.pad;
  later(time, () => hitVisual(band, p.inst, p, pts));
}

// ---------- UI de bandas ----------
const slots = { A: {}, B: {} };
let scale = 2;
function buildSlots() {
  for (const b of ['A', 'B']) {
    const box = $('slots' + b); box.innerHTML = '';
    INST_ORDER.forEach((inst, n) => {
      const el = document.createElement('div'); el.className = 'slot';
      el.innerHTML = `<div class="pulse"></div><div class="lbl">${INSTRUMENTS[inst].emoji} ${INSTRUMENTS[inst].label}</div><div class="more"></div><div class="spr"></div><div class="who"></div>`;
      box.appendChild(el);
      const def = avatarsFor(inst)[(b === 'A' ? 0 : 1) + n % 2];
      slots[b][inst] = { el, sprite: new Sprite(el.querySelector('.spr'), def, scale), def, who: el.querySelector('.who'), more: el.querySelector('.more') };
    });
  }
  fitSlots();
}
function fitSlots() {
  const r = $('slotsA').getBoundingClientRect();
  const cw = r.width / 2 - 10, ch = r.height / 2 - 30;
  scale = Math.max(1, Math.min(Math.floor(cw / 176), Math.floor(ch / 140)));
  if (scale < 1) scale = 1;
  for (const b of ['A', 'B']) for (const inst of INST_ORDER) slots[b][inst].sprite.resize(scale);
}
addEventListener('resize', fitSlots);
function renderSlots() {
  for (const b of ['A', 'B']) {
    let total = 0, bots = 0;
    for (const inst of INST_ORDER) {
      const s = slots[b][inst]; const hs = humans(b, inst); total += hs.length;
      if (hs.length) {
        s.el.classList.remove('bot');
        const lead = hs.find((h) => h.id === s.leadId) || hs[0]; s.leadId = lead.id;
        s.sprite.set(lead.avatar); s.who.textContent = lead.name;
        s.more.style.display = hs.length > 1 ? '' : 'none'; s.more.textContent = '+' + (hs.length - 1);
      } else {
        bots++; s.el.classList.add('bot'); s.sprite.set(s.def);
        s.who.textContent = `🤖 BOT · ¡UNETE!`; s.more.style.display = 'none';
      }
    }
    $('count' + b).textContent = `👥 ${total} músico${total === 1 ? '' : 's'}${bots ? ` · 🤖 ${bots} bot${bots > 1 ? 's' : ''} tocando ${INST_ORDER.filter((i) => !humans(b, i).length).map((i) => INSTRUMENTS[i].label.toLowerCase()).join(', ')}… ¡únete!` : ''}`;
  }
  updatePhaseLabel();
  if (S.phase === 'encore') buildEncore();
}
const encoreSprites = new Map();
function hitVisual(band, inst, p, pts) {
  const now = performance.now();
  if (band === 'E') {
    const sp = encoreSprites.get(p ? p.id : 'bot-' + inst); if (sp) sp.hit(now);
    energy.A = Math.min(1.2, energy.A + 0.05); energy.B = Math.min(1.2, energy.B + 0.05);
    return;
  }
  const s = slots[band][inst]; if (!s) return;
  if (p && humans(band, inst).length > 1 && p.id !== s.leadId) {
    const pl = players.get(p.id); if (pl) { s.leadId = p.id; s.sprite.set(pl.avatar); s.who.textContent = pl.name; }
  }
  s.sprite.hit(now); s.el.classList.add('hit'); clearTimeout(s.tm); s.tm = setTimeout(() => s.el.classList.remove('hit'), 110);
  energy[band] = Math.min(1.2, energy[band] + (p ? 0.07 + pts * 0.015 : 0.025));
}

// ---------- loop de render 60fps ----------
const beatEls = [...$('beat').children];
let lastQ = -1;
function frame(t) {
  for (const b of ['A', 'B']) {
    for (const inst of INST_ORDER) slots[b][inst]?.sprite.tick(t);
    energy[b] *= 0.965; $('en' + b).style.width = Math.min(100, energy[b] * 85) + '%';
  }
  for (const sp of encoreSprites.values()) sp.tick(t);
  if (audioOn) {
    const q = Math.floor((synth.now - t0) / (stepDur() * 4));
    if (q !== lastQ) { lastQ = q; beatEls.forEach((e, i) => e.classList.toggle('on', i === ((q % 4) + 4) % 4)); }
  }
  if (meterOn) { mLevel = Math.max(mLevel * 0.97, micLevel()); $('meterFill') && ($('meterFill').style.width = Math.min(100, mLevel * 260) + '%'); }
  requestAnimationFrame(frame);
}
startBg($('bg'), () => ({
  beat: audioOn ? (((synth.now - t0) / (stepDur() * 4)) % 1 + 1) % 1 : 0.5,
  ea: Math.min(1, energy.A), eb: Math.min(1, energy.B), mode: S.phase === 'encore' ? 'E' : 'AB',
}));

// ---------- timer / HUD ----------
function updatePhaseLabel() {
  const n = players.size;
  const lbl = { countdown: '🥊 PREPARADOS', lobby: 'LOBBY', live: '🔴 EN VIVO', drumroll: '🥁 …', winner: '🏆 GANADOR', vote: '🗳️ VOTACION', encore: '✨ ENCORE' }[S.phase];
  $('phase').innerHTML = `${lbl} · <b>${n}</b> jugador${n === 1 ? '' : 'es'}${user ? '' : ' · sin-auth'}`;
}
function hud() {
  const left = Math.max(0, Math.ceil((S.endsAt - Date.now()) / 1000));
  const tm = $('timer');
  if (S.phase === 'live' || S.phase === 'encore' || S.phase === 'vote') {
    tm.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; tm.classList.toggle('low', left <= 10);
  } else { tm.textContent = S.phase === 'lobby' ? 'LISTOS' : S.phase === 'countdown' ? (S.count === 'VS' ? 'VS' : S.count || '') : '★'; tm.classList.remove('low'); }
  $('scoreA').textContent = S.scores.A; $('scoreB').textContent = S.scores.B;
  $('tugA').style.flexGrow = S.scores.A + 5; $('tugB').style.flexGrow = S.scores.B + 5;
  $('startBtn').style.display = S.phase === 'lobby' ? '' : 'none';
  if (S.phase === 'vote') renderVote();
  if (S.phase === 'encore' && $('encTimer')) $('encTimer').textContent = `${left}s`;
  if (S.phase === 'live' && Date.now() >= S.endsAt) endRound();
  else if (S.phase === 'vote' && Date.now() >= S.endsAt) startEncore();
  else if (S.phase === 'encore' && Date.now() >= S.endsAt) finishEncore();
}
setInterval(hud, 200);
// el estado se reparte a TODOS los celulares: con mucha gente se manda cada 2 s (los cels interpolan el reloj)
(function stateLoop() { broadcastState(); setTimeout(stateLoop, players.size > 20 ? 2000 : 1000); })();
// presupuesto de eventos Realtime (Free = 100/s). ?budget=500 si el proyecto es Pro.
const BUDGET = +(new URLSearchParams(location.search).get('budget') || 100);
function tapWindow() { // ms que cada celular agrupa sus toques antes de enviarlos
  const n = Math.max(1, players.size);
  const stateEv = n / (n > 20 ? 2 : 1), beatEv = n / 5;          // estado + latidos
  const M = Math.max(4, (BUDGET * 0.75 - stateEv - beatEv) / 2);  // msgs de toques/s (envío + entrega = 2)
  return Math.round(Math.min(4000, Math.max(120, (1000 * n) / M)));
}

// ---------- realtime ----------
function broadcastState() {
  if (!chan) return;
  const v = voteCounts();
  chan.send({ type: 'broadcast', event: 'state', payload: {
    phase: S.phase, left: Math.max(0, Math.ceil((S.endsAt - Date.now()) / 1000)), scores: S.scores, winner: S.winner,
    song: S.song && { name: S.song.name, comment: S.song.comment, band: S.song.band }, songId: S.song?.id, songBpm: S.song?.bpm, votes: v,
    host: HOST_ID, count: S.count, names: S.names, win: tapWindow(), now: Date.now(), beat0: audioOn ? Date.now() - (synth.now - t0) * 1000 : 0, voteId: S.voteId, bpm: S.bpm, dur: { live: ROUND_SECONDS, vote: VOTE_SECONDS, encore: ENCORE_SECONDS }[S.phase] || 0,
  } });
}
function broadcastSong() {
  if (chan && S.song) chan.send({ type: 'broadcast', event: 'song', payload: { name: S.song.name, bpm: S.song.bpm, pattern: S.song.pattern.slice(0, 900) } });
}
async function connect() {
  user = await ensureAuth();
  const key = 'host-' + (user?.id || uuid());
  chan = room(key);  // room:main → el host publica `state` y anuncia su Presence
  // room:input → SOLO la pantalla se suscribe. Los celulares envían por REST: sin fan-out N².
  const input = sb.channel('room:input', { config: { broadcast: { self: false } } });
  input.on('broadcast', { event: 'join' }, ({ payload }) => seen(payload));
  input.on('broadcast', { event: 'taps' }, ({ payload }) => {
    seen(payload);
    for (const t of (payload.taps || []).slice(0, 24)) setTimeout(() => onTap({ ...payload, pad: t.p | 0 }), Math.min(4000, t.dt | 0));
  });
  input.on('broadcast', { event: 'vote' }, ({ payload }) => {
    if (S.phase !== 'vote' || payload.voteId !== S.voteId || S.votes.has(payload.id)) return; // 1 voto por persona
    S.votes.set(payload.id, payload.choice === 'v1' ? 'v1' : 'v2'); renderVote();
  });
  input.subscribe();
  prepIntro();
  chan.subscribe(async (status) => {
    if (status === 'SUBSCRIBED') { await chan.track({ role: 'host', at: Date.now() }); updatePhaseLabel(); broadcastState(); }
  });
}

function seen(p) {
  if (!p?.id || !INSTRUMENTS[p.inst] || !['A', 'B'].includes(p.band)) return;
  const was = players.get(p.id);
  players.set(p.id, { id: p.id, band: p.band, inst: p.inst, name: String(p.name || '').slice(0, 16), avatar: p.avatar, seen: Date.now() });
  if (!was || was.band !== p.band || was.inst !== p.inst) renderSlots();
}
setInterval(() => { // quien no da señales en 35 s se va
  let ch = false; for (const [id, p] of players) if (Date.now() - p.seen > 35000) { players.delete(id); ch = true; }
  if (ch) renderSlots();
}, 5000);

// ---------- nombres épicos de bandas (al azar en cada ronda) ----------
const N1 = ['LOS DRAGONES', 'ESCUADRON', 'LOS TITANES', 'LA LEGION', 'LOS CICLONES', 'LOS FANTASMAS', 'LA PANDILLA', 'LOS GUERREROS', 'LOS REYES', 'LOS PIRATAS', 'LA BRIGADA', 'LOS MUTANTES'];
const N2 = ['DE NEON', 'DEL VOLCAN', 'CUANTICOS', 'DEL TRUENO', 'PIXELADOS', 'DE LA PUPUSA', 'GALACTICOS', 'DEL BEAT', 'TURBO', 'DEL ARCADE', 'DE FUEGO', 'ELECTRICOS'];
function randomNames() {
  const a1 = pick(N1), a2 = pick(N2), b1 = pick(N1.filter((x) => x !== a1)), b2 = pick(N2.filter((x) => x !== a2));
  return { A: a1 + ' ' + a2, B: b1 + ' ' + b2 };
}
function showNames() { $('nameA').textContent = S.names.A; $('nameB').textContent = S.names.B; }

// ---------- fases ----------
const ov = $('ov');
function overlay(html, cls = '') { ov.className = 'overlay show ' + cls; ov.innerHTML = html; }
function hideOverlay() { ov.className = 'overlay'; ov.innerHTML = ''; }

// ---------- intro estilo ring: ElevenLabs con marcas de tiempo → 3-2-1 sincronizado con la voz ----------
let intro = null;
const introText = (n) => `¡Señoras y señores! ¡En esta esquina... ${title2(n.A)}! ¡Y en esta otra esquina... ${title2(n.B)}! <break time="0.6s" /> ¿Están listos? <break time="0.5s" /> ¡TRES! <break time="0.7s" /> ¡DOS! <break time="0.7s" /> ¡UNO! <break time="0.6s" /> ¡A TOCAAAR!`;
const MARKS = [['A', 'En esta esquina'], ['B', 'Y en esta otra'], ['3', '¡TRES'], ['2', '¡DOS'], ['1', '¡UNO'], ['GO', '¡A TOC']];
function prepIntro() { // se genera ANTES de presionar iniciar → arranque sin espera
  const names = { ...S.names }, text = introText(names);
  intro = { key: names.A + '|' + names.B, p: (async () => {
    const { data: ses } = await sb.auth.getSession();
    const r = await fetch(SUPABASE_URL + '/functions/v1/announce', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + (ses.session?.access_token || SUPABASE_ANON_KEY) },
      body: JSON.stringify({ text, timestamps: true, hype: true }),
    });
    if (!r.ok) throw new Error('intro ' + r.status);
    const d = await r.json();
    const chars = d.alignment.characters.join(''), st = d.alignment.character_start_times_seconds;
    const marks = MARKS.map(([k, w]) => [k, st[chars.indexOf(w)] ?? null]).filter(([, t]) => t !== null);
    const bin = atob(d.audio_base64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { bytes: bytes.buffer, marks };
  })() };
  intro.p.catch((e) => console.warn('[intro] sin voz precargada:', e.message));
}
async function startRound() {
  if (S.phase !== 'lobby' || !audioOn) return;
  S.scores = { A: 0, B: 0 }; S.winner = null; S.song = null; pattern = { A: [], B: [], E: [] };
  stepHits = new Map(); bandStats = { A: {}, B: {} }; pstats.clear(); S.roundId = null;
  S.phase = 'countdown'; S.count = 'VS'; S.endsAt = 0; $('lastSong').style.display = 'none';
  overlay(`<h2 class="glow-e">🥊 BATALLA DE BANDAS 🥊</h2>
    <h1 class="glow-a" id="vsA" style="opacity:.2;transition:opacity .3s">${S.names.A}</h1>
    <h2 class="glow-e">VS</h2>
    <h1 class="glow-b" id="vsB" style="opacity:.2;transition:opacity .3s">${S.names.B}</h1>
    <h1 id="cnt" class="glow-e" style="font-size:clamp(60px,14vw,260px);min-height:1.1em"></h1>`);
  updatePhaseLabel(); broadcastState();
  const show = (k) => {
    if (S.phase !== 'countdown') return;
    if (k === 'A' || k === 'B') { const el = $('vs' + k); if (el) { el.style.opacity = 1; el.classList.add('pop'); } synth.perc(3, synth.now, 0.5, k === 'A' ? -0.5 : 0.5); return; }
    S.count = k === 'GO' ? '¡A TOCAR!' : k;
    const c = $('cnt'); if (c) { c.textContent = S.count; c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop'); }
    synth.perc(0, synth.now, 1, 0); if (k === 'GO') synth.perc(3, synth.now, 1, 0);
    broadcastState();
    if (k === 'GO') setTimeout(goLive, 350);
  };
  let it = null;
  try { if (intro?.key === S.names.A + '|' + S.names.B) it = await Promise.race([intro.p, new Promise((_, r) => setTimeout(() => r(new Error('lento')), 4000))]); }
  catch (e) { console.warn('[intro]', e.message); }
  if (it) {
    const buf = await synth.ctx.decodeAudioData(it.bytes.slice(0));
    const src = synth.ctx.createBufferSource(), g = synth.ctx.createGain();
    g.gain.value = 1.3; src.buffer = buf; src.connect(g).connect(synth.ctx.destination);
    const t0 = synth.now + 0.05; src.start(t0);
    for (const [k, t] of it.marks) later(t0 + t, () => show(k));
    if (!it.marks.some(([k]) => k === 'GO')) later(t0 + buf.duration, () => show('GO'));
  } else { // respaldo: voz del navegador palabra por palabra
    const say = (w) => { try { const u = new SpeechSynthesisUtterance(w); u.lang = 'es-MX'; u.rate = 1.1; speechSynthesis.speak(u); } catch {} };
    [['A', 0.3], ['B', 1.3], ['3', 2.5], ['2', 3.5], ['1', 4.5], ['GO', 5.5]].forEach(([k, t]) => setTimeout(() => {
      show(k); if (!['A', 'B'].includes(k)) say(k === 'GO' ? '¡A tocar!' : { 3: 'tres', 2: 'dos', 1: 'uno' }[k]);
    }, t * 1000));
  }
}
async function goLive() {
  if (S.phase !== 'countdown') return;
  S.phase = 'live'; S.count = null; S.endsAt = Date.now() + ROUND_SECONDS * 1000;
  hideOverlay(); renderSlots(); broadcastState();
  if (user) {
    const { data, error } = await sb.from('rounds').insert({ bpm: S.bpm, host_id: user.id }).select('id').single();
    if (!error) S.roundId = data.id; else console.warn('[db] rounds', error.message);
  }
}
function endRound() {
  S.phase = 'drumroll'; broadcastState(); updatePhaseLabel();
  synth.drumroll(3);
  overlay(`<h2 class="glow-e">Y LA BANDA GANADORA ES…</h2><h1 class="shake">🥁🥁🥁</h1>`);
  setTimeout(showWinner, 3200);
}
function statsFor(b) {
  const bs = bandStats[b] || {};
  const taps = bs.taps || 0;
  return {
    band: b, bandName: S.names[b], score: S.scores[b], players: [...players.values()].filter((p) => p.band === b).length,
    instruments: bs.inst || {}, taps, distinctNotes: Object.keys(bs.pads || {}).length,
    sync: taps ? Math.round(100 * (bs.sync || 0) / taps) : 0, spamBlocked: bs.spam || 0, bpm: S.bpm,
    rival: { score: S.scores[b === 'A' ? 'B' : 'A'] },
  };
}
const ADJ = ['Neón', 'Turbo', 'Cósmica', 'Pixelada', 'Volcánica', 'Salvaje', 'Galáctica', 'Eléctrica', 'Nocturna'];
const NOUN = ['Pupusa', 'Tormenta', 'Cumbia', 'Tortuga', 'Explosión', 'Fiesta', 'Volcán', 'Odisea', 'Chancleta'];
const COM = ['Sonó como un arcade en llamas. ¡Bravo!', 'El público no sabía música… y aun así lo logró.', 'Ritmo pixel perfecto, groove de 8 bits.', 'Esto merece un remix en Postgres.'];
const VOTE_SECONDS = 15;
const pick = (a) => a[(Math.random() * a.length) | 0];
async function nameSong(stats) {
  try {
    const r = await Promise.race([
      sb.functions.invoke('name-song', { body: stats }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 9000)),
    ]);
    if (r.error || !r.data?.name) throw r.error || new Error('sin nombre');
    return { name: r.data.name, comment: r.data.comment, ai: true };
  } catch (e) {
    console.warn('[ia] fallback local:', e.message);
    return { name: `${pick(NOUN)} ${pick(ADJ)}`, comment: pick(COM), ai: false };
  }
}
async function showWinner() {
  const w = S.scores.A === S.scores.B ? 'tie' : S.scores.A > S.scores.B ? 'A' : 'B';
  S.winner = w; S.phase = 'winner'; updatePhaseLabel();
  const col = w === 'tie' ? [BANDS.A.color, BANDS.B.color, '#fff'] : [BANDS[w].color, '#fff', BANDS[w].color];
  confetti($('confetti'), col); synth.fanfare();
  const title = w === 'tie' ? '¡EMPATE EPICO!' : `¡GANAN ${S.names[w]}!`;
  const gcls = w === 'tie' ? 'glow-e' : w === 'A' ? 'glow-a' : 'glow-b';
  const wc = w === 'tie' ? '#ffd23f' : BANDS[w].color;
  overlay(`<h1 class="${gcls} pop">${title}</h1>
    <h2><span class="glow-a">${S.scores.A}</span> vs <span class="glow-b">${S.scores.B}</span></h2>
    <div class="songname" style="--wc:${wc}" id="songName">🤖 La IA está bautizando tu canción…</div>
    <p class="comment" id="songComment"></p>
    <div id="mwrap" style="display:${micStream ? 'flex' : 'none'};flex-direction:column;align-items:center;gap:1vh"><div class="small">👏 APLAUSOMETRO</div><div class="meter"><i id="meterFill"></i></div></div>`);
  broadcastState();
  const wb = w === 'tie' ? 'A' : w;
  const stats = statsFor(wb);
  const pat = w === 'tie' ? [...pattern.A, ...pattern.B].sort((a, b) => a.s - b.s) : pattern[w];
  const named = await nameSong(stats);
  S.song = { ...named, band: w, bpm: S.bpm, pattern: pat };
  $('songName') && ($('songName').textContent = `🎵 “${named.name}”`);
  $('songComment') && ($('songComment').textContent = (named.ai ? '🤖 ' : '') + named.comment);
  const who = w === 'tie' ? '¡Empate épico entre las dos bandas!' : `¡La banda ganadora es... ${title2(S.names[w])}!`;
  const speech = announce(`${who} Su canción se llama: ¡${named.name}! ${named.comment}`); // presentador con voz
  await persist(w, stats); broadcastState(); if (!S.song.id) broadcastSong(); // con DB, los cels leen la canción de Postgres
  const secs = await speech;                                     // la votación espera a que termine de hablar
  setTimeout(startVote, Math.min(25000, Math.max(7000, secs * 1000 + 2500)));
}
const ACC = { VOLCAN: 'Volcán', CUANTICOS: 'Cuánticos', GALACTICOS: 'Galácticos', ELECTRICOS: 'Eléctricos', ESCUADRON: 'Escuadrón', LEGION: 'Legión', NEON: 'Neón' };
const title2 = (t) => t.split(' ').map((w) => ACC[w] || (w.length <= 3 ? w.toLowerCase() : w[0] + w.slice(1).toLowerCase())).join(' ').replace(/^./, (c) => c.toUpperCase()); // voz: "LOS REYES DEL VOLCAN" → "Los Reyes del Volcán"

// ---------- presentador: ElevenLabs (Edge Function `announce`) → respaldo voz del navegador ----------
async function announce(text) {
  try {
    const { data: ses } = await sb.auth.getSession();
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch(SUPABASE_URL + '/functions/v1/announce', {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + (ses.session?.access_token || SUPABASE_ANON_KEY) },
      body: JSON.stringify({ text }),
    });
    clearTimeout(tm);
    if (!r.ok || !(r.headers.get('content-type') || '').includes('audio')) throw new Error('announce ' + r.status);
    const buf = await synth.ctx.decodeAudioData(await r.arrayBuffer());
    const src = synth.ctx.createBufferSource(), g = synth.ctx.createGain();
    g.gain.value = 1.3; src.buffer = buf; src.connect(g).connect(synth.ctx.destination); src.start();
    return buf.duration;
  } catch (e) {
    console.warn('[voz] respaldo del navegador:', e.message);
    try {
      const u = new SpeechSynthesisUtterance(text); u.lang = 'es-MX'; u.rate = 1.05; u.pitch = 0.9;
      const v = speechSynthesis.getVoices().find((x) => x.lang.startsWith('es')); if (v) u.voice = v;
      speechSynthesis.speak(u); return text.length * 0.065;
    } catch { return 0; }
  }
}
async function persist(w, stats) {
  if (!user || !S.roundId) return;
  try {
    await sb.from('rounds').update({ status: 'closed', ended_at: new Date().toISOString(), winner: w, stats: { A: statsFor('A'), B: statsFor('B') } }).eq('id', S.roundId);
    await sb.from('scores').insert(['A', 'B'].map((b) => ({ round_id: S.roundId, band: b, score: S.scores[b], taps: bandStats[b].taps || 0, players: statsFor(b).players })));
    const { data } = await sb.from('songs').insert({ round_id: S.roundId, host_id: user.id, band: w, name: S.song.name, comment: S.song.comment, ai: S.song.ai, pattern: S.song.pattern.slice(0, 1500) }).select('id').single();
    if (data) S.song.id = data.id;
  } catch (e) { console.warn('[db]', e.message); }
}
function voteCounts() { let v1 = 0, v2 = 0; for (const c of S.votes.values()) c === 'v1' ? v1++ : v2++; return { v1, v2 }; }
function startVote() {
  S.phase = 'vote'; S.votes = new Map(); S.voteId = Date.now(); S.endsAt = Date.now() + VOTE_SECONDS * 1000; updatePhaseLabel();
  overlay(`<h2 class="glow-e">🗳️ ¿COMO CERRAMOS EL ENCORE?</h2><p>Vota desde tu celular · 1 voto por persona</p>
    <div class="votebar"><div class="v1" id="vb1" style="flex-grow:1">🔥 RAPIDO <span id="vn1">0</span></div><div class="v2" id="vb2" style="flex-grow:1">😎 CHILL <span id="vn2">0</span></div></div>
    <h1 id="vtime" class="glow-e">15</h1>`);
  broadcastState();
}
function renderVote() {
  const { v1, v2 } = voteCounts();
  if (!$('vb1')) return;
  $('vb1').style.flexGrow = v1 + 1; $('vb2').style.flexGrow = v2 + 1; $('vn1').textContent = v1; $('vn2').textContent = v2;
  $('vtime').textContent = Math.max(0, Math.ceil((S.endsAt - Date.now()) / 1000));
}
function buildEncore() {
  const row = $('encRow'); if (!row) return;
  row.innerHTML = ''; encoreSprites.clear();
  const list = [...players.values()].slice(0, 14);
  const s = Math.max(1, Math.min(3, Math.floor((innerWidth * 0.9) / ((list.length + 1) * 180))));
  const add = (key, avatar, name, bot) => {
    const w = document.createElement('div'); w.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:6px' + (bot ? ';opacity:.6' : '');
    const d = document.createElement('div'); w.appendChild(d);
    const n = document.createElement('div'); n.className = 'small'; n.textContent = name; w.appendChild(n);
    row.appendChild(w); encoreSprites.set(key, new Sprite(d, avatar, s));
  };
  for (const p of list) add(p.id, p.avatar, p.name);
  for (const inst of INST_ORDER) if (!humans('E', inst).length) add('bot-' + inst, avatarsFor(inst)[2], '🤖 ' + INSTRUMENTS[inst].label);
}
function startEncore() {
  const { v1, v2 } = voteCounts();
  const fast = v1 > v2 || (v1 === v2 && Math.random() < 0.5);
  rebaseClock(fast ? 140 : 92);
  S.phase = 'encore'; S.endsAt = Date.now() + ENCORE_SECONDS * 1000; updatePhaseLabel();
  $('screen').classList.add('encore');
  overlay(`<h1 class="glow-e pop">✨ ENCORE ✨</h1><h2>${fast ? '🔥 RAPIDO · 140 BPM' : '😎 CHILL · 92 BPM'} — ¡TODOS JUNTOS, UNA SOLA ORQUESTA!</h2>
    <div class="encore-row" id="encRow"></div><h2 class="glow-e" id="encTimer"></h2>`, 'encore');
  ov.style.background = 'rgba(5,6,14,.45)';
  buildEncore(); broadcastState();
}
function finishEncore() {
  S.phase = 'lobby'; rebaseClock(BPM); $('screen').classList.remove('encore'); ov.style.background = '';
  confetti($('confetti'), [BANDS.A.color, BANDS.B.color, BANDS.E.color]); synth.fanfare();
  hideOverlay(); encoreSprites.clear(); S.endsAt = 0;
  S.names = randomNames(); showNames(); prepIntro(); // nombres de la próxima ronda + su intro precargada
  if (S.song) { $('lastSong').style.display = 'flex'; $('lastName').textContent = '🎵 ' + S.song.name; }
  updatePhaseLabel(); broadcastState();
}
function replay() {
  if (!S.song?.pattern?.length || !audioOn) return;
  const p = S.song.pattern, s0 = p[0].s, d = 60 / S.song.bpm / 4, t = synth.now + 0.15;
  for (const e of p) synth.play(e.i, e.p, t + (e.s - s0) * d, 0.9, 0);
}
const midi = () => S.song?.pattern?.length && downloadMidi(S.song.pattern, S.song.bpm, S.song.name);

// ---------- aplausómetro (micrófono) ----------
let micStream = null, micAn = null, meterOn = false, mLevel = 0;
async function enableMic() {
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    micAn = synth.ctx.createAnalyser(); micAn.fftSize = 512;
    synth.ctx.createMediaStreamSource(micStream).connect(micAn); meterOn = true;
    if ($('mwrap')) $('mwrap').style.display = 'flex';
  } catch (e) { console.warn('mic', e.message); }
}
function micLevel() {
  if (!micAn) return 0; const a = new Uint8Array(micAn.fftSize); micAn.getByteTimeDomainData(a);
  let s = 0; for (const v of a) s += ((v - 128) / 128) ** 2; return Math.sqrt(s / a.length);
}

// ---------- arranque ----------
const joinUrl = location.origin + '/play';
$('joinurl').textContent = joinUrl.replace(/^https?:\/\//, '');
import('https://esm.sh/qrcode@1.5.4').then(({ default: QR }) => {
  const c = document.createElement('canvas'); $('qr').appendChild(c);
  QR.toCanvas(c, joinUrl, { margin: 1, width: 640, errorCorrectionLevel: 'M', color: { dark: '#0b0d1a', light: '#ffffff' } });
}).catch(() => { $('qr').innerHTML = `<img alt="QR" src="https://api.qrserver.com/v1/create-qr-code/?size=600x600&data=${encodeURIComponent(joinUrl)}">`; });

S.names = randomNames(); showNames(); buildSlots(); renderSlots(); requestAnimationFrame(frame); connect();
$('audioBtn').onclick = () => { synth.init(); audioOn = true; startClock(); hideOverlay(); };
$('startBtn').onclick = startRound;
$('replayBtn').onclick = replay; $('midiBtn').onclick = midi;
addEventListener('keydown', (e) => {
  if (e.code === 'Space') { e.preventDefault(); if (!audioOn) $('audioBtn')?.click(); else startRound(); }
  if (e.key === 'r') replay();
  if (e.key === 'd') midi();
  if (e.key === 'a' && audioOn) enableMic();
  if (e.key === 'e' && S.phase === 'live') S.endsAt = Date.now(); // terminar ronda ya (demo)
});
