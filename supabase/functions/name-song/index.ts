// name-song: la IA bautiza y comenta la canción ganadora. La API key vive SOLO aquí (secret OPENAI_API_KEY).
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const MODELS = ['gpt-4o-mini', 'gpt-4.1-mini'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
  try {
    const raw = await req.text();
    if (raw.length > 4000) return json({ error: 'payload demasiado grande' }, 413);
    const stats = JSON.parse(raw || '{}');
    const key = Deno.env.get('OPENAI_API_KEY');
    if (!key) return json({ error: 'sin OPENAI_API_KEY' }, 500);
    const base = Deno.env.get('OPENAI_BASE_URL') ?? 'https://api.openai.com/v1';
    const sys = 'Eres el presentador de un show de bandas pixel art en una hackathon en San Salvador. ' +
      'Responde SOLO JSON: {"name": string, "comment": string}. "name": nombre creativo y gracioso para la canción (2-5 palabras, español, sin comillas). ' +
      '"comment": comentario con personalidad de presentador de arcade (máx 140 caracteres), menciona algún dato de las estadísticas. Apto para todo público.';
    let lastErr = '';
    for (const model of MODELS) {
      try {
        const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 7000);
        const r = await fetch(`${base}/chat/completions`, {
          method: 'POST', signal: ctl.signal,
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model, temperature: 1, max_tokens: 160, response_format: { type: 'json_object' },
            messages: [{ role: 'system', content: sys }, { role: 'user', content: 'Estadísticas de la banda ganadora: ' + JSON.stringify(stats) }],
          }),
        });
        clearTimeout(tm);
        if (!r.ok) { lastErr = `${model}: ${r.status}`; continue; }
        const d = await r.json();
        const out = JSON.parse(d.choices[0].message.content);
        return json({ name: String(out.name).slice(0, 60), comment: String(out.comment ?? '').slice(0, 200), model });
      } catch (e) { lastErr = `${model}: ${(e as Error).message}`; }
    }
    return json({ error: lastErr }, 502);
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
