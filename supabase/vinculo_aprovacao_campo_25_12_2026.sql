-- ============================================================================
-- Vínculo entre o item da Aprovação do Campo e o lançamento em Produção
--
-- Rodar no banco do SERVIDOR (supabase.dbmachado.com). Pode ser repetido.
--
--   1. Colunas para lembrar qual lançamento foi excluído
--   2. Excluir o lançamento devolve o item para "pendente" (gatilho)
--   3. Itens que já apontam para lançamento inexistente voltam para "pendente"
--   4. Chave estrangeira: item não aponta mais para número que não existe
--
-- Atenção: se as tabelas campo_* forem recarregadas do banco online antigo,
-- itens "aprovados" com número inexistente são recusados pela chave do passo 4.
-- ============================================================================
begin;

alter table public.campo_registros_producao
  add column if not exists lancamento_excluido_id bigint,
  add column if not exists lancamento_excluido_em timestamptz;

create or replace function public.fn_prod_campo_devolver_item()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.campo_registros_producao
     set status = 'pendente',
         f_prod_registro_id = null,
         avaliado_por_id = null,
         avaliado_em = null,
         lancamento_excluido_id = old.id,
         lancamento_excluido_em = now()
   where f_prod_registro_id = old.id;
  return old;
end;
$$;

revoke all on function public.fn_prod_campo_devolver_item() from public, anon, authenticated;

-- BEFORE: solta o vínculo antes de a chave estrangeira ser conferida
drop trigger if exists trg_prod_campo_devolver_item on public.f_prod_registro;
create trigger trg_prod_campo_devolver_item
  before delete on public.f_prod_registro
  for each row execute function public.fn_prod_campo_devolver_item();

update public.campo_registros_producao c
   set status = 'pendente',
       lancamento_excluido_id = c.f_prod_registro_id,
       lancamento_excluido_em = now(),
       f_prod_registro_id = null,
       avaliado_por_id = null,
       avaliado_em = null
 where c.f_prod_registro_id is not null
   and not exists (select 1 from public.f_prod_registro f where f.id = c.f_prod_registro_id);

alter table public.campo_registros_producao
  drop constraint if exists campo_registros_producao_f_prod_registro_id_fkey;
alter table public.campo_registros_producao
  add constraint campo_registros_producao_f_prod_registro_id_fkey
  foreign key (f_prod_registro_id) references public.f_prod_registro(id);

create index if not exists idx_campo_registros_producao_f_prod
  on public.campo_registros_producao (f_prod_registro_id);

commit;

notify pgrst, 'reload schema';
