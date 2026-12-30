import { useState, useEffect, Fragment } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../../supabaseClient'
import { copiarFotoCampo, moverFotoRejeitada, linksFotosRejeitadas, enviarTudoAoSharePoint, migrarAnexosAntigos } from '../../utils/anexosFotos'
import { useAuth } from '../../hooks/useAuth'
import useMenuColunas from '../../hooks/useMenuColunas'
import { filtrarEOrdenar } from '../../utils/filtroColunas'
import TurnosAbertos from './TurnosAbertos'
import VisualizadorFoto from './VisualizadorFotoCampo'
import { EditorCorrecao, HistoricoCorrecoes } from './CorrecaoCampo'
import { grupoDe, osDe } from './gruposCampo'

// Fila de aprovação da produção lançada pelo app de campo (app_campo).
// O encarregado grava em campo_registros_producao (+ filhas); aqui o escritório confere e
// aprova (copia para f_prod_* via fn_prod_aprovar_registro_campo), rejeita com motivo ou corrige e
// aprova de uma vez: o encarregado só recebe o aviso no app.
// SQL: supabase/aprovacao_producao_campo_04_11_2026.sql

const LIMITE = 100

// Botão direito nas colunas (filtro rápido + ordenação) sobre os registros carregados (até LIMITE por aba)
const COLUNAS_MENU = {
  data_producao: { titulo: 'Data',            tipo: 'data' },
  _contrato:     { titulo: 'Contrato',        tipo: 'texto' },
  _tipo:         { titulo: 'Tipo de equipe',  tipo: 'texto' },
  _equipe:       { titulo: 'Equipe',          tipo: 'texto' },
  _encarregado:  { titulo: 'Encarregado',     tipo: 'texto' },
  _enviado_por:  { titulo: 'Enviado por',     tipo: 'texto' },
  recebido_em:   { titulo: 'Recebido em',     tipo: 'data' },
  _qtd_ativ:     { titulo: 'Ativ.',           tipo: 'numero' },
  _qtd_colab:    { titulo: 'Colab.',          tipo: 'numero' },
  _qtd_fotos:    { titulo: 'Fotos',           tipo: 'numero' },
  _valor:        { titulo: 'Valor estimado',  tipo: 'numero' },
}
const brtIso = iso => (iso ? new Date(new Date(iso).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 19) : null)
const valorMenu = (r, k) => (k === 'recebido_em' ? brtIso(r.recebido_em) : r[k])
const ABAS = [
  { key: 'pendente',  label: 'Pendentes' },
  { key: 'aprovado',  label: 'Aprovados' },
  { key: 'rejeitado', label: 'Rejeitados' },
]
const COR_STATUS = {
  pendente:  { background: '#fef3c7', color: '#b45309' },
  aprovado:  { background: '#dcfce7', color: '#16a34a' },
  rejeitado: { background: '#fee2e2', color: '#dc2626' },
}

const reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const numero = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 4 })

function dataBr(iso) {
  if (!iso) return '-'
  const [a, m, d] = String(iso).slice(0, 10).split('-')
  return `${d}/${m}/${a}`
}
function dataHoraBr(iso) {
  if (!iso) return '-'
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}
function valorAtividade(a) {
  if (a.upe === null || a.upe === undefined || a.preco_upe === null || a.preco_upe === undefined) return null
  return Number(a.upe) * Number(a.preco_upe) * Number(a.quantidade)
}
function textoValor(v) {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}
// O app grava a posição da foto de abertura/fim como "lat, lon (±N m)".
function lerLocal(texto) {
  const m = /^\s*(-?[\d.]+),\s*(-?[\d.]+)(?:\s*\(±(\d+) m\))?/.exec(texto || '')
  return m ? { lat: Number(m[1]), lon: Number(m[2]), precisao: m[3] ? Number(m[3]) : null } : null
}
function distanciaMetros(a, b) {
  const rad = g => (g * Math.PI) / 180
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2
  return 2 * 6371000 * Math.asin(Math.sqrt(h))
}
function mensagemErro(error) {
  const msg = error?.message || 'Erro desconhecido.'
  if (error?.code === '42P01' || error?.code === 'PGRST205' || /does not exist|schema cache/i.test(msg)) {
    return 'As tabelas da fila de aprovação ainda não existem no banco. Rode o SQL da migração do app de campo (migracao_registro_producao.sql) e depois aprovacao_producao_campo_04_11_2026.sql.'
  }
  if (error?.code === 'PGRST202' || /Could not find the function/i.test(msg)) {
    return 'As funções de aprovação ainda não existem no banco. Rode aprovacao_producao_campo_04_11_2026.sql no SQL Editor do Supabase.'
  }
  return msg
}

// Câmera da atividade: azul e com a quantidade quando há foto; apagada quando não há.
function IconeFotos({ fotos, onAbrir }) {
  const tem = fotos.length > 0
  const titulo = tem ? `Ver ${fotos.length} foto(s) da atividade` : 'Atividade sem foto'
  return (
    <button type="button" onClick={() => onAbrir(fotos)} disabled={!tem} title={titulo} aria-label={titulo}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 3, flexShrink: 0, padding: '3px 6px', borderRadius: 6,
        border: `1px solid ${tem ? '#93c5fd' : '#e5e7eb'}`, background: tem ? '#dbeafe' : 'transparent',
        color: tem ? '#1d4ed8' : '#cbd5e1', cursor: tem ? 'zoom-in' : 'default', fontSize: 11, fontWeight: 700 }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
        <circle cx="12" cy="13" r="4" />
      </svg>
      {tem && fotos.length}
    </button>
  )
}

export default function AprovacaoCampo() {
  const [aba, setAba] = useState('pendente')
  const [contagem, setContagem] = useState({ pendente: 0, aprovado: 0, rejeitado: 0 })
  const [registros, setRegistros] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [aberto, setAberto] = useState(null) // registro exibido no detalhe
  const [camposLabel, setCamposLabel] = useState({})
  const [params, setParams] = useSearchParams()
  const itemLink = params.get('item') // vindo do selo "App de campo" do lançamento
  const [atualizacao, setAtualizacao] = useState(0) // botão Atualizar da aba Em andamento
  const menu = useMenuColunas(COLUNAS_MENU)
  const { perfil } = useAuth()
  const [enviando, setEnviando] = useState('') // andamento do envio de todas as fotos ao SharePoint

  async function enviarFotos() {
    setAviso(''); setErro(''); setEnviando('Listando fotos...')
    try {
      const r = await enviarTudoAoSharePoint((n, total) => setEnviando(`Campo: ${n} de ${total}...`))
      const a = await migrarAnexosAntigos((n, total) => setEnviando(`Anexos antigos: ${n} de ${total}...`))
      const falhas = r.falhas + a.falhas
      setAviso(`Fotos do campo: ${r.copiadas} copiada(s), ${r.movidas} rejeitada(s) movida(s), ${r.jaEstavam} já estava(m) lá. ` +
        `Anexos antigos migrados: ${a.migrados}.` + (falhas ? ` ${falhas} falharam: ${a.motivo || r.motivo}` : ''))
    } catch (e) { setErro(e.message) }
    setEnviando('')
  }
  const registrosVisiveis = filtrarEOrdenar(registros, menu.filtros, menu.ordem, COLUNAS_MENU, valorMenu)

  useEffect(() => {
    supabase.from('config_campos').select('nome, label').then(({ data }) => {
      const m = {}
      ;(data || []).forEach(c => { m[c.nome] = c.label })
      setCamposLabel(m)
    })
  }, [])

  useEffect(() => { if (aba !== 'aberto') carregar(aba) }, [aba])

  // Link direto para um item: vai para a aba dele e abre o detalhe quando a lista chegar
  useEffect(() => {
    if (!itemLink) return
    supabase.from('campo_registros_producao').select('status').eq('id', itemLink).maybeSingle()
      .then(({ data }) => { if (data) trocarAba(data.status) })
  }, [itemLink])

  useEffect(() => {
    const achado = itemLink && registros.find(r => r.id === itemLink)
    if (!achado) return
    setAberto(achado)
    setParams({}, { replace: true })
  }, [itemLink, registros])

  // Quem chama já ligou setCarregando(true) (o efeito não pode chamar setState de forma síncrona).
  async function carregar(statusAba) {
    // Contagem por status (cabeçalho das abas)
    const contagens = await Promise.all(ABAS.map(a =>
      supabase.from('campo_registros_producao').select('id', { count: 'exact', head: true }).eq('status', a.key)
    ))
    const falha = contagens.find(c => c.error)
    if (falha) { setErro(mensagemErro(falha.error)); setRegistros([]); setCarregando(false); return }
    setErro('')
    setContagem(Object.fromEntries(ABAS.map((a, i) => [a.key, contagens[i].count || 0])))

    // Pendentes: mais antigos primeiro (fila); demais: mais recentes primeiro
    const asc = statusAba === 'pendente'
    const { data: rows, error } = await supabase
      .from('campo_registros_producao')
      .select('*')
      .eq('status', statusAba)
      .order('data_producao', { ascending: asc })
      .order('id', { ascending: asc })
      .limit(LIMITE)
    if (error) { setErro(mensagemErro(error)); setRegistros([]); setCarregando(false); return }

    const lista = rows || []
    const ids = lista.map(r => r.id)
    const un = arr => [...new Set(arr.filter(v => v !== null && v !== undefined))]

    const vazio = Promise.resolve({ data: [] })
    const [ativ, colab, fotos, contr, tipos, equipes, encs, usuarios] = await Promise.all([
      ids.length ? supabase.from('campo_registro_atividades').select('registro_id, quantidade, upe, preco_upe').in('registro_id', ids) : vazio,
      ids.length ? supabase.from('campo_registro_colaboradores').select('registro_id').in('registro_id', ids) : vazio,
      ids.length ? supabase.from('campo_registro_fotos').select('registro_id').in('registro_id', ids) : vazio,
      supabase.from('d_contratos').select('id, descricao, logica_contrato'),
      supabase.from('d_tipo_equipe').select('id, descricao'),
      supabase.from('d_equipes').select('id, equipe'),
      un(lista.map(r => r.encarregado_id)).length
        ? supabase.from('d_colaboradores').select('id, matricula_nome').in('id', un(lista.map(r => r.encarregado_id)))
        : vazio,
      un(lista.map(r => r.criado_por_id)).length
        ? supabase.from('d_auth_user').select('uuid, nome').in('uuid', un(lista.map(r => r.criado_por_id)))
        : vazio,
    ])

    const porId = (res, chave) => Object.fromEntries((res.data || []).map(x => [x[chave], x]))
    const mContr = porId(contr, 'id'), mTipo = porId(tipos, 'id'), mEq = porId(equipes, 'id')
    const mEnc = porId(encs, 'id'), mUser = porId(usuarios, 'uuid')

    const agrupar = res => {
      const m = {}
      ;(res.data || []).forEach(x => { (m[x.registro_id] ||= []).push(x) })
      return m
    }
    const gAtiv = agrupar(ativ), gColab = agrupar(colab), gFotos = agrupar(fotos)

    setRegistros(lista.map(r => {
      const itens = gAtiv[r.id] || []
      const semPreco = itens.filter(a => valorAtividade(a) === null).length
      const valor = itens.reduce((s, a) => s + (valorAtividade(a) || 0), 0)
      const eq = mEq[r.equipe_id]
      return {
        ...r,
        _contrato: mContr[r.contrato_id]?.descricao || `#${r.contrato_id}`,
        _logica: !!mContr[r.contrato_id]?.logica_contrato,
        _tipo: mTipo[r.tipo_equipe_id]?.descricao || `#${r.tipo_equipe_id}`,
        _equipe: eq ? eq.equipe : null,
        _encarregado: mEnc[r.encarregado_id]?.matricula_nome || null,
        _enviado_por: mUser[r.criado_por_id]?.nome || null,
        _qtd_ativ: itens.length,
        _qtd_colab: (gColab[r.id] || []).length,
        _qtd_fotos: (gFotos[r.id] || []).length,
        _sem_preco: semPreco,
        _valor: valor,
      }
    }))
    setCarregando(false)
  }


  function recarregar() {
    setCarregando(true)
    carregar(aba)
  }

  function trocarAba(chave) {
    if (chave === aba) return
    setCarregando(chave !== 'aberto')
    setAba(chave)
  }

  function aoConcluir(mensagem) {
    setAberto(null)
    setAviso(mensagem)
    recarregar()
  }

  return (
    <div className="pagina">
      <div className="pagina-header">
        <h1 className="pagina-titulo">Aprovação — Produção do Campo</h1>
        {perfil?.d_auth_roles?.name === 'Super Admin' && (
          <button className="btn btn-secundario" onClick={enviarFotos} disabled={!!enviando} style={{ marginLeft: 'auto', marginRight: 8 }}>
            {enviando || 'Enviar fotos ao SharePoint'}
          </button>
        )}
        <button
          className="btn btn-secundario"
          onClick={aba === 'aberto' ? () => setAtualizacao(n => n + 1) : recarregar}
          disabled={aba !== 'aberto' && carregando}
        >
          ↻ Atualizar
        </button>
      </div>

      {aviso && (
        <div style={{ ...estilos.faixa, background: '#dcfce7', color: '#166534', borderColor: '#bbf7d0' }}>
          <span>{aviso}</span>
          <button onClick={() => setAviso('')} style={estilos.fechar} aria-label="Fechar">×</button>
        </div>
      )}
      {erro && (
        <div style={{ ...estilos.faixa, background: '#fee2e2', color: '#991b1b', borderColor: '#fecaca' }}>
          <span>{erro}</span>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <button onClick={() => trocarAba('aberto')} className={`btn ${aba === 'aberto' ? 'btn-primario' : 'btn-secundario'}`}>
          Em andamento
        </button>
        {ABAS.map(a => (
          <button
            key={a.key}
            onClick={() => trocarAba(a.key)}
            className={`btn ${aba === a.key ? 'btn-primario' : 'btn-secundario'}`}
          >
            {a.label}
            <span style={{
              background: aba === a.key ? 'rgba(255,255,255,0.25)' : '#e5e7eb',
              color: aba === a.key ? 'white' : '#374151',
              borderRadius: 10, padding: '0 7px', fontSize: 12, fontWeight: 600,
            }}>{contagem[a.key]}</span>
          </button>
        ))}
      </div>

      {aba === 'aberto' && <TurnosAbertos camposLabel={camposLabel} atualizacao={atualizacao} />}

      <div className="card" style={{ padding: 0, display: aba === 'aberto' ? 'none' : undefined }}>
        {carregando ? (
          <div className="loading" style={{ padding: 40 }}><div className="spinner" />Carregando...</div>
        ) : registros.length === 0 ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#6b7280' }}>
            {erro ? '' : aba === 'pendente' ? 'Nenhum registro aguardando aprovação. 🎉' : 'Nenhum registro nesta aba.'}
          </div>
        ) : (
          <div className="tabela-container">
            <table className="tabela">
              <thead>
                <tr>
                  {[['Data', 'data_producao'], ['Contrato', '_contrato'], ['Tipo de equipe', '_tipo'], ['Equipe', '_equipe'], ['Encarregado', '_encarregado'],
                    ['Enviado por', '_enviado_por'], ['Recebido em', 'recebido_em'], ['Ativ.', '_qtd_ativ'], ['Colab.', '_qtd_colab'], ['Fotos', '_qtd_fotos'],
                    ['Valor estimado', '_valor']].map(([h, k]) => (
                    <th key={k} {...menu.thProps(k)} style={{ cursor: 'pointer', textAlign: COLUNAS_MENU[k].tipo === 'numero' ? 'right' : undefined }}>{h}{menu.marca(k)}</th>
                  ))}
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {registrosVisiveis.map(r => (
                  <tr key={r.id} onClick={() => setAberto(r)} style={{ cursor: 'pointer' }}>
                    <td {...menu.tdProps('data_producao', r.data_producao, dataBr(r.data_producao))}>{dataBr(r.data_producao)}</td>
                    <td {...menu.tdProps('_contrato', r._contrato, r._contrato)}>{r._contrato}</td>
                    <td {...menu.tdProps('_tipo', r._tipo, r._tipo)}>{r._tipo}</td>
                    <td {...menu.tdProps('_equipe', r._equipe, r._equipe)}>{r._logica ? <span style={{ color: '#6b7280' }}>por colaborador</span> : (r._equipe || '-')}</td>
                    <td {...menu.tdProps('_encarregado', r._encarregado, r._encarregado)}>{r._encarregado || '-'}</td>
                    <td {...menu.tdProps('_enviado_por', r._enviado_por, r._enviado_por)}>{r._enviado_por || '-'}</td>
                    <td {...menu.tdProps('recebido_em', brtIso(r.recebido_em)?.slice(0, 10), dataBr(brtIso(r.recebido_em)?.slice(0, 10)))}>{dataHoraBr(r.recebido_em)}</td>
                    <td {...menu.tdProps('_qtd_ativ', r._qtd_ativ, r._qtd_ativ)} style={{ textAlign: 'right' }}>{r._qtd_ativ}</td>
                    <td {...menu.tdProps('_qtd_colab', r._qtd_colab, r._qtd_colab)} style={{ textAlign: 'right' }}>{r._qtd_colab}</td>
                    <td {...menu.tdProps('_qtd_fotos', r._qtd_fotos, r._qtd_fotos)} style={{ textAlign: 'right' }}>{r._qtd_fotos}</td>
                    <td {...menu.tdProps('_valor', r._valor, reais.format(r._valor))} style={{ textAlign: 'right' }}>
                      {reais.format(r._valor)}
                      {r._sem_preco > 0 && (
                        <span title={`${r._sem_preco} atividade(s) sem preço calculado no celular`} style={{ marginLeft: 6, color: '#b45309' }}>⚠</span>
                      )}
                    </td>
                    <td><span className="badge" style={COR_STATUS[r.status]}>{r.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {!carregando && contagem[aba] > LIMITE && (
        <div style={{ fontSize: 12, color: '#6b7280', marginTop: 8 }}>
          Mostrando {aba === 'pendente' ? `os ${LIMITE} mais antigos` : `os ${LIMITE} mais recentes`} de {contagem[aba]}.
        </div>
      )}

      {menu.janelas}

      {aberto && (
        <Detalhe
          registro={aberto}
          camposLabel={camposLabel}
          onFechar={() => setAberto(null)}
          onConcluir={aoConcluir}
        />
      )}
    </div>
  )
}

// ── Detalhe + decisão ─────────────────────────────────────────────────────────
function Detalhe({ registro: r, camposLabel, onFechar, onConcluir }) {
  const [carregando, setCarregando] = useState(true)
  const [atividades, setAtividades] = useState([])
  const [colaboradores, setColaboradores] = useState([])
  const [fotos, setFotos] = useState([])
  const [erroCarga, setErroCarga] = useState('')
  const [fotoAberta, setFotoAberta] = useState(null) // { lista, indice } da foto ampliada
  const [modo, setModo] = useState('ver') // ver | rejeitar | corrigir
  const [motivo, setMotivo] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [progresso, setProgresso] = useState('') // texto enquanto as fotos são copiadas ao aprovar
  const [erro, setErro] = useState('')

  useEffect(() => {
    let vivo = true
    ;(async () => {
      const [ativ, colab, ft] = await Promise.all([
        supabase.from('campo_registro_atividades').select('*').eq('registro_id', r.id),
        supabase.from('campo_registro_colaboradores').select('*').eq('registro_id', r.id),
        supabase.from('campo_registro_fotos').select('*').eq('registro_id', r.id).order('tirada_em'),
      ])
      if (!vivo) return
      const falha = ativ.error || colab.error || ft.error
      if (falha) { setErroCarga(mensagemErro(falha)); setCarregando(false); return }

      const idsAtv = [...new Set((ativ.data || []).map(a => a.atividade_id))]
      const idsCol = [...new Set((colab.data || []).map(c => c.colaborador_id))]
      const idsEq = [...new Set((colab.data || []).map(c => c.equipe_id).filter(Boolean))]
      const [dAtv, dCol, dEq] = await Promise.all([
        idsAtv.length ? supabase.from('d_atividades').select('id, codigo_op, descricao, unidade').in('id', idsAtv) : { data: [] },
        idsCol.length ? supabase.from('d_colaboradores').select('id, matricula_nome').in('id', idsCol) : { data: [] },
        idsEq.length ? supabase.from('d_equipes').select('id, equipe').in('id', idsEq) : { data: [] },
      ])
      if (!vivo) return
      const mAtv = Object.fromEntries((dAtv.data || []).map(a => [a.id, a]))
      const mCol = Object.fromEntries((dCol.data || []).map(c => [c.id, c.matricula_nome]))
      const mEq = Object.fromEntries((dEq.data || []).map(e => [e.id, e.equipe]))

      setAtividades((ativ.data || []).map(a => ({ ...a, _atv: mAtv[a.atividade_id], _valor: valorAtividade(a) })))
      setColaboradores((colab.data || []).map(c => ({
        ...c, _nome: mCol[c.colaborador_id] || `#${c.colaborador_id}`, _equipe: mEq[c.equipe_id] || null,
      })))

      // Fotos ficam num bucket privado: gera links temporários (1 h)
      const caminhos = (ft.data || []).map(f => f.storage_path)
      let urls = {}
      if (caminhos.length) {
        const { data: assinadas } = await supabase.storage.from('campo-fotos').createSignedUrls(caminhos, 3600)
        ;(assinadas || []).forEach(s => { if (s.signedUrl) urls[s.path] = s.signedUrl })
      }
      // foto já avaliada sai do Supabase e passa a ser lida do SharePoint
      const sp = {}
      if ((ft.data || []).some(f => f.sharepoint_path && !urls[f.storage_path])) {
        try { (await linksFotosRejeitadas(r.id)).forEach(l => { sp[l.id] = l.url }) } catch { /* aparece como indisponível */ }
      }
      if (!vivo) return
      setFotos((ft.data || []).map(f => ({ ...f, _url: urls[f.storage_path] || sp[f.id] || null, _noSupabase: !!urls[f.storage_path] })))
      setCarregando(false)
    })()
    return () => { vivo = false }
  }, [r.id])

  // Fotos de um registro aprovado que não chegaram ao SharePoint (a cópia falhou na aprovação).
  // Cada cópia grava em f_prod_arquivos um nome "campo_<início do id da foto>".
  const [copiadas, setCopiadas] = useState(null) // null = ainda não conferido
  const [avisoCopia, setAvisoCopia] = useState('')

  const [lancados, setLancados] = useState([])
  useEffect(() => {
    if (r.status !== 'aprovado') return
    supabase.from('f_prod_registro').select('id, obra_id, metadata_registro').eq('campo_registro_id', r.id).order('id')
      .then(({ data }) => setLancados(data || []))
  }, [r.id])

  async function conferirCopias() {
    const { data, error } = await supabase.from('f_prod_arquivos').select('name').eq('registro_id', r.f_prod_registro_id)
    if (!error) setCopiadas((data || []).map(a => a.name || ''))
  }
  useEffect(() => {
    if (r.status === 'aprovado' && r.f_prod_registro_id) conferirCopias()
  }, [r.id])

  const faltamCopiar = r.status === 'aprovado' && r.f_prod_registro_id && copiadas
    ? fotos.filter(f => !copiadas.some(n => n.startsWith(`campo_${f.id.slice(0, 8)}`)))
    : []

  async function copiarDeNovo() {
    setSalvando(true); setAvisoCopia('')
    let falhas = 0
    let motivoFalha = ''
    for (let i = 0; i < faltamCopiar.length; i++) {
      setProgresso(`Copiando fotos para o SharePoint (${i + 1} de ${faltamCopiar.length})...`)
      try { await copiarFotoCampo(r.f_prod_registro_id, faltamCopiar[i].id) } catch (e) { falhas++; motivoFalha = e.message }
    }
    setProgresso('')
    await conferirCopias()
    setSalvando(false)
    setAvisoCopia(falhas
      ? `${falhas} de ${faltamCopiar.length} foto(s) não foram copiadas: ${motivoFalha}`
      : `${faltamCopiar.length} foto(s) copiadas para o SharePoint.`)
  }

  // Fotos de um registro rejeitado que ainda estão no Supabase (rejeitado antes desta regra, ou a cópia falhou)
  const faltamMover = r.status === 'rejeitado' && !avisoCopia ? fotos.filter(f => f._noSupabase) : []

  // copia para o SharePoint e apaga do Supabase, uma foto por vez
  async function moverRejeitadas(lista) {
    let falhas = 0
    let motivoFalha = ''
    for (let i = 0; i < lista.length; i++) {
      setProgresso(`Movendo fotos para o SharePoint (${i + 1} de ${lista.length})...`)
      try { await moverFotoRejeitada(lista[i].id) } catch (e) { falhas++; motivoFalha = e.message }
    }
    setProgresso('')
    return { falhas, motivoFalha }
  }

  async function moverDeNovo() {
    setSalvando(true)
    const lista = faltamMover
    const { falhas, motivoFalha } = await moverRejeitadas(lista)
    setSalvando(false)
    setAvisoCopia(falhas
      ? `${falhas} de ${lista.length} foto(s) não foram movidas: ${motivoFalha}. Feche e abra o registro para tentar de novo.`
      : `${lista.length} foto(s) movidas para o SharePoint.`)
  }

  const total = atividades.reduce((s, a) => s + (a._valor || 0), 0)
  // agrupadas por OS / obra (contratos sem isso ficam na ordem em que vieram, sem cabeçalho)
  const temGrupo = atividades.some(a => grupoDe(a))
  const emOrdem = temGrupo ? [...atividades].sort((a, b) => grupoDe(a).localeCompare(grupoDe(b), 'pt-BR', { numeric: true })) : atividades

  const semPreco = atividades.filter(a => a._valor === null).length
  const pendente = r.status === 'pendente'
  const metaRegistro = Object.entries(r.metadata_registro || {})
    .filter(([k, v]) => !k.startsWith('localizacao_') && textoValor(v) !== null)
  // o banco devolve os campos fora de ordem: o horário de início vem logo antes do horário fim
  const iInicio = metaRegistro.findIndex(([k]) => k === 'horario_inicio')
  if (iInicio >= 0 && metaRegistro.some(([k]) => k === 'horario_fim')) {
    const [inicio] = metaRegistro.splice(iInicio, 1)
    metaRegistro.splice(metaRegistro.findIndex(([k]) => k === 'horario_fim'), 0, inicio)
  }
  const locais = [['Abertura', r.metadata_registro?.localizacao_inicio], ['Fim', r.metadata_registro?.localizacao_fim]]
    .map(([rotulo, texto]) => ({ rotulo, ponto: lerLocal(texto) }))
  const distancia = locais.every(l => l.ponto) ? distanciaMetros(locais[0].ponto, locais[1].ponto) : null

  async function aprovar() {
    if (semPreco > 0 && !window.confirm(
      `${semPreco} atividade(s) estão sem preço calculado no celular e serão lançadas com valor em branco ` +
      '(depois de lançado não se edita em Produção). Aprovar mesmo assim?'
    )) return
    setSalvando(true); setErro('')
    const { data, error } = await supabase.rpc('fn_prod_aprovar_registro_campo', { p_id: r.id })
    if (error) { setSalvando(false); setErro(mensagemErro(error)); return }
    await concluirAprovacao(data)
  }

  async function concluirAprovacao(numeroLancamento) {
    setSalvando(true)
    // as fotos de campo vão para o SharePoint, ligadas ao lançamento criado (a aprovação já valeu; falha só avisa)
    let falhas = 0
    for (let i = 0; i < fotos.length; i++) {
      setProgresso(`Copiando fotos para o SharePoint (${i + 1} de ${fotos.length})...`)
      try { await copiarFotoCampo(numeroLancamento, fotos[i].id) } catch { falhas++ }
    }
    setProgresso('')
    setSalvando(false)
    const aviso = falhas > 0 ? ` Atenção: ${falhas} de ${fotos.length} foto(s) não foram copiadas para o SharePoint; elas continuam no app de campo.` : ''
    onConcluir(`Registro aprovado e lançado em Produção (nº ${numeroLancamento}).${aviso}`)
  }

  async function rejeitar() {
    if (!motivo.trim()) { setErro('Informe o motivo da rejeição.'); return }
    setSalvando(true); setErro('')
    const { error } = await supabase.rpc('fn_prod_rejeitar_registro_campo', { p_id: r.id, p_motivo: motivo })
    if (error) { setSalvando(false); setErro(mensagemErro(error)); return }
    // a rejeição já valeu; falha nas fotos só avisa (elas ficam no Supabase até dar certo)
    const { falhas } = await moverRejeitadas(fotos)
    setSalvando(false)
    const aviso = falhas > 0 ? ` Atenção: ${falhas} de ${fotos.length} foto(s) não foram movidas para o SharePoint; abra o registro em Rejeitados para tentar de novo.` : ''
    onConcluir(`Registro rejeitado. O encarregado verá o motivo no app.${aviso}`)
  }

  return (
    <div style={estilos.overlay} onMouseDown={e => { if (e.target === e.currentTarget && !salvando) onFechar() }}>
      <div style={estilos.modal}>
        <div style={estilos.modalTopo}>
          <div>
            <div style={{ fontSize: 17, fontWeight: 700, color: '#1e2a3b' }}>
              Produção de {dataBr(r.data_producao)} — {r._contrato}
            </div>
            <div style={{ fontSize: 13, color: '#6b7280', marginTop: 2 }}>
              {r._tipo}{r._equipe ? ` · ${r._equipe}` : ''}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="badge" style={COR_STATUS[r.status]}>{r.status}</span>
            <button onClick={onFechar} style={estilos.fechar} aria-label="Fechar" disabled={salvando}>×</button>
          </div>
        </div>

        <div style={estilos.modalCorpo}>
          <div style={estilos.gridInfo}>
            <Info rotulo="Encarregado" valor={r._encarregado} />
            <Info rotulo="Enviado por" valor={r._enviado_por} />
            <Info rotulo="Nr. Obra" valor={r.obra_id} />
            <Info rotulo="Registrado no celular" valor={dataHoraBr(r.criado_em)} />
            <Info rotulo="Recebido em" valor={dataHoraBr(r.recebido_em)} />
            {r.avaliado_em && <Info rotulo="Avaliado em" valor={dataHoraBr(r.avaliado_em)} />}
          </div>

          {metaRegistro.length > 0 && (
            <Bloco titulo="Campos do registro">
              <div style={estilos.gridInfo}>
                {metaRegistro.map(([k, v]) => (
                  <Info key={k} rotulo={camposLabel[k] || k} valor={textoValor(v)} />
                ))}
              </div>
            </Bloco>
          )}

          <Bloco titulo="Localização do turno">
            {locais.every(l => !l.ponto) ? (
              <div style={{ color: '#6b7280', fontSize: 13 }}>Sem localização registrada.</div>
            ) : (
              <div style={estilos.gridInfo}>
                {locais.map(({ rotulo, ponto }) => (
                  <Info key={rotulo} rotulo={rotulo} valor={ponto && (
                    <>
                      <a href={`https://www.google.com/maps?q=${ponto.lat},${ponto.lon}`} target="_blank" rel="noreferrer">
                        Ver no mapa
                      </a>
                      {ponto.precisao !== null && <span style={{ color: '#6b7280' }}> · ±{ponto.precisao} m</span>}
                    </>
                  )} />
                ))}
                {distancia !== null && (
                  <Info rotulo="Distância entre os pontos"
                    valor={distancia < 1000 ? `${Math.round(distancia)} m` : `${numero.format(Math.round(distancia / 100) / 10)} km`} />
                )}
              </div>
            )}
          </Bloco>

          {pendente && r.lancamento_excluido_id && (
            <div style={{ ...estilos.faixa, background: '#fef3c7', color: '#92400e', borderColor: '#fde68a' }}>
              <span>
                Este item já tinha sido aprovado, mas o lançamento nº {r.lancamento_excluido_id} foi excluído
                em {dataHoraBr(r.lancamento_excluido_em)}. Aprove de novo ou rejeite.
              </span>
            </div>
          )}
          {r.status === 'rejeitado' && r.motivo_rejeicao && (
            <div style={{ ...estilos.faixa, background: '#fee2e2', color: '#991b1b', borderColor: '#fecaca' }}>
              <span><strong>Motivo da rejeição:</strong> {r.motivo_rejeicao}</span>
            </div>
          )}
          {r.status === 'aprovado' && r.f_prod_registro_id && (
            <div style={{ ...estilos.faixa, background: '#dcfce7', color: '#166534', borderColor: '#bbf7d0' }}>
              <span>
                Lançado em Produção:{' '}
                {(lancados.length ? lancados : [{ id: r.f_prod_registro_id }]).map(l => (
                  <Link key={l.id} to={`/producao/${l.id}/editar?modo=visualizar`} style={{ color: '#166534', fontWeight: 600, marginRight: 12 }}>
                    nº {l.id}{l.metadata_registro?.os ? ` (OS ${l.metadata_registro.os})` : l.obra_id ? ` (obra ${l.obra_id})` : ''}
                  </Link>
                ))}
              </span>
            </div>
          )}

          {erroCarga && (
            <div style={{ ...estilos.faixa, background: '#fee2e2', color: '#991b1b', borderColor: '#fecaca' }}>
              <span>{erroCarga}</span>
            </div>
          )}

          {carregando ? (
            <div className="loading" style={{ padding: 30 }}><div className="spinner" />Carregando...</div>
          ) : (
            <>
              <Bloco titulo={modo === 'corrigir' ? 'Correção' : `Atividades (${atividades.length})`}>
                {modo === 'corrigir' ? (
                  <EditorCorrecao registro={r} atividades={emOrdem} colaboradores={colaboradores} onVoltar={() => setModo('ver')} onAprovado={n => { setModo('ver'); concluirAprovacao(n) }} />
                ) : (
                <>
                <div className="tabela-container">
                  <table className="tabela">
                    <thead>
                      <tr>
                        <th>Atividade</th>
                        <th style={{ textAlign: 'right' }}>Quantidade</th>
                        <th style={{ textAlign: 'right' }}>UPE</th>
                        <th style={{ textAlign: 'right' }}>Preço UPE</th>
                        <th style={{ textAlign: 'right' }}>Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {emOrdem.map((a, i) => {
                        const meta = Object.entries(a.metadata_atividades || {})
                          .filter(([k, v]) => textoValor(v) !== null && !(k === 'os' && osDe(a)))
                        const grupo = grupoDe(a)
                        return (
                          <Fragment key={a.id}>
                          {temGrupo && (i === 0 || grupo !== grupoDe(emOrdem[i - 1])) && (
                            <tr><td colSpan={5} style={{ fontWeight: 700, background: '#f3f4f6' }}>{grupo || 'Sem obra/OS'}</td></tr>
                          )}
                          <tr>
                            <td style={{ whiteSpace: 'normal', minWidth: 220 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <IconeFotos fotos={fotos.filter(f => f.atividade_registro_id === a.id && f._url)}
                                  onAbrir={lista => setFotoAberta({ lista, indice: 0 })} />
                                <span>{a._atv ? `${a._atv.codigo_op ? `[${a._atv.codigo_op}] ` : ''}${a._atv.descricao}` : `Atividade #${a.atividade_id}`}</span>
                              </div>
                              {meta.length > 0 && (
                                <div style={{ fontSize: 11, color: '#6b7280', marginTop: 2 }}>
                                  {meta.map(([k, v]) => `${camposLabel[k] || k}: ${textoValor(v)}`).join(' · ')}
                                </div>
                              )}
                            </td>
                            <td style={{ textAlign: 'right' }}>{numero.format(a.quantidade)}{a._atv?.unidade ? ` ${a._atv.unidade}` : ''}</td>
                            <td style={{ textAlign: 'right' }}>{a.upe === null ? '-' : numero.format(a.upe)}</td>
                            <td style={{ textAlign: 'right' }}>{a.preco_upe === null ? '-' : numero.format(a.preco_upe)}</td>
                            <td style={{ textAlign: 'right' }}>
                              {a._valor === null
                                ? <span style={{ color: '#b45309' }} title="Sem preço calculado no celular">sem preço ⚠</span>
                                : reais.format(a._valor)}
                            </td>
                          </tr>
                          </Fragment>
                        )
                      })}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={4} style={{ textAlign: 'right', fontWeight: 600 }}>Total estimado</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{reais.format(total)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                <div style={{ fontSize: 11, color: '#6b7280', marginTop: 6 }}>
                  Valor calculado no celular (UPE × preço do UPE × quantidade). O valor final em Produção é recalculado pelo banco
                  (atividades de disponibilidade, por exemplo, entram com quantidade 1).
                </div>
                </>
                )}
              </Bloco>

              <HistoricoCorrecoes registroId={r.id} />

              {modo !== 'corrigir' && (
                <Bloco titulo={`Colaboradores presentes (${colaboradores.length})`}>
                  {colaboradores.length === 0 ? (
                    <div style={{ color: '#6b7280', fontSize: 13 }}>Nenhum colaborador informado.</div>
                  ) : (
                    <div className="tabela-container">
                      <table className="tabela">
                        <tbody>
                          {[...new Set(colaboradores.map(c => c._equipe || 'Sem equipe'))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true })).map(equipe => (
                            <Fragment key={equipe}>
                              <tr><td style={{ fontWeight: 700, background: '#f3f4f6' }}>{equipe}</td></tr>
                              {colaboradores.filter(c => (c._equipe || 'Sem equipe') === equipe)
                                .sort((a, b) => String(a._nome).localeCompare(String(b._nome), 'pt-BR', { numeric: true }))
                                .map(c => <tr key={c.colaborador_id}><td>{c._nome}</td></tr>)}
                            </Fragment>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Bloco>
              )}

              <Bloco titulo={`Fotos (${fotos.length})`}>
                {(faltamCopiar.length > 0 || faltamMover.length > 0 || avisoCopia) && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginBottom: 10, fontSize: 13 }}>
                    {faltamCopiar.length > 0 && (
                      <button type="button" className="btn btn-primary" onClick={copiarDeNovo} disabled={salvando}>
                        Copiar fotos de novo ({faltamCopiar.length})
                      </button>
                    )}
                    {faltamMover.length > 0 && (
                      <button type="button" className="btn btn-primary" onClick={moverDeNovo} disabled={salvando}>
                        Mover fotos para o SharePoint ({faltamMover.length})
                      </button>
                    )}
                    <span style={{ color: '#6b7280' }}>{salvando && progresso ? progresso : avisoCopia}</span>
                  </div>
                )}
                {fotos.length === 0 ? (
                  <div style={{ color: '#6b7280', fontSize: 13 }}>Nenhuma foto enviada.</div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 10 }}>
                    {fotos.map((f, i) => (
                      f._url ? (
                        <button key={f.id} type="button" onClick={() => setFotoAberta({ lista: fotos, indice: i })} title={`Tirada em ${dataHoraBr(f.tirada_em)} — clique para ampliar`}
                          style={{ padding: 0, border: 'none', background: 'none', cursor: 'zoom-in' }}>
                          <img src={f._url} alt="Foto do registro" loading="lazy"
                            style={{ width: '100%', height: 130, objectFit: 'cover', borderRadius: 6, border: '1px solid #e5e7eb', display: 'block' }} />
                        </button>
                      ) : (
                        <div key={f.id} style={{ ...estilos.chip, height: 130, justifyContent: 'center', color: '#6b7280' }}>
                          Foto indisponível
                        </div>
                      )
                    ))}
                  </div>
                )}
              </Bloco>
            </>
          )}
        </div>

        {fotoAberta?.lista[fotoAberta.indice]?._url && (
          <VisualizadorFoto
            fotos={fotoAberta.lista}
            indice={fotoAberta.indice}
            onMudar={indice => setFotoAberta(f => ({ ...f, indice }))}
            onFechar={() => setFotoAberta(null)}
            nomeBase={`registro-${dataBr(r.data_producao).replaceAll('/', '-')}`}
          />
        )}

        {pendente && modo !== 'corrigir' && (
          <div style={estilos.modalRodape}>
            {modo === 'ver' ? (
              <>
                {erro && <div className="campo-erro-msg" style={{ flex: 1 }}>{erro}</div>}
                <button className="btn btn-perigo" disabled={salvando || carregando} onClick={() => { setModo('rejeitar'); setErro('') }}>
                  Rejeitar
                </button>
                <button className="btn btn-secundario" disabled={salvando || carregando || atividades.length === 0} onClick={() => { setModo('corrigir'); setErro('') }}>
                  Corrigir
                </button>
                <button className="btn btn-sucesso" disabled={salvando || carregando || atividades.length === 0} onClick={aprovar}>
                  {salvando ? (progresso || 'Aprovando...') : '✓ Aprovar e lançar em Produção'}
                </button>
              </>
            ) : (
              <div style={{ width: '100%' }}>
                <label className="campo-label">Motivo da rejeição (o encarregado verá no app)</label>
                <textarea
                  className="campo-textarea"
                  rows={3}
                  value={motivo}
                  onChange={e => setMotivo(e.target.value)}
                  placeholder="Ex.: quantidade de poda diferente da medição; refaça o lançamento."
                  autoFocus
                />
                {erro && <div className="campo-erro-msg" style={{ marginTop: 6 }}>{erro}</div>}
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10 }}>
                  <button className="btn btn-secundario" disabled={salvando} onClick={() => { setModo('ver'); setErro('') }}>Voltar</button>
                  <button className="btn btn-perigo" disabled={salvando} onClick={rejeitar}>
                    {salvando ? (progresso || 'Rejeitando...') : 'Confirmar rejeição'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function Info({ rotulo, valor }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{rotulo}</div>
      <div style={{ fontSize: 14, color: '#1e2a3b' }}>{valor === null || valor === undefined || valor === '' ? '-' : valor}</div>
    </div>
  )
}

function Bloco({ titulo, children }) {
  return (
    <div style={{ marginTop: 18 }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: '#1e2a3b', marginBottom: 8, paddingBottom: 6, borderBottom: '1px solid #e5e7eb' }}>
        {titulo}
      </div>
      {children}
    </div>
  )
}

const estilos = {
  faixa: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    border: '1px solid', borderRadius: 8, padding: '10px 14px', marginBottom: 16, fontSize: 14,
  },
  fechar: {
    background: 'none', border: 'none', cursor: 'pointer', fontSize: 22, lineHeight: 1, color: '#6b7280',
  },
  overlay: {
    position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 2000,
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
  },
  modal: {
    background: 'white', borderRadius: 10, width: '100%', maxWidth: 860, maxHeight: '92vh',
    display: 'flex', flexDirection: 'column', boxShadow: '0 8px 32px rgba(0,0,0,0.25)',
  },
  modalTopo: {
    display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12,
    padding: '16px 20px', borderBottom: '1px solid #e5e7eb',
  },
  modalCorpo: { padding: '16px 20px 20px', overflowY: 'auto', flex: 1 },
  modalRodape: {
    display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10,
    padding: '14px 20px', borderTop: '1px solid #e5e7eb', background: '#f9fafb',
    borderRadius: '0 0 10px 10px',
  },
  gridInfo: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 14 },
  chip: {
    display: 'inline-flex', alignItems: 'center', gap: 4, background: '#f3f4f6',
    border: '1px solid #e5e7eb', borderRadius: 14, padding: '4px 10px', fontSize: 13,
  },
}
