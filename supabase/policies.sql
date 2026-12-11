-- PixelBand RLS policies (también aplicadas como migration 20261210000002_rls.sql)
alter table public.players enable row level security;
alter table public.rounds  enable row level security;
alter table public.scores  enable row level security;
alter table public.songs   enable row level security;

-- Todos pueden leer (pantalla pública / leaderboard)
create policy "players_read"  on public.players for select using (true);
create policy "rounds_read"   on public.rounds  for select using (true);
create policy "scores_read"   on public.scores  for select using (true);
create policy "songs_read"    on public.songs   for select using (true);

-- Jugador: solo INSERT/UPDATE de su propia fila
create policy "players_insert_self" on public.players for insert to authenticated
  with check (id = (select auth.uid()));
create policy "players_update_self" on public.players for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Host (pantalla, también usuario anónimo): solo escribe sus propias rondas/canciones
create policy "rounds_insert_host" on public.rounds for insert to authenticated
  with check (host_id = (select auth.uid()));
create policy "rounds_update_host" on public.rounds for update to authenticated
  using (host_id = (select auth.uid())) with check (host_id = (select auth.uid()));

create policy "scores_write_host" on public.scores for insert to authenticated
  with check (exists (select 1 from public.rounds r where r.id = round_id and r.host_id = (select auth.uid())));
create policy "scores_update_host" on public.scores for update to authenticated
  using (exists (select 1 from public.rounds r where r.id = round_id and r.host_id = (select auth.uid())));

create policy "songs_insert_host" on public.songs for insert to authenticated
  with check (host_id = (select auth.uid()));
create policy "songs_update_host" on public.songs for update to authenticated
  using (host_id = (select auth.uid())) with check (host_id = (select auth.uid()));
