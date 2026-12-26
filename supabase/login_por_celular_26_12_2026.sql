-- Login com celular + senha (Edge Function prod-login-telefone)
begin;
-- cada número só pode identificar um usuário
alter table public.d_auth_telefone add constraint d_auth_telefone_telefone_key unique (telefone);

create table if not exists public.d_auth_login_tentativa (
  telefone text primary key,
  inicio   timestamptz not null,
  total    int not null
);
alter table public.d_auth_login_tentativa enable row level security;
revoke all on public.d_auth_login_tentativa from public, anon, authenticated;

-- Devolve o e-mail do celular. Conta a tentativa: no máximo 10 a cada 15 minutos (o acerto zera).
create or replace function public.fn_prod_login_telefone(p_telefone text)
returns text language plpgsql security definer set search_path = public as $$
declare v_email text; v_total int;
begin
  select u.email into v_email from d_auth_telefone t join d_auth_user u on u.uuid = t.user_uuid
   where t.telefone = p_telefone;
  if v_email is null then return null; end if;

  insert into d_auth_login_tentativa as a values (p_telefone, now(), 1)
  on conflict (telefone) do update
     set total  = case when a.inicio < now() - interval '15 minutes' then 1 else a.total + 1 end,
         inicio = case when a.inicio < now() - interval '15 minutes' then now() else a.inicio end
  returning total into v_total;

  if v_total > 10 then return null; end if;
  return v_email;
end $$;
revoke all on function public.fn_prod_login_telefone(text) from public, anon, authenticated;
grant execute on function public.fn_prod_login_telefone(text) to service_role;
grant delete, select on public.d_auth_login_tentativa to service_role;
notify pgrst, 'reload schema';
commit;
