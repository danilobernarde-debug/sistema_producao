-- O vínculo agora vale para todos os perfis: a mensagem deixa de falar em "encarregado".
create or replace function public.fn_prod_travar_encarregado()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- libera só a limpeza automática quando o próprio colaborador é excluído do cadastro
  if old.colaborador_id is not null and new.colaborador_id is distinct from old.colaborador_id
     and exists (select 1 from d_colaboradores where id = old.colaborador_id) then
    raise exception 'O colaborador vinculado a este usuário não pode ser alterado.';
  end if;
  return new;
end $$;
