import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../supabaseClient'
import { useAuth } from '../../hooks/useAuth'
import { useCamposDinamicos } from '../../hooks/useCamposDinamicos'
import CampoDinamico from '../../components/CampoDinamico'
import { errosDaPlaca } from '../../utils/placa'
import { separarObra, errosOsOuObra, errosOsOuObraRegistro } from '../../utils/obraAtividade'
import BotaoCoordsMap from '../../components/BotaoCoordsMap'
import SelectPesquisavel from '../../components/SelectPesquisavel'
import { verificarDiaDisponibilidade } from '../../utils/disponibilidade'
import { enviarAnexoRegistro, tipoAnexo, MAX_ARQUIVO } from '../../utils/anexosFotos'
import VisualizadorAnexos from '../../components/VisualizadorAnexos'

const MAX_ANEXOS = 10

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

export default function NovoRegistro() {
  const navegar = useNavigate()
  const { usuario } = useAuth()

  const [contratos, setContratos] = useState([])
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
  const [contrato, setContrato] = useState(null)
  const [tipoEquipeId, setTipoEquipeId] = useState('')
  const [equipeId, setEquipeId] = useState('')
  const [obraId, setObraId] = useState('')
  const [encarregadoId, setEncarregadoId] = useState('')
  const [regionalId, setRegionalId] = useState('')
  const [dataProducao, setDataProducao] = useState('')
  const hoje = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().split('T')[0]
  const [metaRegistro, setMetaRegistro] = useState({})

  const [itens, setItens] = useState([{ atividade_id: '', quantidade: '', largura: '', comprimento: '', meta: {} }])
  const [subestacaoInfo, setSubestacaoInfo] = useState(null) // { porte, tipo } da subestação selecionada, se houver

  // logica_contrato = false: lista da equipe (auto-preenchida) + externos adicionados
  const [presentesList, setPresentesList] = useState([])
  const [adicionados, setAdicionados] = useState([])
  const [selectExternoId, setSelectExternoId] = useState('')

  // logica_contrato = true: lista de presentes com override de equipe + adição por equipe
  const [equipeParaAdicionar, setEquipeParaAdicionar] = useState('')
  const [dialogTroca, setDialogTroca] = useState(null) // { colabId, novaEquipeId, nomeColab, nomeEquipe }

  const [salvando, setSalvando] = useState(false)
  const [anexos, setAnexos] = useState([]) // [{ chave, arquivo, url? }] — vão para o SharePoint ao salvar (url = prévia local de foto/PDF)
  const [anexoAberto, setAnexoAberto] = useState(null) // índice em anexosVisiveis
  const [erro, setErro] = useState('')
  const anexosVisiveis = anexos.filter(a => a.url)

  function adicionarAnexos(e) {
    const escolhidos = Array.from(e.target.files || [])
    e.target.value = ''
    const vagas = MAX_ANEXOS - anexos.length
    if (escolhidos.length > vagas) setErro(`Máximo de ${MAX_ANEXOS} anexos por lançamento.`)
    const novos = []
    for (const f of escolhidos.slice(0, Math.max(0, vagas))) {
      if (f.size > MAX_ARQUIVO) { setErro(`"${f.name}" passa de ${MAX_ARQUIVO / 1024 / 1024} MB.`); continue }
      // link local para abrir no visualizador (foto/PDF são exibidos; os outros tipos mostram o botão Baixar)
      novos.push({ chave: crypto.randomUUID(), arquivo: f, url: URL.createObjectURL(f) })
    }
    setAnexos(atual => [...atual, ...novos])
  }
  function removerAnexo(chave) {
    setAnexos(atual => {
      const a = atual.find(x => x.chave === chave)
      if (a?.url) URL.revokeObjectURL(a.url)
      return atual.filter(x => x.chave !== chave)
    })
  }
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

  const { campos: camposRegistro } = useCamposDinamicos(contratoId, tipoEquipeId, 'registro')
  const { campos: camposAtividade } = useCamposDinamicos(contratoId, tipoEquipeId, 'atividade')

  // logica=false: colabs de outras equipes disponíveis para adicionar
  const colaboradoresDisponiveis = colaboradores
    .filter(c => String(c.equipe_id) !== String(equipeId))
    .filter(c => !adicionados.some(a => String(a.id) === String(c.id)))
    .filter(c => !presentesList.some(p => String(p.id) === String(c.id)))

  // logica=true: todos os colabs do contrato ainda não adicionados
  const colaboradoresNaoAdicionados = colaboradores
    .filter(c => !adicionados.some(a => String(a.id) === String(c.id)))

  useEffect(() => {
    supabase.from('d_contratos').select('*').eq('ativo', true).order('descricao').then(({ data }) => setContratos(data || []))
    supabase.from('d_regional').select('*').order('regional').then(({ data }) => setRegionais(data || []))
  }, [])

  useEffect(() => {
    if (!contratoId) {
      setContrato(null); setTiposEquipe([]); setEquipes([])
      setAtividades([]); setColaboradores([]); setEquipesContrato([])
      setTipoEquipeId(''); setEquipeId(''); setPrecosUpe([])
      setPresentesList([]); setAdicionados([]); setSelectExternoId(''); setEquipeParaAdicionar('')
      return
    }
    const c = contratos.find(c => String(c.id) === String(contratoId))
    setContrato(c || null)
    setTipoEquipeId(''); setEquipeId(''); setObraId('')
    setAtividades([]); setObras([]); setColaboradores([]); setEquipesContrato([])
    setPresentesList([]); setAdicionados([]); setSelectExternoId(''); setEquipeParaAdicionar('')

    supabase
      .from('d_obras').select('obra, localidade')
      .eq('contrato_id', contratoId).order('obra')
      .then(({ data }) => setObras(data || []))

    supabase
      .from('d_contratos_preco_upe').select('upe_lm, upe_lv, vigencia_inicio')
      .eq('contrato_id', contratoId)
      .then(({ data }) => setPrecosUpe(data || []))

    supabase
      .from('d_equipes').select('tipo_equipe_id, d_tipo_equipe(id, descricao)')
      .eq('contrato_id', contratoParaEquipes(contratoId)).eq('is_ativo', true)
      .then(({ data }) => {
        const vistos = new Set()
        const tipos = (data || [])
          .filter(e => { if (vistos.has(e.tipo_equipe_id)) return false; vistos.add(e.tipo_equipe_id); return true })
          .map(e => e.d_tipo_equipe).filter(Boolean)
        setTiposEquipe(tipos)
      })
  }, [contratoId, contratos])

  useEffect(() => {
    if (!tipoEquipeId || !contratoId) { setEquipes([]); setAtividades([]); return }

    supabase.from('d_equipes').select('id, equipe')
      .eq('contrato_id', contratoParaEquipes(contratoId)).eq('tipo_equipe_id', tipoEquipeId).eq('is_ativo', true).order('equipe')
      .then(({ data }) => setEquipes(data || []))

    async function carregarAtividades() {
      const { data: te } = await supabase
        .from('d_tipo_equipe').select('grupo_atividades').eq('id', tipoEquipeId).single()
      const grupoAtiv = te?.grupo_atividades

      const campos = 'id, codigo_op, descricao, unidade, tipo_preco, upe, tipo_lm_lv, comprimento_lagura, is_disponibilidade'

      // contrato_id = contratoId  OU  contrato_id IS NULL (aparecem para todos)
      if (!contratoId) { setAtividades([]); return }
      let q = supabase.from('d_atividades').select(campos)
        .or(`contrato_id.eq.${Number(contratoId)},contrato_id.is.null`)
        .order('descricao')
      q = grupoAtiv != null
        ? q.or(`tipo_equipe_id.is.null,tipo_equipe_id.eq.0,tipo_equipe_id.eq.${grupoAtiv}`)
        : q.or(`tipo_equipe_id.is.null,tipo_equipe_id.eq.0`)
      const { data } = await q
      setAtividades(data || [])

      const idsFixa = (data || []).filter(a => a.tipo_preco === 'fixo').map(a => a.id)
      if (idsFixa.length) {
        const { data: precos } = await supabase
          .from('d_atividades_preco_fixo').select('atividade_id, valor, vigencia_inicio')
          .in('atividade_id', idsFixa)
        setPrecosFixa(precos || [])
      } else {
        setPrecosFixa([])
      }
    }
    carregarAtividades()
  }, [tipoEquipeId, contratoId])

  // Todos colaboradores ativos do contrato
  useEffect(() => {
    if (!contratoId || !tipoEquipeId) { setColaboradores([]); setEquipesContrato([]); return }
    async function carregar() {
      const { data: eqs } = await supabase
        .from('d_equipes').select('id, equipe').eq('contrato_id', contratoParaEquipes(contratoId)).eq('is_ativo', true)

      setEquipesContrato(eqs || [])
      const eqMap = {}
      const equipeIds = (eqs || []).map(e => { eqMap[e.id] = e.equipe; return e.id })
      if (!equipeIds.length) { setColaboradores([]); return }

      const { data: colabs } = await supabase
        .from('d_colaboradores').select('id, matricula_nome, equipe_id')
        .in('equipe_id', equipeIds).eq('is_ativo', true).order('matricula_nome')

      // Equipe selecionada primeiro
      const sorted = [...(colabs || [])].sort((a, b) => {
        const aHome = equipeId && String(a.equipe_id) === String(equipeId)
        const bHome = equipeId && String(b.equipe_id) === String(equipeId)
        return aHome === bHome ? 0 : aHome ? -1 : 1
      })
      const todosColabs = sorted.map(c => ({ ...c, equipeNome: eqMap[c.equipe_id] || '' }))
      setColaboradores(todosColabs)

      // logica=false: auto-preencher com os da equipe selecionada
      if (equipeId && !contrato?.logica_contrato) {
        setPresentesList(todosColabs.filter(c => String(c.equipe_id) === String(equipeId)))
      }
    }
    carregar()
  }, [contratoId, tipoEquipeId, equipeId])

  function handleEquipeChange(v) {
    setEquipeId(v)
    setAdicionados([])
    setSelectExternoId('')
    setPresentesList([]) // preenchida pelo useEffect de colaboradores
  }

  function alterarMetaRegistro(nome, valor) {
    setMetaRegistro(prev => ({ ...prev, [nome]: valor }))
  }

  // Ao escolher/trocar a subestação, busca porte/tipo pra restringir as
  // atividades disponíveis. Só limpa a atividade de um item se ela
  // deixou de ser válida pra essa subestação (não mexe em itens que já
  // batem, ex: reabrir/recarregar com dados já preenchidos).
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
    if (!contratoId) erros.contrato = 'Obrigatório'
    if (!tipoEquipeId) erros.tipoEquipe = 'Obrigatório'
    if (!dataProducao) erros.data = 'Obrigatório'
    const _intercept = ['equipe', 'equipe_id', 'obra_id', 'encarregado_id', 'regional_id']
    camposRegistro.forEach(c => {
      const nome = c.config_campos.nome
      if (_intercept.includes(nome)) return
      if (c.obrigatorio && !metaRegistro[nome])
        erros[`reg_${nome}`] = 'Obrigatório'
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
        if (c.obrigatorio && !it.meta[c.config_campos.nome])
          erros[`at_${idx}_${c.config_campos.nome}`] = 'Obrigatório'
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
      // Roda antes de gravar qualquer coisa, para não deixar registro sem atividades.
      const msgDisp = await verificarDiaDisponibilidade({
        itens, atividades,
        equipeId: contrato?.logica_contrato ? null : equipeId,
        dataProducao,
      })
      if (msgDisp) {
        setErro(msgDisp)
        window.scrollTo({ top: 0, behavior: 'smooth' })
        return
      }

      const { data: reg, error: erReg } = await supabase
        .from('f_prod_registro').insert({
          data_producao: dataProducao,
          contrato_id: Number(contratoId),
          tipo_equipe_id: Number(tipoEquipeId),
          equipe_id: contrato?.logica_contrato ? null : (equipeId ? Number(equipeId) : null),
          obra_id: obraId ? Number(obraId) : null,
          encarregado_id: encarregadoId ? Number(encarregadoId) : null,
          regional_id: regionalId ? Number(regionalId) : null,
          metadata_registro: metaRegistro,
          criado_por_id: usuario.id,
          origem: 'sistema-claude',
        }).select('id').single()
      if (erReg) throw erReg

      const { error: erAtiv } = await supabase.from('f_prod_atividades').insert(
        itens.map(it => {
          const atv = atividades.find(a => String(a.id) === String(it.atividade_id))
          const usaLC = atv?.comprimento_lagura
          const qtd = usaLC
            ? Number(it.largura || 0) * Number(it.comprimento || 0)
            : Number(it.quantidade)
          const meta = usaLC
            ? { ...it.meta, largura: Number(it.largura) || null, comprimento: Number(it.comprimento) || null }
            : it.meta
          const vals = calcularValores(it)
          return {
            registro_id: reg.id,
            atividade_id: Number(it.atividade_id),
            quantidade: qtd,
            upe: vals ? vals.upe : null,
            preco_upe: vals ? vals.precoUpe : null,
            ...separarObra(meta),
            origem: 'sistema-claude',
          }
        })
      )
      if (erAtiv) throw erAtiv

      let presenca = []
      if (contrato?.logica_contrato) {
        presenca = adicionados.map(c => ({
          registro_id: reg.id,
          colaborador_id: Number(c.id),
          equipe_id: c.overrideEquipeId ? Number(c.overrideEquipeId) : (c.equipe_id ? Number(c.equipe_id) : null),
          origem: 'sistema-claude',
        }))
      } else {
        presenca = [
          ...presentesList.map(c => ({ registro_id: reg.id, colaborador_id: Number(c.id), equipe_id: c.overrideEquipeId ? Number(c.overrideEquipeId) : (c.equipe_id ? Number(c.equipe_id) : null), origem: 'sistema-claude' })),
          ...adicionados.map(c => ({ registro_id: reg.id, colaborador_id: Number(c.id), equipe_id: c.overrideEquipeId ? Number(c.overrideEquipeId) : (c.equipe_id ? Number(c.equipe_id) : null), origem: 'sistema-claude' })),
        ]
      }
      if (presenca.length > 0) {
        const { error: erColabs } = await supabase.from('f_prod_colaboradores').insert(presenca)
        if (erColabs) throw erColabs
      }

      // anexos (opcionais) vão para o SharePoint; o registro já está salvo, então falha aqui só avisa
      const falhas = []
      for (const a of anexos) {
        try { await enviarAnexoRegistro(reg.id, a.arquivo) } catch (er) { falhas.push(`${a.arquivo.name}: ${er.message}`) }
      }
      if (falhas.length > 0) {
        window.alert(`Lançamento salvo, mas ${falhas.length} de ${anexos.length} anexo(s) não puderam ser enviados:\n\n${falhas.join('\n')}\n\nVocê pode adicioná-los de novo em Editar.`)
      }

      navegar('/producao')
    } catch (e) {
      setErro(e.message || 'Erro ao salvar. Tente novamente.')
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
    const qtd = atv.comprimento_lagura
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

  const opcoesContratos = contratos.map(c => ({ valor: c.id, label: c.descricao }))
  const opcoesTipos = tiposEquipe.map(t => ({ valor: t.id, label: t.descricao }))
  const opcoesEquipes = equipes.map(e => ({ valor: e.id, label: e.equipe }))
  const opcoesObras = obras.map(o => ({ valor: o.obra, label: o.localidade ? `${o.obra} — ${o.localidade}` : String(o.obra) }))
  const opcoesEncarregados = colaboradores.map(c => ({ valor: c.id, label: c.matricula_nome, sublabel: c.equipeNome }))
  const opcoesRegionais = regionais.map(r => ({ valor: r.id, label: r.regional }))

  return (
    <div className="pagina">
      {/* Modal de confirmação de troca de equipe */}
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
        <h1 className="pagina-titulo">Novo Lançamento de Produção</h1>
        <button className="btn btn-secundario" onClick={() => navegar('/producao')}>← Voltar</button>
      </div>

      {erro && <div className="alerta alerta-erro">{erro}</div>}

      {(() => {
        const colabDisponivel = !!((logicaContrato && tipoEquipeId) || (colaboradores.length > 0 && equipeId))
        const totalColabs = logicaContrato ? adicionados.length : (presentesList.length + adicionados.length)
        const abas = [
          { id: 'identificacao', icone: '📋', rotulo: 'Identificação', ativa: true },
          { id: 'atividades', icone: '🛠️', rotulo: 'Atividades', ativa: !!tipoEquipeId && (identOk), qtd: itens.length },
          { id: 'colaboradores', icone: '👷', rotulo: 'Colaboradores', ativa: colabDisponivel && ((identOk && ativOk)), qtd: totalColabs },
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

      <form className="form-lancamento" data-aba={aba} onSubmit={salvar}>
        {/* Identificação */}
        <div className="card sec-identificacao">
          <div className="card-titulo">Identificação</div>
          <div className="campos-grid">
            <div className="campo-grupo">
              <label className="campo-label">Data da Produção <span className="obrigatorio">*</span></label>
              <input type="date" className={`campo-input${errosCampos.data ? ' erro' : ''}`}
                value={dataProducao} onChange={e => setDataProducao(e.target.value)}
                max={hoje} required />
              {errosCampos.data && <div className="campo-erro-msg">{errosCampos.data}</div>}
            </div>

            <div className="campo-grupo">
              <label className="campo-label">Contrato <span className="obrigatorio">*</span></label>
              <SelectPesquisavel opcoes={opcoesContratos} valor={contratoId}
                onChange={v => setContratoId(v)} placeholder="Pesquise o contrato..."
                erro={errosCampos.contrato} />
            </div>

            <div className="campo-grupo">
              <label className="campo-label">Tipo de Equipe <span className="obrigatorio">*</span></label>
              <SelectPesquisavel opcoes={opcoesTipos} valor={tipoEquipeId}
                onChange={v => setTipoEquipeId(v)} placeholder="Pesquise o tipo..."
                disabled={!contratoId} erro={errosCampos.tipoEquipe} />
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
                        disabled={colaboradores.length === 0} erro={errosCampos.encarregado_id} />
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

        {(
          <div className="continuar-wrap sec-identificacao">
            {!identOk && <div className="continuar-dica">Preencha os campos obrigatórios (*) para continuar.</div>}
            <button type="button" className="btn btn-primario" disabled={!identOk} onClick={() => irParaAba('atividades')}>Continuar →</button>
          </div>
        )}

        {/* Atividades */}
        {tipoEquipeId && (
          <div className="card sec-atividades">
            <div className="card-titulo">Atividades Executadas</div>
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
              const usaLC = atvSel?.comprimento_lagura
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
                          value={item.quantidade}
                          onChange={e => alterarItemAtividade(idx, 'quantidade', e.target.value)} placeholder="0" />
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
                          <span style={{ fontSize: 12, color: '#6b7280' }}>↔ {distancia} (linha reta)</span>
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
            <button type="button" className="btn btn-secundario" onClick={adicionarAtividade}>
              + Adicionar Atividade
            </button>
          </div>
        )}

        {(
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
                        <button type="button" className="btn btn-secundario"
                          style={{ padding: '3px 10px', fontSize: 12, flexShrink: 0 }}
                          onClick={() => removerAdicionado(c.id)}>× Remover</button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="colab-add" style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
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
                </div>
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
                      <button type="button" className="btn btn-secundario"
                        style={{ padding: '3px 10px', fontSize: 12 }}
                        onClick={() => removerPresente(c.id)}>× Remover</button>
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
                      <button type="button" className="btn btn-secundario"
                        style={{ padding: '3px 10px', fontSize: 12 }}
                        onClick={() => removerAdicionado(c.id)}>× Remover</button>
                    </div>
                  ))}
                </div>

                <div className="colab-add" style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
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
                </div>
              </>
            )}
          </div>
        )}

        {/* Anexos (opcional) — guardados no SharePoint */}
        <div className="card sec-colaboradores">
          <div className="card-titulo">Anexos (opcional)</div>
          <label className="btn btn-secundario" style={{ display: 'inline-block', cursor: 'pointer' }}>
            📎 Adicionar arquivos
            <input type="file" multiple hidden onChange={adicionarAnexos} disabled={anexos.length >= MAX_ANEXOS} />
          </label>
          <span style={{ marginLeft: 10, fontSize: 12, color: '#6b7280' }}>
            {anexos.length}/{MAX_ANEXOS} — enviados ao salvar. Clique no anexo para abrir; fotos e PDF são exibidos e os outros tipos têm o botão Baixar.
          </span>
          {anexos.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
              {anexos.map(a => (
                <div key={a.chave} style={{ position: 'relative', width: 96, height: 96 }} title={a.arquivo.name}>
                  {a.url ? (
                    <button type="button" onClick={() => setAnexoAberto(anexosVisiveis.findIndex(v => v.chave === a.chave))} title="Clique para ampliar"
                      style={{ padding: 0, border: 'none', background: 'none', width: '100%', height: '100%', cursor: 'zoom-in' }}>
                      {tipoAnexo({ tipo: a.arquivo.type, nome: a.arquivo.name }) === 'imagem' ? (
                        <img src={a.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 6, display: 'block' }} />
                      ) : (
                        <div style={{ width: '100%', height: '100%', borderRadius: 6, border: '1px solid #e5e7eb', background: '#f9fafb', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, padding: 4, boxSizing: 'border-box' }}>
                          <span style={{ fontSize: 28 }}>{tipoAnexo({ tipo: a.arquivo.type, nome: a.arquivo.name }) === 'pdf' ? '📄' : '📎'}</span>
                          <span style={{ fontSize: 10, color: '#374151', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.arquivo.name}</span>
                        </div>
                      )}
                    </button>
                  ) : (
                    <div style={{ width: '100%', height: '100%', borderRadius: 6, border: '1px solid #e5e7eb', background: '#f9fafb', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, padding: 4, boxSizing: 'border-box' }}>
                      <span style={{ fontSize: 28 }}>📎</span>
                      <span style={{ fontSize: 10, color: '#374151', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.arquivo.name}</span>
                    </div>
                  )}
                  <button type="button" onClick={() => removerAnexo(a.chave)} aria-label="Remover anexo"
                    style={{ position: 'absolute', top: 2, right: 2, width: 22, height: 22, borderRadius: '50%', border: 'none', background: 'rgba(0,0,0,.65)', color: '#fff', cursor: 'pointer', lineHeight: 1 }}>×</button>
                </div>
              ))}
            </div>
          )}
        </div>

        {anexoAberto !== null && anexosVisiveis[anexoAberto] && (
          <VisualizadorAnexos
            itens={anexosVisiveis.map(a => ({ id: a.chave, nome: a.arquivo.name, tipo: a.arquivo.type, url: a.url }))}
            indice={anexoAberto} onMudar={setAnexoAberto} onFechar={() => setAnexoAberto(null)}
          />
        )}

        <div className="form-rodape">
          <button type="button" className="btn btn-secundario" onClick={() => navegar('/producao')}>Cancelar</button>
          <button type="submit" className="btn btn-sucesso" disabled={salvando}>
            {salvando ? <><div className="spinner" style={{ borderTopColor: 'white' }} /> Salvando...</> : '✓ Salvar Lançamento'}
          </button>
        </div>
      </form>
    </div>
  )
}
