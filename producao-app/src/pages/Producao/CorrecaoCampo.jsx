import { useState, useEffect } from 'react'
import { supabase } from '../../supabaseClient'
import SelectPesquisavel from '../../components/SelectPesquisavel'
import { precoDaAtividade } from '../../utils/precoAtividade'
import { CONTRATO_OBRA_POR_ATIVIDADE, osDe, grupoDe } from './gruposCampo'

// Correção do registro do app de campo pelo escritório (aprova na hora; o encarregado recebe o
// aviso no celular) e o histórico do que mudou. SQL: supabase/aprovacao_campo_divisao_30_12_2026.sql

const nomeDe = atv => (atv ? `${atv.codigo_op ? `[${atv.codigo_op}] ` : ''}${atv.descricao}` : null)
const numero = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 4 })
const dataHora = iso => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '-')
const mensagem = error => (error.code === 'PGRST202'
  ? 'Falta rodar aprovacao_campo_divisao_30_12_2026.sql no banco.'
  : error.message)

export function EditorCorrecao({ registro: r, atividades, colaboradores, onVoltar, onAprovado }) {
  const porAtividade = r.contrato_id === CONTRATO_OBRA_POR_ATIVIDADE
  const [linhas, setLinhas] = useState(() => atividades.map(a => ({
    id: a.id, atividade_id: a.atividade_id, nome: nomeDe(a._atv) || `Atividade #${a.atividade_id}`, unidade: a._atv?.unidade || '',
    quantidade: String(a.quantidade), os: osDe(a), obra_id: a.obra_id ? String(a.obra_id) : '', retirar: false,
  })))
  const [presentes, setPresentes] = useState(() => colaboradores.map(c => ({
    id: c.colaborador_id, nome: c._nome, equipe_id: c.equipe_id ? String(c.equipe_id) : '',
  })))
  const [mudouColabs, setMudouColabs] = useState(false)
  const [data, setData] = useState(String(r.data_producao).slice(0, 10))
  const [equipeId, setEquipeId] = useState(r.equipe_id ? String(r.equipe_id) : '')
  const [encarregadoId, setEncarregadoId] = useState(r.encarregado_id ? String(r.encarregado_id) : '')
  // listas do cadastro (contrato e tipo de equipe do registro)
  const [cad, setCad] = useState({ obras: [], equipes: [], pessoas: [], catalogo: [], precosUpe: [], precosFixos: [], logica: false })
  const [observacao, setObservacao] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')

  useEffect(() => {
    let vivo = true
    ;(async () => {
      const contrato = r.contrato_id
      const [ct, te, eqs, obras, precos] = await Promise.all([
        supabase.from('d_contratos').select('logica_contrato').eq('id', contrato).maybeSingle(),
        supabase.from('d_tipo_equipe').select('grupo_atividades').eq('id', r.tipo_equipe_id).maybeSingle(),
        supabase.from('d_equipes').select('id, equipe, tipo_equipe_id').eq('contrato_id', contrato).eq('is_ativo', true).order('equipe'),
        porAtividade ? supabase.from('d_obras').select('obra, localidade').eq('contrato_id', contrato).order('obra') : { data: [] },
        supabase.from('d_contratos_preco_upe').select('upe_lm, upe_lv, vigencia_inicio').eq('contrato_id', contrato),
      ])
      const grupo = te.data?.grupo_atividades
      let q = supabase.from('d_atividades').select('id, codigo_op, descricao, unidade, tipo_preco, upe, tipo_lm_lv')
        .or(`contrato_id.eq.${contrato},contrato_id.is.null`).order('descricao')
      q = q.or(grupo != null ? `tipo_equipe_id.is.null,tipo_equipe_id.eq.0,tipo_equipe_id.eq.${grupo}` : 'tipo_equipe_id.is.null,tipo_equipe_id.eq.0')
      const idsEquipes = (eqs.data || []).map(e => e.id)
      const [catalogo, pessoas] = await Promise.all([
        q,
        idsEquipes.length
          ? supabase.from('d_colaboradores').select('id, matricula_nome, equipe_id').in('equipe_id', idsEquipes).eq('is_ativo', true).order('matricula_nome')
          : { data: [] },
      ])
      const fixos = (catalogo.data || []).filter(a => a.tipo_preco === 'fixo').map(a => a.id)
      const precosFixos = fixos.length
        ? await supabase.from('d_atividades_preco_fixo').select('atividade_id, valor, vigencia_inicio').in('atividade_id', fixos)
        : { data: [] }
      if (!vivo) return
      const falha = [ct, te, eqs, obras, precos, catalogo, pessoas, precosFixos].find(x => x.error)
      if (falha) { setErro(falha.error.message); return }
      setCad({
        obras: obras.data || [], equipes: eqs.data || [], pessoas: pessoas.data || [], catalogo: catalogo.data || [],
        precosUpe: precos.data || [], precosFixos: precosFixos.data || [], logica: !!ct.data?.logica_contrato,
      })
    })()
    return () => { vivo = false }
  }, [r.contrato_id, r.tipo_equipe_id, porAtividade])

  const mudar = (id, campos) => setLinhas(ls => ls.map(l => (l.id === id ? { ...l, ...campos } : l)))
  const mudarColabs = fn => { setPresentes(fn); setMudouColabs(true) }

  function incluirAtividade(atividadeId) {
    const a = cad.catalogo.find(x => String(x.id) === String(atividadeId))
    if (!a) return
    setLinhas(ls => [...ls, {
      id: crypto.randomUUID(), nova: true, atividade_id: a.id, nome: nomeDe(a), unidade: a.unidade || '',
      quantidade: '', os: '', obra_id: '', retirar: false,
    }])
  }
  function incluirColaborador(colabId) {
    const c = cad.pessoas.find(x => String(x.id) === String(colabId))
    if (c) mudarColabs(ps => [...ps, { id: c.id, nome: c.matricula_nome, equipe_id: c.equipe_id ? String(c.equipe_id) : '' }])
  }

  async function salvar() {
    const ficam = linhas.filter(l => !l.retirar)
    const qtd = l => Number(l.quantidade.replace(',', '.'))
    if (!observacao.trim()) { setErro('Explique a correção para o encarregado.'); return }
    if (ficam.some(l => !(qtd(l) > 0))) { setErro('Confira as quantidades.'); return }
    if (!data) { setErro('Informe a data.'); return }
    if (!cad.catalogo.length) { setErro('Aguarde o cadastro carregar.'); return }

    const mudouData = data !== String(r.data_producao).slice(0, 10)
    const equipeNova = equipeId ? Number(equipeId) : null
    const encNovo = encarregadoId ? Number(encarregadoId) : null
    const mudouCabecalho = mudouData || equipeNova !== (r.equipe_id ?? null) || encNovo !== (r.encarregado_id ?? null)

    setSalvando(true); setErro('')
    const { data: numeroLancamento, error } = await supabase.rpc('fn_prod_corrigir_registro_campo', {
      p_id: r.id,
      p_atividades: ficam.map(l => {
        // preço só muda em atividade incluída ou quando a data muda
        const preco = l.nova || mudouData
          ? precoDaAtividade(cad.catalogo.find(a => a.id === l.atividade_id), data, cad.precosUpe, cad.precosFixos)
          : { upe: null, preco_upe: null }
        return {
          id: l.id, atividade_id: l.atividade_id, quantidade: qtd(l), os: l.os.trim(),
          obra_id: l.obra_id ? Number(l.obra_id) : null, ...preco,
        }
      }),
      p_observacao: observacao,
      p_registro: mudouCabecalho ? { data_producao: data, equipe_id: equipeNova, encarregado_id: encNovo } : null,
      p_colaboradores: mudouColabs
        ? presentes.map(c => ({ colaborador_id: c.id, equipe_id: c.equipe_id ? Number(c.equipe_id) : null }))
        : null,
    })
    setSalvando(false)
    if (error) { setErro(mensagem(error)); return }
    onAprovado(numeroLancamento)
  }

  const linhaEstilo = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid #e5e7eb', fontSize: 13 }
  const titulo = { fontWeight: 600, fontSize: 13, margin: '14px 0 4px' }
  const lixeira = { width: 44, justifyContent: 'center', color: '#dc2626' }
  const equipesDoTipo = cad.equipes.filter(e => e.tipo_equipe_id === r.tipo_equipe_id || String(e.id) === equipeId)
  const pessoas = cad.pessoas.map(c => ({ valor: c.id, label: c.matricula_nome }))

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        <label className="campo-label">Data
          <input type="date" className="campo-input" value={data} onChange={e => setData(e.target.value)} />
        </label>
        {!cad.logica && (
          <label className="campo-label">Equipe
            <select className="campo-input" value={equipeId} onChange={e => setEquipeId(e.target.value)}>
              <option value="">Sem equipe</option>
              {equipesDoTipo.map(e => <option key={e.id} value={e.id}>{e.equipe}</option>)}
            </select>
          </label>
        )}
        <div style={{ flex: '1 1 260px' }}>
          <div className="campo-label">Encarregado</div>
          <SelectPesquisavel opcoes={pessoas} valor={encarregadoId} onChange={v => setEncarregadoId(String(v || ''))} placeholder={r._encarregado || 'Pesquise...'} />
        </div>
      </div>

      <div style={titulo}>Atividades</div>
      {linhas.map(l => (
        <div key={l.id} style={linhaEstilo}>
          <div style={{ flex: '1 1 240px', textDecoration: l.retirar ? 'line-through' : undefined }}>{l.nome}</div>
          {porAtividade && (
            <>
              <input className="campo-input" style={{ width: 110 }} placeholder="OS" value={l.os} disabled={l.retirar}
                onChange={e => mudar(l.id, { os: e.target.value, obra_id: e.target.value ? '' : l.obra_id })} />
              <select className="campo-input" style={{ width: 180 }} value={l.obra_id} disabled={l.retirar}
                onChange={e => mudar(l.id, { obra_id: e.target.value, os: e.target.value ? '' : l.os })}>
                <option value="">Sem obra</option>
                {cad.obras.map(o => <option key={o.obra} value={o.obra}>{o.obra} {o.localidade ? `— ${o.localidade}` : ''}</option>)}
              </select>
            </>
          )}
          <input className="campo-input" style={{ width: 90, textAlign: 'right' }} inputMode="decimal" value={l.quantidade} disabled={l.retirar}
            aria-label="Quantidade" onChange={e => mudar(l.id, { quantidade: e.target.value })} />
          <span style={{ width: 70, color: '#6b7280', fontSize: 12 }}>{l.unidade}</span>
          <button type="button" className="btn btn-secundario" style={{ ...lixeira, color: l.retirar ? undefined : '#dc2626' }}
            title={l.retirar ? 'Desfazer exclusão' : 'Excluir item'} aria-label={l.retirar ? 'Desfazer exclusão' : 'Excluir item'}
            onClick={() => (l.nova ? setLinhas(ls => ls.filter(x => x.id !== l.id)) : mudar(l.id, { retirar: !l.retirar }))}>
            {l.retirar ? '↩' : '🗑'}
          </button>
        </div>
      ))}
      <div style={{ marginTop: 8 }}>
        <SelectPesquisavel opcoes={cad.catalogo.map(a => ({ valor: a.id, label: nomeDe(a) }))} valor=""
          onChange={incluirAtividade} placeholder="+ Incluir atividade..." />
      </div>

      <div style={titulo}>Colaboradores</div>
      {presentes.map(c => (
        <div key={c.id} style={linhaEstilo}>
          <div style={{ flex: '1 1 240px' }}>{c.nome}</div>
          <select className="campo-input" style={{ width: 220 }} value={c.equipe_id} aria-label="Equipe do colaborador"
            onChange={e => mudarColabs(ps => ps.map(x => (x.id === c.id ? { ...x, equipe_id: e.target.value } : x)))}>
            <option value="">Sem equipe</option>
            {cad.equipes.map(e => <option key={e.id} value={e.id}>{e.equipe}</option>)}
          </select>
          <button type="button" className="btn btn-secundario" style={lixeira} title="Excluir colaborador" aria-label="Excluir colaborador"
            onClick={() => mudarColabs(ps => ps.filter(x => x.id !== c.id))}>🗑</button>
        </div>
      ))}
      <div style={{ marginTop: 8 }}>
        <SelectPesquisavel opcoes={pessoas.filter(p => !presentes.some(c => c.id === p.valor))} valor=""
          onChange={incluirColaborador} placeholder="+ Incluir colaborador..." />
      </div>

      <label className="campo-label" style={{ marginTop: 12, display: 'block' }}>O que foi corrigido (o encarregado verá no app)</label>
      <textarea className="campo-textarea" rows={2} value={observacao} onChange={e => setObservacao(e.target.value)} />
      {erro && <div className="campo-erro-msg" style={{ marginTop: 6 }}>{erro}</div>}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10 }}>
        <button type="button" className="btn btn-secundario" disabled={salvando} onClick={onVoltar}>Voltar</button>
        <button type="button" className="btn btn-sucesso" disabled={salvando} onClick={salvar}>
          {salvando ? 'Salvando...' : '✓ Corrigir e lançar em Produção'}
        </button>
      </div>
    </div>
  )
}

const RESPOSTAS = { ciente: 'Encarregado ciente', aprovou: 'Encarregado aprovou', discordou: 'Encarregado discordou', cancelada: 'Cancelada pelo escritório' }

function diferencas(c, nomes) {
  const depois = Object.fromEntries(c.depois.map(a => [a.id, a]))
  const incluidas = c.depois.filter(d => !c.antes.some(a => a.id === d.id))
    .map(d => `${nomes[d.atividade_id] || `Atividade #${d.atividade_id}`}: incluída (${numero.format(d.quantidade)})`)
  return [...(c.mudancas || []), ...incluidas, ...c.antes.flatMap(a => {
    const nome = nomes[a.atividade_id] || `Atividade #${a.atividade_id}`
    const d = depois[a.id]
    if (!d) return [`${nome}: retirada (era ${numero.format(a.quantidade)})`]
    const partes = []
    if (Number(a.quantidade) !== Number(d.quantidade)) partes.push(`quantidade ${numero.format(a.quantidade)} → ${numero.format(d.quantidade)}`)
    if (grupoDe(a) !== grupoDe(d)) partes.push(`${grupoDe(a) || 'sem obra/OS'} → ${grupoDe(d) || 'sem obra/OS'}`)
    return partes.length ? [`${nome}: ${partes.join(', ')}`] : []
  })]
}

export function HistoricoCorrecoes({ registroId }) {
  const [lista, setLista] = useState([])
  const [nomes, setNomes] = useState({})

  useEffect(() => {
    let vivo = true
    ;(async () => {
      const { data } = await supabase.from('campo_registro_correcoes').select('*').eq('registro_id', registroId).order('id')
      if (!vivo || !data?.length) return
      const ids = [...new Set(data.flatMap(c => [...c.antes, ...c.depois].map(a => a.atividade_id)))]
      const { data: atvs } = await supabase.from('d_atividades').select('id, codigo_op, descricao').in('id', ids)
      if (!vivo) return
      setNomes(Object.fromEntries((atvs || []).map(a => [a.id, nomeDe(a)])))
      setLista(data)
    })()
    return () => { vivo = false }
  }, [registroId])

  if (lista.length === 0) return null
  return (
    <div style={{ marginTop: 18, fontSize: 13 }}>
      <div style={{ fontWeight: 600, marginBottom: 6, paddingBottom: 6, borderBottom: '1px solid #e5e7eb' }}>Correções do escritório</div>
      {lista.map(c => (
        <div key={c.id} style={{ marginBottom: 10 }}>
          <div style={{ color: '#6b7280' }}>{dataHora(c.corrigido_em)} — {c.observacao}</div>
          {diferencas(c, nomes).map(t => <div key={t}>{t}</div>)}
          <div style={{ color: c.resposta === 'discordou' ? '#b91c1c' : '#6b7280' }}>
            {c.resposta
              ? `${RESPOSTAS[c.resposta]} em ${dataHora(c.respondido_em)}${c.resposta_comentario ? `: ${c.resposta_comentario}` : ''}`
              : 'O encarregado ainda não viu'}
          </div>
        </div>
      ))}
    </div>
  )
}
