import { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import html2canvas from 'html2canvas'
import jsPDF from 'jspdf'
import { supabase } from '../../supabaseClient'
import { useCamposDinamicos } from '../../hooks/useCamposDinamicos'
import CampoDinamico from '../../components/CampoDinamico'
import { errosDaPlaca } from '../../utils/placa'
import { separarObra, errosOsOuObra, errosOsOuObraRegistro } from '../../utils/obraAtividade'
import BotaoCoordsMap from '../../components/BotaoCoordsMap'
import SelectPesquisavel from '../../components/SelectPesquisavel'
import GaleriaFotos from '../../components/GaleriaFotos'
import OrigemCampo from '../../components/OrigemCampo'
import { verificarDiaDisponibilidade } from '../../utils/disponibilidade'

function fmtDataBR(iso) {
  if (!iso) return '-'
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

const IDS_FAIXA_TO = new Set([17, 18, 19])
function contratoParaEquipes(cid) { return IDS_FAIXA_TO.has(Number(cid)) ? 17 : Number(cid) }

// Limpeza de Subestação: cada subestação já tem porte/tipo cadastrados,
// então ao escolher a subestação a lista de Atividade fica restrita ao
// que se aplica a ela (roçagem pelo porte, capina química pelo tipo, e
// sempre "Em Andamento"). Só entra em ação quando o campo dinâmico
// "subestacao_id" existe e está preenchido — não afeta nenhum outro
// contrato/tipo de equipe.
const CODIGO_ROCAGEM_POR_PORTE = { P: 'LSE-P', M: 'LSE-M', G: 'LSE-G', GG: 'LSE-GG', XG: 'LSE-XG' }
const CODIGO_CAPINA_POR_TIPO = { MT: 'CQ-MT', AT: 'CQ-AT', CHAVEAMENTO: 'CQ-CHAV' }
const CODIGO_EM_ANDAMENTO = 'jus.232'

function formatarValorMeta(v) {
  if (v === null || v === undefined || v === '') return <span style={{ color: '#9ca3af' }}>—</span>
  if (typeof v === 'boolean') return v ? 'Sim' : 'Não'
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

function MetaTabela({ dados }) {
  const entradas = Object.entries(dados).filter(([, v]) => v !== null && v !== undefined && v !== '')
  if (entradas.length === 0) return <p style={{ color: '#9ca3af', fontSize: 12, margin: 0 }}>Sem dados.</p>
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
      <tbody>
        {entradas.map(([chave, valor]) => (
          <tr key={chave} style={{ borderBottom: '1px solid #f3f4f6' }}>
            <td style={{ padding: '5px 10px 5px 0', color: '#6b7280', whiteSpace: 'nowrap', verticalAlign: 'top', width: 1 }}>
              {chave.replace(/_/g, ' ')}
            </td>
            <td style={{ padding: '5px 0', fontWeight: 500, color: '#111827', wordBreak: 'break-word' }}>
              {formatarValorMeta(valor)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export default function EditarRegistro() {
  const { id } = useParams()
  const navegar = useNavigate()
  const params = new URLSearchParams(window.location.search)
  // lançamento vindo do app de campo não se edita: corrige-se na Aprovação (o banco também recusa)
  const [doApp, setDoApp] = useState(false)
  const soLeitura = params.get('modo') === 'visualizar' || doApp
  const modoImagem = params.get('imagem') === '1'
  const modoPdf = params.get('pdf') === '1'
  const modoResumo = modoImagem || modoPdf
  const resumoRef = useRef(null)
  const [imagemUrl, setImagemUrl] = useState(null)
  const [pdfDoc, setPdfDoc] = useState(null)
  const [gerandoImagem, setGerandoImagem] = useState(false)

  const [carregando, setCarregando] = useState(true)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [errosCampos, setErrosCampos] = useState({})
  // No celular uma aba por vez (Identificação / Atividades / Colaboradores); no computador o CSS mostra tudo
  const [aba, setAba] = useState('identificacao')
  function irParaAba(nome) { setAba(nome); window.scrollTo({ top: 0 }) }
  function abaTemErro(nome) {
    return Object.keys(errosCampos).some(k =>
      nome === 'colaboradores' ? k === 'colaboradores'
      : nome === 'atividades' ? k.startsWith('at_')
      : k !== 'colaboradores' && !k.startsWith('at_'))
  }

  const [contrato, setContrato] = useState(null)
  const [tiposEquipe, setTiposEquipe] = useState([])
  const [equipes, setEquipes] = useState([])
  const [obras, setObras] = useState([])
  const [atividades, setAtividades] = useState([])
  const [colaboradores, setColaboradores] = useState([])
  const [equipesContrato, setEquipesContrato] = useState([])
  const [regionais, setRegionais] = useState([])
  const [precosUpe, setPrecosUpe] = useState([])
  const [precosFixa, setPrecosFixa] = useState([])

  const [contratoId, setContratoId] = useState('')
  const [tipoEquipeId, setTipoEquipeId] = useState('')
  const [equipeId, setEquipeId] = useState('')
  const [obraId, setObraId] = useState('')
  const [encarregadoId, setEncarregadoId] = useState('')
  const [regionalId, setRegionalId] = useState('')
  const [dataProducao, setDataProducao] = useState('')
  const [metaRegistro, setMetaRegistro] = useState({})
  const [itens, setItens] = useState([])
  const [subestacaoInfo, setSubestacaoInfo] = useState(null) // { porte, tipo } da subestação selecionada, se houver
  const [modalMeta, setModalMeta] = useState(null) // 'registro' | 'atividades' | null

  // logica=false: lista da equipe (auto-preenchida) + externos adicionados
  const [presentesList, setPresentesList] = useState([])
  const [adicionados, setAdicionados] = useState([])
  const [selectExternoId, setSelectExternoId] = useState('')

  // logica=true: lista de presentes com override de equipe + adição por equipe
  const [equipeParaAdicionar, setEquipeParaAdicionar] = useState('')
  const [dialogTroca, setDialogTroca] = useState(null)

  const { campos: camposRegistro } = useCamposDinamicos(contratoId, tipoEquipeId, 'registro')
  const { campos: camposAtividade } = useCamposDinamicos(contratoId, tipoEquipeId, 'atividade')

  const colaboradoresDisponiveis = colaboradores
    .filter(c => String(c.equipe_id) !== String(equipeId))
    .filter(c => !adicionados.some(a => String(a.id) === String(c.id)))
    .filter(c => !presentesList.some(p => String(p.id) === String(c.id)))

  const colaboradoresNaoAdicionados = colaboradores
    .filter(c => !adicionados.some(a => String(a.id) === String(c.id)))

  useEffect(() => {
    supabase.from('d_regional').select('*').order('regional').then(({ data }) => setRegionais(data || []))
    carregarRegistro()
  }, [id])

  useEffect(() => {
    if (modoResumo && !carregando) {
      setGerandoImagem(true)
      const t = setTimeout(async () => {
        const canvas = await html2canvas(resumoRef.current, { backgroundColor: '#ffffff', scale: 2 })
        setImagemUrl(canvas.toDataURL('image/png'))
        if (modoPdf) setPdfDoc(gerarPdfDeCanvas(canvas))
        setGerandoImagem(false)
      }, 300)
      return () => clearTimeout(t)
    }
  }, [modoResumo, modoPdf, carregando])

  // Fatia a imagem do resumo em quantas páginas A4 forem necessárias
  function gerarPdfDeCanvas(canvas) {
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' })
    const imgData = canvas.toDataURL('image/png')
    const pageWidth = pdf.internal.pageSize.getWidth()
    const pageHeight = pdf.internal.pageSize.getHeight()
    const imgHeight = (canvas.height * pageWidth) / canvas.width
    let restante = imgHeight
    let posicao = 0
    pdf.addImage(imgData, 'PNG', 0, posicao, pageWidth, imgHeight)
    restante -= pageHeight
    while (restante > 0) {
      posicao -= pageHeight
      pdf.addPage()
      pdf.addImage(imgData, 'PNG', 0, posicao, pageWidth, imgHeight)
      restante -= pageHeight
    }
    return pdf
  }

  function baixarImagem() {
    const a = document.createElement('a')
    a.href = imagemUrl
    a.download = `producao_${id}_${dataProducao || ''}.png`
    a.click()
  }

  function baixarPdf() {
    pdfDoc?.save(`producao_${id}_${dataProducao || ''}.pdf`)
  }

  async function compartilharImagem() {
    try {
      const blob = await (await fetch(imagemUrl)).blob()
      const file = new File([blob], `producao_${id}.png`, { type: 'image/png' })
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Resumo de Produção' })
        return
      }
    } catch { /* usuário cancelou ou share não suportado */ }
    baixarImagem()
  }

  async function carregarRegistro() {
    setCarregando(true)

    const { data: reg } = await supabase
      .from('f_prod_registro').select('*, d_contratos(*)').eq('id', id).single()
    if (!reg) { setCarregando(false); return }
    setDoApp(!!reg.campo_registro_id)

    setContrato(reg.d_contratos)
    setContratoId(String(reg.contrato_id))
    setTipoEquipeId(String(reg.tipo_equipe_id))
    setEquipeId(reg.equipe_id ? String(reg.equipe_id) : '')
    setObraId(reg.obra_id ? String(reg.obra_id) : '')
    setEncarregadoId(reg.encarregado_id ? String(reg.encarregado_id) : '')
    setRegionalId(reg.regional_id ? String(reg.regional_id) : '')

    // Obras e preços UPE do contrato
    supabase.from('d_obras').select('obra, localidade')
      .eq('contrato_id', reg.contrato_id).order('obra')
      .then(({ data }) => setObras(data || []))

    supabase.from('d_contratos_preco_upe').select('upe_lm, upe_lv, vigencia_inicio')
      .eq('contrato_id', reg.contrato_id)
      .then(({ data }) => setPrecosUpe(data || []))
    setDataProducao(reg.data_producao)
    setMetaRegistro(reg.metadata_registro || {})

    // Atividades do registro
    const { data: ats } = await supabase.from('f_prod_atividades').select('*').eq('registro_id', id)
    setItens((ats || []).map(a => {
      const meta = { ...(a.metadata_atividades || {}), ...(a.obra_id ? { obra_id: String(a.obra_id) } : {}) }
      return {
        id: a.id,
        atividade_id: String(a.atividade_id),
        quantidade: String(a.quantidade),
        largura: meta.largura != null ? String(meta.largura) : '',
        comprimento: meta.comprimento != null ? String(meta.comprimento) : '',
        meta,
      }
    }))

    // f_prod_colaboradores com equipe_id
    const { data: fpc } = await supabase
      .from('f_prod_colaboradores').select('colaborador_id, equipe_id').eq('registro_id', id)

    // Equipes do contrato (contratos 17/18/19 compartilham as equipes do 17)
    let { data: eqs } = await supabase
      .from('d_equipes').select('tipo_equipe_id, id, equipe, d_tipo_equipe(id, descricao)')
      .eq('contrato_id', contratoParaEquipes(reg.contrato_id)).eq('is_ativo', true)

    setEquipesContrato(eqs || [])

    const vistos = new Set()
    const tipos = (eqs || [])
      .filter(e => { if (vistos.has(e.tipo_equipe_id)) return false; vistos.add(e.tipo_equipe_id); return true })
      .map(e => e.d_tipo_equipe).filter(Boolean)
    if (reg.tipo_equipe_id && !tipos.some(t => String(t.id) === String(reg.tipo_equipe_id))) {
      const { data: teFallback } = await supabase.from('d_tipo_equipe').select('id, descricao').eq('id', reg.tipo_equipe_id).single()
      if (teFallback) tipos.unshift(teFallback)
    }
    setTiposEquipe(tipos)

    let equipesFiltradas = (eqs || [])
      .filter(e => String(e.tipo_equipe_id) === String(reg.tipo_equipe_id))
      .map(e => ({ id: e.id, equipe: e.equipe }))
    if (reg.equipe_id && !equipesFiltradas.some(e => String(e.id) === String(reg.equipe_id))) {
      const { data: eqSalva } = await supabase.from('d_equipes').select('id, equipe').eq('id', reg.equipe_id).single()
      if (eqSalva) equipesFiltradas = [eqSalva, ...equipesFiltradas]
    }
    setEquipes(equipesFiltradas)

    // Atividades com dois níveis de filtro
    const { data: te } = await supabase
      .from('d_tipo_equipe').select('grupo_atividades').eq('id', reg.tipo_equipe_id).single()
    const grupoAtiv = te?.grupo_atividades
    const campos = 'id, codigo_op, descricao, unidade, tipo_preco, upe, tipo_lm_lv, comprimento_lagura, is_disponibilidade'

    // contrato_id = reg.contrato_id  OU  contrato_id IS NULL (aparecem para todos)
    let qAtiv = supabase.from('d_atividades').select(campos)
      .or(`contrato_id.eq.${reg.contrato_id},contrato_id.is.null`)
      .order('descricao')
    qAtiv = grupoAtiv != null
      ? qAtiv.or(`tipo_equipe_id.is.null,tipo_equipe_id.eq.0,tipo_equipe_id.eq.${grupoAtiv}`)
      : qAtiv.or(`tipo_equipe_id.is.null,tipo_equipe_id.eq.0`)
    const { data: ativsData } = await qAtiv
    const ativsCarregadas = ativsData || []

    // Buscar atividades referenciadas pelos itens mas não carregadas (ex: fallback de outro contrato)
    const idsCarregados = new Set(ativsCarregadas.map(a => String(a.id)))
    const idsExtras = [...new Set((ats || []).map(a => String(a.atividade_id)).filter(id => id && !idsCarregados.has(id)))]
    if (idsExtras.length > 0) {
      const { data: extrasData } = await supabase.from('d_atividades').select(campos).in('id', idsExtras)
      ativsCarregadas.push(...(extrasData || []))
    }

    setAtividades(ativsCarregadas)

    const idsFixa = ativsCarregadas.filter(a => a.tipo_preco === 'fixo').map(a => a.id)
    if (idsFixa.length) {
      const { data: precos } = await supabase
        .from('d_atividades_preco_fixo').select('atividade_id, valor, vigencia_inicio')
        .in('atividade_id', idsFixa)
      setPrecosFixa(precos || [])
    } else {
      setPrecosFixa([])
    }

    // Todos colaboradores do contrato
    const eqMap = {}
    const equipeIds = (eqs || []).map(e => { eqMap[e.id] = e.equipe; return e.id })

    // Garantir que a equipe do registro está incluída mesmo se for de outro contrato
    if (reg.equipe_id && !equipeIds.some(id => String(id) === String(reg.equipe_id))) {
      equipeIds.push(Number(reg.equipe_id))
      const eqNomeFallback = equipesFiltradas.find(e => String(e.id) === String(reg.equipe_id))?.equipe
      if (eqNomeFallback) eqMap[reg.equipe_id] = eqNomeFallback
    }

    {
      const equipeIdSel = reg.equipe_id ? String(reg.equipe_id) : ''
      let colabs = []
      if (equipeIds.length > 0) {
        const { data } = await supabase
          .from('d_colaboradores').select('id, matricula_nome, equipe_id')
          .in('equipe_id', equipeIds).eq('is_ativo', true).order('matricula_nome')
        colabs = data || []
      }

      // Buscar colaboradores do fpc que não estão na lista (ex: equipe mudou de contrato)
      const fpcIds = (fpc || []).map(e => e.colaborador_id)
      const colabsCarregadosIds = new Set(colabs.map(c => c.id))
      const idsExtrasColab = fpcIds.filter(cid => !colabsCarregadosIds.has(cid))
      if (idsExtrasColab.length > 0) {
        const { data: extrasColab } = await supabase
          .from('d_colaboradores').select('id, matricula_nome, equipe_id')
          .in('id', idsExtrasColab)
        colabs = [...colabs, ...(extrasColab || [])]
      }

      const sorted = [...colabs].sort((a, b) => {
        const aHome = equipeIdSel && String(a.equipe_id) === equipeIdSel
        const bHome = equipeIdSel && String(b.equipe_id) === equipeIdSel
        return aHome === bHome ? 0 : aHome ? -1 : 1
      })
      const todosColabs = sorted.map(c => ({ ...c, equipeNome: eqMap[c.equipe_id] || '' }))
      setColaboradores(todosColabs)

      // Reconstruir presença a partir do que foi salvo
      // overrideEquipeId sempre vem de f_prod_colaboradores.equipe_id (fonte de verdade)
      // d_colaboradores.equipe_id é só usado para facilitar adição de novos colaboradores
      if (reg.d_contratos?.logica_contrato) {
        const adics = (fpc || []).map(entrada => {
          const colab = todosColabs.find(c => c.id === entrada.colaborador_id)
          if (!colab) return null
          return { ...colab, overrideEquipeId: entrada.equipe_id ? String(entrada.equipe_id) : null }
        }).filter(Boolean)
        setAdicionados(adics)
      } else {
        const listaPres = []
        const externs = []
        ;(fpc || []).forEach(entrada => {
          const colab = todosColabs.find(c => c.id === entrada.colaborador_id)
          if (!colab) return
          const comEquipe = { ...colab, overrideEquipeId: entrada.equipe_id ? String(entrada.equipe_id) : null }
          if (String(colab.equipe_id) === equipeIdSel) {
            listaPres.push(comEquipe)
          } else {
            externs.push(comEquipe)
          }
        })
        setPresentesList(listaPres)
        setAdicionados(externs)
      }
    }

    setCarregando(false)
  }

  function handleEquipeChange(v) {
    setEquipeId(v)
    setAdicionados([])
    setSelectExternoId('')
    setPresentesList(colaboradores.filter(c => String(c.equipe_id) === String(v)))
  }

  function alterarMetaRegistro(nome, valor) {
    setMetaRegistro(prev => ({ ...prev, [nome]: valor }))
  }

  // Ao escolher/trocar a subestação, busca porte/tipo pra restringir as
  // atividades disponíveis. Só limpa a atividade de um item se ela
  // deixou de ser válida pra essa subestação — importante aqui porque
  // esse mesmo efeito dispara ao carregar um lançamento já salvo, e não
  // pode apagar a atividade já gravada.
  useEffect(() => {
    const subId = metaRegistro.subestacao_id
    if (!subId) { setSubestacaoInfo(null); return }
    supabase.from('d_subestacoes').select('porte, tipo').eq('id', subId).single()
      .then(({ data }) => {
        setSubestacaoInfo(data || null)
        if (!data) return
        const permitidos = new Set([
          CODIGO_ROCAGEM_POR_PORTE[data.porte],
          CODIGO_CAPINA_POR_TIPO[data.tipo],
          CODIGO_EM_ANDAMENTO,
        ].filter(Boolean))
        setItens(prev => prev.map(it => {
          const atv = atividades.find(a => String(a.id) === String(it.atividade_id))
          const aindaValido = !atv || permitidos.has(atv.codigo_op) || atv.tipo_preco === 'justificativa'
          return aindaValido ? it : { ...it, atividade_id: '' }
        }))
      })
  }, [metaRegistro.subestacao_id])

  function alterarItemAtividade(idx, campo, valor) {
    // Disponibilidade: o banco grava sempre quantidade 1 (o dia vale pela data da produção)
    const ehDisp = campo === 'atividade_id' && atividades.find(a => String(a.id) === String(valor))?.is_disponibilidade
    setItens(prev => prev.map((it, i) => i === idx ? { ...it, [campo]: valor, ...(ehDisp ? { quantidade: '1' } : {}) } : it))
  }

  function alterarMetaAtividade(idx, nome, valor) {
    setItens(prev => prev.map((it, i) => i === idx ? { ...it, meta: { ...it.meta, [nome]: valor } } : it))
  }

  function adicionarAtividade() {
    setItens(prev => [...prev, { atividade_id: '', quantidade: '', meta: {} }])
  }

  function removerAtividade(idx) {
    setItens(prev => prev.filter((_, i) => i !== idx))
  }

  // logica=false
  function removerPresente(colabId) {
    setPresentesList(prev => prev.filter(c => String(c.id) !== String(colabId)))
  }

  function adicionarExterno() {
    if (!selectExternoId) return
    const colab = colaboradores.find(c => String(c.id) === String(selectExternoId))
    if (!colab) return
    setAdicionados(prev => [...prev, colab])
    setSelectExternoId('')
  }

  function removerAdicionado(colabId) {
    setAdicionados(prev => prev.filter(c => String(c.id) !== String(colabId)))
  }

  // logica=true
  function adicionarIndividual() {
    if (!selectExternoId) return
    const colab = colaboradores.find(c => String(c.id) === String(selectExternoId))
    if (!colab) return
    setAdicionados(prev => [...prev, { ...colab, overrideEquipeId: null }])
    setSelectExternoId('')
  }

  function adicionarPorEquipe() {
    if (!equipeParaAdicionar) return
    const novos = colaboradores
      .filter(c => String(c.equipe_id) === String(equipeParaAdicionar))
      .filter(c => !adicionados.some(a => String(a.id) === String(c.id)))
      .map(c => ({ ...c, overrideEquipeId: null }))
    setAdicionados(prev => [...prev, ...novos])
    setEquipeParaAdicionar('')
  }

  function atualizarOverride(colabId, novaEquipeId) {
    setAdicionados(prev => prev.map(c =>
      String(c.id) === String(colabId) ? { ...c, overrideEquipeId: novaEquipeId } : c
    ))
  }

  function solicitarTrocaEquipe(c, novaEquipeId) {
    const nomeEquipe = equipesContrato.find(e => String(e.id) === String(novaEquipeId))?.equipe || ''
    setDialogTroca({ colabId: c.id, novaEquipeId, nomeColab: c.matricula_nome, nomeEquipe })
  }

  async function confirmarTrocaEquipe(permanente) {
    if (!dialogTroca) return
    const { colabId, novaEquipeId } = dialogTroca
    const inPresentes = presentesList.some(c => String(c.id) === String(colabId))
    if (inPresentes) {
      setPresentesList(prev => prev.map(c =>
        String(c.id) === String(colabId) ? { ...c, overrideEquipeId: novaEquipeId } : c
      ))
    } else {
      atualizarOverride(colabId, novaEquipeId)
    }
    if (permanente) {
      await supabase.from('d_colaboradores').update({ equipe_id: Number(novaEquipeId) }).eq('id', Number(colabId))
      setColaboradores(prev => prev.map(c => String(c.id) === String(colabId) ? { ...c, equipe_id: Number(novaEquipeId) } : c))
      setPresentesList(prev => prev.map(c => String(c.id) === String(colabId) ? { ...c, equipe_id: Number(novaEquipeId), overrideEquipeId: null } : c))
      setAdicionados(prev => prev.map(c => String(c.id) === String(colabId) ? { ...c, equipe_id: Number(novaEquipeId), overrideEquipeId: null } : c))
    }
    setDialogTroca(null)
  }

  function calcularErros() {
    const erros = {}
    if (!dataProducao) erros.data = 'Obrigatório'
    const _intercept = ['equipe', 'equipe_id', 'obra_id', 'encarregado_id', 'regional_id']
    camposRegistro.forEach(c => {
      const nome = c.config_campos.nome
      if (_intercept.includes(nome)) return
      if (c.obrigatorio && !metaRegistro[nome]) erros[`reg_${nome}`] = 'Obrigatório'
    })
    const campoEquipe = camposRegistro.find(c => c.config_campos.nome === 'equipe' || c.config_campos.nome === 'equipe_id')
    if (campoEquipe?.obrigatorio && !equipeId) erros.equipe = 'Obrigatório'
    const campoObra = camposRegistro.find(c => c.config_campos.nome === 'obra_id')
    if (campoObra?.obrigatorio && !obraId) erros.obra_id = 'Obrigatório'
    Object.assign(erros, errosOsOuObraRegistro(camposRegistro, metaRegistro, obraId))
    const campoEnc = camposRegistro.find(c => c.config_campos.nome === 'encarregado_id')
    if (campoEnc?.obrigatorio && !encarregadoId) erros.encarregado_id = 'Obrigatório'
    const campoReg = camposRegistro.find(c => c.config_campos.nome === 'regional_id')
    if (campoReg?.obrigatorio && !regionalId) erros.regional_id = 'Obrigatório'
    const secaoColabVisivel = (contrato?.logica_contrato && tipoEquipeId) || (colaboradores.length > 0 && equipeId)
    const totalColabs = contrato?.logica_contrato ? adicionados.length : (presentesList.length + adicionados.length)
    if (secaoColabVisivel && totalColabs === 0) erros.colaboradores = 'Adicione pelo menos um colaborador'

    itens.forEach((it, idx) => {
      if (!it.atividade_id) erros[`at_${idx}_atividade`] = 'Obrigatório'
      const atv = atividades.find(a => String(a.id) === String(it.atividade_id))
      if (atv?.comprimento_lagura) {
        const qtd = Number(it.largura || 0) * Number(it.comprimento || 0)
        if (qtd <= 0) erros[`at_${idx}_qtd`] = 'Informe largura e comprimento'
      } else {
        if (!it.quantidade || Number(it.quantidade) <= 0) erros[`at_${idx}_qtd`] = 'Informe a quantidade'
      }
      camposAtividade.forEach(c => {
        if (c.obrigatorio && !it.meta[c.config_campos.nome]) erros[`at_${idx}_${c.config_campos.nome}`] = 'Obrigatório'
      })
      Object.assign(erros, errosOsOuObra(camposAtividade, it.meta, idx))
    })
    return erros
  }

  function validar() {
    const erros = calcularErros()
    const chaves = Object.keys(erros)
    if (chaves.length > 0) {
      // leva ao primeiro grupo com erro, senão o erro fica escondido numa aba fechada
      setAba(chaves.some(k => !k.startsWith('at_') && k !== 'colaboradores') ? 'identificacao'
        : chaves.some(k => k.startsWith('at_')) ? 'atividades' : 'colaboradores')
    }
    setErrosCampos(erros)
    return Object.keys(erros).length === 0
  }

  async function salvar(e) {
    e.preventDefault()
    setErro('')
    if (!validar()) { setErro('Preencha todos os campos obrigatórios.'); window.scrollTo({ top: 0, behavior: 'smooth' }); return }

    setSalvando(true)
    try {
      const erroPlaca = await errosDaPlaca(camposRegistro, metaRegistro)
      if (erroPlaca.reg_placa) {
        setErrosCampos(erroPlaca)
        setErro(erroPlaca.reg_placa)
        window.scrollTo({ top: 0, behavior: 'smooth' })
        return
      }

      // BLOQUEIO DISPONIBILIDADE DIA ÚNICO (só tela; regra e como desfazer em src/utils/disponibilidade.js)
      // Roda antes de gravar/apagar qualquer coisa (aqui as atividades são apagadas e recriadas).
      const msgDisp = await verificarDiaDisponibilidade({
        itens, atividades,
        equipeId: contrato?.logica_contrato ? null : equipeId,
        dataProducao,
        registroIdIgnorar: id,
      })
      if (msgDisp) {
        setErro(msgDisp)
        window.scrollTo({ top: 0, behavior: 'smooth' })
        return
      }

      const { error: erReg } = await supabase.from('f_prod_registro').update({
        data_producao: dataProducao,
        equipe_id: contrato?.logica_contrato ? null : (equipeId ? Number(equipeId) : null),
        encarregado_id: encarregadoId ? Number(encarregadoId) : null,
        regional_id: regionalId ? Number(regionalId) : null,
        obra_id: obraId ? Number(obraId) : null,
        metadata_registro: metaRegistro,
      }).eq('id', id)
      if (erReg) throw erReg

      const { error: erDelAtiv } = await supabase.from('f_prod_atividades').delete().eq('registro_id', id)
      if (erDelAtiv) throw erDelAtiv

      const { error: erAtiv } = await supabase.from('f_prod_atividades').insert(itens.map(it => {
        const atv = atividades.find(a => String(a.id) === String(it.atividade_id))
        const temDadosLCSave = Number(it.comprimento) > 0 || Number(it.largura) > 0
        const usaLC = atv?.comprimento_lagura && (temDadosLCSave || !it.id)
        const qtd = usaLC
          ? Number(it.largura || 0) * Number(it.comprimento || 0)
          : Number(it.quantidade)
        const meta = usaLC
          ? { ...it.meta, largura: Number(it.largura) || null, comprimento: Number(it.comprimento) || null }
          : it.meta
        const vals = calcularValores(it)
        return {
          registro_id: Number(id),
          atividade_id: Number(it.atividade_id),
          quantidade: qtd,
          upe: vals ? vals.upe : null,
          preco_upe: vals ? vals.precoUpe : null,
          ...separarObra(meta),
          origem: 'sistema-claude',
        }
      }))
      if (erAtiv) throw erAtiv

      const { error: erDelColabs } = await supabase.from('f_prod_colaboradores').delete().eq('registro_id', id)
      if (erDelColabs) throw erDelColabs

      let presenca = []
      if (contrato?.logica_contrato) {
        presenca = adicionados.map(c => ({
          registro_id: Number(id),
          colaborador_id: Number(c.id),
          equipe_id: c.overrideEquipeId ? Number(c.overrideEquipeId) : (c.equipe_id ? Number(c.equipe_id) : null),
          origem: 'sistema-claude',
        }))
      } else {
        presenca = [
          ...presentesList.map(c => ({ registro_id: Number(id), colaborador_id: Number(c.id), equipe_id: c.overrideEquipeId ? Number(c.overrideEquipeId) : (c.equipe_id ? Number(c.equipe_id) : null), origem: 'sistema-claude' })),
          ...adicionados.map(c => ({ registro_id: Number(id), colaborador_id: Number(c.id), equipe_id: c.overrideEquipeId ? Number(c.overrideEquipeId) : (c.equipe_id ? Number(c.equipe_id) : null), origem: 'sistema-claude' })),
        ]
      }
      if (presenca.length > 0) {
        const { error: erColabs } = await supabase.from('f_prod_colaboradores').insert(presenca)
        if (erColabs) throw erColabs
      }

      navegar('/producao')
    } catch (e) {
      setErro(e.message || 'Erro ao salvar.')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } finally {
      setSalvando(false)
    }
  }

  // Atividade "paga por disponibilidade": o valor do dia vem do cadastro mensal da equipe (valor mensal ÷ dias de disponibilidade)
  const temDisponibilidade = itens.some(it => atividades.find(a => String(a.id) === String(it.atividade_id))?.is_disponibilidade)
  const [dispMes, setDispMes] = useState(null)
  useEffect(() => {
    if (!temDisponibilidade || !equipeId || !dataProducao) { setDispMes(null); return }
    let cancelado = false
    setDispMes(null)
    supabase.from('d_equipes_disponibilidade').select('dias_disponibilidade, valor_mensal')
      .eq('equipe_id', Number(equipeId)).eq('mes', `${dataProducao.slice(0, 7)}-01`).maybeSingle()
      .then(({ data }) => { if (!cancelado) setDispMes(data || { semCadastro: true }) })
    return () => { cancelado = true }
  }, [temDisponibilidade, equipeId, dataProducao])

  if (carregando) {
    return <div className="loading" style={{ height: '60vh' }}><div className="spinner" /> Carregando registro...</div>
  }

  function blocoDisponibilidade() {
    const estilo = { display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: '4px 20px', fontSize: 13, color: '#374151', marginTop: 6, paddingTop: 6, borderTop: '1px solid #e5e7eb' }
    const brl = v => 'R$ ' + v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    if (!equipeId) return <div style={estilo}><span>Selecione a equipe para ver o valor da disponibilidade.</span></div>
    if (!dispMes) return <div style={estilo}><span>Carregando valor da disponibilidade...</span></div>
    if (dispMes.semCadastro) return (
      <div style={{ ...estilo, color: '#c2410c' }}>
        <span>⚠ Esta equipe não tem disponibilidade cadastrada para este mês (Configurações → Atividades → Disponibilidade).</span>
      </div>
    )
    const dias = Number(dispMes.dias_disponibilidade)
    const mensal = Number(dispMes.valor_mensal)
    const valorDia = dias > 0 ? Math.round((mensal / dias) * 100) / 100 : 0
    return (
      <div style={estilo}>
        <span>Valor mensal: <strong>{brl(mensal)}</strong></span>
        <span>Dias de disponibilidade: <strong>{dias.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}</strong></span>
        <span>Valor do dia: <strong>{brl(valorDia)}</strong></span>
      </div>
    )
  }

  const logicaContrato = contrato?.logica_contrato
  // Etapas do celular: cada uma só libera "Continuar" quando os obrigatórios dela estão preenchidos
  const chavesAgora = Object.keys(calcularErros())
  const identOk = !chavesAgora.some(k => k !== 'colaboradores' && !k.startsWith('at_'))
  const ativOk = !chavesAgora.some(k => k.startsWith('at_')) && itens.length > 0

  function pickPrecoVigente(dataAlvo) {
    if (!precosUpe?.length) return null
    // Preço vigente = o de maior vigencia_inicio que seja <= dataAlvo (não depende de vigencia_fim)
    const norm = precosUpe
      .map(r => ({ ...r, _ini: r.vigencia_inicio ? new Date(r.vigencia_inicio) : null }))
      .filter(r => r._ini && !isNaN(r._ini))
      .sort((a, b) => b._ini - a._ini)
    const d = dataAlvo ? new Date(dataAlvo) : null
    if (d && !isNaN(d)) {
      const vigente = norm.find(r => r._ini <= d)
      if (vigente) return vigente
    }
    return norm[0] || null
  }

  function pickPrecoFixa(atividadeId, dataAlvo) {
    const doAtiv = precosFixa.filter(p => p.atividade_id === atividadeId)
    if (!doAtiv.length) return null
    // Mesma lógica de vigência do trigger atualizar_upe_f_prod_serv: maior
    // vigencia_inicio <= data_producao.
    const norm = doAtiv
      .map(r => ({ ...r, _ini: r.vigencia_inicio ? new Date(r.vigencia_inicio) : null }))
      .filter(r => r._ini && !isNaN(r._ini))
      .sort((a, b) => b._ini - a._ini)
    const d = dataAlvo ? new Date(dataAlvo) : null
    if (d && !isNaN(d)) {
      const vigente = norm.find(r => r._ini <= d)
      if (vigente) return vigente
    }
    return norm[0] || null
  }

  function calcularValores(item) {
    if (!item.atividade_id) return null
    const atv = atividades.find(a => String(a.id) === String(item.atividade_id))
    if (!atv) return null
    const temDadosLC = Number(item.comprimento) > 0 || Number(item.largura) > 0
    const usaLC = atv.comprimento_lagura && (temDadosLC || !item.id)
    const qtd = usaLC
      ? Number(item.largura || 0) * Number(item.comprimento || 0)
      : Number(item.quantidade || 0)
    if (qtd <= 0) return null
    let upe = Number(atv.upe) || 0
    let precoUpe = null
    if (atv.tipo_preco === 'fixo' || atv.tipo_preco === 'justificativa') {
      precoUpe = 1
      // Preço com vigência (tela de Reajuste de Preço Fixo) tem prioridade sobre
      // o valor estático de d_atividades.upe — mesma regra do trigger do banco.
      const vigente = pickPrecoFixa(atv.id, dataProducao)
      if (vigente) upe = Number(vigente.valor) || 0
    }
    else if (atv.tipo_preco === 'upe') {
      const vigente = pickPrecoVigente(dataProducao)
      if (!vigente) return null
      if (atv.tipo_lm_lv === 'LM') precoUpe = Number(vigente.upe_lm) || null
      else if (atv.tipo_lm_lv === 'LV') precoUpe = Number(vigente.upe_lv) || null
    }
    if (precoUpe === null) return null
    return { upe, precoUpe, qtd, total: upe * precoUpe * qtd }
  }

  const opcoesObras = obras.map(o => ({ valor: o.obra, label: o.localidade ? `${o.obra} — ${o.localidade}` : String(o.obra) }))
  const opcoesEquipes = equipes.map(e => ({ valor: e.id, label: e.equipe }))
  const opcoesEncarregados = colaboradores.map(c => ({
    valor: c.id, label: c.matricula_nome,
    sublabel: equipeId && String(c.equipe_id) !== String(equipeId) ? c.equipeNome : undefined,
  }))
  const opcoesRegionais = regionais.map(r => ({ valor: r.id, label: r.regional }))

  const nomeEquipeResumo = logicaContrato ? null : (equipes.find(e => String(e.id) === equipeId)?.equipe || null)
  const nomeTipoEquipeResumo = tiposEquipe.find(t => String(t.id) === tipoEquipeId)?.descricao || null
  const nomeEncarregadoResumo = colaboradores.find(c => String(c.id) === String(encarregadoId))?.matricula_nome || null
  const nomeRegionalResumo = regionais.find(r => String(r.id) === String(regionalId))?.regional || null
  const colaboradoresResumo = logicaContrato ? adicionados : [...presentesList, ...adicionados]
  const itensResumo = itens.map(it => {
    const atvSel = atividades.find(a => String(a.id) === String(it.atividade_id))
    const nome = atvSel ? (atvSel.codigo_op ? `[${atvSel.codigo_op}] ${atvSel.descricao}` : atvSel.descricao) : '-'
    const temDadosLC = Number(it.comprimento) > 0 || Number(it.largura) > 0
    const usaLC = atvSel?.comprimento_lagura && (temDadosLC || !it.id)
    const qtd = usaLC ? Number(it.largura || 0) * Number(it.comprimento || 0) : Number(it.quantidade || 0)
    const vals = calcularValores(it)
    return { nome, qtd, unidade: usaLC ? 'm²' : (atvSel?.unidade || ''), total: vals?.total ?? null }
  })
  const totalGeralResumo = itensResumo.reduce((acc, it) => acc + (it.total || 0), 0)

  return (
    <div className="pagina">
      {modoResumo && (
        <>
          <div ref={resumoRef} style={{ position: 'absolute', left: -9999, top: 0, width: 600, background: 'white', padding: 28, fontFamily: 'Arial, sans-serif', color: '#1e2a3b' }}>
            <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 2 }}>Resumo de Produção</div>
            <div style={{ fontSize: 13, color: '#6b7280', marginBottom: 18 }}>{contrato?.descricao} — Lançamento #{id}</div>

            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, marginBottom: 18 }}>
              <tbody>
                <tr><td style={{ padding: '4px 0', color: '#6b7280', width: 140 }}>Data</td><td style={{ padding: '4px 0', fontWeight: 600 }}>{fmtDataBR(dataProducao)}</td></tr>
                {nomeTipoEquipeResumo && <tr><td style={{ padding: '4px 0', color: '#6b7280' }}>Tipo de Equipe</td><td style={{ padding: '4px 0', fontWeight: 600 }}>{nomeTipoEquipeResumo}</td></tr>}
                {nomeEquipeResumo && <tr><td style={{ padding: '4px 0', color: '#6b7280' }}>Equipe</td><td style={{ padding: '4px 0', fontWeight: 600 }}>{nomeEquipeResumo}</td></tr>}
                {nomeEncarregadoResumo && <tr><td style={{ padding: '4px 0', color: '#6b7280' }}>Encarregado</td><td style={{ padding: '4px 0', fontWeight: 600 }}>{nomeEncarregadoResumo}</td></tr>}
                {obraId && <tr><td style={{ padding: '4px 0', color: '#6b7280' }}>Obra</td><td style={{ padding: '4px 0', fontWeight: 600 }}>{obraId}</td></tr>}
                {nomeRegionalResumo && <tr><td style={{ padding: '4px 0', color: '#6b7280' }}>Regional</td><td style={{ padding: '4px 0', fontWeight: 600 }}>{nomeRegionalResumo}</td></tr>}
              </tbody>
            </table>

            <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 8, borderBottom: '2px solid #1a56db', paddingBottom: 4 }}>Atividades Executadas</div>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, marginBottom: 18 }}>
              <thead>
                <tr><th style={{ textAlign: 'left', padding: '4px 0', color: '#6b7280' }}>Atividade</th><th style={{ textAlign: 'right', padding: '4px 0', color: '#6b7280' }}>Qtd</th><th style={{ textAlign: 'right', padding: '4px 0', color: '#6b7280' }}>Valor</th></tr>
              </thead>
              <tbody>
                {itensResumo.map((it, i) => (
                  <tr key={i} style={{ borderTop: '1px solid #f3f4f6' }}>
                    <td style={{ padding: '5px 0' }}>{it.nome}</td>
                    <td style={{ padding: '5px 0', textAlign: 'right' }}>{it.qtd.toLocaleString('pt-BR')}{it.unidade ? ` ${it.unidade}` : ''}</td>
                    <td style={{ padding: '5px 0', textAlign: 'right', fontWeight: 600 }}>{it.total != null ? `R$ ${it.total.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '-'}</td>
                  </tr>
                ))}
              </tbody>
              {totalGeralResumo > 0 && (
                <tfoot>
                  <tr style={{ borderTop: '2px solid #1a56db' }}>
                    <td colSpan={2} style={{ padding: '6px 0', textAlign: 'right', fontWeight: 700 }}>Total</td>
                    <td style={{ padding: '6px 0', textAlign: 'right', fontWeight: 700 }}>R$ {totalGeralResumo.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                  </tr>
                </tfoot>
              )}
            </table>

            <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 8, borderBottom: '2px solid #1a56db', paddingBottom: 4 }}>
              Colaboradores Presentes ({colaboradoresResumo.length})
            </div>
            <div style={{ fontSize: 13, lineHeight: 1.6 }}>
              {colaboradoresResumo.length === 0 ? '—' : colaboradoresResumo.map(c => c.matricula_nome).join(' • ')}
            </div>

            <div style={{ marginTop: 24, fontSize: 11, color: '#9ca3af' }}>
              Gerado em {new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })} — Sistema Produção
            </div>
          </div>

          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 3000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
            <div style={{ background: 'white', borderRadius: 10, padding: 20, maxWidth: 460, width: '100%', boxShadow: '0 8px 32px rgba(0,0,0,0.25)' }}>
              <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 14 }}>
                {modoPdf ? 'Resumo em PDF' : 'Resumo em imagem'} — Lançamento #{id}
              </div>
              {gerandoImagem ? (
                <div className="loading" style={{ height: 160 }}><div className="spinner" /> Gerando {modoPdf ? 'PDF' : 'imagem'}...</div>
              ) : (
                <img src={imagemUrl} alt="Resumo de produção" style={{ width: '100%', borderRadius: 6, border: '1px solid #e5e7eb', marginBottom: 14 }} />
              )}
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button className="btn btn-secundario" onClick={() => navegar('/producao')}>Fechar</button>
                {!gerandoImagem && (
                  modoPdf ? (
                    <button className="btn btn-primario" onClick={baixarPdf}>⬇ Baixar PDF</button>
                  ) : (
                    <>
                      <button className="btn btn-secundario" onClick={baixarImagem}>⬇ Baixar</button>
                      <button className="btn btn-primario" onClick={compartilharImagem}>📤 Compartilhar</button>
                    </>
                  )
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {modalMeta && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ background: 'white', borderRadius: 10, padding: 24, maxWidth: 680, width: '100%', maxHeight: '80vh', display: 'flex', flexDirection: 'column', boxShadow: '0 8px 32px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <span style={{ fontWeight: 600, fontSize: 15 }}>
                {modalMeta === 'registro' ? 'Metadados — Identificação' : 'Metadados — Atividades'}
              </span>
              <button type="button" onClick={() => setModalMeta(null)}
                style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: '#6b7280', lineHeight: 1 }}>×</button>
            </div>
            <div style={{ overflowY: 'auto', flex: 1 }}>
              {modalMeta === 'registro' ? (
                Object.keys(metaRegistro).length === 0
                  ? <p style={{ color: '#6b7280', fontSize: 13 }}>Nenhum metadado armazenado.</p>
                  : <MetaTabela dados={metaRegistro} />
              ) : (
                itens.length === 0
                  ? <p style={{ color: '#6b7280', fontSize: 13 }}>Nenhuma atividade.</p>
                  : itens.map((it, idx) => (
                    <div key={idx} style={{ marginBottom: 16 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 6 }}>
                        Atividade #{idx + 1}{it.atividade_id ? ` — ID ${it.atividade_id}` : ''}
                      </div>
                      {Object.keys(it.meta || {}).length === 0
                        ? <p style={{ color: '#9ca3af', fontSize: 12, margin: 0 }}>Sem metadados.</p>
                        : <MetaTabela dados={it.meta} />
                      }
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}

      {dialogTroca && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: 'white', borderRadius: 10, padding: 28, maxWidth: 400, width: '90%', boxShadow: '0 8px 32px rgba(0,0,0,0.2)' }}>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>Alterar equipe do colaborador</div>
            <p style={{ fontSize: 13, color: '#374151', marginBottom: 4 }}>
              <strong>{dialogTroca.nomeColab}</strong>
            </p>
            <p style={{ fontSize: 13, color: '#6b7280', marginBottom: 20 }}>
              Nova equipe: <strong style={{ color: '#1a56db' }}>{dialogTroca.nomeEquipe}</strong>
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button className="btn btn-primario" onClick={() => confirmarTrocaEquipe(false)}>
                Somente neste lançamento
              </button>
              <button className="btn btn-sucesso" onClick={() => confirmarTrocaEquipe(true)}>
                Salvar permanentemente (atualiza o cadastro)
              </button>
              <button className="btn btn-secundario" onClick={() => setDialogTroca(null)}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="pagina-header">
        <h1 className="pagina-titulo">{soLeitura ? 'Visualizar' : 'Editar'} Lançamento #{id}</h1>
        <div style={{ display: 'flex', gap: 8 }}>
          {soLeitura && !doApp && (
            <button className="btn btn-primario" onClick={() => navegar(`/producao/${id}/editar`)}>
              Editar
            </button>
          )}
          <button className="btn btn-secundario" onClick={() => navegar('/producao')}>← Voltar</button>
        </div>
      </div>

      {erro && <div className="alerta alerta-erro">{erro}</div>}

      <OrigemCampo registroId={id} />
      {doApp && (
        <div className="alerta" style={{ background: '#fef3c7', color: '#92400e', marginBottom: 16 }}>
          Vindo do app de campo: não pode ser editado. Para corrigir, exclua o lançamento (saem todos os do mesmo turno),
          corrija na Aprovação e lance de novo.
        </div>
      )}

      {(() => {
        const colabDisponivel = !!((logicaContrato && tipoEquipeId) || (colaboradores.length > 0 && equipeId))
        const totalColabs = logicaContrato ? adicionados.length : (presentesList.length + adicionados.length)
        const abas = [
          { id: 'identificacao', icone: '📋', rotulo: 'Identificação', ativa: true },
          { id: 'atividades', icone: '🛠️', rotulo: 'Atividades', ativa: identOk || soLeitura, qtd: itens.length },
          { id: 'colaboradores', icone: '👷', rotulo: 'Colaboradores', ativa: colabDisponivel && ((identOk && ativOk) || soLeitura), qtd: totalColabs },
        ]
        return (
          <div className="abas-lancamento">
            {abas.map(a => (
              <button key={a.id} type="button" disabled={!a.ativa} onClick={() => irParaAba(a.id)}
                className={`aba-btn${aba === a.id ? ' ativa' : ''}${abaTemErro(a.id) ? ' com-erro' : ''}`}>
                <span className="aba-icone">{a.icone}</span>
                <span className="aba-rotulo">{a.rotulo}</span>
                {a.ativa && a.qtd > 0 && <span className="aba-qtd">{a.qtd}</span>}
              </button>
            ))}
          </div>
        )
      })()}

      <form className="form-lancamento" data-aba={aba} onSubmit={soLeitura ? e => e.preventDefault() : salvar}
        style={soLeitura ? { pointerEvents: 'none', opacity: 0.8 } : undefined}>
        {/* Identificação */}
        <div className="card sec-identificacao">
          <div className="card-titulo" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            Identificação
          </div>
          <div className="campos-grid">
            <div className="campo-grupo">
              <label className="campo-label">Data da Produção <span className="obrigatorio">*</span></label>
              <input type="date" className={`campo-input${errosCampos.data ? ' erro' : ''}`}
                value={dataProducao} onChange={e => setDataProducao(e.target.value)} />
              {errosCampos.data && <div className="campo-erro-msg">{errosCampos.data}</div>}
            </div>

            <div className="campo-grupo">
              <label className="campo-label">Contrato</label>
              <input type="text" className="campo-input" value={contrato?.descricao || ''} readOnly
                style={{ background: '#f9fafb', cursor: 'not-allowed' }} />
            </div>

            <div className="campo-grupo">
              <label className="campo-label">Tipo de Equipe</label>
              <input type="text" className="campo-input"
                value={tiposEquipe.find(t => String(t.id) === tipoEquipeId)?.descricao || ''} readOnly
                style={{ background: '#f9fafb', cursor: 'not-allowed' }} />
            </div>

            </div>

          {camposRegistro.length > 0 && (
            <>
              <div className="secao-titulo">Dados Adicionais do Registro</div>
              <div className="campos-grid">
                {camposRegistro.map(c => {
                  const nome = c.config_campos.nome
                  if (nome === 'equipe' || nome === 'equipe_id') return (
                    <div key={c.id} className="campo-grupo">
                      <label className="campo-label">Equipe {c.obrigatorio && <span className="obrigatorio">*</span>}</label>
                      <SelectPesquisavel opcoes={opcoesEquipes} valor={equipeId}
                        onChange={handleEquipeChange} placeholder="Pesquise a equipe..."
                        disabled={opcoesEquipes.length === 0} erro={errosCampos.equipe} />
                    </div>
                  )
                  if (nome === 'obra_id') return (
                    <div key={c.id} className="campo-grupo">
                      <label className="campo-label">Obra {c.obrigatorio && <span className="obrigatorio">*</span>}</label>
                      <SelectPesquisavel opcoes={opcoesObras} valor={obraId}
                        onChange={v => setObraId(v)} placeholder="Pesquise a obra..."
                        disabled={opcoesObras.length === 0} erro={errosCampos.obra_id} />
                    </div>
                  )
                  if (nome === 'encarregado_id') return (
                    <div key={c.id} className="campo-grupo">
                      <label className="campo-label">Encarregado {c.obrigatorio && <span className="obrigatorio">*</span>}</label>
                      <SelectPesquisavel opcoes={opcoesEncarregados} valor={encarregadoId}
                        onChange={v => setEncarregadoId(v)} placeholder="Pesquise o encarregado..."
                        erro={errosCampos.encarregado_id} />
                    </div>
                  )
                  if (nome === 'regional_id') return (
                    <div key={c.id} className="campo-grupo">
                      <label className="campo-label">Regional {c.obrigatorio && <span className="obrigatorio">*</span>}</label>
                      <SelectPesquisavel opcoes={opcoesRegionais} valor={regionalId}
                        onChange={v => setRegionalId(v)} placeholder="Pesquise a regional..."
                        erro={errosCampos.regional_id} />
                    </div>
                  )
                  return (
                    <CampoDinamico key={c.id} campo={c} valor={metaRegistro[nome]}
                      onChange={alterarMetaRegistro} erro={errosCampos[`reg_${nome}`]} />
                  )
                })}
              </div>
            </>
          )}
        </div>

        {!soLeitura && (
          <div className="continuar-wrap sec-identificacao">
            {!identOk && <div className="continuar-dica">Preencha os campos obrigatórios (*) para continuar.</div>}
            <button type="button" className="btn btn-primario" disabled={!identOk} onClick={() => irParaAba('atividades')}>Continuar →</button>
          </div>
        )}

        {/* Atividades */}
        <div className="card sec-atividades">
          <div className="card-titulo" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            Atividades Executadas
          </div>
          {soLeitura ? (
            <div className="tabela-container" style={{ marginTop: 8 }}>
              <table className="tabela">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Atividade</th>
                    <th style={{ textAlign: 'right' }}>Quantidade</th>
                    <th style={{ textAlign: 'right' }}>UPE</th>
                    <th style={{ textAlign: 'right' }}>Preço UPE</th>
                    <th style={{ textAlign: 'right' }}>Valor Estimado</th>
                  </tr>
                </thead>
                <tbody>
                  {itens.map((item, idx) => {
                    const atvSel = atividades.find(a => String(a.id) === String(item.atividade_id))
                    const temDadosLC = Number(item.comprimento) > 0 || Number(item.largura) > 0
                    const usaLC = atvSel?.comprimento_lagura && (temDadosLC || !item.id)
                    const qtd = usaLC
                      ? Number(item.largura || 0) * Number(item.comprimento || 0)
                      : Number(item.quantidade || 0)
                    const vals = calcularValores(item)
                    const nomeAtv = atvSel
                      ? (atvSel.codigo_op ? `[${atvSel.codigo_op}] ${atvSel.descricao}` : atvSel.descricao)
                      : '-'
                    return (
                      <tr key={idx}>
                        <td>{idx + 1}</td>
                        <td>{nomeAtv}</td>
                        <td style={{ textAlign: 'right' }}>
                          {usaLC
                            ? `${Number(item.comprimento || 0).toLocaleString('pt-BR')} × ${Number(item.largura || 0).toLocaleString('pt-BR')} = ${qtd.toLocaleString('pt-BR')} m²`
                            : qtd.toLocaleString('pt-BR')}
                        </td>
                        <td style={{ textAlign: 'right' }}>{vals ? vals.upe.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 6 }) : '-'}</td>
                        <td style={{ textAlign: 'right' }}>{vals ? `R$ ${vals.precoUpe.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '-'}</td>
                        <td style={{ textAlign: 'right', fontWeight: 500 }}>{vals ? `R$ ${vals.total.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '-'}</td>
                      </tr>
                    )
                  })}
                </tbody>
                {itens.length > 1 && (() => {
                  const totalGeral = itens.reduce((acc, item) => {
                    const vals = calcularValores(item)
                    return acc + (vals ? vals.total : 0)
                  }, 0)
                  return totalGeral > 0 ? (
                    <tfoot>
                      <tr>
                        <td colSpan={5} style={{ textAlign: 'right', fontWeight: 600, color: '#374151' }}>Total</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>R$ {totalGeral.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                      </tr>
                    </tfoot>
                  ) : null
                })()}
              </table>
            </div>
          ) : (
            <>
              {subestacaoInfo && (
                <p style={{ fontSize: 12, color: '#6b7280', marginTop: -4, marginBottom: 12 }}>
                  Atividades filtradas pelo porte/tipo da subestação selecionada (porte {subestacaoInfo.porte}, tipo {subestacaoInfo.tipo}).
                </p>
              )}
              {itens.map((item, idx) => {
                const codigosPermitidos = subestacaoInfo
                  ? new Set([
                      CODIGO_ROCAGEM_POR_PORTE[subestacaoInfo.porte],
                      CODIGO_CAPINA_POR_TIPO[subestacaoInfo.tipo],
                      CODIGO_EM_ANDAMENTO,
                    ].filter(Boolean))
                  : null
                const atividadesParaEscolha = codigosPermitidos
                  ? atividades.filter(a => codigosPermitidos.has(a.codigo_op) || a.tipo_preco === 'justificativa')
                  : atividades
                const opcoesAtividades = atividadesParaEscolha.map(a => ({
                  valor: a.id,
                  label: a.codigo_op ? `[${a.codigo_op}] ${a.descricao}` : a.descricao,
                })).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'))
                const atvSel = atividades.find(a => String(a.id) === String(item.atividade_id))
                const temDadosLC = Number(item.comprimento) > 0 || Number(item.largura) > 0
                const usaLC = atvSel?.comprimento_lagura && (temDadosLC || !item.id)
                return (
                  <div key={idx} className="atividade-item">
                    <div className="atividade-item-header">
                      <span className="atividade-numero">#{idx + 1}</span>
                      {itens.length > 1 && (
                        <button type="button" className="btn btn-perigo"
                          style={{ padding: '4px 10px', fontSize: 12 }}
                          onClick={() => removerAtividade(idx)}>Remover</button>
                      )}
                    </div>
                    <div className="campos-grid">
                      <div className="campo-grupo" style={{ gridColumn: 'span 2' }}>
                        <label className="campo-label">Atividade <span className="obrigatorio">*</span></label>
                        <SelectPesquisavel opcoes={opcoesAtividades} valor={item.atividade_id}
                          onChange={v => alterarItemAtividade(idx, 'atividade_id', v)}
                          placeholder="Pesquise a atividade..."
                          erro={errosCampos[`at_${idx}_atividade`]} />
                      </div>
                      {usaLC ? (
                        <>
                          <div className="campo-grupo">
                            <label className="campo-label">Largura (m) <span className="obrigatorio">*</span></label>
                            <input type="number" step="0.000001" min="0"
                              className={`campo-input${errosCampos[`at_${idx}_qtd`] ? ' erro' : ''}`}
                              value={item.largura}
                              onChange={e => alterarItemAtividade(idx, 'largura', e.target.value)} placeholder="0" />
                          </div>
                          <div className="campo-grupo">
                            <label className="campo-label">Comprimento (m) <span className="obrigatorio">*</span></label>
                            <input type="number" step="0.000001" min="0"
                              className={`campo-input${errosCampos[`at_${idx}_qtd`] ? ' erro' : ''}`}
                              value={item.comprimento}
                              onChange={e => alterarItemAtividade(idx, 'comprimento', e.target.value)} placeholder="0" />
                          </div>
                          <div className="campo-grupo">
                            <label className="campo-label">Quantidade (m²)</label>
                            <input type="number" className="campo-input" readOnly
                              value={(Number(item.largura || 0) * Number(item.comprimento || 0)) || ''} />
                          </div>
                          {errosCampos[`at_${idx}_qtd`] && <div className="campo-erro-msg" style={{ gridColumn: 'span 2' }}>{errosCampos[`at_${idx}_qtd`]}</div>}
                        </>
                      ) : (
                        <div className="campo-grupo">
                          <label className="campo-label">Quantidade <span className="obrigatorio">*</span></label>
                          <input type="number" step="0.000001" min="0"
                            className={`campo-input${errosCampos[`at_${idx}_qtd`] ? ' erro' : ''}`}
                          readOnly={!!atvSel?.is_disponibilidade}
                          title={atvSel?.is_disponibilidade ? 'Disponibilidade vale 1 dia: o dia é a data da produção' : undefined}
                            value={item.quantidade} onChange={e => alterarItemAtividade(idx, 'quantidade', e.target.value)} />
                          {errosCampos[`at_${idx}_qtd`] && <div className="campo-erro-msg">{errosCampos[`at_${idx}_qtd`]}</div>}
                        </div>
                      )}
                      {camposAtividade.filter(c => !['comprimento', 'largura'].includes(c.config_campos.nome)).map(c => c.config_campos.nome === 'obra_id' ? (
                        <div key={c.id} className="campo-grupo">
                          <label className="campo-label">Obra {c.obrigatorio && <span className="obrigatorio">*</span>}</label>
                          <SelectPesquisavel opcoes={opcoesObras} valor={item.meta.obra_id ? String(item.meta.obra_id) : ''}
                            onChange={v => { alterarMetaAtividade(idx, 'obra_id', v); if (v && item.meta.os) alterarMetaAtividade(idx, 'os', '') }}
                            placeholder="Pesquise a obra..." disabled={opcoesObras.length === 0} erro={errosCampos[`at_${idx}_obra_id`]} />
                        </div>
                      ) : (
                        <CampoDinamico key={c.id} campo={c} valor={item.meta[c.config_campos.nome]}
                          onChange={(nome, valor) => { alterarMetaAtividade(idx, nome, valor); if (nome === 'os' && valor && item.meta.obra_id) alterarMetaAtividade(idx, 'obra_id', '') }}
                          erro={errosCampos[`at_${idx}_${c.config_campos.nome}`]} />
                      ))}
                    </div>
                    {(() => {
                      const fix = v => v ? String(v).replace(',', '.') : null
                      const lat1 = fix(item.meta?.latitude_inicial), lng1 = fix(item.meta?.longitude_inicial)
                      const lat2 = fix(item.meta?.latitude_final),  lng2 = fix(item.meta?.longitude_final)
                      if (!lat1 && !lat2) return null
                      let distancia = null
                      if (lat1 && lng1 && lat2 && lng2) {
                        const R = 6371000
                        const toRad = d => d * Math.PI / 180
                        const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1)
                        const a = Math.sin(dLat/2)**2 + Math.cos(toRad(+lat1)) * Math.cos(toRad(+lat2)) * Math.sin(dLng/2)**2
                        const m = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a))
                        distancia = m >= 1000 ? `${(m/1000).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} km` : `${Math.round(m)} m`
                      }
                      return (
                        <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          {lat1 && lng1 && <BotaoCoordsMap lat={lat1} lng={lng1} label="Ponto Inicial" />}
                          {lat2 && lng2 && <BotaoCoordsMap lat={lat2} lng={lng2} label="Ponto Final" />}
                          {distancia && (
                            <span style={{ fontSize: 12, color: '#6b7280' }} title={`Inicial: ${lat1},${lng1} | Final: ${lat2},${lng2}`}>
                              ↔ {distancia} (linha reta)
                            </span>
                          )}
                        </div>
                      )
                    })()}
                    {(() => {
                      if (atividades.find(x => String(x.id) === String(item.atividade_id))?.is_disponibilidade) return blocoDisponibilidade()
                    const vals = calcularValores(item)
                      return vals !== null ? (
                        <div className="atividade-totais" style={{ display: 'flex', justifyContent: 'flex-end', gap: 20, fontSize: 13, color: '#374151', marginTop: 6, paddingTop: 6, borderTop: '1px solid #e5e7eb' }}>
                          <span>UPE: <strong>{vals.upe.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 6 })}</strong></span>
                          <span>Preço UPE: <strong>R$ {vals.precoUpe.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></span>
                          <span>Valor estimado: <strong>R$ {vals.total.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></span>
                        </div>
                      ) : null
                    })()}
                  </div>
                )
              })}
              <button type="button" className="btn btn-secundario" onClick={adicionarAtividade}>+ Adicionar Atividade</button>
            </>
          )}
        </div>

        {!soLeitura && (
          <div className="continuar-wrap sec-atividades">
            {!ativOk && <div className="continuar-dica">Preencha a atividade e a quantidade para continuar.</div>}
            <button type="button" className="btn btn-primario" disabled={!ativOk} onClick={() => irParaAba('colaboradores')}>Continuar →</button>
          </div>
        )}

        {/* Colaboradores */}
        {((logicaContrato && tipoEquipeId) || (colaboradores.length > 0 && equipeId)) && (
          <div className="card sec-colaboradores">
            <div className="card-titulo">Colaboradores Presentes</div>
            {errosCampos.colaboradores && <div className="campo-erro-msg" style={{ marginBottom: 10 }}>{errosCampos.colaboradores}</div>}

            {logicaContrato ? (
              <>
                <div className="colab-add" style={{ display: 'flex', gap: 8, marginBottom: 12, alignItems: 'flex-end' }}>
                  <div style={{ flex: 1 }}>
                    <label className="campo-label">Adicionar equipe completa</label>
                    <SelectPesquisavel
                      opcoes={equipesContrato.map(e => ({ valor: e.id, label: e.equipe }))}
                      valor={equipeParaAdicionar}
                      onChange={setEquipeParaAdicionar}
                      placeholder="Selecione a equipe..."
                    />
                  </div>
                  <button type="button" className="btn btn-secundario" style={{ flexShrink: 0 }}
                    onClick={adicionarPorEquipe} disabled={!equipeParaAdicionar}>
                    + Adicionar todos
                  </button>
                </div>

                {adicionados.length === 0 ? (
                  <p style={{ color: '#6b7280', fontSize: 13, marginBottom: 12 }}>Nenhum colaborador adicionado.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
                    {adicionados.map(c => (
                      <div key={c.id} className="colab-linha" style={{ padding: '8px 12px', borderRadius: 6, background: '#f0f9ff', display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.matricula_nome}</span>
                        <span style={{ fontSize: 12, color: '#6b7280', whiteSpace: 'nowrap', flexShrink: 0 }}>Equipe no dia:</span>
                        <select
                          className="campo-select"
                          style={{ fontSize: 12, padding: '4px 8px', width: 160, flexShrink: 0 }}
                          value={c.overrideEquipeId ?? String(c.equipe_id ?? '')}
                          onChange={e => solicitarTrocaEquipe(c, e.target.value)}
                        >
                          {equipesContrato.map(e => <option key={e.id} value={e.id}>{e.equipe}</option>)}
                        </select>
                        {!soLeitura && (
                          <button type="button" className="btn btn-secundario"
                            style={{ padding: '3px 10px', fontSize: 12, flexShrink: 0 }}
                            onClick={() => removerAdicionado(c.id)}>× Remover</button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {!soLeitura && <div className="colab-add" style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                  <div style={{ flex: 1 }}>
                    <label className="campo-label">Adicionar colaborador individual</label>
                    <SelectPesquisavel
                      opcoes={colaboradoresNaoAdicionados.map(c => ({ valor: c.id, label: c.matricula_nome, sublabel: c.equipeNome }))}
                      valor={selectExternoId}
                      onChange={setSelectExternoId}
                      placeholder="Pesquise o colaborador..."
                    />
                  </div>
                  <button type="button" className="btn btn-secundario" style={{ flexShrink: 0 }}
                    onClick={adicionarIndividual} disabled={!selectExternoId}>
                    + Adicionar
                  </button>
                </div>}
              </>
            ) : (
              <>
                <div className="secao-titulo" style={{ marginTop: 0 }}>
                  Equipe: {equipes.find(e => String(e.id) === equipeId)?.equipe || ''}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
                  {presentesList.map(c => (
                    <div key={c.id} className="colab-linha" style={{ padding: '8px 12px', borderRadius: 6, background: '#f0f9ff', display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.matricula_nome}</span>
                      <span style={{ fontSize: 12, color: '#6b7280', whiteSpace: 'nowrap', flexShrink: 0 }}>Equipe no dia:</span>
                      <select
                        className="campo-select"
                        style={{ fontSize: 12, padding: '4px 8px', width: 160, flexShrink: 0 }}
                        value={c.overrideEquipeId ?? String(c.equipe_id ?? '')}
                        onChange={e => solicitarTrocaEquipe(c, e.target.value)}
                      >
                        {equipesContrato.map(e => <option key={e.id} value={e.id}>{e.equipe}</option>)}
                      </select>
                      {!soLeitura && <button type="button" className="btn btn-secundario"
                        style={{ padding: '3px 10px', fontSize: 12 }}
                        onClick={() => removerPresente(c.id)}>× Remover</button>}
                    </div>
                  ))}
                  {adicionados.map(c => (
                    <div key={c.id} className="colab-linha" style={{ padding: '8px 12px', borderRadius: 6, background: '#f9fafb', display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.matricula_nome}</span>
                      <span style={{ fontSize: 12, color: '#6b7280', whiteSpace: 'nowrap', flexShrink: 0 }}>Equipe no dia:</span>
                      <select
                        className="campo-select"
                        style={{ fontSize: 12, padding: '4px 8px', width: 160, flexShrink: 0 }}
                        value={c.overrideEquipeId ?? String(c.equipe_id ?? '')}
                        onChange={e => solicitarTrocaEquipe(c, e.target.value)}
                      >
                        {equipesContrato.map(e => <option key={e.id} value={e.id}>{e.equipe}</option>)}
                      </select>
                      {!soLeitura && <button type="button" className="btn btn-secundario"
                        style={{ padding: '3px 10px', fontSize: 12 }}
                        onClick={() => removerAdicionado(c.id)}>× Remover</button>}
                    </div>
                  ))}
                </div>

                {!soLeitura && <div className="colab-add" style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                  <div style={{ flex: 1 }}>
                    <label className="campo-label">Adicionar colaborador</label>
                    <SelectPesquisavel
                      opcoes={colaboradoresDisponiveis.map(c => ({ valor: c.id, label: c.matricula_nome, sublabel: c.equipeNome }))}
                      valor={selectExternoId}
                      onChange={setSelectExternoId}
                      placeholder="Pesquise colaborador..."
                    />
                  </div>
                  <button type="button" className="btn btn-secundario" style={{ flexShrink: 0 }}
                    onClick={adicionarExterno} disabled={!selectExternoId}>
                    + Adicionar
                  </button>
                </div>}
              </>
            )}
          </div>
        )}

        {/* Anexos do lançamento (SharePoint). O card reabilita cliques (pointer-events) mesmo no modo Visualizar. */}
        <div className="card sec-colaboradores" style={{ pointerEvents: 'auto' }}>
          <div className="card-titulo">Anexos</div>
          <GaleriaFotos registroId={id} editavel={!soLeitura} />
        </div>

        {!soLeitura && (
          <div className="form-rodape">
            <button type="button" className="btn btn-secundario" onClick={() => navegar('/producao')}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-sucesso" disabled={salvando}>
              {salvando ? <><div className="spinner" style={{ borderTopColor: 'white' }} /> Salvando...</> : '✓ Salvar Alterações'}
            </button>
          </div>
        )}
      </form>
    </div>
  )
}
