import { useState, useEffect } from 'react'
import { supabase } from '../../supabaseClient'
import { CONTRATO_OBRA_POR_ATIVIDADE, osDe, grupoDe } from './gruposCampo'

// Correção do registro do app de campo pelo escritório (aprova na hora; o encarregado recebe o
// aviso no celular) e o histórico do que mudou. SQL: supabase/aprovacao_campo_ciente_29_12_2026.sql

const nomeDe = atv => (atv ? `${atv.codigo_op ? `[${atv.codigo_op}] ` : ''}${atv.descricao}` : null)
const numero = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 4 })
const dataHora = iso => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '-')
const mensagem = error => (error.code === 'PGRST202'
  ? 'Falta rodar aprovacao_campo_ciente_29_12_2026.sql no banco.'
  : error.message)

export function EditorCorrecao({ registro: r, atividades, onVoltar, onAprovado }) {
  const porAtividade = r.contrato_id === CONTRATO_OBRA_POR_ATIVIDADE
  const [linhas, setLinhas] = useState(() => atividades.map(a => ({
    id: a.id, nome: nomeDe(a._atv) || `Atividade #${a.atividade_id}`, unidade: a._atv?.unidade || '',
    quantidade: String(a.quantidade), os: osDe(a), obra_id: a.obra_id ? String(a.obra_id) : '', retirar: false,
  })))
  const [obras, setObras] = useState([])
  const [observacao, setObservacao] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')

  useEffect(() => {
    if (!porAtividade) return
    supabase.from('d_obras').select('obra, localidade').eq('contrato_id', r.contrato_id).order('obra')
      .then(({ data }) => setObras(data || []))
  }, [porAtividade, r.contrato_id])

  const mudar = (id, campos) => setLinhas(ls => ls.map(l => (l.id === id ? { ...l, ...campos } : l)))

  async function salvar() {
    const ficam = linhas.filter(l => !l.retirar)
    if (!observacao.trim()) { setErro('Explique a correção para o encarregado.'); return }
    if (ficam.some(l => !(Number(l.quantidade.replace(',', '.')) > 0))) { setErro('Confira as quantidades.'); return }
    setSalvando(true); setErro('')
    const { data, error } = await supabase.rpc('fn_prod_corrigir_registro_campo', {
      p_id: r.id,
      p_atividades: ficam.map(l => ({
        id: l.id, quantidade: Number(l.quantidade.replace(',', '.')), os: l.os.trim(), obra_id: l.obra_id ? Number(l.obra_id) : null,
      })),
      p_observacao: observacao,
    })
    setSalvando(false)
    if (error) { setErro(mensagem(error)); return }
    onAprovado(data)
  }

  return (
    <div>
      {linhas.map(l => (
        <div key={l.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid #e5e7eb', fontSize: 13 }}>
          <div style={{ flex: '1 1 240px', textDecoration: l.retirar ? 'line-through' : undefined }}>{l.nome}</div>
          {porAtividade && (
            <>
              <input className="campo-input" style={{ width: 110 }} placeholder="OS" value={l.os} disabled={l.retirar}
                onChange={e => mudar(l.id, { os: e.target.value, obra_id: e.target.value ? '' : l.obra_id })} />
              <select className="campo-input" style={{ width: 180 }} value={l.obra_id} disabled={l.retirar}
                onChange={e => mudar(l.id, { obra_id: e.target.value, os: e.target.value ? '' : l.os })}>
                <option value="">Sem obra</option>
                {obras.map(o => <option key={o.obra} value={o.obra}>{o.obra} {o.localidade ? `— ${o.localidade}` : ''}</option>)}
              </select>
            </>
          )}
          <input className="campo-input" style={{ width: 90, textAlign: 'right' }} inputMode="decimal" value={l.quantidade} disabled={l.retirar}
            aria-label="Quantidade" onChange={e => mudar(l.id, { quantidade: e.target.value })} />
          <span style={{ width: 70, color: '#6b7280', fontSize: 12 }}>{l.unidade}</span>
          <button type="button" className="btn btn-secundario" onClick={() => mudar(l.id, { retirar: !l.retirar })}
            title={l.retirar ? 'Desfazer exclusão' : 'Excluir item'} aria-label={l.retirar ? 'Desfazer exclusão' : 'Excluir item'}
            style={{ width: 44, justifyContent: 'center', color: l.retirar ? undefined : '#dc2626' }}>
            {l.retirar ? '↩' : '🗑'}
          </button>
        </div>
      ))}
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
  return c.antes.flatMap(a => {
    const nome = nomes[a.atividade_id] || `Atividade #${a.atividade_id}`
    const d = depois[a.id]
    if (!d) return [`${nome}: retirada (era ${numero.format(a.quantidade)})`]
    const partes = []
    if (Number(a.quantidade) !== Number(d.quantidade)) partes.push(`quantidade ${numero.format(a.quantidade)} → ${numero.format(d.quantidade)}`)
    if (grupoDe(a) !== grupoDe(d)) partes.push(`${grupoDe(a) || 'sem obra/OS'} → ${grupoDe(d) || 'sem obra/OS'}`)
    return partes.length ? [`${nome}: ${partes.join(', ')}`] : []
  })
}

export function HistoricoCorrecoes({ registroId }) {
  const [lista, setLista] = useState([])
  const [nomes, setNomes] = useState({})

  useEffect(() => {
    let vivo = true
    ;(async () => {
      const { data } = await supabase.from('campo_registro_correcoes').select('*').eq('registro_id', registroId).order('id')
      if (!vivo || !data?.length) return
      const ids = [...new Set(data.flatMap(c => c.antes.map(a => a.atividade_id)))]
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
