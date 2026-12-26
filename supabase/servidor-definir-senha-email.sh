#!/bin/bash
# Roda NO SERVIDOR: pede a senha da conta noreply@dbmachado.com e grava em public.config_email.
set -euo pipefail
read -rsp "Senha de noreply@dbmachado.com: " SENHA_EMAIL; echo
[ -n "$SENHA_EMAIL" ] || { echo "Senha vazia, nada foi gravado." >&2; exit 1; }
export SENHA_EMAIL
docker exec -i -e SENHA_EMAIL supabase-db psql -q -U postgres -d postgres -v ON_ERROR_STOP=1 <<'SQL'
\getenv senha SENHA_EMAIL
insert into public.config_email (servidor, porta, usuario, senha)
values ('ares.hbserver.net', 465, 'noreply@dbmachado.com', :'senha')
on conflict (id) do update set senha = excluded.senha;
SQL
echo "OK: senha gravada."
