-- ============================================================================
-- Aprovação do campo: o escritório corrige e o encarregado aprova no app.
--
-- PRÉ-REQUISITO: perfil_encarregado_aprovacao_04_11_2026.sql já rodado.
-- Rodar no SQL Editor do Supabase. Pode ser repetido.
--
-- 1. f_prod_atividades ganha "os" e "obra_id" (obra por atividade: C&M Gurupi)
-- 2. Status "corrigido" = aguardando o encarregado
-- 3. campo_registro_correcoes: o antes e o depois de cada correção
-- 4. Funções: corrigir, cancelar a correção (escritório) e responder (encarregado)
-- ============================================================================
begin;

-- ----------------------------------------------------------------------------
-- 1. Colunas
-- ----------------------------------------------------------------------------
alter table public.f_prod_atividades
  add column if not exists os      text,
  add column if not exists obra_id integer references public.d_obras (obra);

alter table public.campo_registro_atividades
  add column if not exists obra_id integer references public.d_obras (obra);

-- As telas atuais ainda gravam a OS dentro de metadata_atividades: a coluna acompanha.
create or replace function public.fn_prod_atividade_copia_os()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  new.os := coalesce(nullif(btrim(new.metadata_atividades ->> 'os'), ''), new.os);
  return new;
end $$;

drop trigger if exists trg_prod_atividade_copia_os on public.f_prod_atividades;
create trigger trg_prod_atividade_copia_os
  before insert or update on public.f_prod_atividades
  for each row execute function public.fn_prod_atividade_copia_os();

-- OS já lançadas. Os gatilhos ficam desligados só aqui, para o UPDATE não recalcular UPE
-- nem disponibilidade de lançamentos antigos.
alter table public.f_prod_atividades disable trigger user;
update public.f_prod_atividades
   set os = btrim(metadata_atividades ->> 'os')
 where os is null
   and nullif(btrim(metadata_atividades ->> 'os'), '') is not null;
alter table public.f_prod_atividades enable trigger user;

-- ----------------------------------------------------------------------------
-- 2. Status
-- ----------------------------------------------------------------------------
alter table public.campo_registros_producao
  drop constraint if exists campo_registros_producao_status_check;
alter table public.campo_registros_producao
  add constraint campo_registros_producao_status_check
  check (status in ('pendente', 'corrigido', 'aprovado', 'rejeitado'));

-- ----------------------------------------------------------------------------
-- 3. Histórico das correções (só as funções abaixo gravam)
-- ----------------------------------------------------------------------------
create table if not exists public.campo_registro_correcoes (
  id                  bigint generated always as identity primary key,
  registro_id         uuid        not null references public.campo_registros_producao (id) on delete cascade,
  antes               jsonb       not null,   -- atividades como estavam
  depois              jsonb       not null,
  observacao          text        not null,
  corrigido_por_id    uuid        not null,
  corrigido_em        timestamptz not null default now(),
  resposta            text        check (resposta in ('aprovou', 'discordou', 'cancelada')),
  resposta_comentario text,
  respondido_em       timestamptz
);
create index if not exists idx_campo_registro_correcoes_registro
  on public.campo_registro_correcoes (registro_id);

alter table public.campo_registro_correcoes enable row level security;
revoke all on public.campo_registro_correcoes from anon, authenticated;
grant select on public.campo_registro_correcoes to authenticated;

drop policy if exists campo_registro_correcoes_select on public.campo_registro_correcoes;
create policy campo_registro_correcoes_select on public.campo_registro_correcoes
  for select to authenticated
  using (exists (
    select 1 from public.campo_registros_producao r
     where r.id = registro_id
       and (r.criado_por_id = auth.uid() or public.fn_prod_pode_aprovar_campo(r.contrato_id))
  ));

-- ----------------------------------------------------------------------------
-- 4. Funções
-- ----------------------------------------------------------------------------
-- Cópia para f_prod_*, sem checar permissão: só as funções de aprovação chamam.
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
revoke all on function public.fn_prod_lancar_registro_campo(uuid) from public, anon, authenticated;

create or replace function public.fn_prod_aprovar_registro_campo(p_id uuid)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r public.campo_registros_producao%rowtype;
begin
  select * into r from public.campo_registros_producao where id = p_id for update;
  if not found then
    raise exception 'Registro não encontrado.';
  end if;
  if not public.fn_prod_pode_aprovar_campo(r.contrato_id) then
    raise exception 'Sem permissão para aprovar registros deste contrato.' using errcode = '42501';
  end if;
  if r.status <> 'pendente' then
    raise exception 'Este registro já foi % (não está mais pendente).', r.status;
  end if;
  update public.campo_registros_producao set avaliado_por_id = auth.uid() where id = p_id;
  return public.fn_prod_lancar_registro_campo(p_id);
end $$;

-- Volta as atividades ao que o encarregado enviou.
create or replace function public.fn_prod_desfazer_correcao_campo(p_antes jsonb)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  insert into public.campo_registro_atividades
  select * from jsonb_populate_recordset(null::public.campo_registro_atividades, p_antes)
  on conflict (id) do update
     set quantidade = excluded.quantidade,
         obra_id = excluded.obra_id,
         metadata_atividades = excluded.metadata_atividades;
$$;
revoke all on function public.fn_prod_desfazer_correcao_campo(jsonb) from public, anon, authenticated;

-- p_atividades: as atividades que ficam, [{id, quantidade, os, obra_id}]. As ausentes são retiradas.
create or replace function public.fn_prod_corrigir_registro_campo(p_id uuid, p_atividades jsonb, p_observacao text)
returns void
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
  if exists (select 1 from jsonb_to_recordset(p_atividades) as x(quantidade numeric, os text, obra_id integer)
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

  update public.campo_registros_producao
     set status = 'corrigido', avaliado_por_id = auth.uid(), avaliado_em = now()
   where id = p_id;
end $$;

create or replace function public.fn_prod_cancelar_correcao_campo(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r public.campo_registros_producao%rowtype;
  c public.campo_registro_correcoes%rowtype;
begin
  select * into r from public.campo_registros_producao where id = p_id for update;
  if not found then
    raise exception 'Registro não encontrado.';
  end if;
  if not public.fn_prod_pode_aprovar_campo(r.contrato_id) then
    raise exception 'Sem permissão para este contrato.' using errcode = '42501';
  end if;
  if r.status <> 'corrigido' then
    raise exception 'O encarregado já respondeu esta correção.';
  end if;
  select * into c from public.campo_registro_correcoes
   where registro_id = p_id and resposta is null order by id desc limit 1;
  perform public.fn_prod_desfazer_correcao_campo(c.antes);
  update public.campo_registro_correcoes set resposta = 'cancelada', respondido_em = now() where id = c.id;
  update public.campo_registros_producao
     set status = 'pendente', avaliado_por_id = null, avaliado_em = null
   where id = p_id;
end $$;

-- Encarregado: aprova (vai para Produção) ou discorda (volta ao escritório como ele enviou).
create or replace function public.fn_campo_responder_correcao(p_id uuid, p_aprova boolean, p_comentario text default null)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r public.campo_registros_producao%rowtype;
  c public.campo_registro_correcoes%rowtype;
begin
  select * into r from public.campo_registros_producao where id = p_id for update;
  if not found or r.criado_por_id is distinct from auth.uid() then
    raise exception 'Registro não encontrado.';
  end if;
  if r.status <> 'corrigido' then
    raise exception 'Este registro não está mais aguardando sua resposta.';
  end if;
  if p_aprova is null then
    raise exception 'Informe se aprova ou não.';
  end if;
  if not p_aprova and (p_comentario is null or btrim(p_comentario) = '') then
    raise exception 'Explique por que discorda.';
  end if;
  select * into c from public.campo_registro_correcoes
   where registro_id = p_id and resposta is null order by id desc limit 1;

  update public.campo_registro_correcoes
     set resposta = case when p_aprova then 'aprovou' else 'discordou' end,
         resposta_comentario = nullif(btrim(p_comentario), ''),
         respondido_em = now()
   where id = c.id;

  if p_aprova then
    return public.fn_prod_lancar_registro_campo(p_id);
  end if;

  perform public.fn_prod_desfazer_correcao_campo(c.antes);
  update public.campo_registros_producao
     set status = 'pendente', avaliado_por_id = null, avaliado_em = null
   where id = p_id;
  return null;
end $$;

revoke all on function public.fn_prod_aprovar_registro_campo(uuid) from public, anon;
revoke all on function public.fn_prod_corrigir_registro_campo(uuid, jsonb, text) from public, anon;
revoke all on function public.fn_prod_cancelar_correcao_campo(uuid) from public, anon;
revoke all on function public.fn_campo_responder_correcao(uuid, boolean, text) from public, anon;
grant execute on function public.fn_prod_aprovar_registro_campo(uuid) to authenticated;
grant execute on function public.fn_prod_corrigir_registro_campo(uuid, jsonb, text) to authenticated;
grant execute on function public.fn_prod_cancelar_correcao_campo(uuid) to authenticated;
grant execute on function public.fn_campo_responder_correcao(uuid, boolean, text) to authenticated;

commit;

notify pgrst, 'reload schema';
