// PixelBand — CELULAR: QR → auth anónima → banda/instrumento → 4 drum-pads
//
// ESCALA (plan Free = 100 eventos Realtime/s, contando CADA entrega):
//  · los toques NO van por room:main (eso los reenviaría a todos los celulares = N²).
//    Van por `room:input`, al que solo está suscrita la pantalla; el celular no se suscribe
//    y envía por REST → cada mensaje cuesta 1 envío + 1 entrega.
//  · los toques se agrupan en lotes; el tamaño del lote (win) lo calcula el host según
//    cuánta gente hay, para no pasar el presupuesto. La pantalla re-toca el lote con sus tiempos.
//  · la asignación de banda/instrumento se lee de Postgres (players), no de Presence.
import { sb, ensureAuth, uuid } from './sb.js';
import { BANDS, INSTRUMENTS, INST_ORDER, avatarsFor, ROOM } from './config.js';
import { Sprite } from './sprite.js';
import { downloadMidi } from './midi.js';

const $ = (id) => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const SIM = (qs.get('simulate') || '').toUpperCase();          // ?simulate=A | B  → auto-toca para pruebas
const store = sessionStorage, SKEY = 'pb-me-' + (SIM || 'x');
let me = null, chan = null, input = null, user = null, state = { phase: 'lobby' }, song = null, myVote = null, sprite = null, lastVoteId = null;

function assign(others) {
  const cnt = { A: 0, B: 0 }; others.forEach((p) => cnt[p.band]++);
  const band = SIM === 'A' || SIM === 'B' ? SIM : cnt.A < cnt.B ? 'A' : cnt.B < cnt.A ? 'B' : Math.random() < 0.5 ? 'A' : 'B';
  const ic = Object.fromEntries(INST_ORDER.map((i) => [i, 0]));
  others.filter((p) => p.band === band).forEach((p) => ic[p.inst]++);
  const min = Math.min(...Object.values(ic));
  const opts = INST_ORDER.filter((i) => ic[i] === min);                      // instrumento faltante
  const inst = opts[(Math.random() * opts.length) | 0];
  const used = new Set(others.map((p) => p.avatar));
  const avs = avatarsFor(inst).filter((a) => !used.has(a));
  const pool = avs.length ? avs : avatarsFor(inst);
  const avatar = pool[(Math.random() * pool.length) | 0];
  const name = avatar[0].toUpperCase() + avatar.slice(1) + '#' + String((Math.random() * 90 + 10) | 0);
  return { band, inst, avatar, name };
}
async function roster(id) { // quién está jugando ahora (últimos 3 min) — desde Postgres
  try {
    const since = new Date(Date.now() - 180000).toISOString();
    const { data, error } = await sb.from('players').select('id,band,instrument,avatar').gte('last_seen', since).neq('id', id).limit(500);
    if (error) throw error;
    return data.map((p) => ({ band: p.band, inst: p.instrument, avatar: p.avatar }));
  } catch (e) { console.warn('[roster]', e.message); return []; }
}
const send = (event, payload) => input?.send({ type: 'broadcast', event, payload }).catch?.(() => {});

async function join() {
  $('joinBtn').disabled = true; $('joinMsg').textContent = 'Conectando…';
  if (navigator.vibrate) navigator.vibrate(15);
  user = await ensureAuth();
  const saved = JSON.parse(store.getItem(SKEY) || 'null');
  const id = user?.id || saved?.id || uuid();
  me = saved ? { ...saved, id } : { id, ...assign(await roster(id)) };
  store.setItem(SKEY, JSON.stringify(me));
  if (user) sb.from('players').upsert({ id: user.id, name: me.name, avatar: me.avatar, band: me.band, instrument: me.inst, last_seen: new Date().toISOString() })
    .then(({ error }) => error && console.warn('[db] players', error.message));
  input = sb.channel('room:input');                                        // solo envío (REST), sin suscribirse
  chan = sb.channel(ROOM, { config: { broadcast: { self: false } } });     // solo escucha el estado del host
  chan.on('broadcast', { event: 'state' }, ({ payload }) => onState(payload));
  chan.on('broadcast', { event: 'song' }, ({ payload }) => { if (!song) { song = payload; renderSong(); } });
  chan.subscribe();
  send('join', publicMe());
  setInterval(() => { if (Date.now() - lastSent > 9000) send('join', publicMe()); }, 3000); // latido
  render(); $('join').style.display = 'none';
  if (SIM) simulate();
}
const publicMe = () => ({ id: me.id, band: me.band, inst: me.inst, name: me.name, avatar: me.avatar });

// ---------- UI ----------
const PAD_EMOJI = { perc: ['🥁', '🪘', '🎩', '💥'], bass: ['🎸', '🎸', '🎸', '🎸'], melody: ['🎹', '🎹', '🎹', '🎹'], fx: ['⚡', '🗣️', '💿', '✨'] };
const PHASE_LBL = { countdown: '🥊 PREPARADOS', lobby: 'CALENTANDO', live: '🔴 EN VIVO', drumroll: '🥁 REDOBLE', winner: '🏆 RESULTADO', vote: '🗳️ VOTACION', encore: '✨ ENCORE' };
const bandName = (b) => b === 'E' ? 'LA GRAN ORQUESTA' : (state.names?.[b] || 'BANDA ' + BANDS[b].name);
function render() {
  const band = state.phase === 'encore' ? 'E' : me.band;
  const msgmode = ['drumroll', 'winner', 'countdown'].includes(state.phase);
  $('phone').className = `phone ${band} ${state.phase}` + (state.phase === 'vote' ? ' voting' : '') + (msgmode ? ' msgmode' : '');
  $('bandname').textContent = bandName(band);
  const I = INSTRUMENTS[me.inst];
  $('inst').textContent = I.emoji + ' TOCAS ' + I.label;
  $('me').textContent = 'Tu: ' + me.name + (SIM ? ' · SIM' : '');
  if (!sprite) sprite = new Sprite($('av'), me.avatar, 0.5);
  if (!$('pads').children.length) {
    I.pads.forEach((lbl, i) => {
      const b = document.createElement('button'); b.className = 'pad';
      b.innerHTML = `<span class="k">${PAD_EMOJI[me.inst][i]}</span><span>${lbl}</span>`;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); tap(i, b); });
      $('pads').appendChild(b);
    });
  }
}

// ---------- toques: feedback inmediato + lote ----------
let buf = [], bufT0 = 0, flushTm = 0, lastSent = 0, localTaps = [], lastPad = -1, combo = 0, lastTapAt = 0;
function tap(pad, el) {
  el = el || $('pads').children[pad];
  el.classList.add('on'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), 110); // feedback ANTES de confirmación
  if (navigator.vibrate) navigator.vibrate(12);
  sprite?.hit(performance.now());
  if (['drumroll', 'winner', 'vote'].includes(state.phase)) return;
  const now = performance.now();
  // espejo local de las reglas de puntaje (la pantalla decide el puntaje real)
  localTaps = localTaps.filter((t) => now - t < 1000); localTaps.push(now);
  if (now - lastTapAt > 2000) combo = 0; lastTapAt = now;
  if (state.phase === 'live') {
    if (localTaps.length > 4) { combo = 0; toast('¡CALMA! >4/s NO SUMA', 'warn'); }
    else { combo++; toast(lastPad !== -1 && lastPad !== pad ? '+3 ¡SONIDO NUEVO!' : '+1', 'ok'); }
  }
  lastPad = pad; $('combo').textContent = combo >= 4 ? `COMBO x${combo}` : '';
  if (buf.length >= 24) return;                                            // tope por lote
  if (!buf.length) { bufT0 = now; flushTm = setTimeout(flush, state.win || 120); }
  buf.push({ p: pad, dt: Math.round(now - bufT0) });
}
function flush() {
  if (!buf.length) return;
  send('taps', { ...publicMe(), taps: buf }); buf = []; lastSent = Date.now();
}
let toastTm;
function toast(t, cls) {
  const el = $('toast'); el.textContent = t; el.className = 'toast show ' + cls;
  clearTimeout(toastTm); toastTm = setTimeout(() => (el.className = 'toast'), 500);
}

// ---------- estado desde la pantalla ----------
let endsAtLocal = 0, dur = 0, clockOff = null;
let hostId = null, hostSeen = 0, lastCount = null;
function onState(s) {
  // candado: seguir a una sola pantalla (si hay dos abiertas); cambiar solo si la nuestra calla 6 s
  if (!s.host || (hostId && s.host !== hostId && Date.now() - hostSeen < 6000)) return;
  hostId = s.host; hostSeen = Date.now();
  const prevPhase = state.phase; state = s;
  if (!me) return;
  if (s.now) { const off = s.now - Date.now(); clockOff = clockOff === null ? off : Math.min(clockOff, off); } // reloj del host
  // nueva votación: SIEMPRE se libera el voto al entrar a la fase (aunque el host se haya recargado)
  if (s.phase === 'vote' && (prevPhase !== 'vote' || s.voteId !== lastVoteId)) { lastVoteId = s.voteId; myVote = null; syncVoteButtons(); }
  if (s.phase === 'live' && prevPhase !== 'live') { song = null; $('song').classList.remove('show'); } // fuera la canción anterior
  if (s.songId && s.phase !== 'live' && song?.id !== s.songId) loadSong(s.songId);
  endsAtLocal = Date.now() + (s.left || 0) * 1000; dur = s.dur || 0;
  render();
  const band = me.band, mine = s.scores?.[band] ?? 0, other = s.scores?.[band === 'A' ? 'B' : 'A'] ?? 0;
  $('sc').innerHTML = s.phase === 'encore' ? '★' : `${mine}<br><small>${mine > other ? '¡GANANDO!' : mine < other ? `PIERDES x${other - mine}` : 'EMPATE'}</small>`;
  $('hphase').textContent = PHASE_LBL[s.phase] || '';
  const rival = bandName(band === 'A' ? 'B' : 'A');
  const hint = {
    lobby: `Calienta: tus toques ya suenan en la pantalla. Rival: ${rival}.`,
    live: `¡Toca al ritmo de las luces! Cambia de sonido (+2) y sincroniza con tu banda (x2). Rival: ${rival}.`,
    vote: 'Elige el tempo del gran final.',
    encore: `¡Todas las bandas juntas a ${s.bpm} BPM! Toca sin parar 🎉`,
  }[s.phase] || '';
  $('status').textContent = hint;
  if (s.phase === 'countdown') {
    if (s.count !== lastCount && s.count !== 'VS' && navigator.vibrate) navigator.vibrate(s.count === '¡A TOCAR!' ? [80, 40, 160] : 60);
    lastCount = s.count;
    $('bigmsg').innerHTML = s.count === 'VS' || !s.count
      ? `🥊<br>¡PREPARATE!<small>${bandName(band)}<br>VS<br>${bandName(band === 'A' ? 'B' : 'A')}</small>`
      : `<span class="pop" style="font-size:clamp(60px,30vw,160px);color:var(--c);text-shadow:0 0 24px var(--c)">${s.count}</span>`;
  }
  if (s.phase === 'drumroll') $('bigmsg').innerHTML = '🥁🥁🥁<br>¿QUIEN GANA?<br><small>Mira la pantalla grande</small>';
  if (s.phase === 'winner') {
    const res = s.winner === 'tie' ? '🤝<br>¡EMPATE!' : s.winner === band ? '🏆<br>¡GANO TU BANDA!' : `😤<br>GANO ${bandName(s.winner)}`;
    $('bigmsg').innerHTML = `${res}<small>${s.scores?.A ?? 0} – ${s.scores?.B ?? 0}${s.song?.name ? `<br>🎵 “${s.song.name}”` : '<br>🤖 La IA esta bautizando la cancion…'}</small>`;
  }
  if (s.phase === 'vote') syncVoteButtons();
  tick();
}
async function loadSong(id) {
  song = { id }; // evita cargas dobles
  const { data } = await sb.from('songs').select('id,name,pattern,created_at').eq('id', id).single();
  if (data && state.phase !== 'live') { song = { id, name: data.name, pattern: data.pattern, bpm: state.songBpm || 112 }; renderSong(); }
}
// cuenta regresiva local + metrónomo visual entre mensajes del host
function tick() {
  const left = Math.max(0, Math.ceil((endsAtLocal - Date.now()) / 1000));
  const timed = ['live', 'vote', 'encore'].includes(state.phase);
  $('htime').textContent = timed ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '';
  $('htime').classList.toggle('low', timed && left <= 10);
  $('tbar').style.width = timed && dur ? Math.max(0, 100 * (endsAtLocal - Date.now()) / (dur * 1000)) + '%' : '0%';
}
setInterval(tick, 250);
let lastBeat = -1;
(function loop(t) {
  sprite?.tick(t);
  if (state.beat0 && state.bpm && clockOff !== null) {
    const q = 60000 / state.bpm, x = (Date.now() + clockOff - state.beat0) / q;
    const b = Math.floor(x);
    if (b !== lastBeat) { lastBeat = b; const pads = $('pads'); pads.classList.remove('beat'); void pads.offsetWidth; pads.classList.add('beat'); $('beatdots') && [...$('beatdots').children].forEach((d, i) => d.classList.toggle('on', i === ((b % 4) + 4) % 4)); }
  }
  requestAnimationFrame(loop);
})(0);

// ---------- votos ----------
function syncVoteButtons() {
  $('votes').classList.toggle('done', !!myVote);
  $('votes').querySelectorAll('button').forEach((b) => b.classList.toggle('chosen', b.dataset.v === myVote));
}
function vote(b) {
  if (!b || myVote || state.phase !== 'vote') return;
  myVote = b.dataset.v; syncVoteButtons(); if (navigator.vibrate) navigator.vibrate([20, 40, 20]);
  send('vote', { id: me.id, choice: myVote, voteId: state.voteId });
}
$('votes').querySelectorAll('button').forEach((b) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); vote(b); }));

// ---------- canción ganadora ----------
function renderSong() {
  if (!song?.pattern?.length || state.phase === 'live') return;
  $('song').classList.add('show'); $('songName').textContent = song.name;
}
$('dl').onclick = () => song?.pattern && downloadMidi(song.pattern, song.bpm || 112, song.name);

// ---------- modo simulación (pruebas con 2 pestañas) ----------
function simulate() {
  const seq = [0, 2, 1, 2, 0, 0, 1, 3];
  let i = 0;
  (function go() {
    if (['lobby', 'live', 'encore'].includes(state.phase)) tap(seq[i++ % seq.length]);
    if (state.phase === 'vote' && !myVote) vote($('votes').querySelectorAll('button')[Math.random() < 0.5 ? 0 : 1]);
    setTimeout(go, 220 + Math.random() * 260);
  })();
}

$('joinBtn').onclick = join;
if (SIM) join();
