import TabelaCRUD from '../../components/TabelaCRUD'

const COLUNAS = [
  { nome: 'matricula_nome', label: 'Matrícula / Nome', tipo: 'texto',   somenteLeitura: true, ocultarLista: true,
    ajuda: 'Gerado automaticamente pelo sistema ao salvar (matrícula + nome)' },
  { nome: 'contrato_filtro', label: 'Contrato',        tipo: 'select',  somenteLeitura: true, ocultarLista: true,
    tabela_ref: 'd_contratos', coluna_valor: 'id', coluna_label: 'descricao',
    filtroVia: { colunaLocal: 'equipe_id', tabelaVia: 'd_equipes', colunaViaFiltro: 'contrato_id' },
    ajuda: 'Filtra pelo contrato da equipe do colaborador (só filtro — d_colaboradores não tem contrato_id direto)' },
  { nome: 'matricula',      label: 'Matrícula',        tipo: 'numero',  somenteLeitura: true,
    ajuda: 'Número de matrícula único do colaborador na empresa' },
  { nome: 'nome',           label: 'Nome',             tipo: 'texto',   somenteLeitura: true,
    ajuda: 'Nome completo do colaborador' },
  { nome: 'equipe_id',      label: 'Equipe',           tipo: 'select',  tabela_ref: 'd_equipes', coluna_valor: 'id', coluna_label: 'sistema_producao', pesquisavel: true,
    ajuda: 'Equipe padrão do colaborador (pode ser alterada no registro de produção)' },
  { nome: 'cargo_id',       label: 'Cargo',            tipo: 'select',  somenteLeitura: true,  tabela_ref: 'd_colaboradores_funcao', coluna_valor: 'id', coluna_label: 'cargo',
    ajuda: 'Cargo/função do colaborador' },
  { nome: 'is_ativo',       label: 'Ativo',            tipo: 'checkbox', somenteLeitura: true,
    ajuda: 'Colaboradores inativos não aparecem para seleção em novos registros' },
]

export default function Colaboradores() {
  return <TabelaCRUD titulo="Colaboradores" tabela="d_colaboradores" colunas={COLUNAS} ordenarPor="nome" voltarPara="/configuracoes" permitirNovo={false} permitirExcluir={false}
    tituloEdicao={r => r.matricula_nome} filtros={['contrato_filtro', 'matricula', 'nome', 'equipe_id', 'cargo_id', 'is_ativo']} />
}
