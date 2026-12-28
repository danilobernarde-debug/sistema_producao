-- d_equipes passa a ter só um nome na Produção (equipe) e o vínculo com o UAU (uau_composicao).
-- Etapa 1 (antes de publicar o app): equipe recebe o nome de sistema_producao (com o encarregado) e
-- views/funções deixam de usar sistema_producao e sistema_uau. A etapa 2 apaga as colunas.
-- Os valores antigos ficam em d_equipes_bkp_colunas.

begin;

create table public.d_equipes_bkp_colunas as select id, equipe, sistema_producao, sistema_uau from public.d_equipes;
alter table public.d_equipes_bkp_colunas enable row level security;
revoke all on public.d_equipes_bkp_colunas from anon, authenticated;

update public.d_equipes set equipe = btrim(sistema_producao, E' \r\n\t')
 where equipe is distinct from btrim(sistema_producao, E' \r\n\t');
alter table public.d_equipes alter column equipe set not null;
alter table public.d_equipes alter column sistema_producao drop not null;

create or replace view public.view_f_prod_id_editar with (security_invoker = true) as
SELECT f.id,
    f.data_producao,
    f.criado_em AS data_cadastro,
    f.obra_id,
    f.contrato_id,
    f.atualizado_em AS data_atualizacao,
    f.atualizado_por_id AS usuario_atualizacao,
    f.criado_por_id AS usuario_cadastro,
    f.equipe_id,
    f.regional_id,
    f.encarregado_id,
    f.tipo_equipe_id,
    f.metadata_registro,
    u.nome AS usuario_cadastro_nome,
    ( SELECT count(fc.colaborador_id) AS count
           FROM f_prod_colaboradores fc
          WHERE fc.registro_id = f.id) AS quantidade_colaboradores,
    ( SELECT COALESCE(sum(fs.valor_total)::double precision, 0::double precision) AS "coalesce"
           FROM f_prod_atividades fs
          WHERE fs.registro_id = f.id) AS valor_total,
        CASE
            WHEN c.logica_contrato = true THEN ( SELECT string_agg(DISTINCT eq.equipe::text, ', '::text) AS string_agg
               FROM f_prod_colaboradores fc
                 JOIN d_equipes eq ON fc.equipe_id = eq.id
              WHERE fc.registro_id = f.id)
            ELSE ( SELECT eq.equipe::text AS equipe
               FROM d_equipes eq
              WHERE eq.id = f.equipe_id)
        END AS descricao_equipe,
    COALESCE(( SELECT '📜'::text AS text
           FROM audit_log al
          WHERE al.id_ref = f.id
         LIMIT 1), '—'::text) AS icone_historico
   FROM f_prod_registro f
     LEFT JOIN d_auth_user u ON f.criado_por_id = u.uuid
     LEFT JOIN d_contratos c ON f.contrato_id = c.id;

create or replace view public.view_prod_registro with (security_invoker = true) as
SELECT f.id,
    f.data_producao,
    f.criado_em AS data_cadastro,
    f.obra_id,
    f.contrato_id,
    f.atualizado_em AS data_atualizacao,
    f.atualizado_por_id AS usuario_atualizacao,
    f.criado_por_id AS usuario_cadastro,
    f.equipe_id,
    f.regional_id,
    f.encarregado_id,
    f.tipo_equipe_id,
    f.metadata_registro,
    u.nome AS usuario_cadastro_nome,
    ( SELECT count(fc.colaborador_id) AS count
           FROM f_prod_colaboradores fc
          WHERE fc.registro_id = f.id) AS quantidade_colaboradores,
    ( SELECT COALESCE(sum(fs.valor_total)::double precision, 0::double precision) AS "coalesce"
           FROM f_prod_atividades fs
          WHERE fs.registro_id = f.id) AS valor_total,
        CASE
            WHEN c.logica_contrato = true THEN ( SELECT string_agg(DISTINCT eq.equipe::text, ', '::text) AS string_agg
               FROM f_prod_colaboradores fc
                 JOIN d_equipes eq ON fc.equipe_id = eq.id
              WHERE fc.registro_id = f.id)
            ELSE ( SELECT eq.equipe::text AS equipe
               FROM d_equipes eq
              WHERE eq.id = f.equipe_id)
        END AS descricao_equipe,
    COALESCE(( SELECT '📜'::text AS text
           FROM audit_log al
          WHERE al.id_ref = f.id
         LIMIT 1), '—'::text) AS icone_historico
   FROM f_prod_registro f
     LEFT JOIN d_auth_user u ON f.criado_por_id = u.uuid
     LEFT JOIN d_contratos c ON f.contrato_id = c.id;

create or replace view public.view_prod_relatorio_colaborador with (security_invoker = true) as
WITH atividades_validas AS (
         SELECT s.id,
            s.registro_id,
            s.atividade_id,
            s.quantidade,
            s.upe,
            s.valor_total,
            s.preco_upe,
            s.atualizado_em AS data_atualizacao,
            s.atualizado_por_id AS usuario_atualizacao,
            s.adicional,
            s.is_justificativa
           FROM f_prod_atividades s
             JOIN d_atividades da ON da.id = s.atividade_id
          WHERE da.bonificacao = true
        ), producao_agrupada AS (
         SELECT s.registro_id,
            sum(s.valor_total) AS valor_total,
            max(s.preco_upe) AS maior_upe,
            sum(s.quantidade * s.upe) AS quantidade_total_upe
           FROM atividades_validas s
          GROUP BY s.registro_id
        ), colaboradores_por_producao AS (
         SELECT fpc.registro_id,
            count(DISTINCT fpc.colaborador_id) AS qtd_colaboradores
           FROM f_prod_colaboradores fpc
          GROUP BY fpc.registro_id
        )
 SELECT f.id AS registro_id,
    pc.id AS f_prod_colaboradores_id,
    dc.id AS colaborador_id,
    dc.nome AS nome_colaborador,
    f.contrato_id,
    dct.descricao AS desc_contrato,
        CASE
            WHEN dct.logica_contrato = true THEN pc.equipe_id
            ELSE f.equipe_id
        END AS equipe_id,
    deq.equipe::character varying AS desc_equipe,
    deq.tipo_equipe_id,
    dte.descricao AS tipo_equipe,
    f.data_producao,
    pa.maior_upe,
    c.qtd_colaboradores,
        CASE
            WHEN c.qtd_colaboradores > 0 THEN pa.valor_total::double precision / NULLIF(c.qtd_colaboradores::double precision, 0::double precision)
            ELSE 0::double precision
        END AS valor_por_colaborador,
        CASE
            WHEN c.qtd_colaboradores > 0 THEN pa.quantidade_total_upe::double precision / NULLIF(c.qtd_colaboradores::double precision, 0::double precision)
            ELSE 0::double precision
        END AS quantidade_total_upe_por_colaborador
   FROM f_prod_registro f
     JOIN producao_agrupada pa ON pa.registro_id = f.id
     JOIN f_prod_colaboradores pc ON f.id = pc.registro_id
     JOIN d_colaboradores dc ON pc.colaborador_id = dc.id
     JOIN colaboradores_por_producao c ON f.id = c.registro_id
     JOIN d_contratos dct ON f.contrato_id = dct.id
     LEFT JOIN d_equipes deq ON
        CASE
            WHEN dct.logica_contrato = true THEN pc.equipe_id
            ELSE f.equipe_id
        END = deq.id
     LEFT JOIN d_tipo_equipe dte ON dte.id = deq.tipo_equipe_id;

create or replace view public.view_prod_relatorio_equipes with (security_invoker = true) as
WITH equipe_colaboradores AS (
         SELECT fpc.registro_id,
            fpc.equipe_id,
            count(fpc.colaborador_id) AS qtd_colaboradores
           FROM f_prod_colaboradores fpc
          GROUP BY fpc.registro_id, fpc.equipe_id
        ), total_colaboradores AS (
         SELECT ec_1.registro_id,
            sum(ec_1.qtd_colaboradores) AS total_colaboradores
           FROM equipe_colaboradores ec_1
          GROUP BY ec_1.registro_id
        ), registro_colaboradores AS (
         SELECT fpc.registro_id,
            count(fpc.colaborador_id) AS qtd_colaboradores
           FROM f_prod_colaboradores fpc
          GROUP BY fpc.registro_id
        )
 SELECT fpr.id AS registro_id,
    fpa.id AS f_prod_atividade_id,
    fpr.contrato_id,
    dc.descricao AS desc_contrato,
    fpr.tipo_equipe_id,
    dte.descricao AS desc_tipo_equipe,
    fpr.data_producao AS data_producao_original,
    to_char(fpr.data_producao::timestamp with time zone, 'YYYY-MM-DD"T"00:00:00.000"Z"'::text) AS data_producao,
    fpr.obra_id AS nr_obra,
        CASE
            WHEN dc.logica_contrato = true THEN eq.id
            ELSE de.id
        END AS equipe_id,
        CASE
            WHEN dc.logica_contrato = true THEN eq.equipe::character varying
            ELSE de.equipe::character varying
        END AS desc_equipe,
        CASE
            WHEN fpr.encarregado_id IS NULL THEN NULL::character varying
            ELSE dc_encarregado.nome
        END AS encarregado,
        CASE
            WHEN fpr.regional_id IS NOT NULL THEN dr.regional
            ELSE NULL::text
        END AS regional,
    da.codigo_op AS cod_atividade,
    da.descricao AS desc_atividade,
    fpa.atividade_id,
        CASE
            WHEN dc.logica_contrato = true THEN ec.qtd_colaboradores
            ELSE rc.qtd_colaboradores
        END AS qtd_colaboradores_equipe,
        CASE
            WHEN dc.logica_contrato = true THEN COALESCE(sum(fpa.quantidade::double precision * (ec.qtd_colaboradores::numeric / NULLIF(tc.total_colaboradores, 0::numeric))::double precision), 0::double precision)
            ELSE max(fpa.quantidade)::double precision
        END AS quantidade,
    fpa.upe,
    fpa.preco_upe,
    fpa.adicional,
        CASE
            WHEN dc.logica_contrato = true THEN COALESCE(sum(fpa.valor_total::double precision * (ec.qtd_colaboradores::numeric / NULLIF(tc.total_colaboradores, 0::numeric))::double precision), 0::double precision)
            ELSE max(fpa.valor_total)::double precision
        END AS valor_producao,
        CASE
            WHEN fpa.is_justificativa THEN da.descricao
            ELSE NULL::character varying
        END AS justificativa,
    fpa.metadata_atividades,
    fpr.metadata_registro
   FROM f_prod_registro fpr
     LEFT JOIN f_prod_atividades fpa ON fpa.registro_id = fpr.id
     LEFT JOIN d_atividades da ON da.id = fpa.atividade_id
     LEFT JOIN d_contratos dc ON dc.id = fpr.contrato_id
     LEFT JOIN equipe_colaboradores ec ON ec.registro_id = fpr.id AND dc.logica_contrato = true
     LEFT JOIN total_colaboradores tc ON tc.registro_id = fpr.id
     LEFT JOIN registro_colaboradores rc ON rc.registro_id = fpr.id
     LEFT JOIN d_equipes eq ON eq.id = ec.equipe_id
     LEFT JOIN d_tipo_equipe dte ON dte.id = fpr.tipo_equipe_id
     LEFT JOIN d_equipes de ON de.id = fpr.equipe_id
     LEFT JOIN d_colaboradores dc_encarregado ON dc_encarregado.id = fpr.encarregado_id
     LEFT JOIN d_regional dr ON dr.id = fpr.regional_id
  GROUP BY fpr.id, fpa.id, fpr.contrato_id, dc.descricao, fpr.tipo_equipe_id, dte.descricao, fpr.data_producao, dc.logica_contrato, eq.equipe, eq.id, de.equipe, de.id, da.codigo_op, da.descricao, fpr.obra_id, dc_encarregado.nome, dr.regional, fpa.upe, fpa.preco_upe, fpa.adicional, ec.qtd_colaboradores, rc.qtd_colaboradores, tc.total_colaboradores, fpa.is_justificativa, fpa.atividade_id, fpa.metadata_atividades, fpr.metadata_registro;

CREATE OR REPLACE FUNCTION public.rh_colaborador_salvar(p_matricula integer, p_dados jsonb, p_novo boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_atual public.rh_colaboradores_planilha;
  v_linha public.rh_colaboradores_planilha;
  v_dados jsonb := '{}'::jsonb;
  v_campos jsonb;
  v_antes jsonb;
  v_quem text := lower(coalesce(auth.jwt()->>'email', ''));
  v_id integer;
  v_criado boolean;
  v_outro record;
  v_vinculado boolean;
  v_equipe integer;
  v_nome_equipe text;
  k text;
  v text;
begin
  perform public.rh_exigir_acesso();

  if p_matricula is null or p_matricula < 1 or p_matricula > 32767 then
    raise exception 'Matrícula inválida.';
  end if;

  foreach k in array array['nome','equipe','situacao','regional','contrato','encarregado','supervisor',
                           'admissao','demissao','cargo_funcao','cpf','rg','data_nascimento'] loop
    if not p_dados ? k then continue; end if;
    v := nullif(btrim(regexp_replace(coalesce(p_dados->>k, ''), '\s+', ' ', 'g')), '');
    if k = 'nome' then v := upper(v); end if;
    if k = 'cpf' and v is not null then
      v := regexp_replace(v, '\D', '', 'g');
      if length(v) <> 11 then raise exception 'CPF precisa ter 11 dígitos.'; end if;
    end if;
    v_dados := v_dados || jsonb_build_object(k, v);
  end loop;

  if (p_novo or v_dados ? 'nome') and v_dados->>'nome' is null then
    raise exception 'Informe o nome.';
  end if;
  if (p_novo or v_dados ? 'situacao')
     and coalesce(v_dados->>'situacao', '') not in ('ATIVO','AFASTADO','PARADO','DEMITIDO','RESC INDIRETA','APOSENTADO') then
    raise exception 'Informe a situação.';
  end if;

  perform set_config('rh.painel', '1', true);

  if p_novo then
    if exists (select 1 from rh_colaboradores_planilha where matricula = p_matricula)
       or exists (select 1 from d_colaboradores where matricula = p_matricula) then
      raise exception 'A matrícula % já está cadastrada.', p_matricula;
    end if;
    select matricula, nome into v_outro from d_colaboradores
      where is_ativo and (upper(nome) = v_dados->>'nome' or cpf = v_dados->>'cpf') limit 1;
    if found then
      raise exception 'Já cadastrado: % (matrícula %).', v_outro.nome, v_outro.matricula;
    end if;

    -- Recontratação (nome ou CPF de um inativo) reaproveita o registro.
    select u.colaborador_id, u.foi_criado into v_id, v_criado
      from rh_upsert_colaborador(v_dados->>'nome', p_matricula::smallint, v_dados->>'cpf') u;
    update d_colaboradores set
      is_ativo = v_dados->>'situacao' in ('ATIVO','AFASTADO','PARADO'),
      origem = case when v_criado then 'Painel' else origem end
    where id = v_id;

    v_linha := jsonb_populate_record(null::public.rh_colaboradores_planilha, v_dados);
    v_linha.matricula := p_matricula;
    v_linha.colaborador_id := v_id;
    v_linha.aba := 'painel';
    v_linha.origem := 'painel';
    v_linha.campos_editados := '{}'::jsonb;
    v_linha.atualizado_em := now();
    v_linha.editado_em := now();
    v_linha.editado_por := v_quem;
    insert into rh_colaboradores_planilha select v_linha.*;
  else
    select * into v_atual from rh_colaboradores_planilha where matricula = p_matricula for update;
    if not found then raise exception 'Matrícula % não encontrada.', p_matricula; end if;
    v_antes := to_jsonb(v_atual);
    v_campos := v_atual.campos_editados;

    for k in select jsonb_object_keys(v_dados) loop
      if v_antes->>k is not distinct from v_dados->>k then
        v_dados := v_dados - k;
        continue;
      end if;
      if v_atual.origem = 'planilha' then
        if not v_campos ? k then
          v_campos := v_campos || jsonb_build_object(k, v_antes->k);
        elsif v_campos->>k is not distinct from v_dados->>k then
          v_campos := v_campos - k; -- voltou ao valor da planilha
        end if;
      end if;
    end loop;
    if v_dados = '{}'::jsonb then
      perform set_config('rh.painel', '', true);
      return;
    end if;

    v_linha := jsonb_populate_record(v_atual, v_dados);
    update rh_colaboradores_planilha set
      nome = v_linha.nome, equipe = v_linha.equipe, situacao = v_linha.situacao, regional = v_linha.regional,
      contrato = v_linha.contrato, encarregado = v_linha.encarregado, supervisor = v_linha.supervisor,
      admissao = v_linha.admissao, demissao = v_linha.demissao, cargo_funcao = v_linha.cargo_funcao,
      cpf = v_linha.cpf, rg = v_linha.rg, data_nascimento = v_linha.data_nascimento,
      campos_editados = v_campos, editado_em = now(), editado_por = v_quem
    where matricula = p_matricula;

    -- Reflete no cadastro comum (usado para identificar os comprovantes e pelo Frotas). Só quando o
    -- registro é desta matrícula: a linha antiga de um recontratado não mexe no cadastro atual.
    if v_dados ?| array['nome','cpf','situacao'] then
      v_vinculado := v_linha.situacao in ('ATIVO','AFASTADO','PARADO');
      update d_colaboradores set
        nome = case when v_dados ? 'nome' then v_linha.nome else nome end,
        cpf = case when v_dados ? 'cpf' then v_linha.cpf else cpf end,
        is_ativo = case when v_dados ? 'situacao' then v_vinculado else is_ativo end
      where matricula = p_matricula;
    end if;
  end if;

  -- A equipe é a do UAU (nome). Se existir em d_equipes (usada pelo Produção), vincula: primeiro pela
  -- composição do UAU, depois pelo nome. Se não existir, o nome fica só na ficha do RH.
  if v_dados ? 'equipe' then
    v_nome_equipe := regexp_replace(upper(coalesce(v_dados->>'equipe', '')), '[^A-Z0-9]', '', 'g');
    v_equipe := null;
    if v_nome_equipe <> '' then
      select min(e.id) into v_equipe from d_equipes e
        where e.is_ativo and e.uau_composicao in (
          select c.cod_comp from frota_uau_composicoes c
          where regexp_replace(upper(c.descricao), '[^A-Z0-9]', '', 'g') = v_nome_equipe)
        having count(*) = 1;
      if v_equipe is null then
        select min(e.id) into v_equipe from d_equipes e
          where e.is_ativo and v_nome_equipe in (
            regexp_replace(upper(coalesce(fn_prod_nome_uau(e.uau_composicao), '')), '[^A-Z0-9]', '', 'g'),
            regexp_replace(upper(e.equipe), '[^A-Z0-9]', '', 'g'))
          having count(*) = 1;
      end if;
    end if;
    update d_colaboradores set equipe_id = v_equipe where matricula = p_matricula;
  end if;

  perform set_config('rh.painel', '', true);
exception
  when unique_violation then
    raise exception 'Nome, CPF ou matrícula já usados por outro colaborador.';
end;
$function$
;

CREATE OR REPLACE FUNCTION public.rh_equipes_producao()
 RETURNS TABLE(id integer, nome text, ativa boolean, contrato_id smallint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.rh_exigir_acesso();
  return query select e.id, btrim(coalesce(fn_prod_nome_uau(e.uau_composicao), e.equipe), E' \r\n\t'), coalesce(e.is_ativo, false), e.contrato_id
    from d_equipes e order by 2;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.rh_historico_equipes(p_matricula integer)
 RETURNS TABLE(equipe text, de date, ate date, dias integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.rh_exigir_acesso();
  return query
  with dias as (
    select distinct r.data_producao::date as dia, f.equipe_id
    from d_colaboradores c
    join f_prod_colaboradores f on f.colaborador_id = c.id
    join f_prod_registro r on r.id = f.registro_id
    where c.matricula = p_matricula and r.data_producao >= date '2000-01-01'
  ), grupos as (
    select d.dia, d.equipe_id,
      row_number() over (order by d.dia, d.equipe_id) - row_number() over (partition by d.equipe_id order by d.dia) as grupo
    from dias d
  )
  select btrim(coalesce(fn_prod_nome_uau(e.uau_composicao), e.equipe), E' \r\n\t'),
         min(g.dia), max(g.dia), count(*)::integer
  from grupos g join d_equipes e on e.id = g.equipe_id
  group by g.equipe_id, g.grupo, e.uau_composicao, e.equipe
  order by max(g.dia) desc, min(g.dia) desc;
end;
$function$
;

drop trigger trg_prod_uau_renomeou on public.frota_uau_composicoes;
drop trigger trg_prod_equipe_nome_uau on public.d_equipes;
drop function public.fn_prod_uau_renomeou(), public.fn_prod_equipe_nome_uau();

notify pgrst, 'reload schema';

commit;
