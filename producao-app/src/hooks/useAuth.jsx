import { useState, useEffect, createContext, useContext } from 'react'
import { supabase } from '../supabaseClient'

const AuthContext = createContext(null)

export const MSG_DESATIVADO = 'Usuário desativado. Procure o administrador do sistema.'
export const MSG_SO_APP = 'Este usuário acessa apenas pelo aplicativo de campo.'

export function AuthProvider({ children }) {
  const [usuario, setUsuario] = useState(null)
  const [perfil, setPerfil] = useState(null)
  const [carregando, setCarregando] = useState(true)
  const [aviso, setAviso] = useState('')

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUsuario(session?.user ?? null)
      if (session?.user) carregarPerfil(session.user.id)
      else setCarregando(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUsuario(session?.user ?? null)
      if (session?.user) carregarPerfil(session.user.id)
      else {
        setPerfil(null)
        setCarregando(false)
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  async function carregarPerfil(uuid) {
    const { data } = await supabase
      .from('d_auth_user')
      .select('*, d_auth_roles(name)')
      .eq('uuid', uuid)
      .single()
    if (data?.ativo === false) {
      setAviso(MSG_DESATIVADO)
      setPerfil(null)
      setUsuario(null)
      setCarregando(false)
      await supabase.auth.signOut({ scope: 'local' })
      return
    }
    // Perfil Encarregado: só usa o aplicativo de campo, não entra no sistema web.
    if (data?.d_auth_roles?.name === 'Encarregado') {
      setAviso(MSG_SO_APP)
      setPerfil(null)
      setUsuario(null)
      setCarregando(false)
      await supabase.auth.signOut({ scope: 'local' })
      return
    }
    setPerfil(data)
    setCarregando(false)
  }

  // Aceita e-mail ou celular. O celular é resolvido no servidor (Edge Function prod-login-telefone).
  async function entrar(identificacao, senha) {
    setAviso('')
    const texto = identificacao.trim()
    if (texto.includes('@')) {
      const { error } = await supabase.auth.signInWithPassword({ email: texto, password: senha })
      return error
    }
    const { data, error } = await supabase.functions.invoke('prod-login-telefone', { body: { telefone: texto, senha } })
    if (error) {
      const resposta = await error.context?.json?.().catch(() => null)
      return { mensagem: resposta?.erro || 'Não foi possível entrar com o celular. Tente com o e-mail.' }
    }
    return (await supabase.auth.setSession(data)).error
  }

  async function sair() {
    // só este navegador: o padrão ('global') derruba as sessões do usuário em todos os sistemas e aparelhos
    await supabase.auth.signOut({ scope: 'local' })
  }

  function atualizarPerfil(dados) {
    setPerfil(prev => ({ ...prev, ...dados }))
  }

  return (
    <AuthContext.Provider value={{ usuario, perfil, carregando, aviso, entrar, sair, atualizarPerfil }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
