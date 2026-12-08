-- Capilário | "Meu cabelo": a análise geral do cabelo
--
-- Com 10 finalizações analisadas pela IA, a função hair-report junta todas as análises, algumas
-- fotos e as respostas da pessoa (química, calor, corte atual, o que quer) numa leitura geral:
-- tipo, como cada região se comporta, histórico e o que vale considerar no corte. É o que vai no
-- PDF para o barbeiro ou cabeleireiro.
--
-- Cada geração vira uma versão nova (as antigas ficam: dá para ver a transição). Uma versão nova
-- só libera depois de mais 5 finalizações analisadas, o que também segura o custo da IA.

create table public.hair_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  model text not null check (length(model) <= 80),
  -- Quantas finalizações analisadas entraram nesta versão.
  analyzed integer not null check (analyzed >= 0),
  -- { chemical, chemical_kinds[], chemical_when, heat, cut_now, wants[], length, note }
  answers jsonb not null check (jsonb_typeof(answers) = 'object' and pg_column_size(answers) <= 4000),
  -- { hair_type, tendency, evolution, traits[], summary, zones{nape,sides,top,front}, behavior[], history, routine, consider[], avoid[], styles[{name,why,search}] }
  result jsonb not null check (jsonb_typeof(result) = 'object' and pg_column_size(result) <= 20000),
  -- Fotos usadas (e que vão no PDF): [{ photo_id, label }]
  photos jsonb not null default '[]'::jsonb check (jsonb_typeof(photos) = 'array' and jsonb_array_length(photos) <= 6),
  -- { input_tokens, output_tokens, cost_usd }
  usage jsonb not null default '{}'::jsonb check (jsonb_typeof(usage) = 'object')
);

create index hair_reports_user_idx on public.hair_reports (user_id, created_at desc);

-- Quanto falta para a análise geral (ou para uma versão nova). Vale para quem chama (RLS).
create or replace function public.hair_report_status()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with me as (select (select auth.uid()) as uid),
  r as (select max(h.created_at) as last from public.hair_reports h, me where h.user_id = me.uid),
  a as (select count(*)::integer as n from public.finalization_analyses fa, me where fa.user_id = me.uid),
  s as (
    select count(*)::integer as n from public.finalization_analyses fa, me, r
    where fa.user_id = me.uid and (r.last is null or fa.created_at > r.last)
  )
  select pg_catalog.jsonb_build_object(
    'analyzed', a.n,
    'since_last', s.n,
    'last_at', r.last,
    'min', 10,
    'every', 5,
    'ready', case when r.last is null then a.n >= 10 else s.n >= 5 end
  )
  from a, r, s
$$;

revoke all on function public.hair_report_status() from public, anon;
grant execute on function public.hair_report_status() to authenticated;

alter table public.hair_reports enable row level security;
revoke all on public.hair_reports from anon, authenticated;
grant select, insert, delete on public.hair_reports to authenticated;

create policy hair_reports_select_own on public.hair_reports
  for select to authenticated using (user_id = (select auth.uid()));
-- Só grava quando a versão está liberada (10 analisadas, ou +5 desde a última).
create policy hair_reports_insert_own on public.hair_reports
  for insert to authenticated with check (
    user_id = (select auth.uid()) and (public.hair_report_status() ->> 'ready')::boolean
  );
create policy hair_reports_delete_own on public.hair_reports
  for delete to authenticated using (user_id = (select auth.uid()));
