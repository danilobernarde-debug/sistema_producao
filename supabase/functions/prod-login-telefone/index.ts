// Sistema Produção — login com celular + senha. Descobre o e-mail no servidor (sem revelá-lo a quem
// erra a senha) e devolve a sessão. Chamada sem login; o limite de tentativas está em fn_prod_login_telefone.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const URL_SUPABASE = Deno.env.get("SUPABASE_URL")!;
const CHAVE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ERRO_LOGIN = "Celular ou senha incorretos. Após muitas tentativas, aguarde 15 minutos ou entre com o e-mail.";

function responder(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

function chamar(caminho: string, method: string, corpo?: unknown) {
  return fetch(`${URL_SUPABASE}${caminho}`, {
    method,
    headers: { apikey: CHAVE, Authorization: `Bearer ${CHAVE}`, "Content-Type": "application/json" },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return responder({ erro: "Método não permitido." }, 405);

  try {
    const corpo = await req.json().catch(() => ({}));
    let telefone = String(corpo.telefone ?? "").replace(/\D/g, "");
    if (telefone.length === 11) telefone = `55${telefone}`;
    const senha = String(corpo.senha ?? "");
    if (!/^55[1-9]\d9\d{8}$/.test(telefone) || !senha) return responder({ erro: ERRO_LOGIN }, 400);

    const busca = await chamar("/rest/v1/rpc/fn_prod_login_telefone", "POST", { p_telefone: telefone });
    if (!busca.ok) throw new Error(`fn_prod_login_telefone: ${busca.status} ${await busca.text()}`);
    const email = await busca.json();
    if (!email) return responder({ erro: ERRO_LOGIN }, 400);

    const res = await chamar("/auth/v1/token?grant_type=password", "POST", { email, password: senha });
    const sessao = await res.json();
    if (!res.ok) {
      const banido = /banned/i.test(JSON.stringify(sessao));
      return responder({ erro: banido ? "Usuário desativado. Procure o administrador do sistema." : ERRO_LOGIN }, 400);
    }

    await chamar(`/rest/v1/d_auth_login_tentativa?telefone=eq.${telefone}`, "DELETE");
    return responder({ access_token: sessao.access_token, refresh_token: sessao.refresh_token });
  } catch (e) {
    console.error(e);
    return responder({ erro: "Erro no servidor. Tente de novo ou entre com o e-mail." }, 500);
  }
});
