import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useAuth } from '../hooks/useAuth'
import { dataHoraBr } from '../utils/anexosFotos'

// Selo "App de campo" no lançamento que nasceu de uma aprovação. O RLS só devolve o item
// para quem aprova o contrato (ou para quem enviou); para os demais o selo não aparece.
export default function OrigemCampo({ registroId }) {
  const { perfil } = useAuth()
  const [item, setItem] = useState(null)

  useEffect(() => {
    let vivo = true
    ;(async () => {
      // um turno pode ter vários lançamentos: o vínculo vale o do lançamento
      const { data: reg } = await supabase.from('f_prod_registro').select('campo_registro_id').eq('id', registroId).maybeSingle()
      const consulta = supabase.from('campo_registros_producao')
        .select('id, criado_por_id, avaliado_por_id, avaliado_em, recebido_em')
      const { data } = await (reg?.campo_registro_id
        ? consulta.eq('id', reg.campo_registro_id)
        : consulta.eq('f_prod_registro_id', registroId)).maybeSingle()
      let nomes = {}
      if (data) {
        const ids = [data.criado_por_id, data.avaliado_por_id].filter(Boolean)
        const { data: usuarios } = await supabase.from('d_auth_user').select('uuid, nome').in('uuid', ids)
        nomes = Object.fromEntries((usuarios || []).map(u => [u.uuid, u.nome]))
      }
      if (vivo) setItem(data ? { ...data, _enviado: nomes[data.criado_por_id], _aprovou: nomes[data.avaliado_por_id] } : null)
    })()
    return () => { vivo = false }
  }, [registroId])

  if (!item) return null
  const aprovador = ['Super Admin', 'Admin', 'User Local'].includes(perfil?.d_auth_roles?.name)

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 12px', background: '#dcfce7', color: '#166534', border: '1px solid #bbf7d0', borderRadius: 8, padding: '10px 14px', marginBottom: 16, fontSize: 13 }}>
      <strong>📱 App de campo</strong>
      <span>Enviado por {item._enviado || '-'} em {dataHoraBr(item.recebido_em)}</span>
      <span>Aprovado por {item._aprovou || '-'} em {dataHoraBr(item.avaliado_em)}</span>
      {aprovador && (
        <Link to={`/aprovacao-campo?item=${item.id}`} style={{ color: '#166534', fontWeight: 600 }}>
          Ver item de aprovação
        </Link>
      )}
    </div>
  )
}
