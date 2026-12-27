// Sistema Produção — recuperação de senha com código enviado por e-mail (SMTP) ou
// pelo WhatsApp (Evolution).
// Chamada sem login (o container das functions roda com VERIFY_JWT=false): a proteção está
// nas funções fn_prod_senha_* do banco (limite de envios e de tentativas).

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const URL_SUPABASE = Deno.env.get("SUPABASE_URL")!;
const CHAVE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

function responder(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

function chamar(caminho: string, method: string, corpo: unknown) {
  return fetch(`${URL_SUPABASE}${caminho}`, {
    method,
    headers: { apikey: CHAVE, Authorization: `Bearer ${CHAVE}`, "Content-Type": "application/json" },
    body: JSON.stringify(corpo),
  });
}

async function rpc(nome: string, args: unknown) {
  const res = await chamar(`/rest/v1/rpc/${nome}`, "POST", args);
  if (!res.ok) throw new Error(`${nome}: ${res.status} ${await res.text()}`);
  return await res.json();
}

// E-mail do usuário dono do celular ("" se o número não estiver cadastrado).
async function emailDoCelular(valor: string) {
  let n = valor.replace(/\D/g, "");
  if (n.length === 11) n = `55${n}`;
  if (!/^55\d{11}$/.test(n)) return "";
  const res = await fetch(`${URL_SUPABASE}/rest/v1/d_auth_telefone?telefone=eq.${n}&select=d_auth_user(email)`, {
    headers: { apikey: CHAVE, Authorization: `Bearer ${CHAVE}` },
  });
  if (!res.ok) throw new Error(`d_auth_telefone: ${res.status} ${await res.text()}`);
  return String((await res.json())[0]?.d_auth_user?.email ?? "").toLowerCase();
}

async function hash(email: string, codigo: string) {
  const dados = new TextEncoder().encode(`${CHAVE}|${email}|${codigo}`);
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", dados));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

const b64 = (texto: string) => btoa(String.fromCharCode(...new TextEncoder().encode(texto)));

// Cliente SMTP mínimo (TLS direto, porta 465), para não depender de biblioteca externa.
async function enviarEmail(para: string, assunto: string, texto: string) {
  const res = await fetch(`${URL_SUPABASE}/rest/v1/config_email?select=*`, {
    headers: { apikey: CHAVE, Authorization: `Bearer ${CHAVE}` },
  });
  const conta = res.ok ? (await res.json())[0] : null;
  if (!conta) throw new Error(`Conta de e-mail não configurada em config_email (${res.status}).`);
  if (/[\r\n<>]/.test(para)) throw new Error("Destinatário inválido.");

  const conexao = await Deno.connectTls({ hostname: conta.servidor, port: conta.porta });
  const limite = setTimeout(() => conexao.close(), 20_000);
  const leitor = conexao.readable.pipeThrough(new TextDecoderStream()).getReader();
  const escritor = conexao.writable.getWriter();
  let buffer = "";

  // Lê uma resposta completa (a última linha é "250 ...", sem hífen) e confere o código.
  async function esperar(codigo: string) {
    let fim: RegExpMatchArray | null;
    while (!(fim = buffer.match(/^\d{3}(?: [^\n]*)?\n/m))) {
      const { value, done } = await leitor.read();
      if (done) throw new Error("Servidor de e-mail fechou a conexão.");
      buffer += value;
    }
    buffer = buffer.slice(fim.index! + fim[0].length);
    if (!fim[0].startsWith(codigo)) throw new Error(`SMTP: ${fim[0].trim()}`);
  }
  async function comando(linha: string, codigo: string) {
    await escritor.write(new TextEncoder().encode(`${linha}\r\n`));
    await esperar(codigo);
  }

  try {
    const dominio = conta.usuario.split("@")[1];
    await esperar("220");
    await comando(`EHLO ${dominio}`, "250");
    await comando(`AUTH PLAIN ${b64(`\0${conta.usuario}\0${conta.senha}`)}`, "235");
    await comando(`MAIL FROM:<${conta.usuario}>`, "250");
    await comando(`RCPT TO:<${para}>`, "250");
    await comando("DATA", "354");
    await comando([
      `From: =?UTF-8?B?${b64("Sistema de Produção")}?= <${conta.usuario}>`,
      `To: <${para}>`,
      `Subject: =?UTF-8?B?${b64(assunto)}?=`,
      `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
      `Message-ID: <${crypto.randomUUID()}@${dominio}>`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      b64(texto).replace(/.{76}/g, "$&\r\n"),
      ".",
    ].join("\r\n"), "250");
    await escritor.write(new TextEncoder().encode("QUIT\r\n"));
  } finally {
    clearTimeout(limite);
    try { conexao.close(); } catch { /* já fechada */ }
  }
}

async function enviarCodigo(email: string, canal: "email" | "whatsapp") {
  const codigo = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
  const destino = await rpc("fn_prod_senha_gerar", { p_email: email, p_hash: await hash(email, codigo), p_canal: canal });
  if (!destino) return;

  const mensagem = `Sistema de Produção: seu código para criar uma nova senha é ${codigo}. ` +
    `Vale por 10 minutos. Se você não pediu, ignore esta mensagem.`;
  if (canal === "email") return await enviarEmail(destino, "Código para nova senha", mensagem);

  const base = (Deno.env.get("EVOLUTION_API_URL") ?? "").replace(/\/$/, "");
  const instancia = Deno.env.get("EVOLUTION_INSTANCE_NAME") ?? "";
  const res = await fetch(`${base}/message/sendText/${encodeURIComponent(instancia)}`, {
    method: "POST",
    headers: { apikey: Deno.env.get("EVOLUTION_API_KEY") ?? "", "Content-Type": "application/json" },
    body: JSON.stringify({
      number: destino,
      text: mensagem,
    }),
  });
  if (!res.ok) console.error(`Evolution recusou o envio: ${res.status} ${await res.text()}`);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return responder({ erro: "Método não permitido." }, 405);

  try {
    const corpo = await req.json().catch(() => ({}));
    const celular = String(corpo.telefone ?? "");
    const email = celular ? await emailDoCelular(celular) : String(corpo.email ?? "").trim().toLowerCase();
    if (!email && !celular) return responder({ erro: "Informe o e-mail ou o celular." }, 400);
    // número não cadastrado: responde igual, sem enviar nada
    if (!email && corpo.acao === "enviar") return responder({ ok: true });

    if (corpo.acao === "enviar") {
      // Envia em segundo plano: a resposta é igual e no mesmo tempo para qualquer e-mail.
      const tarefa = enviarCodigo(email, celular || corpo.canal === "whatsapp" ? "whatsapp" : "email").catch((e) => console.error(e));
      // deno-lint-ignore no-explicit-any
      (globalThis as any).EdgeRuntime?.waitUntil(tarefa);
      return responder({ ok: true });
    }

    if (corpo.acao === "conferir") {
      const codigo = String(corpo.codigo ?? "").replace(/\D/g, "");
      const ok = await rpc("fn_prod_senha_checar", { p_email: email, p_hash: await hash(email, codigo) });
      if (!ok) return responder({ erro: "Código inválido ou vencido. Peça um novo se precisar." }, 400);
      return responder({ ok: true });
    }

    if (corpo.acao === "trocar") {
      const codigo = String(corpo.codigo ?? "").replace(/\D/g, "");
      const senha = String(corpo.senha ?? "");
      if (senha.length < 6) return responder({ erro: "A senha deve ter pelo menos 6 caracteres." }, 400);

      const uuid = await rpc("fn_prod_senha_conferir", { p_email: email, p_hash: await hash(email, codigo) });
      if (!uuid) return responder({ erro: "Código inválido ou vencido. Peça um novo se precisar." }, 400);

      const res = await chamar(`/auth/v1/admin/users/${uuid}`, "PUT", { password: senha });
      if (!res.ok) {
        console.error(`Falha ao trocar a senha: ${res.status} ${await res.text()}`);
        return responder({ erro: "Não foi possível trocar a senha. Peça um novo código." }, 500);
      }
      return responder({ ok: true });
    }

    return responder({ erro: "Ação inválida." }, 400);
  } catch (e) {
    console.error(e);
    return responder({ erro: "Erro no servidor. Tente de novo." }, 500);
  }
});
