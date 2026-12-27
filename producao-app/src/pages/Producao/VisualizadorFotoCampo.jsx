import { useState, useEffect } from 'react'

function dataHoraBr(iso) {
  if (!iso) return '-'
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}

// Foto ampliada dentro do sistema, com navegação (← →, Esc) e download.
export default function VisualizadorFoto({ fotos, indice, onMudar, onFechar, nomeBase }) {
  const [baixando, setBaixando] = useState(false)
  const foto = fotos[indice]
  const vizinhas = fotos.map((f, i) => (f._url ? i : -1)).filter(i => i >= 0)
  const pos = vizinhas.indexOf(indice)
  const anterior = pos > 0 ? vizinhas[pos - 1] : null
  const proxima = pos >= 0 && pos < vizinhas.length - 1 ? vizinhas[pos + 1] : null

  useEffect(() => {
    function tecla(e) {
      if (e.key === 'Escape') { e.stopPropagation(); onFechar() }
      else if (e.key === 'ArrowLeft' && anterior !== null) onMudar(anterior)
      else if (e.key === 'ArrowRight' && proxima !== null) onMudar(proxima)
    }
    window.addEventListener('keydown', tecla, true)
    return () => window.removeEventListener('keydown', tecla, true)
  }, [anterior, proxima, onMudar, onFechar])

  async function baixar() {
    setBaixando(true)
    try {
      // Baixa como arquivo (o atributo "download" não funciona em link de outro domínio).
      const resp = await fetch(foto._url)
      if (!resp.ok) throw new Error('falha ao baixar')
      const url = URL.createObjectURL(await resp.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = `${nomeBase}-foto-${indice + 1}.jpg`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      window.open(foto._url, '_blank', 'noopener') // plano B: abre a imagem em outra aba
    } finally {
      setBaixando(false)
    }
  }

  const botaoSeta = { position: 'absolute', top: '50%', transform: 'translateY(-50%)', background: 'rgba(255,255,255,0.15)', color: 'white', border: 'none', borderRadius: '50%', width: 44, height: 44, fontSize: 24, cursor: 'pointer' }

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 2100, background: 'rgba(0,0,0,0.85)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 16 }}
      onMouseDown={e => { if (e.target === e.currentTarget) onFechar() }}>
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', color: 'white' }}>
        <span style={{ fontSize: 14 }}>
          Foto {pos + 1} de {vizinhas.length} · tirada em {dataHoraBr(foto.tirada_em)}
        </span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-primario" onClick={baixar} disabled={baixando}>
            {baixando ? 'Baixando...' : '⬇ Baixar foto'}
          </button>
          <button className="btn btn-secundario" onClick={onFechar}>Fechar</button>
        </div>
      </div>
      {anterior !== null && <button style={{ ...botaoSeta, left: 16 }} onClick={() => onMudar(anterior)} aria-label="Foto anterior">‹</button>}
      <img src={foto._url} alt="Foto do registro" style={{ maxWidth: '92vw', maxHeight: '82vh', objectFit: 'contain', borderRadius: 4 }} />
      {proxima !== null && <button style={{ ...botaoSeta, right: 16 }} onClick={() => onMudar(proxima)} aria-label="Próxima foto">›</button>}
    </div>
  )
}
