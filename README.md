# 🎸 PixelBand

Juego musical multijugador **en vivo** para proyector + celulares. Hecho en el Supabase Builder Day (San Salvador, 2026).

Escanea el QR → entras con **auth anónima** → te toca una banda (CIAN vs ROJA) y un instrumento → tocas 4 drum-pads → la pantalla grande suena y tu avatar pixel art brinca. Ronda de 60 s → redoble → ganador + confeti → **la IA bautiza la canción** → votación en vivo → **ENCORE** con todas las bandas fusionadas en una orquesta.

## ⭐ Cuantización rítmica
La pantalla es el host y lleva un beat clock en WebAudio. Cada toque se *snapea* a la siguiente subdivisión del grid (16vos para percusión/efectos, 8vos para bajo/melodía) y se programa exactamente ahí: la multitud toca **a tiempo** sin saber música. Las notas usan la escala pentatónica de La menor, así que nada desafina.

## Supabase
| Feature | Uso |
|---|---|
| **Realtime** | canal `room:main`: Presence (avatar, banda, instrumento), Broadcast `tap` (cel→host), `state` (fase, puntajes, ganador), `vote`, `song` |
| **Auth** | `signInAnonymously()` con un toque |
| **Postgres** | `players`, `rounds`, `scores`, `songs` |
| **RLS** | el jugador solo inserta/actualiza su propia fila; el host solo sus rondas ([supabase/policies.sql](supabase/policies.sql)) |
| **Storage** | bucket público `pixelband` con las tiras de los avatares |
| **Edge Functions** | `name-song`: la IA (gpt-4o-mini → gpt-4.1-mini) nombra y comenta la canción; la API key nunca llega al cliente. Si falla, se usan nombres locales |
| **Edge Functions** | `announce`: voz de presentador con ElevenLabs (TTS) que anuncia la banda y la canción ganadoras; key solo en secrets. Respaldo: voz del navegador |
| **Cron** | `pg_cron` cada minuto cierra las rondas huérfanas de más de 120 s |

## Escala (plan Free: 100 eventos Realtime/s, contando cada entrega)
- **Fan-in, no fan-out:** los toques van por `room:input`, al que solo está suscrita la pantalla. Los celulares envían por REST, así que un toque no se reenvía a los demás celulares (antes eran N² mensajes).
- **Lotes adaptativos:** la pantalla calcula cada cuántos ms agrupa sus toques cada celular, según cuánta gente hay, para no pasarse del presupuesto. Luego vuelve a tocar el lote respetando sus tiempos. La cuantización lo mantiene en el beat.
- **Estado cada 1–2 s:** los celulares interpolan el reloj y el metrónomo localmente.
- **Roster desde Postgres:** la asignación de banda e instrumento lee `players` en lugar de Presence.
- Proyecto Pro: abrir la pantalla con `/screen?budget=500`.

## Reglas
- Asignación: banda con menos gente e instrumento faltante (percusión / bajo / melodía / efectos).
- Las vacantes las cubren bots: "🤖 BOT · ¡ÚNETE!".
- Puntaje: ritmo +1, sonido nuevo +2, sincronía con tu banda ×2; más de 4 toques/s no suma.
- MIDI: la canción ganadora se exporta como SMF real (format 1, PPQ 960: t0 tempo, t1 melodía GM, t2 percusión en el canal 10) y se puede reproducir.
- Aplausómetro con el micrófono (tecla `A`, AnalyserNode).

## Correr
Sitio estático, sin build: `npx serve .` → `/screen` (proyector) y `/play` (celular).
Prueba sin celulares: `/play?simulate=A` y `/play?simulate=B` en dos pestañas.
Teclas de la pantalla: `ESPACIO` inicia ronda · `E` termina la ronda · `R` replay · `D` MIDI · `A` aplausómetro.

Arte: avatares pixel art propios (ComfyUI + DreamShaper XL Turbo + LoRA pixel-art-xl, paleta Endesga 32). El escenario es procedural (estrellas, reflectores y público en silueta).
