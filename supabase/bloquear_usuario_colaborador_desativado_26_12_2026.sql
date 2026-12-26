-- Usuário vinculado a colaborador desativado não entra. A reativação é manual (Super Admin).
begin;
create or replace function public.fn_prod_colaborador_desativado_usuario()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update d_auth_user set ativo = false where colaborador_id = new.id;
  update auth.users set banned_until = '2099-12-31T00:00:00Z'
   where id in (select uuid from d_auth_user where colaborador_id = new.id);
  return null;
end $$;
drop trigger if exists trg_prod_colaborador_desativado_usuario on public.d_colaboradores;
create trigger trg_prod_colaborador_desativado_usuario after update of is_ativo on public.d_colaboradores
  for each row when (new.is_ativo is false and old.is_ativo is distinct from false)
  execute function public.fn_prod_colaborador_desativado_usuario();

create or replace function public.fn_prod_impedir_reativar_usuario()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.ativo and exists (select 1 from d_colaboradores where id = new.colaborador_id and is_ativo is false) then
    raise exception 'O colaborador vinculado a este usuário está desativado.';
  end if;
  return new;
end $$;
drop trigger if exists trg_prod_impedir_reativar_usuario on public.d_auth_user;
create trigger trg_prod_impedir_reativar_usuario before update of ativo on public.d_auth_user
  for each row execute function public.fn_prod_impedir_reativar_usuario();

revoke all on function public.fn_prod_colaborador_desativado_usuario(), public.fn_prod_impedir_reativar_usuario() from public, anon, authenticated;

-- quem já está nessa situação
with alvo as (
  update d_auth_user u set ativo = false from d_colaboradores c
   where c.id = u.colaborador_id and c.is_ativo is false and u.ativo
  returning u.uuid, u.nome, u.email, c.matricula_nome
), banir as (
  update auth.users set banned_until = '2099-12-31T00:00:00Z' where id in (select uuid from alvo)
)
select nome, email, matricula_nome from alvo;
commit;

-- conferência sem gravar: reativar tem que ser recusado
\set ON_ERROR_STOP 0
begin;
update d_auth_user u set ativo = true from d_colaboradores c where c.id = u.colaborador_id and c.is_ativo is false;
rollback;
