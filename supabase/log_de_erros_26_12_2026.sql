-- Erros que o usuário recebe no sistema web (gravados por producao-app/src/utils/erros.js).
begin;
create table if not exists public.d_log_erros (
  id         bigint generated always as identity primary key,
  criado_em  timestamptz not null default now(),
  user_uuid  uuid not null default auth.uid(),
  email      text default (auth.jwt() ->> 'email'),
  tela       text check (length(tela) <= 200),
  acao       text check (length(acao) <= 200),
  codigo     text check (length(codigo) <= 50),
  mensagem   text check (length(mensagem) <= 1000),
  detalhes   text check (length(detalhes) <= 1000),
  exibida    text check (length(exibida) <= 300)
);
alter table public.d_log_erros enable row level security;
revoke all on public.d_log_erros from public, anon, authenticated;
grant insert (tela, acao, codigo, mensagem, detalhes, exibida), select on public.d_log_erros to authenticated;
drop policy if exists grava on public.d_log_erros;
create policy grava on public.d_log_erros for insert to authenticated with check (user_uuid = auth.uid());
drop policy if exists le on public.d_log_erros;
create policy le on public.d_log_erros for select to authenticated using ((auth.jwt() ->> 'email') = 'danilo@dbmachado.com');

-- guarda só os 5000 mais recentes
create or replace function public.fn_prod_limitar_log_erros()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from d_log_erros where id <= new.id - 5000;
  return null;
end $$;
revoke all on function public.fn_prod_limitar_log_erros() from public, anon, authenticated;
drop trigger if exists trg_prod_limitar_log_erros on public.d_log_erros;
create trigger trg_prod_limitar_log_erros after insert on public.d_log_erros
  for each row execute function public.fn_prod_limitar_log_erros();
notify pgrst, 'reload schema';
commit;

-- conferência, nada é gravado
begin;
select set_config('request.jwt.claims', json_build_object('sub', u.uuid, 'email', u.email, 'role','authenticated')::text, true) is not null
  from d_auth_user u where u.email='danilo@dbmachado.com';
set local role authenticated;
insert into d_log_erros (tela, acao, codigo, mensagem) values ('/teste','POST teste','23505','teste');
select email, tela, mensagem from d_log_erros;
rollback;
