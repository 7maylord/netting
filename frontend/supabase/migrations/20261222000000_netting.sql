-- Netting off-chain data.
--
-- Privacy rule: this database never holds an invoice amount, an order size, a balance or any
-- other amount, and nothing about who trades with whom. Here: firm names and pool product names.
--
-- Access: row-level security is on and no policy is granted to anon or authenticated. The
-- browser never talks to Supabase. Only the Next.js server reads and writes, with the
-- service-role key, after it checks a wallet signature.

create table if not exists public.firms (
  address    text primary key check (address ~ '^0x[0-9a-f]{40}$'),
  name       text not null check (char_length(name) between 1 and 60),
  trade      text check (char_length(trade) <= 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.pool_meta (
  pool_id    bigint primary key check (pool_id > 0),
  supplier   text not null check (supplier ~ '^0x[0-9a-f]{40}$'),
  product    text not null check (char_length(product) between 1 and 80),
  unit       text not null default 'unit' check (char_length(unit) between 1 and 30),
  note       text check (char_length(note) <= 140),
  created_at timestamptz not null default now()
);

alter table public.firms     enable row level security;
alter table public.pool_meta enable row level security;

-- No policies on purpose: anon and authenticated get no rows. The service role bypasses RLS.
revoke all on public.firms, public.pool_meta from anon, authenticated;
