import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../supabaseClient'
import { Modal } from '../../components/TabelaCRUD'
import { useAuth } from '../../hooks/useAuth'
import SelectPesquisavel from '../../components/SelectPesquisavel'

const ESTILO_INATIVO = {
  display: 'inline-block', marginLeft: 6, padding: '1px 6px', borderRadius: 4,
  background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', fontSize: 10, fontWeight: 600,
}

const MSG_CELULAR = 'Celular inválido. Use DDD + número, por exemplo 63 9 9999-9999.'

// '' = sem celular; null = inválido; senão devolve com o 55 do país
function normalizarCelular(valor) {
  let n = valor.replace(/\D/g, '')
  if (n.length === 11) n = '55' + n
  if (!n) return ''
  return /^55[1-9]\d9\d{8}$/.test(n) ? n : null
}

// Máscara 00 0 0000-0000 (se colarem o número com o 55 do país, ele é retirado)
function mascaraCelular(valor) {
  let n = valor.replace(/\D/g, '')
  if (n.length > 11 && n.startsWith('55')) n = n.slice(2)
  n = n.slice(0, 11)
  let texto = n.slice(0, 2)
  if (n.length > 2) texto += ' ' + n.slice(2, 3)
  if (n.length > 3) texto += ' ' + n.slice(3, 7)
  if (n.length > 7) texto += '-' + n.slice(7)
  return texto
}

export default function GerenciarUsuarios() {
  const navegar = useNavigate()
  const { usuario: eu } = useAuth()
  const [usuarios, setUsuarios]               = useState([])
  const [selecionado, setSelecionado]         = useState(null)
  const [form, setForm]                       = useState({ nome: '', role_id: '', colaborador_id: '', equipe_id: '', telefone: '' })
  const [roles, setRoles]                     = useState([])
  const [colaboradores, setColaboradores]     = useState([])
  const [equipes, setEquipes]                 = useState([])
  const [todosContratos, setTodosContratos]   = useState([])
  const [contratosUsuario, setContratosUsuario] = useState([])
  const [carregando, setCarregando]           = useState(true)
  const [salvando, setSalvando]               = useState(false)
  const [erro, setErro]                       = useState('')
  const [sucesso, setSucesso]                 = useState('')
  const [modalNovo, setModalNovo]             = useState(false)
  const [modalSenha, setModalSenha]           = useState(false)
  const [formNovo, setFormNovo]               = useState({ email: '', senha: '', confirmar: '', nome: '', role_id: '', telefone: '' })
  const [formSenha, setFormSenha]             = useState({ senha: '', confirmar: '' })
  const fileInputRef                          = useRef(null)

  useEffect(() => { carregarDados() }, [])

  const ehEncarregado = roles.find(r => String(r.id) === String(form.role_id))?.name === 'Encarregado'
  const opcoesColaboradores = colaboradores.map(c => ({ valor: c.id, label: c.matricula_nome }))
  const opcoesEquipes = equipes.map(e => ({
    valor: e.id,
    label: e.sistema_producao || e.equipe,
    sublabel: todosContratos.find(c => c.id === e.contrato_id)?.descricao,
  }))

  async function carregarDados() {
    const [{ data: uData }, { data: rData }, { data: cData }, { data: colData }, { data: eqData }] = await Promise.all([
      supabase.from('d_auth_user').select('*, d_auth_roles(name)').order('nome'),
      supabase.from('d_auth_roles').select('*').order('name'),
      supabase.from('d_contratos').select('id, descricao').order('descricao'),
      supabase.from('d_colaboradores').select('id, matricula_nome').eq('is_ativo', true).order('matricula_nome'),
      supabase.from('d_equipes').select('id, equipe, sistema_producao, contrato_id').eq('is_ativo', true).order('sistema_producao'),
    ])
    setUsuarios(uData || [])
    setRoles(rData || [])
    setTodosContratos(cData || [])
    setColaboradores(colData || [])
    setEquipes(eqData || [])
    setCarregando(false)
  }

  const telefoneSalvo                         = useRef('')

  async function selecionarUsuario(u) {
    setSelecionado(u)
    window.scrollTo({ top: 0 })
    setForm({
      nome: u.nome || '', role_id: u.role_id || '',
      colaborador_id: u.colaborador_id || '', equipe_id: u.equipe_id || '', telefone: '',
    })
    telefoneSalvo.current = ''
    setErro('')
    setSucesso('')
    const { data } = await supabase.from('d_auth_contratos').select('contrato_id').eq('user_uuid', u.uuid)
    setContratosUsuario((data || []).map(c => c.contrato_id))
    const { data: tel } = await supabase.from('d_auth_telefone').select('telefone').eq('user_uuid', u.uuid).maybeSingle()
    telefoneSalvo.current = tel?.telefone || ''
    // na tela o número aparece sem o 55 do país
    setForm(p => ({ ...p, telefone: mascaraCelular(telefoneSalvo.current) }))
  }

  async function salvarPerfil() {
    setSalvando(true)
    setErro('')
    setSucesso('')
    const telefone = normalizarCelular(form.telefone)
    if (telefone === null) { setSalvando(false); setErro(MSG_CELULAR); return }
    // Encarregado e equipe só valem para o perfil Encarregado: para os outros perfis o vínculo é mantido como está.
    const vinculo = ehEncarregado
      ? {
          colaborador_id: form.colaborador_id ? Number(form.colaborador_id) : null,
          equipe_id: form.equipe_id ? Number(form.equipe_id) : null,
        }
      : {}
    const { error } = await supabase.from('d_auth_user')
      .update({ nome: form.nome, role_id: form.role_id || null, ...vinculo })
      .eq('uuid', selecionado.uuid)
    let erroTelefone = null
    if (!error && telefone !== telefoneSalvo.current) {
      const tabela = supabase.from('d_auth_telefone')
      const res = telefone
        ? await tabela.upsert({ user_uuid: selecionado.uuid, telefone })
        : await tabela.delete().eq('user_uuid', selecionado.uuid)
      erroTelefone = res.error
      if (!erroTelefone) telefoneSalvo.current = telefone
    }
    setSalvando(false)
    if (erroTelefone) { setErro('Erro ao salvar o celular: ' + erroTelefone.message); return }
    if (error) {
      setErro(error.code === '23505'
        ? 'Este encarregado já está vinculado a outro usuário.'
        : error.message)
      return
    }
    setSucesso('Perfil salvo.')
    await carregarDados()
    setSelecionado(prev => ({ ...prev, nome: form.nome, role_id: form.role_id, ...vinculo }))
  }

  async function toggleContrato(contratoId) {
    const temAcesso = contratosUsuario.includes(contratoId)
    if (temAcesso) {
      const { error } = await supabase.from('d_auth_contratos')
        .delete().eq('user_uuid', selecionado.uuid).eq('contrato_id', contratoId)
      if (!error) setContratosUsuario(prev => prev.filter(c => c !== contratoId))
    } else {
      const { error } = await supabase.from('d_auth_contratos')
        .insert({ user_uuid: selecionado.uuid, contrato_id: contratoId, read: true })
      if (!error) setContratosUsuario(prev => [...prev, contratoId])
    }
  }

  async function criarUsuario() {
    setErro('')
    const email = formNovo.email.trim().toLowerCase()
    if (!email || !formNovo.nome) {
      setErro('Preencha e-mail e nome.'); return
    }
    const telefone = normalizarCelular(formNovo.telefone)
    if (telefone === null) { setErro(MSG_CELULAR); return }
    if (!formNovo.role_id) {
      setErro('Selecione um perfil de acesso.'); return
    }
    if (formNovo.senha !== formNovo.confirmar) {
      setErro('As senhas não coincidem.'); return
    }
    if (formNovo.senha && formNovo.senha.length < 6) {
      setErro('A senha deve ter pelo menos 6 caracteres.'); return
    }
    setSalvando(true)
    // Sem senha informada: grava uma aleatória que ninguém conhece; o usuário cria a dele em "Primeiro acesso".
    const senha = formNovo.senha || Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, '0')).join('')
    const { data: novoUuid, error: errRpc } = await supabase.rpc('criar_usuario_auth', {
      p_email: email,
      p_password: senha,
      p_nome: formNovo.nome,
      p_role_id: formNovo.role_id,
    })
    let errTel = null
    if (!errRpc && telefone) {
      errTel = (await supabase.from('d_auth_telefone').insert({ user_uuid: novoUuid, telefone })).error
    }
    setSalvando(false)
    if (errRpc) { setErro(errRpc.message); return }
    if (errTel) alert('Usuário criado, mas o celular não foi salvo: ' + errTel.message)
    setModalNovo(false)
    setFormNovo({ email: '', senha: '', confirmar: '', nome: '', role_id: '', telefone: '' })
    await carregarDados()
  }

  async function excluirUsuario() {
    if (!confirm(`Excluir o usuário "${selecionado.nome || selecionado.email}"? Esta ação não pode ser desfeita.`)) return
    setSalvando(true)
    setErro('')
    const { error } = await supabase.rpc('deletar_usuario_auth', { p_uuid: selecionado.uuid })
    setSalvando(false)
    if (error) {
      if (error.message.includes('f_prod_registro'))
        setErro('Não é possível excluir este usuário pois ele possui registros de produção vinculados.')
      else
        setErro(error.message)
      return
    }
    setSelecionado(null)
    setContratosUsuario([])
    await carregarDados()
  }

  async function alternarStatus() {
    const desativando = selecionado.ativo !== false
    if (desativando && !confirm(`Desativar o usuário "${selecionado.nome || selecionado.email}"? Ele não conseguirá mais entrar no sistema.`)) return
    setSalvando(true)
    setErro('')
    setSucesso('')
    const { error } = await supabase.rpc('definir_status_usuario', {
      p_uuid: selecionado.uuid,
      p_ativo: !desativando,
    })
    setSalvando(false)
    if (error) { setErro(error.message); return }
    const ativo = !desativando
    setSelecionado(prev => ({ ...prev, ativo }))
    setUsuarios(prev => prev.map(u => u.uuid === selecionado.uuid ? { ...u, ativo } : u))
    setSucesso(ativo ? 'Usuário ativado.' : 'Usuário desativado.')
  }

  async function alterarSenha() {
    setErro('')
    if (!formSenha.senha) { setErro('Digite a nova senha.'); return }
    if (formSenha.senha !== formSenha.confirmar) { setErro('As senhas não coincidem.'); return }
    if (formSenha.senha.length < 6) { setErro('A senha deve ter pelo menos 6 caracteres.'); return }
    setSalvando(true)
    const { error } = await supabase.rpc('alterar_senha_usuario', {
      p_uuid: selecionado.uuid,
      p_senha: formSenha.senha,
    })
    setSalvando(false)
    if (error) { setErro(error.message); return }
    setModalSenha(false)
    setFormSenha({ senha: '', confirmar: '' })
    setSucesso('Senha alterada com sucesso.')
  }

  async function handleFotoChange(e) {
    const file = e.target.files[0]
    if (!file) return
    e.target.value = ''
    if (file.size > 3 * 1024 * 1024) { setErro('A imagem deve ter no máximo 3 MB.'); return }
    setSalvando(true)
    setErro('')
    setSucesso('')
    const ext = file.name.split('.').pop()
    const path = `${selecionado.uuid}.${ext}`
    const { error: uploadErr } = await supabase.storage.from('user_photos').upload(path, file, { upsert: true })
    if (uploadErr) { setErro(uploadErr.message); setSalvando(false); return }
    const { data: urlData } = supabase.storage.from('user_photos').getPublicUrl(path)
    const foto_url = urlData.publicUrl
    const { error: updateErr } = await supabase.from('d_auth_user').update({ foto_url }).eq('uuid', selecionado.uuid)
    setSalvando(false)
    if (updateErr) { setErro(updateErr.message); return }
    setSelecionado(prev => ({ ...prev, foto_url }))
    setUsuarios(prev => prev.map(u => u.uuid === selecionado.uuid ? { ...u, foto_url } : u))
    setSucesso('Foto atualizada.')
  }

  const [busca, setBusca] = useState('')
  const usuariosFiltrados = usuarios.filter(u =>
    !busca.trim() ||
    u.nome?.toLowerCase().includes(busca.toLowerCase()) ||
    u.email?.toLowerCase().includes(busca.toLowerCase())
  )

  return (
    <div className="pagina">
      <div className="pagina-header usuarios-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button className="btn btn-secundario" onClick={() => navegar('/configuracoes')}
            style={{ padding: '6px 12px', fontSize: 13 }}>← Voltar</button>
          <h1 className="pagina-titulo" style={{ margin: 0 }}>Usuários</h1>
        </div>
        <button className="btn btn-primario btn-novo" onClick={() => { setErro(''); setModalNovo(true) }}>+ Novo Usuário</button>
      </div>

      {carregando ? (
        <div className="loading"><div className="spinner" /> Carregando...</div>
      ) : (
        <div className={`usuarios-layout${selecionado ? ' usuarios-com-selecao' : ''}`}>

          {/* Lista de usuários */}
          <div className="card usuarios-lista">
            <div style={{ padding: '12px 12px 8px', borderBottom: '1px solid #f3f4f6' }}>
              <input
                className="campo-input"
                style={{ margin: 0 }}
                placeholder="Pesquisar usuário..."
                value={busca}
                onChange={e => setBusca(e.target.value)}
              />
            </div>
            <div className="usuarios-lista-scroll">
              {usuariosFiltrados.length === 0 ? (
                <div className="vazio" style={{ padding: 24 }}>Nenhum usuário encontrado.</div>
              ) : usuariosFiltrados.map(u => (
              <div
                key={u.uuid}
                className="usuarios-item"
                onClick={() => selecionarUsuario(u)}
                style={{
                  padding: '12px 16px', cursor: 'pointer', borderBottom: '1px solid #f3f4f6',
                  opacity: u.ativo === false ? 0.6 : 1,
                  background: selecionado?.uuid === u.uuid ? '#eff6ff' : 'white',
                  borderLeft: selecionado?.uuid === u.uuid ? '3px solid #2563eb' : '3px solid transparent',
                }}
              >
                <div style={{ fontWeight: 600, fontSize: 14, color: '#1e2a3b' }}>
                  {u.nome || '(sem nome)'}
                  {u.ativo === false && <span style={ESTILO_INATIVO}>Inativo</span>}
                </div>
                <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>{u.email}</div>
                <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 2 }}>{u.d_auth_roles?.name || 'Sem perfil'}</div>
              </div>
            ))}
            </div>{/* fim scroll */}
          </div>{/* fim card */}

          {/* Painel de detalhes */}
          {selecionado ? (
            <div className="usuarios-detalhe" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

              <button className="btn btn-secundario usuarios-voltar" onClick={() => setSelecionado(null)}
                style={{ padding: '6px 12px', fontSize: 13 }}>← Usuários</button>

              {/* Perfil */}
              <div className="card">
                <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 16, color: '#1e2a3b' }}>Perfil</div>

                {/* Avatar */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 20 }}>
                  <div
                    onClick={() => fileInputRef.current.click()}
                    title="Clique para alterar a foto"
                    style={{ position: 'relative', cursor: 'pointer', flexShrink: 0 }}
                  >
                    {selecionado.foto_url ? (
                      <img src={selecionado.foto_url} alt="avatar"
                        style={{ width: 64, height: 64, borderRadius: '50%', objectFit: 'cover', border: '2px solid #e2e8f0' }} />
                    ) : (
                      <div style={{ width: 64, height: 64, borderRadius: '50%', background: '#1a56db', color: 'white',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 26, fontWeight: 700 }}>
                        {(selecionado.nome || 'U')[0].toUpperCase()}
                      </div>
                    )}
                    <div style={{ position: 'absolute', bottom: 0, right: 0, background: '#2563eb', borderRadius: '50%',
                      width: 22, height: 22, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12,
                      border: '2px solid white' }}>
                      📷
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 600, color: '#1e2a3b' }}>
                      {selecionado.nome || '(sem nome)'}
                      {selecionado.ativo === false && <span style={ESTILO_INATIVO}>Inativo</span>}
                    </div>
                    <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>{selecionado.email}</div>
                    <div style={{ fontSize: 12, color: '#9ca3af', marginTop: 2 }}>Clique na foto para alterar</div>
                  </div>
                  <input ref={fileInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleFotoChange} />
                </div>

                <div className="campos-grid">
                  <div className="campo-grupo">
                    <label className="campo-label">Nome <span className="obrigatorio">*</span></label>
                    <input className="campo-input" value={form.nome} onChange={e => setForm(p => ({ ...p, nome: e.target.value }))} />
                  </div>
                  <div className="campo-grupo">
                    <label className="campo-label">E-mail</label>
                    <input className="campo-input" value={selecionado.email} disabled style={{ background: '#f9fafb', color: '#9ca3af' }} />
                  </div>
                  <div className="campo-grupo">
                    <label className="campo-label">Celular (WhatsApp)</label>
                    <input className="campo-input" type="tel" value={form.telefone} placeholder="00 0 0000-0000" inputMode="numeric"
                      title="Usado para recuperar a senha"
                      onChange={e => setForm(p => ({ ...p, telefone: mascaraCelular(e.target.value) }))} />
                  </div>
                  <div className="campo-grupo">
                    <label className="campo-label">Perfil de Acesso</label>
                    <select className="campo-select" value={form.role_id} onChange={e => setForm(p => ({ ...p, role_id: e.target.value }))}>
                      <option value="">Sem perfil</option>
                      {roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                  </div>
                  {ehEncarregado && (
                    <>
                      <div className="campo-grupo">
                        <label className="campo-label">Encarregado vinculado</label>
                        {selecionado.colaborador_id ? (
                          <input className="campo-input" disabled style={{ background: '#f9fafb', color: '#6b7280' }}
                            title="O encarregado vinculado não pode ser alterado"
                            value={opcoesColaboradores.find(o => o.valor === selecionado.colaborador_id)?.label || '(colaborador inativo)'} />
                        ) : (
                          <SelectPesquisavel
                            opcoes={opcoesColaboradores}
                            valor={form.colaborador_id}
                            onChange={v => setForm(p => ({ ...p, colaborador_id: v }))}
                            placeholder="Pesquisar colaborador..."
                          />
                        )}
                      </div>
                      <div className="campo-grupo">
                        <label className="campo-label">Equipe vinculada</label>
                        <SelectPesquisavel
                          opcoes={opcoesEquipes}
                          valor={form.equipe_id}
                          onChange={v => setForm(p => ({ ...p, equipe_id: v }))}
                          placeholder="Pesquisar equipe..."
                        />
                      </div>
                    </>
                  )}
                </div>
                {ehEncarregado && (
                  <div style={{ fontSize: 12, color: '#6b7280', marginTop: -4 }}>
                    No app de campo, os registros deste usuário já abrem com a equipe, o contrato dela e o encarregado preenchidos.
                    Lembre de marcar abaixo o contrato da equipe, para o app conseguir ler os cadastros.
                  </div>
                )}

                {erro && <div className="erro-mensagem" style={{ marginTop: 12 }}>{erro}</div>}
                {sucesso && <div style={{ marginTop: 12, color: '#16a34a', fontSize: 13 }}>{sucesso}</div>}

                <div className="usuarios-acoes">
                  <button className="btn btn-primario" onClick={salvarPerfil} disabled={salvando}>
                    {salvando ? 'Salvando...' : 'Salvar Perfil'}
                  </button>
                  <button className="btn btn-secundario" onClick={() => { setErro(''); setFormSenha({ senha: '', confirmar: '' }); setModalSenha(true) }}>
                    🔑 Alterar Senha
                  </button>
                  <button
                    className="btn btn-secundario"
                    onClick={alternarStatus}
                    disabled={salvando || selecionado.uuid === eu?.id}
                    title={selecionado.uuid === eu?.id ? 'Você não pode desativar o seu próprio usuário' : undefined}
                  >
                    {selecionado.ativo === false ? '✅ Ativar Usuário' : '⛔ Desativar Usuário'}
                  </button>
                  <button
                    className="btn btn-excluir"
                    onClick={excluirUsuario}
                    disabled={salvando}
                    style={{ background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca' }}
                  >
                    🗑 Excluir Usuário
                  </button>
                </div>
              </div>

              {/* Contratos */}
              <div className="card">
                <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 4, color: '#1e2a3b' }}>Contratos com Acesso</div>
                <div style={{ fontSize: 13, color: '#6b7280', marginBottom: 16 }}>
                  Marque os contratos que este usuário pode visualizar.
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {todosContratos.map(c => (
                    <label key={c.id} className="usuarios-contrato" style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', fontSize: 14 }}>
                      <input
                        type="checkbox"
                        checked={contratosUsuario.includes(c.id)}
                        onChange={() => toggleContrato(c.id)}
                        style={{ width: 16, height: 16, cursor: 'pointer' }}
                      />
                      {c.descricao}
                    </label>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 200, color: '#9ca3af' }}>
              Selecione um usuário para editar
            </div>
          )}
        </div>
      )}

      {/* Modal: Novo Usuário */}
      {modalNovo && (
        <Modal titulo="Novo Usuário" onFechar={() => { setModalNovo(false); setErro('') }}>
          <div className="campos-grid">
            <div className="campo-grupo">
              <label className="campo-label">Nome <span className="obrigatorio">*</span></label>
              <input className="campo-input" value={formNovo.nome} onChange={e => setFormNovo(p => ({ ...p, nome: e.target.value }))} />
            </div>
            <div className="campo-grupo">
              <label className="campo-label">E-mail <span className="obrigatorio">*</span></label>
              <input className="campo-input" type="email" value={formNovo.email} onChange={e => setFormNovo(p => ({ ...p, email: e.target.value }))} />
            </div>
            <div className="campo-grupo">
              <label className="campo-label">Perfil de Acesso <span className="obrigatorio">*</span></label>
              <select className="campo-select" value={formNovo.role_id} onChange={e => setFormNovo(p => ({ ...p, role_id: e.target.value }))}>
                <option value="">Sem perfil</option>
                {roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <div className="campo-grupo">
              <label className="campo-label">Celular (WhatsApp)</label>
              <input className="campo-input" type="tel" placeholder="00 0 0000-0000" inputMode="numeric" value={formNovo.telefone} onChange={e => setFormNovo(p => ({ ...p, telefone: mascaraCelular(e.target.value) }))} />
            </div>
            <div className="campo-grupo">
              <label className="campo-label">Senha</label>
              <input className="campo-input" type="password" value={formNovo.senha} onChange={e => setFormNovo(p => ({ ...p, senha: e.target.value }))} />
            </div>
            <div className="campo-grupo">
              <label className="campo-label">Confirmar Senha</label>
              <input className="campo-input" type="password" value={formNovo.confirmar} onChange={e => setFormNovo(p => ({ ...p, confirmar: e.target.value }))} />
            </div>
          </div>
          <div style={{ fontSize: 12, color: '#6b7280' }}>
            Pode deixar a senha em branco: o usuário cria a dele na tela de login, em "Primeiro acesso ou esqueci a senha",
            com o código recebido por e-mail ou WhatsApp.
          </div>
          {erro && <div className="erro-mensagem" style={{ marginTop: 8 }}>{erro}</div>}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="btn btn-secundario" onClick={() => { setModalNovo(false); setErro('') }}>Cancelar</button>
            <button className="btn btn-primario" onClick={criarUsuario} disabled={salvando}>
              {salvando ? 'Criando...' : 'Criar Usuário'}
            </button>
          </div>
        </Modal>
      )}

      {/* Modal: Alterar Senha */}
      {modalSenha && (
        <Modal titulo={`Alterar Senha — ${selecionado?.nome}`} onFechar={() => { setModalSenha(false); setErro('') }}>
          <div className="campos-grid">
            <div className="campo-grupo">
              <label className="campo-label">Nova Senha <span className="obrigatorio">*</span></label>
              <input className="campo-input" type="password" value={formSenha.senha} onChange={e => setFormSenha(p => ({ ...p, senha: e.target.value }))} />
            </div>
            <div className="campo-grupo">
              <label className="campo-label">Confirmar Senha <span className="obrigatorio">*</span></label>
              <input className="campo-input" type="password" value={formSenha.confirmar} onChange={e => setFormSenha(p => ({ ...p, confirmar: e.target.value }))} />
            </div>
          </div>
          {erro && <div className="erro-mensagem" style={{ marginTop: 8 }}>{erro}</div>}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="btn btn-secundario" onClick={() => { setModalSenha(false); setErro('') }}>Cancelar</button>
            <button className="btn btn-primario" onClick={alterarSenha} disabled={salvando}>
              {salvando ? 'Salvando...' : 'Salvar Senha'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
