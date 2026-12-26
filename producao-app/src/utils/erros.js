// Ponto único por onde passam as falhas do Supabase: grava em d_log_erros e troca a mensagem
// técnica do banco por um texto claro. Para traduzir um caso novo, acrescente abaixo.

const POR_RESTRICAO = {
  d_auth_user_nome_key: 'Já existe um usuário com esse nome.',
  d_auth_user_email_key: 'Já existe um usuário com esse e-mail.',
  uq_d_auth_user_colaborador: 'Este colaborador já está vinculado a outro usuário.',
  d_auth_telefone_telefone_key: 'Este celular já está em outro usuário.',
}

const POR_CODIGO = {
  23505: 'Já existe um cadastro com esses dados.',
  23503: 'Não é possível concluir: este item está ligado a outros registros.',
  23502: 'Falta preencher um campo obrigatório.',
  23514: 'Um dos valores informados não é aceito.',
  '23P01': 'O período informado se sobrepõe a outro já cadastrado.',
  '22P02': 'Um dos valores está em formato inválido.',
  22007: 'Data em formato inválido.',
  22008: 'Data fora do intervalo aceito.',
  42501: 'Você não tem permissão para fazer isso.',
  57014: 'A consulta demorou demais. Tente um filtro menor.',
  PGRST301: 'Sua sessão expirou. Entre novamente.',
  PGRST303: 'Sua sessão expirou. Entre novamente.',
}

// Códigos que as telas tratam pelo texto original.
const MANTER = ['P0001', '42P01', 'PGRST202', 'PGRST205'] // P0001 = mensagem escrita por nós no banco

export function traduzirErro({ code, message = '' }) {
  if (MANTER.includes(code)) return message
  const restricao = Object.keys(POR_RESTRICAO).find(nome => message.includes(`"${nome}"`))
  return POR_RESTRICAO[restricao] || POR_CODIGO[code] || 'Não foi possível concluir. O erro foi registrado.'
}

const cortar = (texto, n) => (texto ? String(texto).slice(0, n) : null)

// fetch usado pelo cliente do Supabase. `registrar` grava a linha no log.
export function fetchComLog(registrar) {
  return async (entrada, opcoes) => {
    const resposta = await fetch(entrada, opcoes)
    if (resposta.ok) return resposta

    const url = new URL(typeof entrada === 'string' ? entrada : entrada.url || String(entrada))
    // login fica de fora; o próprio log e o de páginas não se registram
    const area = url.pathname.match(/^\/(rest|storage|functions)\/v1\/(.*)/)
    if (!area || /d_log_erros|pageview/.test(url.pathname)) return resposta

    const corpo = await resposta.clone().json().catch(() => null)
    if (!corpo || corpo.code === 'PGRST116') return resposta // PGRST116: busca sem resultado

    const doBanco = area[1] === 'rest'
    const mensagem = corpo.message || corpo.erro || corpo.error
    const exibida = doBanco ? traduzirErro(corpo) : mensagem
    // só "Key (...)": outros detalhes do Postgres trazem a linha inteira do formulário
    const detalhes = String(corpo.details || '').startsWith('Key ') ? corpo.details : null

    registrar({
      tela: cortar(window.location.pathname, 200),
      acao: cortar(`${opcoes?.method || 'GET'} ${area[1]}/${area[2]}`, 200),
      codigo: cortar(corpo.code || corpo.statusCode || resposta.status, 50),
      mensagem: cortar(mensagem, 1000),
      detalhes: cortar(detalhes, 1000),
      exibida: cortar(exibida, 300),
    })

    if (!doBanco) return resposta
    return new Response(JSON.stringify({ ...corpo, message: exibida }), {
      status: resposta.status, statusText: resposta.statusText, headers: resposta.headers,
    })
  }
}
