-- O login (auth.users) é o mesmo da Produção, do Frotas e do RH.
begin;
-- Novo usuário: se o e-mail já tem login, só libera o acesso à Produção (a senha não muda).
create or replace function public.criar_usuario_auth(p_email text, p_password text, p_nome text, p_role_id bigint)
returns uuid language plpgsql security definer set search_path = public, extensions, auth as $$
declare
  new_uid uuid;
begin
  if not exists (
    select 1 from d_auth_roles r join d_auth_user u on u.role_id = r.id
    where r.name = 'Super Admin' and u.uuid = auth.uid()
  ) then
    raise exception 'Acesso negado: requer perfil Super Admin';
  end if;

  select id into new_uid from auth.users where lower(email) = lower(p_email) and not is_sso_user limit 1;
  if new_uid is not null then
    if exists (select 1 from d_auth_user where uuid = new_uid) then
      raise exception 'Este e-mail já está cadastrado na Produção.';
    end if;
  else
    new_uid := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token)
    values ('00000000-0000-0000-0000-000000000000', new_uid, 'authenticated', 'authenticated', p_email,
      crypt(p_password, gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
      now(), now(), '', '', '', '');
    insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (new_uid, p_email, new_uid, jsonb_build_object('sub', new_uid::text, 'email', p_email),
      'email', now(), now(), now());
  end if;

  insert into d_auth_user (uuid, email, nome, role_id) values (new_uid, p_email, p_nome, p_role_id);
  return new_uid;
end $$;

-- Para a tela avisar que o login já existia.
create or replace function public.fn_prod_login_existe(p_email text)
returns boolean language sql stable security definer set search_path = public, auth as $$
  select public.fn_prod_eh_super_admin()
     and exists (select 1 from auth.users where lower(email) = lower(p_email))
$$;
revoke all on function public.fn_prod_login_existe(text) from public, anon;
grant execute on function public.fn_prod_login_existe(text) to authenticated;

-- Excluir: recusa quando o login tem acesso ao Frotas além de consulta.
create or replace function public.deletar_usuario_auth(p_uuid uuid)
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if not exists (
    select 1 from d_auth_roles r join d_auth_user u on u.role_id = r.id
    where r.name = 'Super Admin' and u.uuid = auth.uid()
  ) then
    raise exception 'Acesso negado: requer perfil Super Admin';
  end if;
  if exists (select 1 from frota_perfis where id = p_uuid and papel::text <> 'CONSULTA') then
    raise exception 'Este login também é usado no Frotas e não pode ser excluído por aqui. Use Desativar (vale para os dois sistemas).';
  end if;

  delete from d_auth_contratos where user_uuid = p_uuid;
  delete from d_auth_user      where uuid      = p_uuid;
  delete from auth.identities  where user_id   = p_uuid;
  delete from auth.users       where id        = p_uuid;
end $$;
notify pgrst, 'reload schema';
commit;

-- conferência, nada é gravado
\set ON_ERROR_STOP 0
begin;
select set_config('request.jwt.claims', json_build_object('sub', u.uuid, 'role','authenticated')::text, true) is not null
  from d_auth_user u join d_auth_roles r on r.id=u.role_id where r.name='Super Admin' and u.ativo limit 1;
set local role authenticated;
select fn_prod_login_existe('teste.claude@dbmachado.com') as existe;
select criar_usuario_auth('teste.claude@dbmachado.com','ignorada-123456','Teste Desfazer 26-12', 4) is not null as vinculou;
rollback;
