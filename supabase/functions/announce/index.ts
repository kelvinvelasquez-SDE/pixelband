// announce: voz de presentador (ElevenLabs TTS) para anunciar la canción ganadora.
// La API key vive SOLO aquí (secret ELEVENLABS_API_KEY). Devuelve audio/mpeg.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const DEFAULT_VOICE = 'FQiZo87pk9uHkLy6Mfiq'; // "Deep Latin Voice" (premade/pro de la librería)

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const err = (msg: string, status: number) =>
    new Response(JSON.stringify({ error: msg }), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
  try {
    const { text } = await req.json();
    const clean = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 280); // tope de costo
    if (!clean) return err('sin texto', 400);
    const key = Deno.env.get('ELEVENLABS_API_KEY');
    if (!key) return err('sin ELEVENLABS_API_KEY', 500);
    const voice = Deno.env.get('ELEVENLABS_VOICE_ID') ?? DEFAULT_VOICE;
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 9000);
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
      method: 'POST', signal: ctl.signal,
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({
        text: clean, model_id: 'eleven_multilingual_v2',
        voice_settings: { stability: 0.35, similarity_boost: 0.8, style: 0.6, use_speaker_boost: true },
      }),
    });
    clearTimeout(tm);
    if (!r.ok) return err(`elevenlabs ${r.status}`, 502);
    return new Response(r.body, { headers: { ...CORS, 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } });
  } catch (e) {
    return err((e as Error).message, 500);
  }
});
