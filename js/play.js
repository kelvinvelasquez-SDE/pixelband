// PixelBand — CELULAR: QR → auth anónima → banda/instrumento → 4 drum-pads
import { sb, ensureAuth, room, uuid } from './sb.js';
import { BANDS, INSTRUMENTS, INST_ORDER, AVATARS, avatarsFor } from './config.js';
import { Sprite } from './sprite.js';
import { downloadMidi } from './midi.js';

const $ = (id) => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const SIM = (qs.get('simulate') || '').toUpperCase();          // ?simulate=A | B  → auto-toca para pruebas
const store = sessionStorage, SKEY = 'pb-me-' + (SIM || 'x');
let me = null, chan = null, user = null, state = { phase: 'lobby' }, song = null, myVote = null, sprite = null;

const NAMES = ['Gato', 'Rana', 'Pulpo', 'Zorro', 'Dino', 'Mago', 'Punk', 'Robot', 'Panda', 'Búho', 'Slime', 'Oso'];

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

async function join() {
  $('joinBtn').disabled = true; $('joinMsg').textContent = 'Conectando…';
  if (navigator.vibrate) navigator.vibrate(15);
  user = await ensureAuth();
  const saved = JSON.parse(store.getItem(SKEY) || 'null');
  const id = user?.id || saved?.id || uuid();
  chan = room(id);
  let synced = false, assigned = !!saved;
  if (saved) me = { ...saved, id };
  chan.on('presence', { event: 'sync' }, () => { synced = true; });
  chan.on('broadcast', { event: 'state' }, ({ payload }) => onState(payload));
  chan.on('broadcast', { event: 'song' }, ({ payload }) => { song = payload; renderSong(); });
  chan.subscribe(async (status) => {
    if (status !== 'SUBSCRIBED') return;
    const t = Date.now(); while (!synced && Date.now() - t < 1500) await new Promise((r) => setTimeout(r, 100));
    if (!assigned) {
      const others = Object.values(chan.presenceState()).flat().filter((p) => p.role === 'player' && p.id !== id);
      me = { id, ...assign(others) }; assigned = true;
      store.setItem(SKEY, JSON.stringify(me));
    }
    await chan.track({ role: 'player', ...me });
    chan.send({ type: 'broadcast', event: 'hello', payload: { id } });
    render(); $('join').style.display = 'none';
    if (user) sb.from('players').upsert({ id: user.id, name: me.name, avatar: me.avatar, band: me.band, instrument: me.inst, last_seen: new Date().toISOString() })
      .then(({ error }) => error && console.warn('[db] players', error.message));
    if (SIM) simulate();
  });
}

function render() {
  const band = state.phase === 'encore' ? 'E' : me.band;
  $('phone').className = 'phone ' + band + (state.phase === 'vote' ? ' voting' : '');
  $('bandname').textContent = band === 'E' ? '✨ ORQUESTA' : 'BANDA ' + BANDS[band].name;
  const I = INSTRUMENTS[me.inst];
  $('inst').textContent = I.emoji + ' ' + I.label;
  $('me').textContent = me.name + (SIM ? ' · SIM' : '');
  if (!sprite) { sprite = new Sprite($('av'), me.avatar, 0.5); sprite.el.style.width = '88px'; }
  if (!$('pads').children.length) {
    I.pads.forEach((lbl, i) => {
      const b = document.createElement('button'); b.className = 'pad';
      b.innerHTML = `<span class="k">${['●', '◆', '▲', '★'][i]}</span><span>${lbl}</span>`;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); tap(i, b); });
      $('pads').appendChild(b);
    });
  }
}
// Sprite al 0.5 no es entero: usamos ×1 escalado por CSS para el header
let taps = [], lastVoteId = null;
function tap(pad, el) {
  el = el || $('pads').children[pad];
  el.classList.add('on'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), 110); // feedback ANTES de confirmación
  if (navigator.vibrate) navigator.vibrate(12);
  sprite?.hit(performance.now());
  const now = performance.now(); taps = taps.filter((t) => now - t < 1000);
  if (taps.length >= 8) return; taps.push(now);                       // tope de red
  if (!['drumroll', 'winner', 'vote'].includes(state.phase))
    chan?.send({ type: 'broadcast', event: 'tap', payload: { id: me.id, band: me.band, inst: me.inst, pad, name: me.name, avatar: me.avatar } });
}

function onState(s) {
  const prevPhase = state.phase; state = s;
  if (!me) return;
  if (s.phase === 'vote' && s.voteId !== lastVoteId) { lastVoteId = s.voteId; myVote = null; resetVotes(); }
  render();
  const band = me.band, sc = s.scores?.[band] ?? 0; $('sc').textContent = sc;
  const msg = {
    lobby: '¡Estás dentro! Practica mientras inicia la ronda 🎶',
    live: `🔴 EN VIVO · ${s.left}s · ¡toca a tiempo!`,
    drumroll: '🥁 Redoble… ¿quién gana?',
    winner: s.winner === 'tie' ? '🤝 ¡EMPATE!' : s.winner === band ? '🏆 ¡GANÓ TU BANDA!' : `GANÓ BANDA ${BANDS[s.winner]?.name || ''} 😤`,
    vote: `🗳️ Vota el encore · ${s.left}s`,
    encore: `✨ ENCORE · ${s.bpm} BPM · ¡todos juntos! ${s.left}s`,
  }[s.phase] || '';
  $('status').textContent = msg + (s.song?.name && s.phase === 'winner' ? ` · 🎵 “${s.song.name}”` : '');
  if (s.phase === 'vote') { $('votes').querySelectorAll('button').forEach((b) => (b.disabled = !!myVote && b.dataset.v !== myVote)); }
}
function resetVotes() { $('votes').querySelectorAll('button').forEach((b) => { b.disabled = false; b.classList.remove('chosen'); }); }
$('votes').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b || myVote || state.phase !== 'vote') return;
  myVote = b.dataset.v; b.classList.add('chosen'); if (navigator.vibrate) navigator.vibrate([20, 40, 20]);
  $('votes').querySelectorAll('button').forEach((x) => (x.disabled = x !== b));
  chan.send({ type: 'broadcast', event: 'vote', payload: { id: me.id, choice: myVote, voteId: state.voteId } });
});
function renderSong() {
  if (!song?.pattern?.length) return;
  $('song').classList.add('show'); $('songName').textContent = song.name;
}
$('dl').onclick = () => song && downloadMidi(song.pattern, song.bpm, song.name);

// animación del avatar del header
(function loop(t) { sprite?.tick(t); requestAnimationFrame(loop); })(0);

// ---------- modo simulación (pruebas con 2 pestañas) ----------
function simulate() {
  const seq = [0, 2, 1, 2, 0, 0, 1, 3];
  let i = 0;
  (function go() {
    if (['lobby', 'live', 'encore'].includes(state.phase)) tap(seq[i++ % seq.length]);
    if (state.phase === 'vote' && !myVote) $('votes').children[Math.random() < 0.5 ? 0 : 1].click();
    setTimeout(go, 220 + Math.random() * 260);
  })();
}

$('joinBtn').onclick = join;
if (SIM) join();
