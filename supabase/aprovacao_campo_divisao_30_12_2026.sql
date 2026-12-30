-- ============================================================================
-- Aprovação do campo:
--   1. um turno aprovado vira um registro em Produção por OS / obra (C&M Gurupi);
--   2. registro vindo do app não se edita em Produção; excluir um exclui todos os do turno,
--      que volta para Pendentes;
--   3. a correção passa a mudar data, equipe, encarregado, colaboradores e incluir atividade.
--
-- PRÉ-REQUISITOS: vinculo_aprovacao_campo_25_12_2026.sql, aprovacao_campo_correcao_29_12_2026.sql e
-- aprovacao_campo_ciente_29_12_2026.sql. Rodar no SQL Editor. Pode ser repetido.
-- ============================================================================
begin;

-- De qual turno (item da aprovação) o registro veio. Sem "on delete": item aprovado não se apaga.
alter table public.f_prod_registro
  add column if not exists campo_registro_id uuid references public.campo_registros_producao (id);
create index if not exists idx_f_prod_registro_campo on public.f_prod_registro (campo_registro_id);

-- Os já aprovados também ficam vinculados (e, com isso, bloqueados para edição).
update public.f_prod_registro f
   set campo_registro_id = c.id
  from public.campo_registros_producao c
 where c.f_prod_registro_id = f.id and f.campo_registro_id is null;

-- O que mudou fora das atividades, em frases prontas para o app e a web mostrarem.
alter table public.campo_registro_correcoes
  add column if not exists mudancas jsonb not null default '[]'::jsonb;

-- ----------------------------------------------------------------------------
-- 1. Lançamento: um registro por OS / obra
-- ----------------------------------------------------------------------------
create or replace function public.fn_prod_lancar_registro_campo(p_id uuid)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r          public.campo_registros_producao%rowtype;
  g          record;
  v_reg_id   bigint;
  v_primeiro bigint;
  v_sem_eq   text;
  v_divide   boolean;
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

  v_divide := r.contrato_id = 1; -- C&M Gurupi: cada atividade tem uma OS ou uma obra

  for g in
    select distinct
           case when v_divide then nullif(btrim(a.metadata_atividades ->> 'os'), '') end as os,
           case when v_divide then a.obra_id end as obra
      from public.campo_registro_atividades a
     where a.registro_id = p_id
     order by 1 nulls last, 2 nulls last
  loop
    insert into public.f_prod_registro (
      data_producao, contrato_id, tipo_equipe_id, equipe_id, obra_id, encarregado_id,
      regional_id, metadata_registro, criado_por_id, criado_em, origem, campo_registro_id
    ) values (
      r.data_producao, r.contrato_id, r.tipo_equipe_id, r.equipe_id,
      coalesce(g.obra, case when g.os is null then r.obra_id end),
      r.encarregado_id, r.regional_id,
      case when g.os is null then r.metadata_registro
           else r.metadata_registro || jsonb_build_object('os', g.os) end,
      r.criado_por_id, r.criado_em, 'sistema-claude', p_id
    ) returning id into v_reg_id;
    v_primeiro := coalesce(v_primeiro, v_reg_id);

    insert into public.f_prod_atividades (
      registro_id, atividade_id, quantidade, upe, preco_upe, metadata_atividades, obra_id, origem
    )
    select v_reg_id, a.atividade_id, a.quantidade, a.upe, a.preco_upe, a.metadata_atividades, a.obra_id, 'sistema-claude'
      from public.campo_registro_atividades a
     where a.registro_id = p_id
       and (not v_divide
            or (nullif(btrim(a.metadata_atividades ->> 'os'), '') is not distinct from g.os
                and a.obra_id is not distinct from g.obra));

    insert into public.f_prod_colaboradores (registro_id, colaborador_id, equipe_id, origem)
    select v_reg_id, cc.colaborador_id, coalesce(cc.equipe_id, c.equipe_id, r.equipe_id), 'sistema-claude'
      from public.campo_registro_colaboradores cc
      left join public.d_colaboradores c on c.id = cc.colaborador_id
     where cc.registro_id = p_id;
  end loop;

  update public.campo_registros_producao
     set status = 'aprovado',
         motivo_rejeicao = null,
         avaliado_por_id = coalesce(avaliado_por_id, auth.uid()),
         avaliado_em = now(),
         f_prod_registro_id = v_primeiro -- os demais se acham por f_prod_registro.campo_registro_id
   where id = p_id;

  return v_primeiro;
end $$;
revoke all on function public.fn_prod_lancar_registro_campo(uuid) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2a. Excluir um registro do turno exclui os outros e devolve o turno para Pendentes
-- ----------------------------------------------------------------------------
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
   where f_prod_registro_id = old.id or (id = old.campo_registro_id and status = 'aprovado');

  if old.campo_registro_id is not null and pg_trigger_depth() = 1 then
    delete from public.f_prod_registro
     where campo_registro_id = old.campo_registro_id and id <> old.id;
  end if;
  return old;
end $$;
revoke all on function public.fn_prod_campo_devolver_item() from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2b. Bloqueio de edição. Só barra o que vem direto da tela (usuário logado, sem passar por
--     função do banco nem por outro gatilho): recálculos e a aprovação continuam funcionando.
-- ----------------------------------------------------------------------------
create or replace function public.fn_prod_bloquear_registro_do_app()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_bloqueado boolean;
begin
  if current_user in ('authenticated', 'anon') and pg_trigger_depth() = 1 then
    if tg_table_name = 'f_prod_registro' then
      v_bloqueado := old.campo_registro_id is not null;
    else
      select exists (
        select 1 from public.f_prod_registro f
         where f.campo_registro_id is not null
           and f.id in (case when tg_op = 'INSERT' then new.registro_id else old.registro_id end,
                        case when tg_op = 'DELETE' then old.registro_id else new.registro_id end)
      ) into v_bloqueado;
    end if;
    if v_bloqueado then
      raise exception 'Registro vindo do app de campo não pode ser editado. Exclua o lançamento, corrija na Aprovação e lance de novo.'
        using errcode = '42501';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

drop trigger if exists trg_prod_bloquear_app on public.f_prod_registro;
create trigger trg_prod_bloquear_app before update on public.f_prod_registro
  for each row execute function public.fn_prod_bloquear_registro_do_app();
drop trigger if exists trg_prod_bloquear_app on public.f_prod_atividades;
create trigger trg_prod_bloquear_app before insert or update or delete on public.f_prod_atividades
  for each row execute function public.fn_prod_bloquear_registro_do_app();
drop trigger if exists trg_prod_bloquear_app on public.f_prod_colaboradores;
create trigger trg_prod_bloquear_app before insert or update or delete on public.f_prod_colaboradores
  for each row execute function public.fn_prod_bloquear_registro_do_app();

-- ----------------------------------------------------------------------------
-- 3. Correção completa
-- ----------------------------------------------------------------------------
drop function if exists public.fn_prod_corrigir_registro_campo(uuid, jsonb, text);
drop function if exists public.fn_prod_corrigir_registro_campo(uuid, jsonb, text, jsonb, jsonb);

-- p_atividades: as que ficam, [{id, atividade_id, quantidade, os, obra_id, upe, preco_upe}]. Id novo = inclusão;
--               as ausentes são retiradas; upe/preco_upe nulos mantêm o que estava.
-- p_registro: {data_producao, equipe_id, encarregado_id}; p_colaboradores: [{colaborador_id, equipe_id}].
--             Nulos = não mudam.
create function public.fn_prod_corrigir_registro_campo(
  p_id uuid, p_atividades jsonb, p_observacao text,
  p_registro jsonb default null, p_colaboradores jsonb default null
)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r          public.campo_registros_producao%rowtype;
  v_antes    jsonb;
  v_depois   jsonb;
  v_mudancas text[] := '{}';
  v_data     date;
  v_equipe   integer;
  v_enc      integer;
  v_nomes    text;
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

  -- Cabeçalho
  if p_registro is not null then
    v_data   := coalesce((p_registro ->> 'data_producao')::date, r.data_producao);
    v_equipe := (p_registro ->> 'equipe_id')::integer;
    v_enc    := (p_registro ->> 'encarregado_id')::integer;
    if v_data is distinct from r.data_producao then
      v_mudancas := v_mudancas || format('Data: %s → %s',
        to_char(r.data_producao, 'DD/MM/YYYY'), to_char(v_data, 'DD/MM/YYYY'));
    end if;
    if v_equipe is distinct from r.equipe_id then
      v_mudancas := v_mudancas || format('Equipe: %s → %s',
        coalesce((select equipe from public.d_equipes where id = r.equipe_id), '-'),
        coalesce((select equipe from public.d_equipes where id = v_equipe), '-'));
    end if;
    if v_enc is distinct from r.encarregado_id then
      v_mudancas := v_mudancas || format('Encarregado: %s → %s',
        coalesce((select matricula_nome from public.d_colaboradores where id = r.encarregado_id), '-'),
        coalesce((select matricula_nome from public.d_colaboradores where id = v_enc), '-'));
    end if;
    update public.campo_registros_producao
       set data_producao = v_data, equipe_id = v_equipe, encarregado_id = v_enc
     where id = p_id;
  end if;

  -- Colaboradores
  if p_colaboradores is not null then
    select string_agg(coalesce(c.matricula_nome, x.colaborador_id::text), ', ') into v_nomes
      from jsonb_to_recordset(p_colaboradores) as x(colaborador_id bigint)
      left join public.d_colaboradores c on c.id = x.colaborador_id
     where not exists (select 1 from public.campo_registro_colaboradores cc
                        where cc.registro_id = p_id and cc.colaborador_id = x.colaborador_id);
    if v_nomes is not null then v_mudancas := v_mudancas || ('Colaborador incluído: ' || v_nomes); end if;

    select string_agg(coalesce(c.matricula_nome, cc.colaborador_id::text), ', ') into v_nomes
      from public.campo_registro_colaboradores cc
      left join public.d_colaboradores c on c.id = cc.colaborador_id
     where cc.registro_id = p_id
       and not exists (select 1 from jsonb_to_recordset(p_colaboradores) as x(colaborador_id bigint)
                        where x.colaborador_id = cc.colaborador_id);
    if v_nomes is not null then v_mudancas := v_mudancas || ('Colaborador retirado: ' || v_nomes); end if;

    select string_agg(coalesce(c.matricula_nome, cc.colaborador_id::text), ', ') into v_nomes
      from public.campo_registro_colaboradores cc
      join jsonb_to_recordset(p_colaboradores) as x(colaborador_id bigint, equipe_id integer)
        on x.colaborador_id = cc.colaborador_id
      left join public.d_colaboradores c on c.id = cc.colaborador_id
     where cc.registro_id = p_id and x.equipe_id is distinct from cc.equipe_id;
    if v_nomes is not null then v_mudancas := v_mudancas || ('Equipe alterada de: ' || v_nomes); end if;

    delete from public.campo_registro_colaboradores where registro_id = p_id;
    insert into public.campo_registro_colaboradores (registro_id, colaborador_id, equipe_id)
    select p_id, x.colaborador_id, x.equipe_id
      from jsonb_to_recordset(p_colaboradores) as x(colaborador_id bigint, equipe_id integer);
  end if;

  -- Atividades
  select jsonb_agg(to_jsonb(a) order by a.id) into v_antes
    from public.campo_registro_atividades a where a.registro_id = p_id;

  delete from public.campo_registro_atividades a
   where a.registro_id = p_id
     and a.id not in (select x.id from jsonb_to_recordset(p_atividades) as x(id uuid));

  update public.campo_registro_atividades a
     set quantidade = x.quantidade,
         obra_id = x.obra_id,
         upe = coalesce(x.upe, a.upe),
         preco_upe = coalesce(x.preco_upe, a.preco_upe),
         metadata_atividades = case
           when nullif(btrim(x.os), '') is null then a.metadata_atividades - 'os'
           else a.metadata_atividades || jsonb_build_object('os', btrim(x.os))
         end
    from jsonb_to_recordset(p_atividades)
           as x(id uuid, quantidade numeric, os text, obra_id integer, upe numeric, preco_upe numeric)
   where a.id = x.id and a.registro_id = p_id;

  insert into public.campo_registro_atividades
    (id, registro_id, atividade_id, quantidade, upe, preco_upe, obra_id, metadata_atividades)
  select x.id, p_id, x.atividade_id, x.quantidade, x.upe, x.preco_upe, x.obra_id,
         case when nullif(btrim(x.os), '') is null then '{}'::jsonb
              else jsonb_build_object('os', btrim(x.os)) end
    from jsonb_to_recordset(p_atividades)
           as x(id uuid, atividade_id integer, quantidade numeric, os text, obra_id integer, upe numeric, preco_upe numeric)
   where not exists (select 1 from public.campo_registro_atividades a where a.id = x.id);

  select jsonb_agg(to_jsonb(a) order by a.id) into v_depois
    from public.campo_registro_atividades a where a.registro_id = p_id;
  if v_depois is not distinct from v_antes and cardinality(v_mudancas) = 0 then
    raise exception 'Nada foi alterado.';
  end if;

  insert into public.campo_registro_correcoes (registro_id, antes, depois, observacao, corrigido_por_id, mudancas)
  values (p_id, v_antes, v_depois, btrim(p_observacao), auth.uid(), to_jsonb(v_mudancas));

  update public.campo_registros_producao set avaliado_por_id = auth.uid() where id = p_id;
  return public.fn_prod_lancar_registro_campo(p_id);
end $$;
revoke all on function public.fn_prod_corrigir_registro_campo(uuid, jsonb, text, jsonb, jsonb) from public, anon;
grant execute on function public.fn_prod_corrigir_registro_campo(uuid, jsonb, text, jsonb, jsonb) to authenticated;

commit;

notify pgrst, 'reload schema';
