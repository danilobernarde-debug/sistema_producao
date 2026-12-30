-- ============================================================================
-- Correção da aprovação do campo vira AVISO: o escritório corrige e aprova na hora (vai para
-- Produção) e o encarregado só confirma "Ciente" no app.
--
-- PRÉ-REQUISITO: aprovacao_campo_correcao_29_12_2026.sql já rodado (não precisa rodar de novo).
-- Rodar no SQL Editor do Supabase. Pode ser repetido.
-- ============================================================================
begin;

-- Correção de teste que ficou "aguardando encarregado" no fluxo anterior volta para Pendentes,
-- como o encarregado enviou.
do $$
declare
  c record;
begin
  for c in
    select h.id, h.registro_id, h.antes
      from public.campo_registro_correcoes h
      join public.campo_registros_producao r on r.id = h.registro_id
     where r.status = 'corrigido' and h.resposta is null
  loop
    perform public.fn_prod_desfazer_correcao_campo(c.antes);
    update public.campo_registro_correcoes set resposta = 'cancelada', respondido_em = now() where id = c.id;
    update public.campo_registros_producao
       set status = 'pendente', avaliado_por_id = null, avaliado_em = null
     where id = c.registro_id;
  end loop;
end $$;

alter table public.campo_registro_correcoes
  drop constraint if exists campo_registro_correcoes_resposta_check;
alter table public.campo_registro_correcoes
  add constraint campo_registro_correcoes_resposta_check
  check (resposta in ('ciente', 'aprovou', 'discordou', 'cancelada'));

drop function if exists public.fn_campo_responder_correcao(uuid, boolean, text);
drop function if exists public.fn_prod_cancelar_correcao_campo(uuid);
drop function if exists public.fn_prod_corrigir_registro_campo(uuid, jsonb, text);

-- p_atividades: as atividades que ficam, [{id, quantidade, os, obra_id}]. As ausentes são retiradas.
-- Devolve o id do lançamento em Produção. Se o lançamento falhar, a correção também é desfeita.
create function public.fn_prod_corrigir_registro_campo(p_id uuid, p_atividades jsonb, p_observacao text)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r        public.campo_registros_producao%rowtype;
  v_antes  jsonb;
  v_depois jsonb;
begin
  select * into r from public.campo_registros_producao where id = p_id for update;
  if not found then
    raise exception 'Registro não encontrado.';
  end if;
  if not public.fn_prod_pode_aprovar_campo(r.contrato_id) then
    raise exception 'Sem permissão para corrigir registros deste contrato.' using errcode = '42501';
  end if;
  if r.status <> 'pendente' then
    raise exception 'Este registro já foi % (não está mais pendente).', r.status;
  end if;
  if p_observacao is null or btrim(p_observacao) = '' then
    raise exception 'Explique a correção para o encarregado.';
  end if;
  if coalesce(jsonb_array_length(p_atividades), 0) = 0 then
    raise exception 'O registro precisa ficar com pelo menos uma atividade (ou rejeite).';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_atividades) as x(quantidade numeric)
              where x.quantidade is null or x.quantidade <= 0) then
    raise exception 'A quantidade precisa ser maior que zero.';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_atividades) as x(os text, obra_id integer)
              where x.obra_id is not null and nullif(btrim(x.os), '') is not null) then
    raise exception 'Cada atividade tem uma OS ou uma obra, não as duas.';
  end if;

  select jsonb_agg(to_jsonb(a) order by a.id) into v_antes
    from public.campo_registro_atividades a where a.registro_id = p_id;

  delete from public.campo_registro_atividades a
   where a.registro_id = p_id
     and a.id not in (select x.id from jsonb_to_recordset(p_atividades) as x(id uuid));

  update public.campo_registro_atividades a
     set quantidade = x.quantidade,
         obra_id = x.obra_id,
         metadata_atividades = case
           when nullif(btrim(x.os), '') is null then a.metadata_atividades - 'os'
           else a.metadata_atividades || jsonb_build_object('os', btrim(x.os))
         end
    from jsonb_to_recordset(p_atividades) as x(id uuid, quantidade numeric, os text, obra_id integer)
   where a.id = x.id and a.registro_id = p_id;

  select jsonb_agg(to_jsonb(a) order by a.id) into v_depois
    from public.campo_registro_atividades a where a.registro_id = p_id;
  if v_depois is not distinct from v_antes then
    raise exception 'Nada foi alterado.';
  end if;

  insert into public.campo_registro_correcoes (registro_id, antes, depois, observacao, corrigido_por_id)
  values (p_id, v_antes, v_depois, btrim(p_observacao), auth.uid());

  update public.campo_registros_producao set avaliado_por_id = auth.uid() where id = p_id;
  return public.fn_prod_lancar_registro_campo(p_id);
end $$;

-- Encarregado: confirma que viu a correção.
create or replace function public.fn_campo_ciente_correcao(p_correcao_id bigint)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.campo_registro_correcoes c
     set resposta = 'ciente', respondido_em = now()
   where c.id = p_correcao_id
     and c.resposta is null
     and exists (select 1 from public.campo_registros_producao r
                  where r.id = c.registro_id and r.criado_por_id = auth.uid());
$$;

revoke all on function public.fn_prod_corrigir_registro_campo(uuid, jsonb, text) from public, anon;
revoke all on function public.fn_campo_ciente_correcao(bigint) from public, anon;
grant execute on function public.fn_prod_corrigir_registro_campo(uuid, jsonb, text) to authenticated;
grant execute on function public.fn_campo_ciente_correcao(bigint) to authenticated;

commit;

notify pgrst, 'reload schema';
