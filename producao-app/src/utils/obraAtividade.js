// Obra por atividade (C&M Gurupi): no formulário ela fica em item.meta.obra_id, como os outros campos
// da atividade; no banco é a coluna f_prod_atividades.obra_id.

export function separarObra(meta) {
  const { obra_id, ...resto } = meta || {}
  // só manda a coluna quando há obra: os outros contratos não mudam
  return { metadata_atividades: resto, ...(obra_id ? { obra_id: Number(obra_id) } : {}) }
}

/** Com os dois campos (OS e Obra) na atividade, vale um ou outro. */
export function errosOsOuObra(camposAtividade, meta, idx) {
  const tem = nome => camposAtividade.some(c => c.config_campos.nome === nome)
  if (!tem('os') || !tem('obra_id')) return {}
  const os = String(meta.os ?? '').trim()
  if (!os && !meta.obra_id) return { [`at_${idx}_obra_id`]: 'Informe a OS ou a obra' }
  if (os && meta.obra_id) return { [`at_${idx}_obra_id`]: 'Informe só a OS ou só a obra' }
  return {}
}

/** Com os dois campos no registro (um lançamento por OS ou obra), vale um ou outro. */
export function errosOsOuObraRegistro(camposRegistro, meta, obraId) {
  const tem = nome => camposRegistro.some(c => c.config_campos.nome === nome)
  if (!tem('os') || !tem('obra_id')) return {}
  const os = String(meta.os ?? '').trim()
  if (!os && !obraId) return { obra_id: 'Informe a OS ou a obra' }
  if (os && obraId) return { obra_id: 'Informe só a OS ou só a obra' }
  return {}
}
