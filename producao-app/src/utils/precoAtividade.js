// Preço de uma atividade na data da produção (mesma regra de Lançar: NovoRegistro.calcularValores).

/** O de maior vigencia_inicio que não passe da data; sem nenhum, o mais recente. */
function vigente(linhas, data) {
  const ordenadas = linhas
    .filter(l => l.vigencia_inicio)
    .sort((a, b) => String(b.vigencia_inicio).localeCompare(String(a.vigencia_inicio)))
  return ordenadas.find(l => String(l.vigencia_inicio).slice(0, 10) <= data) || ordenadas[0] || null
}

/** { upe, preco_upe }, ambos nulos quando não há preço cadastrado. */
export function precoDaAtividade(atv, data, precosUpe, precosFixos) {
  const semPreco = { upe: null, preco_upe: null }
  if (!atv) return semPreco
  let upe = Number(atv.upe) || 0
  if (atv.tipo_preco === 'fixo' || atv.tipo_preco === 'justificativa') {
    const fixo = vigente(precosFixos.filter(p => p.atividade_id === atv.id), data)
    if (fixo) upe = Number(fixo.valor) || 0
    return { upe, preco_upe: 1 }
  }
  if (atv.tipo_preco !== 'upe') return semPreco
  const tabela = vigente(precosUpe, data)
  const preco = atv.tipo_lm_lv === 'LM' ? tabela?.upe_lm : atv.tipo_lm_lv === 'LV' ? tabela?.upe_lv : null
  return Number(preco) ? { upe, preco_upe: Number(preco) } : semPreco
}
