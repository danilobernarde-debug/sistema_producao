-- Usuário salvo como Encarregado não muda de perfil.
begin;
create or replace function public.fn_prod_travar_perfil_encarregado()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role_id is distinct from old.role_id
     and exists (select 1 from d_auth_roles where id = old.role_id and name = 'Encarregado') then
    raise exception 'O perfil de um usuário Encarregado não pode ser alterado.';
  end if;
  return new;
end $$;
revoke all on function public.fn_prod_travar_perfil_encarregado() from public, anon, authenticated;
drop trigger if exists trg_prod_travar_perfil_encarregado on public.d_auth_user;
create trigger trg_prod_travar_perfil_encarregado before update of role_id on public.d_auth_user
  for each row execute function public.fn_prod_travar_perfil_encarregado();
commit;
-- conferência, sem gravar: a troca tem que ser recusada
\set ON_ERROR_STOP 0
begin;
update public.d_auth_user set role_id = 4 where nome = 'Gustavo Moraes';
rollback;
