import { supabase } from '../supabaseClient'

/** A placa do lançamento precisa existir no cadastro de veículos do Frotas. */
export async function errosDaPlaca(camposRegistro, meta) {
  const placa = String(meta.placa ?? '').trim()
  if (!placa || !camposRegistro.some(c => c.config_campos.nome === 'placa')) return {}
  const { data, error } = await supabase.rpc('fn_prod_placa_existe', { p_placa: placa })
  if (error) throw new Error(`Não foi possível conferir a placa: ${error.message}`)
  return data ? {} : { reg_placa: 'Placa não cadastrada no Frotas' }
}
