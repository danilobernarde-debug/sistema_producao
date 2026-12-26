-- Depois de salvo, o encarregado vinculado a um usuário não pode ser trocado nem removido.
begin;
create or replace function public.fn_prod_travar_encarregado()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- libera só a limpeza automática quando o próprio colaborador é excluído do cadastro
  if old.colaborador_id is not null and new.colaborador_id is distinct from old.colaborador_id
     and exists (select 1 from d_colaboradores where id = old.colaborador_id) then
    raise exception 'O encarregado vinculado a este usuário não pode ser alterado.';
  end if;
  return new;
end $$;
revoke all on function public.fn_prod_travar_encarregado() from public, anon, authenticated;
drop trigger if exists trg_prod_travar_encarregado on public.d_auth_user;
create trigger trg_prod_travar_encarregado before update of colaborador_id on public.d_auth_user
  for each row execute function public.fn_prod_travar_encarregado();
commit;
