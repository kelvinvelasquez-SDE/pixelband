import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { SUPABASE_URL, SUPABASE_ANON_KEY, ROOM } from './config.js';

export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  realtime: { params: { eventsPerSecond: 30 } },
  auth: { storageKey: 'pixelband-auth-' + (new URLSearchParams(location.search).get('simulate') || 'main') },
});

// Auth anónima (un toque). Si está deshabilitada, seguimos sin auth: Realtime funciona igual.
export async function ensureAuth() {
  try {
    const { data: s } = await sb.auth.getSession();
    if (s.session) return s.session.user;
    const { data, error } = await sb.auth.signInAnonymously();
    if (error) throw error;
    return data.user;
  } catch (e) {
    console.warn('[auth] anónima no disponible, modo sin auth:', e.message);
    return null;
  }
}
export const room = (key) => sb.channel(ROOM, { config: { broadcast: { self: false, ack: false }, presence: { key } } });
export const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'x' + Math.random().toString(36).slice(2) + Date.now());
