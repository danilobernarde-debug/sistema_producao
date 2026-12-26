import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../supabaseClient'
import useMenuColunas from '../../hooks/useMenuColunas'
import { filtrarEOrdenar } from '../../utils/filtroColunas'

// Botão direito nas colunas (filtro rápido + ordenação). Datas em horário de Brasília.
const COLUNAS = {
  criado_em: { titulo: 'Data / Hora',          tipo: 'data' },
  sistema:   { titulo: 'Sistema',              tipo: 'texto' },
  email:     { titulo: 'Usuário',              tipo: 'texto' },
  tela:      { titulo: 'Tela',                 tipo: 'texto' },
  exibida:   { titulo: 'Mensagem mostrada',    tipo: 'texto' },
  mensagem:  { titulo: 'Erro original',        tipo: 'texto' },
  vezes:     { titulo: 'Vezes',                tipo: 'numero' },
}
const brt = iso => (iso ? new Date(new Date(iso).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 19) : null)
const valorMenu = (l, k) => (k === 'criado_em' ? brt(l[k]) : l[k])
const celula = { padding: '9px 12px', verticalAlign: 'top' }

export default function LogErros() {
  const navegar = useNavigate()
  const [erros, setErros] = useState([])
  const [carregando, setCarregando] = useState(true)
  const menu = useMenuColunas(COLUNAS)

  useEffect(() => { carregar() }, [])

  async function carregar() {
    setCarregando(true)
    const { data } = await supabase.from('d_log_erros').select('*').order('criado_em', { ascending: false }).limit(1000)
    // "Vezes": quantas vezes o mesmo erro aparece na lista
    const total = {}
    for (const e of data || []) total[e.mensagem] = (total[e.mensagem] || 0) + 1
    setErros((data || []).map(e => ({ ...e, vezes: total[e.mensagem] })))
    setCarregando(false)
  }

  const linhas = filtrarEOrdenar(erros, menu.filtros, menu.ordem, COLUNAS, valorMenu)

  return (
    <div className="pagina">
      <div className="pagina-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button className="btn btn-secundario" onClick={() => navegar('/configuracoes')} style={{ padding: '6px 12px', fontSize: 13 }}>← Voltar</button>
          <h1 className="pagina-titulo">Erros do Sistema</h1>
        </div>
        <button className="btn btn-secundario" onClick={carregar} style={{ fontSize: 13 }}>↻ Atualizar</button>
      </div>

      {carregando ? (
        <div className="loading"><div className="spinner" />Carregando...</div>
      ) : linhas.length === 0 ? (
        <div className="vazio">Nenhum erro registrado.</div>
      ) : (
        <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: '#f9fafb', borderBottom: '1px solid #e5e7eb' }}>
                {Object.entries(COLUNAS).map(([chave, c]) => (
                  <th key={chave} {...menu.thProps(chave)} style={{ ...celula, textAlign: 'left', fontWeight: 600, color: '#374151', cursor: 'pointer' }}>
                    {c.titulo}{menu.marca(chave)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {linhas.map(e => (
                <tr key={e.id} style={{ borderBottom: '1px solid #f3f4f6' }}>
                  <td {...menu.tdProps('criado_em', brt(e.criado_em)?.slice(0, 10), brt(e.criado_em)?.slice(0, 10).split('-').reverse().join('/'))} style={{ ...celula, whiteSpace: 'nowrap' }}>
                    {new Date(e.criado_em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
                  </td>
                  <td {...menu.tdProps('sistema', e.sistema, e.sistema)} style={{ ...celula, whiteSpace: 'nowrap' }}>{e.sistema}</td>
                  <td {...menu.tdProps('email', e.email, e.email)} style={celula}>{e.email}</td>
                  <td {...menu.tdProps('tela', e.tela, e.tela)} style={celula} title={e.acao}>{e.tela}</td>
                  <td {...menu.tdProps('exibida', e.exibida, e.exibida)} style={celula}>{e.exibida}</td>
                  <td {...menu.tdProps('mensagem', e.mensagem, e.mensagem)} style={{ ...celula, color: '#6b7280' }} title={[e.codigo, e.detalhes].filter(Boolean).join(' · ')}>{e.mensagem}</td>
                  <td {...menu.tdProps('vezes', e.vezes, e.vezes)} style={celula}>{e.vezes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {menu.janelas}
    </div>
  )
}
