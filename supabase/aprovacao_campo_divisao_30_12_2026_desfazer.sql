-- ============================================================================
-- DESFAZ aprovacao_campo_divisao_30_12_2026.sql: tira o bloqueio de edição e volta as funções
-- anteriores. Só usar se algo der errado. A coluna campo_registro_id fica (não atrapalha) e os
-- registros já lançados em separado continuam como estão.
-- ============================================================================
begin;

drop trigger if exists trg_prod_bloquear_app on public.f_prod_registro;
drop trigger if exists trg_prod_bloquear_app on public.f_prod_atividades;
drop trigger if exists trg_prod_bloquear_app on public.f_prod_colaboradores;
drop function if exists public.fn_prod_bloquear_registro_do_app();
drop function if exists public.fn_prod_corrigir_registro_campo(uuid, jsonb, text, jsonb, jsonb);

create or replace function public.fn_prod_lancar_registro_campo(p_id uuid)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r         public.campo_registros_producao%rowtype;
  v_reg_id  bigint;
  v_sem_eq  text;
begin
  select * into r from public.campo_registros_producao where id = p_id;
  if not exists (select 1 from public.campo_registro_atividades where registro_id = p_id) then
    raise exception 'O registro não tem nenhuma atividade.';
  end if;

  select string_agg(coalesce(c.matricula_nome, cc.colaborador_id::text), ', ')
    into v_sem_eq
    from public.campo_registro_colaboradores cc
    left join public.d_colaboradores c on c.id = cc.colaborador_id
   where cc.registro_id = p_id
     and coalesce(cc.equipe_id, c.equipe_id, r.equipe_id) is null;
  if v_sem_eq is not null then
    raise exception 'Colaborador(es) sem equipe definida: %', v_sem_eq;
  end if;

  insert into public.f_prod_registro (
    data_producao, contrato_id, tipo_equipe_id, equipe_id, obra_id, encarregado_id,
    regional_id, metadata_registro, criado_por_id, criado_em, origem
  ) values (
    r.data_producao, r.contrato_id, r.tipo_equipe_id, r.equipe_id, r.obra_id, r.encarregado_id,
    r.regional_id, r.metadata_registro, r.criado_por_id, r.criado_em, 'sistema-claude'
  ) returning id into v_reg_id;

  insert into public.f_prod_atividades (
    registro_id, atividade_id, quantidade, upe, preco_upe, metadata_atividades, obra_id, origem
  )
  select v_reg_id, a.atividade_id, a.quantidade, a.upe, a.preco_upe, a.metadata_atividades, a.obra_id, 'sistema-claude'
    from public.campo_registro_atividades a
   where a.registro_id = p_id;

  insert into public.f_prod_colaboradores (registro_id, colaborador_id, equipe_id, origem)
  select v_reg_id, cc.colaborador_id, coalesce(cc.equipe_id, c.equipe_id, r.equipe_id), 'sistema-claude'
    from public.campo_registro_colaboradores cc
    left join public.d_colaboradores c on c.id = cc.colaborador_id
   where cc.registro_id = p_id;

  update public.campo_registros_producao
     set status = 'aprovado',
         motivo_rejeicao = null,
         avaliado_por_id = coalesce(avaliado_por_id, auth.uid()),
         avaliado_em = now(),
         f_prod_registro_id = v_reg_id
   where id = p_id;

  return v_reg_id;
end $$;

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
revoke all on function public.fn_prod_corrigir_registro_campo(uuid, jsonb, text) from public, anon;
grant execute on function public.fn_prod_corrigir_registro_campo(uuid, jsonb, text) to authenticated;

commit;

notify pgrst, 'reload schema';
