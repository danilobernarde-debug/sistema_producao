import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../../supabaseClient'
import VisualizadorFoto from './VisualizadorFotoCampo'

// Aba "Em andamento" da aprovação do campo: turnos abertos no app, só para acompanhar.
// O app regrava a linha enquanto há internet e a apaga ao finalizar ou descartar o turno.
// SQL: app_campo/supabase/migracao_turnos_abertos.sql
const INTERVALO_MS = 30_000
// Depois disso para de consultar sozinho (aba esquecida aberta); recarregar a tela recomeça.
const LIMITE_AUTOMATICO_MS = 10 * 60_000
// Turno parado há mais que isso pode ser excluído (o banco confere de novo).
const IDADE_PARA_EXCLUIR_MS = 24 * 60 * 60_000

const dataBr = iso => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '-')
const dataHoraBr = iso => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '-')
const linkMapa = texto => {
  const m = /^\s*(-?[\d.]+),\s*(-?[\d.]+)/.exec(texto || '')
  return m ? `https://www.google.com/maps?q=${m[1]},${m[2]}` : null
}

export default function TurnosAbertos({ camposLabel, atualizacao }) {
  const [turnos, setTurnos] = useState(null)
  const [erro, setErro] = useState('')
  const [abertoId, setAbertoId] = useState(null)
  const [pausadoEm, setPausadoEm] = useState(null)
  const pausado = pausadoEm === atualizacao // o botão Atualizar recomeça o automático

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.from('campo_turnos_abertos').select('*').order('aberto_em', { ascending: false })
    if (error) {
      setErro(['42P01', 'PGRST205'].includes(error.code)
        ? 'A tabela de turnos em andamento ainda não existe no banco. Rode migracao_turnos_abertos.sql.'
        : error.message)
      setTurnos([])
      return
    }
    const ids = data.map(t => t.id)
    const encs = [...new Set(data.map(t => t.encarregado_id).filter(Boolean))]
    const usuarios = [...new Set(data.map(t => t.usuario_id))]
    const vazio = Promise.resolve({ data: [] })
    const [finalizados, dEnc, dUser] = await Promise.all([
      ids.length ? supabase.from('campo_registros_producao').select('id').in('id', ids) : vazio,
      encs.length ? supabase.from('d_colaboradores').select('id, matricula_nome').in('id', encs) : vazio,
      usuarios.length ? supabase.from('d_auth_user').select('uuid, nome').in('uuid', usuarios) : vazio,
    ])
    // Já enviado para aprovação (o app ainda não apagou a linha): aparece só em Pendentes.
    const jaNaFila = new Set((finalizados.data || []).map(r => r.id))
    const mEnc = Object.fromEntries((dEnc.data || []).map(c => [c.id, c.matricula_nome]))
    const mUser = Object.fromEntries((dUser.data || []).map(u => [u.uuid, u.nome]))
    setErro('')
    setTurnos(data.filter(t => !jaNaFila.has(t.id)).map(t => ({
      ...t, _encarregado: mEnc[t.encarregado_id] || mUser[t.usuario_id] || '-',
      _enviado_por: mUser[t.usuario_id] || '-',
      _antigo: Date.now() - new Date(t.aberto_em).getTime() > IDADE_PARA_EXCLUIR_MS,
    })))
  }, [])

  useEffect(() => {
    const primeira = setTimeout(carregar, 0)
    const relogio = setInterval(carregar, INTERVALO_MS)
    const limite = setTimeout(() => { clearInterval(relogio); setPausadoEm(atualizacao) }, LIMITE_AUTOMATICO_MS)
    return () => { clearTimeout(primeira); clearTimeout(limite); clearInterval(relogio) }
  }, [carregar, atualizacao])

  const excluir = async t => {
    if (!window.confirm(`Excluir o turno de ${t._enviado_por} (${dataBr(t.data_producao)})?\n\nEle sai só desta lista. Se o celular ainda tiver o turno e conectar, ele volta a aparecer.`)) return
    const { data, error } = await supabase.from('campo_turnos_abertos').delete().eq('id', t.id).select('id')
    // Sem a permissão de excluir no banco, o delete não dá erro: só não apaga nada.
    if (error || !data.length) {
      window.alert(error?.message || 'Não foi possível excluir o turno (sem permissão ou ele já saiu da lista).')
      return
    }
    if (abertoId === t.id) setAbertoId(null)
    carregar()
  }

  const turno = turnos?.find(t => t.id === abertoId)

  return (
    <>
      {pausado && (
        <div style={{ fontSize: 13, color: '#92400e', marginBottom: 8 }}>
          Atualização automática pausada após 10 minutos. Clique em Atualizar para ver os dados atuais.
        </div>
      )}
      {erro && <div className="card" style={{ color: '#991b1b', marginBottom: 12 }}>{erro}</div>}
      <div className="card" style={{ padding: 0 }}>
        {turnos === null ? (
          <div className="loading" style={{ padding: 40 }}><div className="spinner" />Carregando...</div>
        ) : turnos.length === 0 ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#6b7280' }}>{erro ? '' : 'Nenhum turno em andamento.'}</div>
        ) : (
          <div className="tabela-container">
            <table className="tabela">
              <thead>
                <tr><th>Data</th><th>Encarregado</th><th>Enviado por</th><th>Contrato</th><th>Equipe</th><th>Início</th><th>Atualizado em</th><th></th></tr>
              </thead>
              <tbody>
                {turnos.map(t => (
                  <tr key={t.id} onClick={() => setAbertoId(t.id)} style={{ cursor: 'pointer' }}>
                    <td>{dataBr(t.data_producao)}</td>
                    <td>{t._encarregado}</td>
                    <td>{t._enviado_por}</td>
                    <td>{t.dados.contrato || '-'}</td>
                    <td>{t.dados.equipe || '-'}</td>
                    <td>{t.dados.metadata?.horario_inicio || '-'}</td>
                    <td>{dataHoraBr(t.atualizado_em)}</td>
                    <td>
                      {t._antigo && (
                        <button className="btn btn-secundario" onClick={e => { e.stopPropagation(); excluir(t) }}>Excluir</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {turno && <Detalhe key={turno.id} turno={turno} camposLabel={camposLabel} onFechar={() => setAbertoId(null)} />}
    </>
  )
}

function Detalhe({ turno, camposLabel, onFechar }) {
  const { atividades = [], colaboradores = [], fotos = [], metadata = {} } = turno.dados
  const [urls, setUrls] = useState({})
  const [fotoAberta, setFotoAberta] = useState(null) // índice da foto ampliada
  const caminhos = fotos.map(f => f.storage_path).join('|')

  useEffect(() => {
    if (!caminhos) return
    let vivo = true
    supabase.storage.from('campo-fotos').createSignedUrls(caminhos.split('|'), 3600).then(({ data }) => {
      if (vivo) setUrls(Object.fromEntries((data || []).filter(s => s.signedUrl).map(s => [s.path, s.signedUrl])))
    })
    return () => { vivo = false }
  }, [caminhos])

  const comUrl = fotos.map(f => ({ ...f, _url: urls[f.storage_path] || null }))
  const mapa = linkMapa(metadata.localizacao_inicio)
  const campos = Object.entries(metadata).filter(([k, v]) => !k.startsWith('localizacao_') && v !== null && v !== '' && typeof v !== 'object')

  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
        <strong>{turno._encarregado} — turno de {dataBr(turno.data_producao)}</strong>
        <button className="btn btn-secundario" onClick={onFechar}>Fechar</button>
      </div>
      <p>{[turno.dados.tipo_equipe, turno.dados.obra].filter(Boolean).join(' · ')}</p>
      <p><strong>Enviado por: </strong>{turno._enviado_por}</p>
      <p>
        <strong>Local de abertura: </strong>
        {mapa ? <a href={mapa} target="_blank" rel="noreferrer">Ver no mapa</a> : 'sem localização'}
      </p>
      {campos.map(([k, v]) => <div key={k}>{camposLabel[k] || k}: {String(v)}</div>)}
      <h4>Atividades ({atividades.length})</h4>
      {atividades.map((a, i) => (
        <div key={i}>{a.codigo_op ? `[${a.codigo_op}] ` : ''}{a.descricao}: {a.quantidade || 0} {a.unidade || ''}</div>
      ))}
      <h4>Colaboradores ({colaboradores.length})</h4>
      <div>{colaboradores.join(', ') || '-'}</div>
      <h4>Fotos ({fotos.length})</h4>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        {comUrl.map((f, i) => f._url && (
          <button key={f.storage_path} type="button" onClick={() => setFotoAberta(i)} title="Clique para ampliar"
            style={{ padding: 0, border: 'none', background: 'none', cursor: 'zoom-in' }}>
            <img src={f._url} alt="Foto do turno" style={{ width: 140, height: 130, objectFit: 'cover', borderRadius: 6, display: 'block' }} />
          </button>
        ))}
      </div>
      {fotoAberta !== null && comUrl[fotoAberta]?._url && (
        <VisualizadorFoto
          fotos={comUrl}
          indice={fotoAberta}
          onMudar={setFotoAberta}
          onFechar={() => setFotoAberta(null)}
          nomeBase={`turno-${dataBr(turno.data_producao).replaceAll('/', '-')}`}
        />
      )}
    </div>
  )
}
