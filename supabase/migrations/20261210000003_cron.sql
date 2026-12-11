-- pg_cron: cierra rondas huérfanas (>120s en 'live') cada minuto
create extension if not exists pg_cron with schema pg_catalog;

create or replace function public.close_orphan_rounds() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.rounds set status = 'orphaned', ended_at = now()
   where status = 'live' and started_at < now() - interval '120 seconds';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.close_orphan_rounds() from public, anon, authenticated;

select cron.schedule('pixelband-close-orphans', '* * * * *', $$select public.close_orphan_rounds()$$);
