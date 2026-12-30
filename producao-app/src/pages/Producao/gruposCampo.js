// Contrato em que cada atividade tem uma OS ou uma obra (C&M Gurupi).
export const CONTRATO_OBRA_POR_ATIVIDADE = 1

export const osDe = a => String(a.metadata_atividades?.os ?? '').trim()
export const grupoDe = a => (osDe(a) ? `OS ${osDe(a)}` : a.obra_id ? `Obra ${a.obra_id}` : '')
