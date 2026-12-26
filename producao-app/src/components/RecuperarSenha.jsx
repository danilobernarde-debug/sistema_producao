import { useState } from 'react'
import { supabase } from '../supabaseClient'
import { mascaraCelular } from '../utils/celular'

const link = { display: 'block', margin: '14px auto 0', background: 'none', border: 'none', color: '#1a56db', fontSize: 13, cursor: 'pointer' }
const botao = { width: '100%', justifyContent: 'center', marginTop: 8 }

async function chamar(corpo) {
  const { error } = await supabase.functions.invoke('prod-recuperar-senha', { body: corpo })
  if (!error) return ''
  const resposta = await error.context?.json?.().catch(() => null)
  return resposta?.erro || 'Não foi possível falar com o servidor. Tente de novo.'
}

// Passos: pede o código (pelo e-mail ou pelo celular, conforme o canal) → digita o código e a senha nova → pronto.
export default function RecuperarSenha({ emailInicial, onVoltar }) {
  const [passo, setPasso] = useState('email')
  const [email, setEmail] = useState(emailInicial)
  const [canal, setCanal] = useState('email')
  const [telefone, setTelefone] = useState('')
  const [codigo, setCodigo] = useState('')
  const [senha, setSenha] = useState('')
  const [confirmar, setConfirmar] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)

  async function enviar(e) {
    e.preventDefault()
    setErro('')
    if (passo === 'codigo' && senha !== confirmar) { setErro('As senhas não coincidem.'); return }
    if (canal === 'whatsapp' && telefone.replace(/\D/g, '').length !== 11) { setErro('Informe o celular com DDD: 00 0 0000-0000.'); return }
    setEnviando(true)
    const quem = canal === 'whatsapp' ? { telefone } : { email }
    const falha = await chamar(passo === 'email' ? { acao: 'enviar', canal, ...quem } : { acao: 'trocar', codigo, senha, ...quem })
    setEnviando(false)
    if (falha) { setErro(falha); return }
    setPasso(passo === 'email' ? 'codigo' : 'pronto')
  }

  if (passo === 'pronto') {
    return (
      <div>
        <div style={{ color: '#16a34a', fontSize: 14 }}>Senha alterada. Entre com a senha nova.</div>
        <button type="button" className="btn btn-primario" style={{ ...botao, marginTop: 16 }} onClick={onVoltar}>Ir para o login</button>
      </div>
    )
  }

  return (
    <form onSubmit={enviar}>
      {erro && <div className="alerta alerta-erro">{erro}</div>}

      {passo === 'email' ? (
        <>
          <div style={{ display: 'flex', gap: 16, marginBottom: 14, fontSize: 14 }}>
            <span style={{ color: '#6b7280' }}>Receber o código por:</span>
            {[['email', 'E-mail'], ['whatsapp', 'WhatsApp']].map(([valor, nome]) => (
              <label key={valor} style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                <input type="radio" name="canal" checked={canal === valor} onChange={() => { setErro(''); setCanal(valor) }} />
                {nome}
              </label>
            ))}
          </div>
          {canal === 'email' ? (
            <div className="campo-grupo">
              <label className="campo-label">E-mail</label>
              <input type="email" className="campo-input" value={email} onChange={e => setEmail(e.target.value)} required autoFocus />
            </div>
          ) : (
            <div className="campo-grupo">
              <label className="campo-label">Número do WhatsApp</label>
              <input type="tel" inputMode="numeric" className="campo-input" placeholder="00 0 0000-0000"
                value={telefone} onChange={e => setTelefone(mascaraCelular(e.target.value))} required autoFocus />
            </div>
          )}
        </>
      ) : (
        <>
          <div style={{ fontSize: 13, color: '#6b7280', marginBottom: 14 }}>
            {canal === 'email'
              ? <>Se <b>{email}</b> for um usuário do sistema, o código chega por e-mail em instantes. Confira também o spam.</>
              : <>Se o número <b>{telefone}</b> estiver cadastrado, o código chega pelo WhatsApp em instantes. Não chegou? Peça ao administrador para conferir o seu celular.</>}
          </div>
          <div className="campo-grupo">
            <label className="campo-label">Código recebido</label>
            <input className="campo-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
              value={codigo} onChange={e => setCodigo(e.target.value)} required autoFocus />
          </div>
          <div className="campo-grupo">
            <label className="campo-label">Nova senha</label>
            <input type="password" className="campo-input" autoComplete="new-password" minLength={6}
              value={senha} onChange={e => setSenha(e.target.value)} required />
          </div>
          <div className="campo-grupo">
            <label className="campo-label">Confirmar senha</label>
            <input type="password" className="campo-input" autoComplete="new-password" minLength={6}
              value={confirmar} onChange={e => setConfirmar(e.target.value)} required />
          </div>
        </>
      )}

      <button type="submit" className="btn btn-primario" style={botao} disabled={enviando}>
        {enviando ? 'Aguarde...' : passo === 'email' ? 'Enviar código' : 'Trocar senha'}
      </button>
      <button type="button" style={link} onClick={onVoltar}>Voltar ao login</button>
    </form>
  )
}
