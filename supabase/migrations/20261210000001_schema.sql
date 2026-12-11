-- PixelBand schema
create table if not exists public.players (
  id uuid primary key default auth.uid(),
  name text not null default 'Jugador',
  avatar text not null,
  band text not null check (band in ('A','B')),
  instrument text not null check (instrument in ('perc','bass','melody','fx')),
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now()
);

create table if not exists public.rounds (
  id bigint generated always as identity primary key,
  host_id uuid not null default auth.uid(),
  status text not null default 'live' check (status in ('live','closed','orphaned')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  bpm int not null default 112,
  winner text check (winner in ('A','B','tie')),
  stats jsonb not null default '{}'::jsonb
);

create table if not exists public.scores (
  id bigint generated always as identity primary key,
  round_id bigint not null references public.rounds(id) on delete cascade,
  band text not null check (band in ('A','B')),
  score int not null default 0,
  taps int not null default 0,
  players int not null default 0,
  unique (round_id, band)
);

create table if not exists public.songs (
  id bigint generated always as identity primary key,
  round_id bigint references public.rounds(id) on delete set null,
  host_id uuid not null default auth.uid(),
  band text not null,
  name text not null,
  comment text,
  ai boolean not null default false,
  pattern jsonb not null default '[]'::jsonb,
  votes_a int not null default 0,
  votes_b int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists rounds_status_idx on public.rounds(status, started_at);
