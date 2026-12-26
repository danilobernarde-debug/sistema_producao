import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth, MSG_DESATIVADO } from '../hooks/useAuth'
import RecuperarSenha from '../components/RecuperarSenha'

export default function Login() {
  const { entrar, aviso } = useAuth()
  const navegar = useNavigate()
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(false)
  const [recuperando, setRecuperando] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setErro('')
    setCarregando(true)
    const error = await entrar(email, senha)
    setCarregando(false)
    if (error) {
      const banido = error.code === 'user_banned' || /banned/i.test(error.message || '')
      setErro(error.mensagem || (banido ? MSG_DESATIVADO : 'E-mail ou senha incorretos.'))
    } else {
      navegar('/')
    }
  }

  return (
    <div style={estilos.pagina}>
      <div style={estilos.card}>
        <div style={estilos.logo}>
          <img src="/Logo, Sem nome, Transparente.PNG" alt="Rede Forte" style={{ height: 64, objectFit: 'contain' }} />
          <div>
            <div style={estilos.logoTitulo}>Sistema de Produção</div>
            <div style={estilos.logoSubtitulo}>D B Machado LTDA</div>
          </div>
        </div>

        {recuperando ? (
          <RecuperarSenha emailInicial={email.includes('@') ? email.trim() : ''} onVoltar={() => setRecuperando(false)} />
        ) : (
        <form onSubmit={handleSubmit}>
          {(erro || aviso) && <div className="alerta alerta-erro">{erro || aviso}</div>}

          <div className="campo-grupo">
            <label className="campo-label">E-mail ou celular</label>
            <input
              type="text"
              className="campo-input"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="seu@email.com ou 00 0 0000-0000"
              autoComplete="username"
              required
              autoFocus
            />
          </div>

          <div className="campo-grupo">
            <label className="campo-label">Senha</label>
            <input
              type="password"
              className="campo-input"
              value={senha}
              onChange={e => setSenha(e.target.value)}
              placeholder="••••••••"
              required
            />
          </div>

          <button
            type="submit"
            className="btn btn-primario"
            style={{ width: '100%', justifyContent: 'center', marginTop: 8 }}
            disabled={carregando}
          >
            {carregando ? (
              <><div className="spinner" style={{ borderTopColor: 'white' }} /> Entrando...</>
            ) : 'Entrar'}
          </button>

          <button type="button" onClick={() => { setErro(''); setRecuperando(true) }}
            style={{ display: 'block', margin: '14px auto 0', background: 'none', border: 'none',
              color: '#1a56db', fontSize: 13, cursor: 'pointer' }}>
            Primeiro acesso ou esqueci a senha
          </button>
        </form>
        )}
      </div>
    </div>
  )
}

const estilos = {
  pagina: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'linear-gradient(135deg, #1e2a3b 0%, #1a56db 100%)',
  },
  card: {
    background: 'white',
    borderRadius: 12,
    padding: '40px 36px',
    width: '100%',
    maxWidth: 380,
    boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
  },
  logo: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    marginBottom: 32,
  },
  logoTitulo: {
    fontSize: 18,
    fontWeight: 700,
    color: '#111827',
  },
  logoSubtitulo: {
    fontSize: 12,
    color: '#6b7280',
  },
}
