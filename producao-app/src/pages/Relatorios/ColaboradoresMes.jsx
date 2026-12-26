import { useState, useEffect, useRef, useMemo, Fragment } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../supabaseClient'
import SeletorPeriodo from '../../components/SeletorPeriodo'
import gerarHtmlColaboradoresMes from './gerarHtmlColaboradoresMes'

const PAGINA = 1000
const COLUNAS = 8

// Data local em YYYY-MM-DD (toISOString usaria UTC e pularia um dia à noite no Brasil)
function dataLocal(d) {
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
function primeiroDiaDoMes() {
  const d = new Date()
  return dataLocal(new Date(d.getFullYear(), d.getMonth(), 1))
}
function hoje() { return dataLocal(new Date()) }

function formatarData(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : (iso || '')
}
function formatarMes(mes) {
  const m = String(mes || '').match(/^(\d{4})-(\d{2})$/)
  return m ? `${m[2]}/${m[1]}` : mes
}
const formatarValor = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const arredondar = v => Math.round(v * 100) / 100
const somar = entradas => arredondar(entradas.reduce((s, e) => s + e.valor, 0))

const TH = { whiteSpace: 'nowrap', fontSize: 12 }
const TD = { fontSize: 13, whiteSpace: 'nowrap' }
const INPUT = { padding: '6px 10px', borderRadius: 6, border: '1px solid #d1d5db', fontSize: 13, background: 'white', color: '#1e2a3b' }

// Entre as entradas, agrupa por `chaveDe` e devolve o grupo com mais dias distintos
// (desempate: maior valor, depois `ordemDe`).
function maisParticipou(entradas, chaveDe, nomeDe, ordemDe) {
  const mapa = new Map()
  for (const e of entradas) {
    const chave = chaveDe(e)
    if (!mapa.has(chave)) mapa.set(chave, { chave, nome: nomeDe(e), ordem: ordemDe(e), datas: new Set(), valor: 0 })
    const item = mapa.get(chave)
    item.datas.add(e.data)
    item.valor += e.valor
  }
  return [...mapa.values()].sort((a, b) =>
    b.datas.size - a.datas.size || b.valor - a.valor || a.ordem.localeCompare(b.ordem, 'pt-BR'))[0]
}

// Hierarquia Contrato > Colaborador (por mês) > Dia.
// Cada colaborador/mês aparece em UM só contrato: o contrato onde a equipe em que ele mais
// participou (mais dias) mais trabalhou. Regra de equipe igual à do relatório "Colaboradores por
// Equipe": contratos com logica_contrato usam a equipe do colaborador no registro; os demais,
// a equipe do registro.
function montarRelatorio(rows, contratosPorId, equipesPorId, valorPorRegCol) {
  // 1) Uma entrada por colaborador × dia × equipe × contrato
  const porDia = new Map()
  for (const row of rows) {
    const reg = row.f_prod_registro
    const col = row.d_colaboradores
    if (!reg || !col) continue
    const logica = contratosPorId.get(reg.contrato_id)?.logica_contrato === true
    const equipeId = logica ? row.equipe_id : reg.equipe_id
    const chave = `${row.colaborador_id}|${reg.data_producao}|${equipeId}|${reg.contrato_id}`
    if (!porDia.has(chave)) {
      porDia.set(chave, {
        colaborador_id: row.colaborador_id,
        matricula: col.matricula ?? '',
        nome: col.nome || '',
        data: reg.data_producao,
        equipe_id: equipeId,
        equipe: equipesPorId.get(equipeId) || '—',
        contrato_id: reg.contrato_id,
        valor: 0,
        _registros: new Set(),
      })
    }
    const dia = porDia.get(chave)
    if (dia._registros.has(row.registro_id)) continue
    dia._registros.add(row.registro_id)
    dia.valor += valorPorRegCol.get(`${row.registro_id}|${row.colaborador_id}`) || 0
  }

  // 2) Agrupa por colaborador × mês
  const porMes = new Map()
  for (const dia of porDia.values()) {
    const mes = dia.data.slice(0, 7)
    const chave = `${dia.colaborador_id}|${mes}`
    if (!porMes.has(chave)) {
      porMes.set(chave, { chave, mes, colaborador_id: dia.colaborador_id, matricula: dia.matricula, nome: dia.nome, entradas: [] })
    }
    porMes.get(chave).entradas.push(dia)
  }

  // 3) Equipe principal -> contrato onde ela mais trabalhou -> linha daquele contrato
  const grupos = new Map()
  for (const m of porMes.values()) {
    const equipe = maisParticipou(m.entradas, e => e.equipe_id, e => e.equipe, e => e.equipe)
    const contratoId = maisParticipou(
      m.entradas.filter(e => e.equipe_id === equipe.chave),
      e => e.contrato_id, e => e.contrato_id, e => String(e.contrato_id),
    ).chave

    const doContrato = m.entradas.filter(e => e.contrato_id === contratoId)
    const valorContrato = somar(doContrato)
    const linha = {
      chave: m.chave,
      mes: m.mes,
      colaborador_id: m.colaborador_id,
      matricula: m.matricula,
      nome: m.nome,
      equipe_principal: equipe.nome,
      dias_principal: new Set(doContrato.filter(e => e.equipe_id === equipe.chave).map(e => e.data)).size,
      valor_contrato: valorContrato,
      valor_outros: arredondar(somar(m.entradas) - valorContrato),
      dias: doContrato
        .map(e => ({ data: e.data, equipe: e.equipe, valor: arredondar(e.valor) }))
        .sort((a, b) => a.data.localeCompare(b.data) || a.equipe.localeCompare(b.equipe, 'pt-BR')),
    }

    if (!grupos.has(contratoId)) {
      grupos.set(contratoId, {
        contrato_id: contratoId,
        contrato: contratosPorId.get(contratoId)?.descricao || `Contrato ${contratoId}`,
        linhas: [],
      })
    }
    grupos.get(contratoId).linhas.push(linha)
  }

  return [...grupos.values()]
    .map(g => {
      g.linhas.sort((a, b) => b.mes.localeCompare(a.mes) || a.nome.localeCompare(b.nome, 'pt-BR'))
      g.colaboradores = new Set(g.linhas.map(l => l.colaborador_id)).size
      g.valor_total = arredondar(g.linhas.reduce((s, l) => s + l.valor_contrato, 0))
      return g
    })
    .sort((a, b) => a.contrato.localeCompare(b.contrato, 'pt-BR'))
}

export default function ColaboradoresMes() {
  const navegar = useNavigate()
  const cancelarRef = useRef(false)

  const [dataInicio, setDataInicio] = useState(primeiroDiaDoMes)
  const [dataFim, setDataFim]       = useState(hoje)
  const [contratos, setContratos]   = useState([])
  const [equipes, setEquipes]       = useState([])
  const [contratoId, setContratoId] = useState('')
  const [brutos, setBrutos]         = useState(null) // { rows, valorPorRegCol }
  const [carregando, setCarregando] = useState(false)
  const [progresso, setProgresso]   = useState(0)
  const [erro, setErro]             = useState('')
  const [linhasAbertas, setLinhasAbertas]   = useState(() => new Set())
  const [gruposFechados, setGruposFechados] = useState(() => new Set())

  useEffect(() => {
    supabase.from('d_contratos').select('id, descricao, logica_contrato').order('descricao')
      .then(({ data }) => setContratos(data || []))
    supabase.from('d_equipes').select('id, equipe').order('equipe')
      .then(({ data }) => setEquipes(data || []))
  }, [])

  const contratosPorId = useMemo(() => new Map(contratos.map(c => [c.id, c])), [contratos])
  const equipesPorId   = useMemo(() => new Map(equipes.map(e => [e.id, e.equipe])), [equipes])

  // A atribuição colaborador/mês -> contrato usa todos os contratos; só depois a tela filtra.
  // Assim o colaborador não "pula" de contrato ao trocar o filtro.
  const relatorio = useMemo(() => {
    if (!brutos) return null
    return montarRelatorio(brutos.rows, contratosPorId, equipesPorId, brutos.valorPorRegCol)
  }, [brutos, contratosPorId, equipesPorId])

  const grupos = useMemo(() => {
    if (!relatorio) return null
    return contratoId ? relatorio.filter(g => String(g.contrato_id) === contratoId) : relatorio
  }, [relatorio, contratoId])

  const totalLinhas = grupos ? grupos.reduce((s, g) => s + g.linhas.length, 0) : 0

  function cancelar() { cancelarRef.current = true; setCarregando(false) }

  function alternar(setter, chave) {
    setter(prev => {
      const novo = new Set(prev)
      if (novo.has(chave)) novo.delete(chave); else novo.add(chave)
      return novo
    })
  }

  function baixarHtml() {
    if (!grupos?.length) return
    const filtroContrato = contratoId
      ? (contratosPorId.get(Number(contratoId))?.descricao || `Contrato ${contratoId}`)
      : 'Todos os contratos'
    const html = gerarHtmlColaboradoresMes({ grupos, dataInicio, dataFim, filtroContrato })
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `colaboradores_por_mes_${dataInicio}_a_${dataFim}${contratoId ? `_contrato_${contratoId}` : ''}.html`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function carregar() {
    cancelarRef.current = false
    setErro('')
    setCarregando(true)
    setBrutos(null)
    setLinhasAbertas(new Set())
    setGruposFechados(new Set())
    setProgresso(0)

    try {
      // Sem filtro de contrato no servidor: o contrato é filtrado na tela
      const todos = []
      for (let from = 0; ; from += PAGINA) {
        const { data, error } = await supabase.rpc('fn_prod_colaboradores_equipe', {
          p_inicio: dataInicio, p_fim: dataFim, p_contrato_id: null,
          p_limit: PAGINA, p_offset: from,
        })
        if (cancelarRef.current) return
        if (error) throw new Error(error.message)
        const lote = data || []
        todos.push(...lote.map(r => ({
          registro_id: r.registro_id,
          colaborador_id: r.colaborador_id,
          equipe_id: r.equipe_id,
          f_prod_registro: { data_producao: r.data_producao, contrato_id: r.contrato_id, equipe_id: r.registro_equipe_id },
          d_colaboradores: { matricula: r.matricula, nome: r.nome },
        })))
        setProgresso(todos.length)
        if (lote.length < PAGINA) break
      }

      if (todos.length === 0) {
        setErro('Nenhum colaborador encontrado para o período.')
        return
      }

      // Valor da produção por registro × colaborador (mesma fonte do relatório por equipe)
      const valorPorRegCol = new Map()
      for (let offset = 0; ; offset += PAGINA) {
        const { data, error } = await supabase.rpc('fn_prod_relatorio_colaboradores', {
          p_inicio: dataInicio, p_fim: dataFim, p_limit: PAGINA, p_offset: offset,
        })
        if (cancelarRef.current) return
        if (error) throw new Error(`Erro ao buscar valores: ${error.message}`)
        for (const v of data || []) {
          valorPorRegCol.set(`${v.registro_id}|${v.colaborador_id}`, Number(v.valor_por_colaborador) || 0)
        }
        if ((data || []).length < PAGINA) break
      }

      setBrutos({ rows: todos, valorPorRegCol })
    } catch (e) {
      setErro(`Erro: ${e.message}`)
    } finally {
      setCarregando(false)
    }
  }

  return (
    <div className="pagina">
      <div className="pagina-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button className="btn btn-secundario" onClick={() => navegar(-1)}
            style={{ padding: '6px 12px', fontSize: 13 }}>← Voltar</button>
          <h1 className="pagina-titulo" style={{ margin: 0 }}>Colaboradores por Mês</h1>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 4 }}>Período (dia inicial → dia final)</div>
            <SeletorPeriodo inicio={dataInicio} fim={dataFim}
              onChange={(ini, fim) => { setDataInicio(ini); setDataFim(fim) }} />
          </div>
          <div>
            <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 4 }}>Contrato</div>
            <select style={{ ...INPUT, minWidth: 220 }} value={contratoId}
              onChange={e => { setContratoId(e.target.value); setLinhasAbertas(new Set()) }}>
              <option value="">Todos os contratos</option>
              {contratos.map(c => <option key={c.id} value={c.id}>{c.descricao}</option>)}
            </select>
          </div>
          <button className="btn btn-primario" onClick={carregar} disabled={carregando || !dataInicio || !dataFim}>
            {carregando ? 'Carregando...' : brutos ? 'Recarregar' : 'Carregar Dados'}
          </button>
          {carregando && <button className="btn btn-secundario" onClick={cancelar}>Cancelar</button>}
          {grupos && !carregando && (
            <>
              <button className="btn btn-secundario" onClick={baixarHtml} disabled={!grupos.length}>
                ⬇ Baixar HTML
              </button>
              <span style={{ fontSize: 13, color: '#6b7280' }}>
                {totalLinhas} registro{totalLinhas !== 1 ? 's' : ''} colaborador/mês em {grupos.length} contrato{grupos.length !== 1 ? 's' : ''}
              </span>
            </>
          )}
        </div>

        {carregando && progresso > 0 && (
          <div style={{ marginTop: 10, fontSize: 12, color: '#6b7280' }}>
            Carregando... {progresso} lançamentos de colaboradores lidos
          </div>
        )}
        {erro && <div className="erro-mensagem" style={{ marginTop: 8 }}>{erro}</div>}
      </div>

      {!brutos && !carregando && !erro && (
        <div className="card" style={{ textAlign: 'center', padding: 48, color: '#9ca3af' }}>
          <div style={{ fontSize: 36, marginBottom: 12 }}>👷</div>
          <div style={{ fontSize: 15, marginBottom: 4 }}>Selecione o período e clique em Carregar Dados</div>
          <div style={{ fontSize: 13 }}>Agrupado por contrato. Cada colaborador aparece só no contrato da equipe em que mais participou no mês.</div>
        </div>
      )}

      {grupos && grupos.length === 0 && !carregando && (
        <div className="card" style={{ textAlign: 'center', padding: 32, color: '#6b7280', fontSize: 13 }}>
          Nenhum colaborador atribuído a este contrato no período.
        </div>
      )}

      {grupos && grupos.length > 0 && (
        <div className="card" style={{ padding: 0 }}>
          <div style={{ overflowX: 'auto' }}>
            <table className="tabela">
              <thead>
                <tr>
                  <th style={{ ...TH, width: 32 }}></th>
                  <th style={TH}>Mês</th>
                  <th style={TH}>Matrícula</th>
                  <th style={TH}>Nome</th>
                  <th style={TH}>Equipe (mais participou)</th>
                  <th style={{ ...TH, textAlign: 'right' }}>Dias na equipe</th>
                  <th style={{ ...TH, textAlign: 'right' }}>Valor no contrato</th>
                  <th style={{ ...TH, textAlign: 'right' }} title="Valor do colaborador em outros contratos no mesmo mês (não somado na linha)">Outros contratos</th>
                </tr>
              </thead>
              <tbody>
                {grupos.map(g => {
                  const grupoChave = `g${g.contrato_id}`
                  const grupoAberto = !gruposFechados.has(grupoChave)
                  return (
                    <Fragment key={grupoChave}>
                      <tr onClick={() => alternar(setGruposFechados, grupoChave)} style={{ cursor: 'pointer' }}>
                        <td colSpan={COLUNAS} style={{ ...TD, background: '#eff6ff' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                            <span style={{ width: 16, color: '#6b7280' }}>{grupoAberto ? '▾' : '▸'}</span>
                            <span style={{ flex: 1, fontSize: 15, fontWeight: 700, color: '#1e40af' }}>{g.contrato}</span>
                            <span style={{ color: '#374151' }}>
                              {g.colaboradores} colaborador{g.colaboradores !== 1 ? 'es' : ''}
                            </span>
                            <span style={{ minWidth: 130, textAlign: 'right', fontWeight: 700 }}>{formatarValor(g.valor_total)}</span>
                          </div>
                        </td>
                      </tr>
                      {grupoAberto && g.linhas.map(m => {
                        const aberto = linhasAbertas.has(m.chave)
                        return (
                          <Fragment key={m.chave}>
                            <tr onClick={() => alternar(setLinhasAbertas, m.chave)} style={{ cursor: 'pointer' }}>
                              <td style={{ ...TD, color: '#6b7280', paddingLeft: 24 }}>{aberto ? '▾' : '▸'}</td>
                              <td style={TD}>{formatarMes(m.mes)}</td>
                              <td style={TD}>{m.matricula}</td>
                              <td style={TD}>{m.nome}</td>
                              <td style={TD}>{m.equipe_principal}</td>
                              <td style={{ ...TD, textAlign: 'right' }}>{m.dias_principal}</td>
                              <td style={{ ...TD, textAlign: 'right' }}>{formatarValor(m.valor_contrato)}</td>
                              <td style={{ ...TD, textAlign: 'right', color: '#9ca3af' }}>
                                {m.valor_outros > 0 ? formatarValor(m.valor_outros) : '—'}
                              </td>
                            </tr>
                            {aberto && (
                              <tr>
                                <td colSpan={COLUNAS} style={{ background: '#f9fafb', padding: '8px 16px 12px 56px', whiteSpace: 'normal' }}>
                                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                                    <thead>
                                      <tr>
                                        <th style={{ ...TH, textAlign: 'left', padding: '6px 8px' }}>Data</th>
                                        <th style={{ ...TH, textAlign: 'left', padding: '6px 8px' }}>Equipe</th>
                                        <th style={{ ...TH, textAlign: 'right', padding: '6px 8px' }}>Valor produção</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {m.dias.map((d, i) => (
                                        <tr key={i}>
                                          <td style={{ ...TD, padding: '6px 8px', borderBottom: '1px solid #e5e7eb' }}>{formatarData(d.data)}</td>
                                          <td style={{ ...TD, padding: '6px 8px', borderBottom: '1px solid #e5e7eb' }}>{d.equipe}</td>
                                          <td style={{ ...TD, padding: '6px 8px', borderBottom: '1px solid #e5e7eb', textAlign: 'right' }}>{formatarValor(d.valor)}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        )
                      })}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
