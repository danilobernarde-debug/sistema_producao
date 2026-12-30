-- ============================================================================
-- Lista, anexos, exportação e relatórios passam a ler a obra da atividade (C&M Gurupi),
-- caindo na obra do lançamento quando a atividade não tem.
-- Rodar no SQL Editor depois de aprovacao_campo_correcao_29_12_2026.sql. Pode repetir.
-- ============================================================================

begin;

-- Obras de um lançamento (a dele e as das atividades). O site filtra e mostra como se fosse uma coluna.
create or replace function public.fn_prod_obras(r public.f_prod_registro)
returns integer[] language sql stable set search_path = public as $$
  select array(
    select obra from (
      select r.obra_id as obra
      union
      select a.obra_id from public.f_prod_atividades a where a.registro_id = r.id
    ) o
    where obra is not null
    order by obra
  )
$$;
grant execute on function public.fn_prod_obras(public.f_prod_registro) to authenticated;

-- Views: parte da definição que está no banco, trocando só a origem da obra.
do $$
declare
  v record;
  antes text;
  depois text;
begin
  for v in
    select * from (values
      -- uma linha por atividade: a obra é a da atividade
      ('view_prod_relatorio_equipes', 'fpr.obra_id', 'COALESCE(fpa.obra_id, fpr.obra_id)', 'fpa.obra_id'),
      -- uma linha por lançamento: a obra das atividades só aparece quando é uma só
      ('view_prod_registro', 'f.obra_id,',
       'COALESCE(f.obra_id, (SELECT min(a.obra_id) FROM f_prod_atividades a WHERE a.registro_id = f.id HAVING count(DISTINCT a.obra_id) = 1)) AS obra_id,',
       'a.obra_id'),
      ('view_f_prod_id_editar', 'f.obra_id,',
       'COALESCE(f.obra_id, (SELECT min(a.obra_id) FROM f_prod_atividades a WHERE a.registro_id = f.id HAVING count(DISTINCT a.obra_id) = 1)) AS obra_id,',
       'a.obra_id')
    ) as t(nome, de, para, marca)
  loop
    antes := pg_get_viewdef(format('public.%I', v.nome)::regclass, true);
    continue when position(v.marca in antes) > 0; -- já ajustada
    depois := replace(antes, v.de, v.para);
    if depois = antes then
      raise exception 'View %: não achei "%"', v.nome, v.de;
    end if;
    execute format('create or replace view public.%I with (security_invoker = true) as %s', v.nome, depois);
  end loop;
end $$;

notify pgrst, 'reload schema';

commit;

-- Conferência: funções que leem a obra do lançamento direto (me mande o resultado).
select p.proname
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname like 'fn_prod%' and p.prosrc ilike '%obra_id%'
 order by 1;
