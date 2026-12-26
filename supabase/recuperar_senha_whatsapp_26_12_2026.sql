-- Recuperação de senha pelo WhatsApp (Edge Function prod-recuperar-senha)
begin;

-- Celular usado para receber o código. Só o Super Admin lê e altera: quem altera o número
-- de um usuário consegue trocar a senha dele.
create table if not exists public.d_auth_telefone (
  user_uuid uuid primary key references public.d_auth_user(uuid) on delete cascade,
  telefone  text not null check (telefone ~ '^55[1-9][0-9]9[0-9]{8}$')
);
alter table public.d_auth_telefone enable row level security;
revoke all on public.d_auth_telefone from public, anon;
grant select, insert, update, delete on public.d_auth_telefone to authenticated;
drop policy if exists super_admin on public.d_auth_telefone;
create policy super_admin on public.d_auth_telefone for all to authenticated
  using (exists (select 1 from d_auth_user u join d_auth_roles r on r.id = u.role_id
                 where u.uuid = auth.uid() and u.ativo and r.name = 'Super Admin'))
  with check (exists (select 1 from d_auth_user u join d_auth_roles r on r.id = u.role_id
                 where u.uuid = auth.uid() and u.ativo and r.name = 'Super Admin'));

-- Código em aberto (só o hash). Sem políticas: ninguém acessa pela API.
create table if not exists public.d_auth_senha_codigo (
  user_uuid   uuid primary key references public.d_auth_user(uuid) on delete cascade,
  codigo_hash text,
  expira_em   timestamptz not null,
  enviado_em  timestamptz not null,
  dia         date not null,
  envios      int not null default 1,
  tentativas  int not null default 0
);
alter table public.d_auth_senha_codigo enable row level security;
revoke all on public.d_auth_senha_codigo from public, anon, authenticated;

-- Guarda um código novo e devolve o celular. Vazio = não enviar (sem cadastro, inativo,
-- pedido há menos de 1 minuto ou já 5 códigos no dia).
create or replace function public.fn_prod_senha_gerar(p_email text, p_hash text)
returns text language plpgsql security definer set search_path = public as $$
declare v_uuid uuid; v_tel text; v_ok uuid;
begin
  select u.uuid, t.telefone into v_uuid, v_tel
    from d_auth_user u join d_auth_telefone t on t.user_uuid = u.uuid
   where lower(u.email) = lower(trim(p_email)) and u.ativo;
  if v_uuid is null then return null; end if;

  insert into d_auth_senha_codigo as c (user_uuid, codigo_hash, expira_em, enviado_em, dia)
  values (v_uuid, p_hash, now() + interval '10 minutes', now(), current_date)
  on conflict (user_uuid) do update
     set codigo_hash = excluded.codigo_hash, expira_em = excluded.expira_em,
         enviado_em = excluded.enviado_em, dia = excluded.dia, tentativas = 0,
         envios = case when c.dia = excluded.dia then c.envios + 1 else 1 end
   where c.enviado_em < now() - interval '1 minute' and (c.dia <> excluded.dia or c.envios < 5)
  returning user_uuid into v_ok;

  if v_ok is null then return null; end if;
  return v_tel;
end $$;

-- Confere o código. Cada chamada gasta uma tentativa (máximo 5); o código certo vale uma vez.
create or replace function public.fn_prod_senha_conferir(p_email text, p_hash text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_uuid uuid; v_hash text;
begin
  update d_auth_senha_codigo c set tentativas = c.tentativas + 1
    from d_auth_user u
   where u.uuid = c.user_uuid and lower(u.email) = lower(trim(p_email)) and u.ativo
     and c.expira_em > now() and c.tentativas < 5 and c.codigo_hash is not null
  returning c.user_uuid, c.codigo_hash into v_uuid, v_hash;

  if v_uuid is null or v_hash <> p_hash then return null; end if;
  -- mantém a linha para o limite de envios do dia continuar contando
  update d_auth_senha_codigo set codigo_hash = null where user_uuid = v_uuid;
  return v_uuid;
end $$;

revoke all on function public.fn_prod_senha_gerar(text, text) from public, anon, authenticated;
revoke all on function public.fn_prod_senha_conferir(text, text) from public, anon, authenticated;
grant execute on function public.fn_prod_senha_gerar(text, text) to service_role;
grant execute on function public.fn_prod_senha_conferir(text, text) to service_role;

notify pgrst, 'reload schema';
commit;
