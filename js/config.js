// Config pública (anon key es pública por diseño; RLS protege los datos)
export const SUPABASE_URL = 'https://kngrxdehwnharvoafcof.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtuZ3J4ZGVod25oYXJ2b2FmY29mIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY5NDMzNjMsImV4cCI6MjExMjUxOTM2M30.m09DJRdBoB1q58l_l2fOu2HIHwCxH3rMvQcdcMKVwKk';
export const ART = SUPABASE_URL + '/storage/v1/object/public/pixelband/tiras/';
export const ROOM = 'room:main';

export const BANDS = {
  A: { name: 'CIAN', color: '#2ce8f5', glow: 'rgba(44,232,245,.55)' },
  B: { name: 'ROJA', color: '#ff0044', glow: 'rgba(255,0,68,.55)' },
  E: { name: 'ORQUESTA', color: '#ffd23f', glow: 'rgba(255,210,63,.55)' },
};

export const INSTRUMENTS = {
  perc:   { label: 'PERCUSIÓN', emoji: '🥁', pads: ['BOMBO', 'TAROLA', 'HI-HAT', 'PLATILLO'], grid: 1 },
  bass:   { label: 'BAJO',      emoji: '🎸', pads: ['LA', 'DO', 'RE', 'MI'], grid: 2 },
  melody: { label: 'MELODÍA',   emoji: '🎹', pads: ['LA', 'DO', 'RE', 'MI'], grid: 2 },
  fx:     { label: 'EFECTOS',   emoji: '🎛️', pads: ['LÁSER', 'YEAH', 'SCRATCH', 'ARPEGIO'], grid: 1 },
};
export const INST_ORDER = ['perc', 'bass', 'melody', 'fx'];

// avatar -> rol (según el instrumento que sostiene en el arte)
export const AVATARS = {
  hongo: 'perc', pinguino: 'perc', rana: 'perc', abuela: 'perc', ajolote: 'perc', fantasma: 'perc',
  dino: 'bass', oso: 'bass', perro: 'bass',
  conejo: 'melody', gato: 'melody', slime: 'melody', astronauta: 'melody', pulpo: 'melody',
  zorro: 'melody', alien: 'melody', buho: 'melody', rapero: 'melody',
  calaca: 'fx', mago: 'fx', mapache: 'fx', panda: 'fx', punk: 'fx', robot: 'fx',
};
export const avatarsFor = (inst) => Object.keys(AVATARS).filter((a) => AVATARS[a] === inst);

// Tiras: 12 frames de 176×140 — 0-3 reposo, 4-11 tocar (golpe 6-8)
export const FRAME_W = 176, FRAME_H = 140, FRAMES = 12;

export const ROUND_SECONDS = 60;
export const ENCORE_SECONDS = 30;
export const BPM = 112;
