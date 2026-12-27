-- Confere o código de senha sem consumir (tela "confirme o código" antes da senha nova).
-- Erro conta como tentativa (máximo 5); acerto não conta, e o código segue valendo para a troca.
create or replace function public.fn_prod_senha_checar(p_email text, p_hash text)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_ok boolean;
begin
  update d_auth_senha_codigo c
     set tentativas = c.tentativas + case when c.codigo_hash = p_hash then 0 else 1 end
    from d_auth_user u
   where u.uuid = c.user_uuid and lower(u.email) = lower(trim(p_email)) and u.ativo
     and c.expira_em > now() and c.tentativas < 5 and c.codigo_hash is not null
  returning c.codigo_hash = p_hash into v_ok;
  return coalesce(v_ok, false);
end $$;
revoke all on function public.fn_prod_senha_checar(text, text) from public, anon, authenticated;
grant execute on function public.fn_prod_senha_checar(text, text) to service_role;
notify pgrst, 'reload schema';
