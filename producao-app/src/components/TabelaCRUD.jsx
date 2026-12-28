import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import useMenuColunas from '../hooks/useMenuColunas'
import { aplicarNoQuery } from '../utils/filtroColunas'

const POR_PAGINA = 30

// campo.obrigatorio pode ser um booleano fixo ou uma função (form) => boolean,
// pra campos cuja obrigatoriedade depende do valor de outro campo (ex: Contrato
// só é obrigatório quando Tipo não é "justificativa").
function ehObrigatorio(campo, form) {
  return typeof campo.obrigatorio === 'function' ? campo.obrigatorio(form) : !!campo.obrigatorio
}

function formatarDataBR(v) {
  if (!v) return '-'
  const [a, m, dia] = v.split('-')
  return `${dia}/${m}/${a}`
}

function traduzirErro(mensagem, colunas) {
  const nullMatch = mensagem.match(/null value in column "([^"]+)"/)
  if (nullMatch) {
    const col = colunas.find(c => c.nome === nullMatch[1])
    return `O campo "${col?.label || nullMatch[1]}" é obrigatório e não pode ficar vazio.`
  }
  if (mensagem.includes('duplicate key value')) {
    return 'Já existe um registro com esses dados (valor duplicado).'
  }
  if (mensagem.includes('foreign key constraint') && mensagem.includes('delete')) {
    return 'Não é possível excluir: existem outros registros vinculados a este.'
  }
  if (mensagem.includes('foreign key constraint')) {
    return 'O valor informado não existe na tabela relacionada.'
  }
  if (mensagem.includes('violates check constraint')) {
    return 'O valor informado não é permitido para este campo.'
  }
  return mensagem
}

export default function TabelaCRUD({
  titulo,
  tabela,
  colunas,
  ordenarPor = 'id',
  chavePrimaria = 'id',
  buscaPor,
  voltarPara,
  filtros = [], // nomes de colunas tipo 'select' que viram dropdowns de filtro
  botoesExtra = null,
  permitirNovo = true,
  permitirExcluir = true,
  tituloEdicao, // (registro) => texto que identifica o registro no título do modal
  abaixoHeader = null, // conteúdo extra renderizado logo abaixo do header (ex: abas de navegação)
}) {
  const navegar = useNavigate()
  const [registros, setRegistros]         = useState([])
  const [total, setTotal]                 = useState(0)
  const [pagina, setPagina]               = useState(1)
  const [carregando, setCarregando]       = useState(true)
  const [busca, setBusca]                 = useState('')
  const [modal, setModal]                 = useState(null)   // null | { modo: 'novo'|'editar', id? }
  const [form, setForm]                   = useState({})
  const [erros, setErros]                 = useState({})
  const [salvando, setSalvando]           = useState(false)
  const [confirmarExcluir, setConfirmarExcluir] = useState(null)
  const [opcoesSelect, setOpcoesSelect]   = useState({})
  const [opcoesFiltroDinamico, setOpcoesFiltroDinamico] = useState({})
  const [filtrosAtivos, setFiltrosAtivos] = useState({})
  const reqId           = useRef(0)
  const filtroTimer     = useRef(null)
  const filtrosPend     = useRef({})

  // Botão direito nas colunas (filtro rápido + ordenação). Colunas calculadas (`exibir`) ficam de fora.
  const configMenu = {}
  colunas.filter(c => !c.ocultarLista && !c.exibir).forEach(c => {
    if (c.tipo === 'checkbox') configMenu[c.nome] = { titulo: c.label, tipo: 'lista', opcoes: [{ valor: 'true', label: 'Sim' }, { valor: 'false', label: 'Não' }] }
    else if (c.tipo === 'select') configMenu[c.nome] = { titulo: c.label, tipo: c.pesquisavel ? 'pesquisavel' : 'lista', opcoes: opcoesSelect[c.nome] || [] }
    else configMenu[c.nome] = { titulo: c.label, tipo: c.tipo === 'data' ? 'data' : (c.tipo === 'numero' || c.tipo === 'decimal') ? 'numero' : 'texto' }
  })
  const menu = useMenuColunas(configMenu)

  // Carrega opções de selects relacionais
  useEffect(() => {
    colunas.filter(c => c.tabela_ref && (c.tipo === 'select' || c.pesquisavel)).forEach(c => {
      supabase.from(c.tabela_ref).select(`${c.coluna_valor}, ${c.coluna_label}`).order(c.coluna_label)
        .then(({ data }) => {
          setOpcoesSelect(prev => ({
            ...prev,
            [c.nome]: (data || []).map(op => ({ valor: op[c.coluna_valor], label: String(op[c.coluna_label]) })),
          }))
        })
    })
    // Opções vindas de função do banco (já no formato { valor, label })
    colunas.filter(c => c.opcoesRpc).forEach(c => {
      supabase.rpc(c.opcoesRpc).then(({ data }) => setOpcoesSelect(prev => ({ ...prev, [c.nome]: data || [] })))
    })
    // Opções fixas
    colunas.filter(c => c.tipo === 'select' && c.opcoes).forEach(c => {
      setOpcoesSelect(prev => ({ ...prev, [c.nome]: c.opcoes }))
    })
  }, []) // eslint-disable-line

  // Aplica os filtros ativos numa query, exceto o filtro `excetoNome` (usado
  // pra calcular as opções de um filtro considerando os outros já escolhidos,
  // sem o filtro se auto-restringir aos próprios valores já selecionados).
  async function aplicarFiltros(q, fa, excetoNome = null) {
    for (const nome of filtros) {
      if (nome === excetoNome) continue
      const val = fa[nome]
      if (val === '' || val === null || val === undefined) continue
      const col = colunas.find(c => c.nome === nome)
      if (col?.filtroVia) {
        // Filtro indireto: a tabela não tem a coluna diretamente (ex: d_colaboradores
        // não tem contrato_id, só equipe_id) — resolve via outra tabela primeiro.
        const { colunaLocal, tabelaVia, colunaViaFiltro } = col.filtroVia
        const { data: viaRows } = await supabase.from(tabelaVia).select('id').eq(colunaViaFiltro, val)
        const ids = (viaRows || []).map(r => r.id)
        q = q.in(colunaLocal, ids.length ? ids : [-1])
      }
      else if (col?.tipo === 'checkbox') q = q.eq(nome, val === 'true')
      else if (col?.filtroTexto) q = q.filter(`${nome}::text`, 'ilike', `%${val}%`)
      else if (col?.tipo === 'texto' || col?.tipo === 'alfanumerico') q = q.ilike(nome, `%${val}%`)
      else if (col?.tipo === 'numero') { const n = Number(val); if (!isNaN(n)) q = q.eq(nome, n) }
      else q = q.eq(nome, val)
    }
    // filtros do botão direito nas colunas
    for (const [nome, { operador, valor }] of Object.entries(menu.filtros)) {
      const col = colunas.find(c => c.nome === nome)
      if (!col) continue
      q = aplicarNoQuery(q, nome, configMenu[nome]?.tipo === 'pesquisavel' ? 'lista' : configMenu[nome]?.tipo || 'texto', operador, valor,
        { booleano: col.tipo === 'checkbox', comoTexto: col.tipo === 'texto' || col.tipo === 'alfanumerico' ? !!col.filtroTexto : false })
    }
    return q
  }

  async function buscar(pag = 1, filtrosOverride = null, buscaOverride = null) {
    setCarregando(true)
    const meuReq = ++reqId.current
    const from = (pag - 1) * POR_PAGINA
    const to   = from + POR_PAGINA - 1

    let q = supabase.from(tabela).select('*', { count: 'exact' }).range(from, to)
    const ord = menu.ordem
    if (ord) {
      q = q.order(ord.chave, { ascending: ord.asc })
      // Desempate estável: sem isso, empates na coluna ordenada podem sair em
      // ordem diferente a cada página (o banco não garante ordem entre empates),
      // fazendo a lista parecer "desordenar" ao paginar.
      if (ord.chave !== chavePrimaria) q = q.order(chavePrimaria, { ascending: true })
    } else {
      const ordens = Array.isArray(ordenarPor) ? ordenarPor : [ordenarPor]
      ordens.forEach(col => { q = q.order(col) })
      if (!ordens.includes(chavePrimaria)) q = q.order(chavePrimaria, { ascending: true })
    }
    const buscaVal = buscaOverride ?? busca
    if (buscaPor && buscaVal.trim()) {
      const colBusca = colunas.find(c => c.nome === buscaPor)
      if (colBusca?.tipo === 'numero') {
        const num = Number(buscaVal)
        if (!isNaN(num)) q = q.eq(buscaPor, num)
      } else {
        q = q.ilike(buscaPor, `%${buscaVal.trim()}%`)
      }
    }

    const fa = filtrosOverride ?? filtrosAtivos
    q = await aplicarFiltros(q, fa)

    const { data, count } = await q
    if (meuReq !== reqId.current) return  // resposta antiga, descarta
    setRegistros(data || [])
    setTotal(count || 0)
    setCarregando(false)
  }

  useEffect(() => { buscar(pagina) }, [pagina])  // eslint-disable-line

  // Para filtros de data marcados com `opcoesDinamicas`: busca os valores
  // realmente existentes na tabela (respeitando os demais filtros ativos,
  // ex: contrato selecionado), pra virar um dropdown em vez de date picker livre.
  useEffect(() => {
    const colsDinamicas = filtros.map(n => colunas.find(c => c.nome === n)).filter(c => c?.opcoesDinamicas)
    if (!colsDinamicas.length) return
    colsDinamicas.forEach(async col => {
      let q = supabase.from(tabela).select(col.nome)
      q = await aplicarFiltros(q, filtrosAtivos, col.nome)
      const { data } = await q
      const valores = [...new Set((data || []).map(r => r[col.nome]).filter(v => v !== null && v !== undefined))].sort()
      setOpcoesFiltroDinamico(prev => ({ ...prev, [col.nome]: valores }))
      const atual = filtrosAtivos[col.nome]
      if (atual && !valores.includes(atual)) mudarFiltro(col.nome, '')
    })
  }, [filtrosAtivos]) // eslint-disable-line

  useEffect(() => {
    const buscaAtual = busca
    const t = setTimeout(() => {
      if (pagina === 1) buscar(1, null, buscaAtual)
      else setPagina(1)
    }, 400)
    return () => clearTimeout(t)
  }, [busca])  // eslint-disable-line

  // Mudança de filtro/ordem pelo botão direito: refaz a busca já com o estado novo
  useEffect(() => {
    if (menu.versao === 0) return
    if (pagina === 1) buscar(1); else setPagina(1)
  }, [menu.versao]) // eslint-disable-line


  function mudarFiltro(nome, valor) {
    const novos = { ...filtrosAtivos, [nome]: valor }
    setFiltrosAtivos(novos)
    filtrosPend.current = novos
    setPagina(1)
    buscar(1, novos)
  }

  function mudarFiltroTexto(nome, valor) {
    const novos = { ...filtrosPend.current, [nome]: valor }
    setFiltrosAtivos(novos)
    filtrosPend.current = novos
    if (filtroTimer.current) clearTimeout(filtroTimer.current)
    filtroTimer.current = setTimeout(() => {
      setPagina(1)
      buscar(1, filtrosPend.current)
    }, 400)
  }

  function abrirNovo() {
    const inicial = {}
    colunas.forEach(c => {
      if (c.tipo === 'checkbox') inicial[c.nome] = false
      else if (c.padrao !== undefined) inicial[c.nome] = c.padrao
      else inicial[c.nome] = ''
    })
    setForm(inicial)
    setErros({})
    setModal({ modo: 'novo' })
  }

  function abrirEditar(reg) {
    const dados = {}
    colunas.forEach(c => { dados[c.nome] = reg[c.nome] ?? (c.tipo === 'checkbox' ? false : '') })
    setForm(dados)
    setErros({})
    setModal({ modo: 'editar', id: reg[chavePrimaria], nome: tituloEdicao?.(reg) })
  }

  function validar() {
    const e = {}
    colunas.filter(c => ehObrigatorio(c, form)).forEach(c => {
      const v = form[c.nome]
      if (v === '' || v === null || v === undefined) e[c.nome] = 'Campo obrigatório'
    })
    return e
  }

  async function salvar() {
    const e = validar()
    if (Object.keys(e).length) { setErros(e); return }
    setSalvando(true)

    const payload = {}
    colunas.filter(c => !c.somenteLeitura).forEach(c => {
      payload[c.nome] = form[c.nome] === '' ? null : form[c.nome]
    })

    let error
    if (modal.modo === 'novo') {
      ;({ error } = await supabase.from(tabela).insert(payload))
    } else {
      ;({ error } = await supabase.from(tabela).update(payload).eq(chavePrimaria, modal.id))
    }

    setSalvando(false)
    if (error) { setErros({ _geral: traduzirErro(error.message, colunas) }); return }

    setModal(null)
    if (modal.modo === 'novo') { setPagina(1); buscar(1) } else buscar(pagina)
  }

  async function excluir(id) {
    const { error } = await supabase.from(tabela).delete().eq(chavePrimaria, id)
    if (error) { alert(traduzirErro(error.message, colunas)); return }
    setConfirmarExcluir(null)
    buscar(pagina)
  }

  const totalPaginas = Math.ceil(total / POR_PAGINA)
  const colunasTabela = colunas.filter(c => !c.ocultarLista)

  function exibirValor(col, reg) {
    if (col.exibir) return col.exibir(reg) // coluna com texto calculado a partir do registro inteiro
    const v = reg[col.nome]
    if (col.tipo === 'checkbox') return v ? 'Sim' : 'Não'
    if (col.tipo === 'select') {
      const opts = opcoesSelect[col.nome] || []
      return opts.find(o => String(o.valor) === String(v))?.label ?? v ?? '-'
    }
    if (col.tipo === 'data') return formatarDataBR(v)
    return v ?? '-'
  }

  return (
    <div className="pagina">
      <div className="pagina-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {voltarPara && (
            <button className="btn btn-secundario" onClick={() => navegar(voltarPara)}
              style={{ padding: '6px 12px', fontSize: 13 }}>
              ← Voltar
            </button>
          )}
          <h1 className="pagina-titulo" style={{ margin: 0 }}>{titulo}</h1>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {botoesExtra}
          {permitirNovo && <button className="btn btn-primario" onClick={abrirNovo}>+ Novo</button>}
        </div>
      </div>

      {abaixoHeader}

      {(buscaPor || filtros.length > 0) && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {buscaPor && (
              <input
                className="campo-input" style={{ flex: 2, minWidth: 160 }}
                placeholder={colunas.find(c => c.nome === buscaPor)?.label || 'Buscar...'}
                value={busca}
                onChange={e => setBusca(e.target.value)}
              />
            )}
            {filtros.map(nome => {
              const col  = colunas.find(c => c.nome === nome)
              const opts = opcoesSelect[nome] || []
              if (col?.pesquisavel) {
                return (
                  <div key={nome} style={{ flex: 1, minWidth: 160 }}>
                    <SelectPesquisavel
                      opcoes={opts}
                      valor={filtrosAtivos[nome] || ''}
                      onChange={v => mudarFiltro(nome, v)}
                      placeholderVazio={`Todos — ${col?.label}`}
                    />
                  </div>
                )
              }
              if (col?.tipo === 'texto' || col?.tipo === 'alfanumerico' || col?.tipo === 'numero') {
                return (
                  <input
                    key={nome}
                    type="text"
                    className="campo-input"
                    style={{ flex: 1, minWidth: 140 }}
                    placeholder={col?.label || col?.ajuda}
                    value={filtrosAtivos[nome] || ''}
                    onChange={e => mudarFiltroTexto(nome, e.target.value)}
                  />
                )
              }
              if (col?.tipo === 'data') {
                if (col?.opcoesDinamicas) {
                  const valoresData = opcoesFiltroDinamico[nome] || []
                  return (
                    <select
                      key={nome}
                      className="campo-select"
                      style={{ flex: 1, minWidth: 160 }}
                      title={`${col?.label}${col?.ajuda ? ' — ' + col.ajuda : ''}`}
                      value={filtrosAtivos[nome] || ''}
                      onChange={e => mudarFiltro(nome, e.target.value)}
                    >
                      <option value="">Todos — {col?.label}</option>
                      {valoresData.map(v => <option key={v} value={v}>{formatarDataBR(v)}</option>)}
                    </select>
                  )
                }
                return (
                  <input
                    key={nome}
                    type="date"
                    className="campo-input"
                    style={{ flex: 1, minWidth: 160 }}
                    title={`${col?.label}${col?.ajuda ? ' — ' + col.ajuda : ''}`}
                    value={filtrosAtivos[nome] || ''}
                    onChange={e => mudarFiltro(nome, e.target.value)}
                  />
                )
              }
              if (col?.tipo === 'checkbox') {
                return (
                  <select
                    key={nome}
                    className="campo-select"
                    style={{ flex: 1, minWidth: 160 }}
                    value={filtrosAtivos[nome] || ''}
                    onChange={e => mudarFiltro(nome, e.target.value)}
                  >
                    <option value="">Todos — {col?.label}</option>
                    <option value="true">Sim</option>
                    <option value="false">Não</option>
                  </select>
                )
              }
              return (
                <select
                  key={nome}
                  className="campo-select"
                  style={{ flex: 1, minWidth: 160 }}
                  value={filtrosAtivos[nome] || ''}
                  onChange={e => mudarFiltro(nome, e.target.value)}
                >
                  <option value="">Todos — {col?.label}</option>
                  {opts.map(o => <option key={o.valor} value={o.valor}>{o.label}</option>)}
                </select>
              )
            })}
          </div>
        </div>
      )}

      <div className="card">
        {carregando ? (
          <div className="loading"><div className="spinner" /> Carregando...</div>
        ) : registros.length === 0 ? (
          <div className="vazio"><div className="vazio-icone">📋</div>Nenhum registro encontrado.</div>
        ) : (
          <>
            <div className="tabela-container">
              <table className="tabela">
                <thead>
                  <tr>
                    {colunasTabela.map(c => (
                      <th key={c.nome} {...menu.thProps(c.nome)}
                        style={{ cursor: menu.thProps(c.nome).title ? 'pointer' : undefined, userSelect: 'none', whiteSpace: 'nowrap',
                          maxWidth: c.larguraMax, overflow: c.larguraMax ? 'hidden' : undefined,
                          textOverflow: c.larguraMax ? 'ellipsis' : undefined }}
                        title={menu.thProps(c.nome).title}>
                        {c.label}
                        {menu.ordem?.chave === c.nome && <span style={{ marginLeft: 4, fontSize: 10, color: '#1a56db' }}>{menu.ordem.asc ? '▲' : '▼'}</span>}
                        {menu.filtrada(c.nome) && <span style={{ color: '#1a56db', marginLeft: 4 }} title="Filtro ativo">●</span>}
                      </th>
                    ))}
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {registros.map(r => (
                    <tr key={r[chavePrimaria]}>
                      {colunasTabela.map(c => (
                        <td key={c.nome} {...menu.tdProps(c.nome, r[c.nome], String(exibirValor(c, r)))}
                          style={c.larguraMax ? {
                            maxWidth: c.larguraMax, overflow: 'hidden',
                            textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                          } : undefined}
                          title={c.larguraMax ? String(exibirValor(c, r)) : undefined}
                        >{exibirValor(c, r)}</td>
                      ))}
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button className="btn btn-secundario" style={{ padding: '4px 10px', fontSize: 12 }}
                            onClick={() => abrirEditar(r)}>Editar</button>
                          {permitirExcluir && <button className="btn btn-secundario" style={{ padding: '4px 10px', fontSize: 12, color: '#dc2626', borderColor: '#fca5a5' }}
                            onClick={() => setConfirmarExcluir(r[chavePrimaria])}>Excluir</button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 16, flexWrap: 'wrap', gap: 8 }}>
              <span style={{ fontSize: 13, color: '#6b7280' }}>
                {total} registro{total !== 1 ? 's' : ''} — página {pagina} de {totalPaginas}
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn btn-secundario" style={{ padding: '4px 12px' }} onClick={() => setPagina(1)}           disabled={pagina === 1}>«</button>
                <button className="btn btn-secundario" style={{ padding: '4px 12px' }} onClick={() => setPagina(p => p - 1)} disabled={pagina === 1}>‹</button>
                <button className="btn btn-secundario" style={{ padding: '4px 12px' }} onClick={() => setPagina(p => p + 1)} disabled={pagina >= totalPaginas}>›</button>
                <button className="btn btn-secundario" style={{ padding: '4px 12px' }} onClick={() => setPagina(totalPaginas)} disabled={pagina >= totalPaginas}>»</button>
              </div>
            </div>
          </>
        )}
      </div>

      {menu.janelas}

      {/* Modal criar/editar */}
      {modal && (
        <Modal
          titulo={modal.modo === 'novo' ? `Novo — ${titulo}` : `Editar — ${modal.nome || titulo}`}
          onFechar={() => setModal(null)}
        >
          {erros._geral && (
            <div style={{ background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: 6, padding: '8px 12px', color: '#dc2626', fontSize: 13, marginBottom: 12 }}>
              {erros._geral}
            </div>
          )}
          {colunas.filter(c => !c.somenteLeitura).map(c => {
            if (c.visibleWhen && String(form[c.visibleWhen.campo]) !== String(c.visibleWhen.valor)) return null
            return (
              <CampoForm
                key={c.nome}
                campo={{ ...c, obrigatorio: ehObrigatorio(c, form) }}
                valor={form[c.nome]}
                erro={erros[c.nome]}
                opcoes={opcoesSelect[c.nome] || []}
                onChange={v => setForm(prev => ({ ...prev, [c.nome]: v }))}
              />
            )
          })}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="btn btn-secundario" onClick={() => setModal(null)}>Cancelar</button>
            <button className="btn btn-primario" onClick={salvar} disabled={salvando}>
              {salvando ? 'Salvando...' : 'Salvar'}
            </button>
          </div>
        </Modal>
      )}

      {/* Confirmação de exclusão */}
      {confirmarExcluir !== null && (
        <Modal titulo="Confirmar exclusão" onFechar={() => setConfirmarExcluir(null)}>
          <p style={{ marginBottom: 20, color: '#374151' }}>Tem certeza que deseja excluir este registro? Esta ação não pode ser desfeita.</p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button className="btn btn-secundario" onClick={() => setConfirmarExcluir(null)}>Cancelar</button>
            <button
              className="btn btn-primario"
              style={{ background: '#dc2626', borderColor: '#dc2626' }}
              onClick={() => excluir(confirmarExcluir)}
            >
              Excluir
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

const TOOLTIP_W = 220

function InfoTooltip({ texto }) {
  const [pos, setPos] = useState(null)
  const iconeRef = useRef(null)

  function mostrar() {
    const rect = iconeRef.current.getBoundingClientRect()
    const iconCX = rect.left + rect.width / 2
    let left = iconCX - TOOLTIP_W / 2
    left = Math.max(8, Math.min(left, window.innerWidth - TOOLTIP_W - 8))
    const arrowLeft = Math.max(10, Math.min(iconCX - left, TOOLTIP_W - 10))
    setPos({ left, top: rect.top - 8, arrowLeft })
  }

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', marginLeft: 5 }}>
      <span
        ref={iconeRef}
        onMouseEnter={mostrar}
        onMouseLeave={() => setPos(null)}
        style={{ cursor: 'help', color: '#9ca3af', fontSize: 13, userSelect: 'none', lineHeight: 1 }}
      >ⓘ</span>
      {pos && (
        <div style={{
          position: 'fixed', left: pos.left, top: pos.top,
          transform: 'translateY(-100%)',
          background: '#1e2a3b', color: 'white', borderRadius: 6,
          padding: '7px 11px', fontSize: 12, zIndex: 9999,
          boxShadow: '0 4px 12px rgba(0,0,0,0.25)',
          width: TOOLTIP_W, whiteSpace: 'pre-line', lineHeight: 1.5,
          pointerEvents: 'none',
        }}>
          {texto}
          <div style={{
            position: 'absolute', left: pos.arrowLeft, top: '100%',
            transform: 'translateX(-50%)',
            borderWidth: 5, borderStyle: 'solid',
            borderColor: '#1e2a3b transparent transparent transparent',
          }} />
        </div>
      )}
    </span>
  )
}

function LabelCampo({ campo }) {
  return (
    <label className="campo-label">
      {campo.label}
      {campo.obrigatorio && <span className="obrigatorio"> *</span>}
      {campo.ajuda && <InfoTooltip texto={campo.ajuda} />}
    </label>
  )
}

// opcaoFixa: { valor, label } — opção especial (ex: "Todas" = 0) fixa na primeira linha
// da lista, mesmo ao rolar ou pesquisar. Substitui a opção da tabela com o mesmo valor
// e a linha "Selecione..." (o campo deixa de aceitar vazio).
function SelectPesquisavel({ opcoes, valor, onChange, erro, placeholderVazio = 'Selecione...', opcaoFixa }) {
  const [busca, setBusca]   = useState('')
  const [aberto, setAberto] = useState(false)
  const lista      = opcaoFixa ? opcoes.filter(o => String(o.valor) !== String(opcaoFixa.valor)) : opcoes
  const fixaAtiva  = opcaoFixa && valor !== '' && valor != null && String(valor) === String(opcaoFixa.valor)
  const labelAtual = fixaAtiva ? opcaoFixa.label : (lista.find(o => String(o.valor) === String(valor))?.label ?? '')
  const filtradas  = lista.filter(o => o.label.toLowerCase().includes(busca.toLowerCase()))

  // Lista em position: fixed pra não ser cortada pelo overflow do modal.
  // Abre pra cima quando falta espaço abaixo do campo.
  const inputRef = useRef(null)
  const [pos, setPos] = useState(null)
  useEffect(() => {
    if (!aberto) return
    function posicionar() {
      const r = inputRef.current.getBoundingClientRect()
      const abaixo = window.innerHeight - r.bottom - 10
      const acima  = r.top - 10
      const paraCima = abaixo < 220 && acima > abaixo
      setPos({
        left: r.left, width: r.width,
        maxHeight: Math.min(360, paraCima ? acima : abaixo),
        ...(paraCima ? { bottom: window.innerHeight - r.top + 2 } : { top: r.bottom + 2 }),
      })
    }
    posicionar()
    window.addEventListener('resize', posicionar)
    window.addEventListener('scroll', posicionar, true)
    return () => {
      window.removeEventListener('resize', posicionar)
      window.removeEventListener('scroll', posicionar, true)
    }
  }, [aberto])

  return (
    <div style={{ position: 'relative' }}>
      <input
        ref={inputRef}
        className={`campo-input${erro ? ' erro' : ''}`}
        value={aberto ? busca : labelAtual}
        placeholder={aberto ? 'Pesquisar...' : placeholderVazio}
        onChange={e => { setBusca(e.target.value); setAberto(true) }}
        onFocus={() => { setBusca(''); setAberto(true) }}
        onBlur={() => setTimeout(() => setAberto(false), 150)}
      />
      {aberto && pos && (
        <div style={{
          position: 'fixed', ...pos,
          background: 'white', border: '1px solid #d1d5db', borderRadius: 6,
          boxShadow: '0 4px 12px rgba(0,0,0,0.12)', zIndex: 500,
          overflowY: 'auto',
        }}>
          {opcaoFixa ? (
            <div
              style={{
                padding: '7px 12px', cursor: 'pointer', fontSize: 13, fontWeight: 600,
                position: 'sticky', top: 0, zIndex: 1, borderBottom: '1px solid #e5e7eb',
                background: fixaAtiva ? '#eff6ff' : 'white',
                color:      fixaAtiva ? '#2563eb' : '#374151',
              }}
              onMouseEnter={e => { if (!fixaAtiva) e.currentTarget.style.background = '#f9fafb' }}
              onMouseLeave={e => { e.currentTarget.style.background = fixaAtiva ? '#eff6ff' : 'white' }}
              onMouseDown={() => { onChange(opcaoFixa.valor); setAberto(false) }}
            >{opcaoFixa.label}</div>
          ) : (
            <div
              style={{ padding: '7px 12px', cursor: 'pointer', color: '#9ca3af', fontSize: 13 }}
              onMouseDown={() => { onChange(''); setAberto(false) }}
            >{placeholderVazio}</div>
          )}
          {filtradas.length === 0 && (
            <div style={{ padding: '7px 12px', color: '#9ca3af', fontSize: 13 }}>Nenhum resultado</div>
          )}
          {filtradas.map(o => (
            <div
              key={o.valor}
              onMouseDown={() => { onChange(o.valor); setAberto(false) }}
              style={{
                padding: '7px 12px', cursor: 'pointer', fontSize: 13,
                background: String(o.valor) === String(valor) ? '#eff6ff' : 'white',
                color:      String(o.valor) === String(valor) ? '#2563eb' : '#374151',
              }}
              onMouseEnter={e => { if (String(o.valor) !== String(valor)) e.currentTarget.style.background = '#f9fafb' }}
              onMouseLeave={e => { e.currentTarget.style.background = String(o.valor) === String(valor) ? '#eff6ff' : 'white' }}
            >{o.label}</div>
          ))}
        </div>
      )}
    </div>
  )
}

function CampoForm({ campo, valor, erro, opcoes, onChange }) {
  const classeInput  = `campo-input${erro ? ' erro' : ''}`
  const classeSelect = `campo-select${erro ? ' erro' : ''}`

  if (campo.tipo === 'select') {
    return (
      <div className="campo-grupo">
        <LabelCampo campo={campo} />
        {campo.pesquisavel
          ? <SelectPesquisavel opcoes={opcoes} valor={valor ?? ''} onChange={onChange} erro={erro} opcaoFixa={campo.opcaoFixa} />
          : (
            <select className={classeSelect} value={valor ?? ''} onChange={e => onChange(e.target.value)}>
              <option value="">Selecione...</option>
              {opcoes.map(o => <option key={o.valor} value={o.valor}>{o.label}</option>)}
            </select>
          )
        }
        {erro && <div className="campo-erro-msg">{erro}</div>}
      </div>
    )
  }

  if (campo.tipo === 'checkbox') {
    return (
      <div className="campo-grupo">
        <label className="checkbox-grupo">
          <input type="checkbox" checked={!!valor} onChange={e => onChange(e.target.checked)} />
          {campo.label}
          {campo.ajuda && <InfoTooltip texto={campo.ajuda} />}
        </label>
      </div>
    )
  }

  if (campo.tipo === 'textarea') {
    return (
      <div className="campo-grupo">
        <LabelCampo campo={campo} />
        <textarea className={`campo-textarea${erro ? ' erro' : ''}`} value={valor ?? ''} rows={3}
          onChange={e => onChange(e.target.value)} />
        {erro && <div className="campo-erro-msg">{erro}</div>}
      </div>
    )
  }

  const tipoHtml = { numero: 'number', decimal: 'number', data: 'date' }[campo.tipo] || 'text'

  return (
    <div className="campo-grupo">
      <LabelCampo campo={campo} />
      <input type={tipoHtml} className={classeInput} value={valor ?? ''} onChange={e => onChange(e.target.value)} />
      {erro && <div className="campo-erro-msg">{erro}</div>}
    </div>
  )
}

export function Modal({ titulo, onFechar, children }) {
  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
    }}>
      <div style={{
        background: 'white', borderRadius: 10, width: '100%', maxWidth: 500,
        maxHeight: '88vh', display: 'flex', flexDirection: 'column',
        boxShadow: '0 8px 32px rgba(0,0,0,0.2)',
      }}>
        <div style={{ padding: '14px 20px', borderBottom: '1px solid #e5e7eb', display: 'flex', alignItems: 'center' }}>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: '#1e2a3b' }}>{titulo}</h2>
          <button onClick={onFechar}
            style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', fontSize: 22, color: '#9ca3af', lineHeight: 1, padding: '0 2px' }}>
            ×
          </button>
        </div>
        <div style={{ padding: '16px 20px', overflowY: 'auto', flex: 1 }}>
          {children}
        </div>
      </div>
    </div>
  )
}
