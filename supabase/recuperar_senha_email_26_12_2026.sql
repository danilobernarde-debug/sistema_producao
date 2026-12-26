-- Recuperação de senha também por e-mail (roda depois de recuperar_senha_whatsapp_26_12_2026.sql)
begin;

-- Conta que envia os e-mails. Sem políticas: só a service_role (Edge Function) lê.
-- A senha é gravada pelo script servidor-definir-senha-email.sh, nunca neste arquivo.
create table if not exists public.config_email (
  id       int primary key default 1 check (id = 1),
  servidor text not null,
  porta    int  not null,
  usuario  text not null,
  senha    text not null
);
alter table public.config_email enable row level security;
revoke all on public.config_email from public, anon, authenticated;
grant select on public.config_email to service_role;

drop function if exists public.fn_prod_senha_gerar(text, text);

-- Guarda um código novo e devolve o destino (e-mail ou celular). Vazio = não enviar.
create or replace function public.fn_prod_senha_gerar(p_email text, p_hash text, p_canal text)
returns text language plpgsql security definer set search_path = public as $$
declare v_uuid uuid; v_destino text; v_ok uuid;
begin
  select u.uuid, case p_canal when 'email' then u.email when 'whatsapp' then t.telefone end
    into v_uuid, v_destino
    from d_auth_user u left join d_auth_telefone t on t.user_uuid = u.uuid
   where lower(u.email) = lower(trim(p_email)) and u.ativo;
  if v_destino is null then return null; end if;

  insert into d_auth_senha_codigo as c (user_uuid, codigo_hash, expira_em, enviado_em, dia)
  values (v_uuid, p_hash, now() + interval '10 minutes', now(), current_date)
  on conflict (user_uuid) do update
     set codigo_hash = excluded.codigo_hash, expira_em = excluded.expira_em,
         enviado_em = excluded.enviado_em, dia = excluded.dia, tentativas = 0,
         envios = case when c.dia = excluded.dia then c.envios + 1 else 1 end
   where c.enviado_em < now() - interval '1 minute' and (c.dia <> excluded.dia or c.envios < 5)
  returning user_uuid into v_ok;

  if v_ok is null then return null; end if;
  return v_destino;
end $$;

revoke all on function public.fn_prod_senha_gerar(text, text, text) from public, anon, authenticated;
grant execute on function public.fn_prod_senha_gerar(text, text, text) to service_role;

notify pgrst, 'reload schema';
commit;
