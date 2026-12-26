import { useState, useRef, useEffect } from 'react'

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const DIAS_SEMANA = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']

const pad = n => String(n).padStart(2, '0')
const montarIso = (ano, mes0, dia) => `${ano}-${pad(mes0 + 1)}-${pad(dia)}`
const isoDe = d => montarIso(d.getFullYear(), d.getMonth(), d.getDate())

function formatar(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '--/--/----'
}

function mesDe(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})/)
  if (m) return { ano: Number(m[1]), mes: Number(m[2]) - 1 }
  const d = new Date()
  return { ano: d.getFullYear(), mes: d.getMonth() }
}

// Atalhos para períodos de mais de um mês
function atalhos() {
  const h = new Date()
  const a = h.getFullYear(), m = h.getMonth()
  const trintaDias = new Date(a, m, h.getDate() - 29)
  return [
    { rotulo: 'Mês atual',      ini: isoDe(new Date(a, m, 1)),     fim: isoDe(h) },
    { rotulo: 'Mês anterior',   ini: isoDe(new Date(a, m - 1, 1)), fim: isoDe(new Date(a, m, 0)) },
    { rotulo: 'Últimos 30 dias', ini: isoDe(trintaDias),           fim: isoDe(h) },
    { rotulo: 'Ano atual',      ini: isoDe(new Date(a, 0, 1)),     fim: isoDe(h) },
  ]
}

// Calendário com um traço ligando dois pontos: representa um intervalo (dia inicial → dia final)
function IconeIntervalo() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="17" rx="2" />
      <path d="M8 2v4M16 2v4M3 9h18" />
      <circle cx="8" cy="15" r="1.6" fill="currentColor" />
      <circle cx="16" cy="15" r="1.6" fill="currentColor" />
      <path d="M9.8 15h4.4" />
    </svg>
  )
}

const BTN_NAV = { border: 'none', background: 'none', cursor: 'pointer', fontSize: 18, padding: '2px 10px', color: '#374151', width: 36 }
const BTN_ATALHO = { border: '1px solid #d1d5db', background: '#f9fafb', borderRadius: 14, padding: '3px 10px', fontSize: 12, cursor: 'pointer', color: '#374151' }

// Seletor de período: um campo único; clique no dia inicial e depois no dia final.
// Mostra dois meses lado a lado (use ‹ › para navegar) e atalhos de período.
// inicio/fim: 'YYYY-MM-DD'. onChange(inicio, fim) é chamado ao fechar o intervalo.
export default function SeletorPeriodo({ inicio, fim, onChange }) {
  const [aberto, setAberto]     = useState(false)
  const [visivel, setVisivel]   = useState(() => mesDe(inicio))
  const [pendente, setPendente] = useState(null) // primeiro clique, aguardando o dia final
  const [hover, setHover]       = useState(null)
  const raizRef = useRef(null)

  useEffect(() => {
    if (!aberto) return
    const fora = e => {
      if (raizRef.current && !raizRef.current.contains(e.target)) {
        setAberto(false); setPendente(null); setHover(null)
      }
    }
    document.addEventListener('mousedown', fora)
    return () => document.removeEventListener('mousedown', fora)
  }, [aberto])

  function fechar() { setAberto(false); setPendente(null); setHover(null) }

  function alternar() {
    if (aberto) { fechar(); return }
    setVisivel(mesDe(inicio))
    setAberto(true)
  }

  function mudarMes(delta) {
    setVisivel(({ ano, mes }) => {
      const d = new Date(ano, mes + delta, 1)
      return { ano: d.getFullYear(), mes: d.getMonth() }
    })
  }

  function escolher(iso) {
    if (!pendente) { setPendente(iso); setHover(iso); return }
    const [a, b] = iso < pendente ? [iso, pendente] : [pendente, iso]
    onChange(a, b)
    fechar()
  }

  function usarAtalho(a) { onChange(a.ini, a.fim); fechar() }

  // Faixa destacada: durante a escolha segue o mouse; senão mostra o período atual
  let faixaIni = inicio
  let faixaFim = fim
  if (pendente) {
    const alvo = hover || pendente
    faixaIni = alvo < pendente ? alvo : pendente
    faixaFim = alvo < pendente ? pendente : alvo
  }

  function renderMes(ano, mes, anterior, proximo) {
    const primeiroDiaSemana = new Date(ano, mes, 1).getDay()
    const totalDias = new Date(ano, mes + 1, 0).getDate()
    const celulas = [
      ...Array(primeiroDiaSemana).fill(null),
      ...Array.from({ length: totalDias }, (_, i) => i + 1),
    ]
    return (
      <div style={{ width: 252 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, height: 28 }}>
          {anterior
            ? <button type="button" style={BTN_NAV} onClick={() => mudarMes(-1)} aria-label="Mês anterior">‹</button>
            : <span style={{ width: 36 }} />}
          <strong style={{ fontSize: 14 }}>{MESES[mes]} {ano}</strong>
          {proximo
            ? <button type="button" style={BTN_NAV} onClick={() => mudarMes(1)} aria-label="Próximo mês">›</button>
            : <span style={{ width: 36 }} />}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', rowGap: 2, textAlign: 'center' }}>
          {DIAS_SEMANA.map((d, i) => (
            <div key={i} style={{ fontSize: 11, color: '#9ca3af', padding: '4px 0' }}>{d}</div>
          ))}
          {celulas.map((dia, i) => {
            if (dia === null) return <div key={`v${i}`} />
            const iso = montarIso(ano, mes, dia)
            const extremo = iso === faixaIni || iso === faixaFim
            const dentro = iso > faixaIni && iso < faixaFim
            return (
              <button key={iso} type="button"
                onClick={() => escolher(iso)}
                onMouseEnter={() => pendente && setHover(iso)}
                style={{
                  border: 'none', cursor: 'pointer', padding: '7px 0', fontSize: 13,
                  background: extremo ? '#1a56db' : dentro ? '#dbeafe' : 'transparent',
                  color: extremo ? 'white' : '#1e2a3b',
                  borderRadius: extremo ? 6 : dentro ? 0 : 6,
                  fontWeight: extremo ? 600 : 400,
                }}>
                {dia}
              </button>
            )
          })}
        </div>
      </div>
    )
  }

  const seguinte = new Date(visivel.ano, visivel.mes + 1, 1)

  return (
    <div ref={raizRef} style={{ position: 'relative', display: 'inline-block' }}>
      <button type="button" onClick={alternar}
        style={{
          display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px', minWidth: 250,
          borderRadius: 6, border: '1px solid #d1d5db', background: 'white', color: '#1e2a3b',
          fontSize: 13, cursor: 'pointer', height: 34,
        }}>
        <span style={{ display: 'flex', color: '#1a56db' }}><IconeIntervalo /></span>
        <span>{formatar(inicio)}</span>
        <span style={{ color: '#9ca3af' }}>→</span>
        <span>{formatar(fim)}</span>
      </button>

      {aberto && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 6px)', left: 0, zIndex: 50, width: 'max-content',
          maxWidth: 'calc(100vw - 32px)', padding: 12, background: 'white', border: '1px solid #e5e7eb',
          borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
        }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
            {atalhos().map(a => (
              <button key={a.rotulo} type="button" style={BTN_ATALHO} onClick={() => usarAtalho(a)}>{a.rotulo}</button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
            {renderMes(visivel.ano, visivel.mes, true, false)}
            {renderMes(seguinte.getFullYear(), seguinte.getMonth(), false, true)}
          </div>

          <div style={{ marginTop: 8, fontSize: 12, color: '#6b7280', textAlign: 'center' }}>
            {pendente
              ? `Início ${formatar(pendente)} — navegue pelos meses e clique no dia final`
              : 'Clique no dia inicial e depois no dia final (pode ser em outro mês)'}
          </div>
        </div>
      )}
    </div>
  )
}
