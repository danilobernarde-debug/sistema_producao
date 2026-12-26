-- A equipe do usuário vem do cadastro do encarregado vinculado (o app de campo lê d_auth_user.equipe_id).
begin;
create or replace function public.fn_prod_usuario_equipe()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.colaborador_id is not null then
    new.equipe_id := (select equipe_id from d_colaboradores where id = new.colaborador_id);
  end if;
  return new;
end $$;
drop trigger if exists trg_prod_usuario_equipe on public.d_auth_user;
create trigger trg_prod_usuario_equipe before insert or update of colaborador_id, equipe_id on public.d_auth_user
  for each row execute function public.fn_prod_usuario_equipe();

-- encarregado mudou de equipe no cadastro: o usuário acompanha
create or replace function public.fn_prod_colaborador_equipe_usuario()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update d_auth_user set equipe_id = new.equipe_id where colaborador_id = new.id;
  return null;
end $$;
drop trigger if exists trg_prod_colaborador_equipe_usuario on public.d_colaboradores;
create trigger trg_prod_colaborador_equipe_usuario after update of equipe_id on public.d_colaboradores
  for each row when (old.equipe_id is distinct from new.equipe_id)
  execute function public.fn_prod_colaborador_equipe_usuario();

revoke all on function public.fn_prod_usuario_equipe(), public.fn_prod_colaborador_equipe_usuario() from public, anon, authenticated;
commit;
