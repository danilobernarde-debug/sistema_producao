-- As políticas de gravação de d_auth_user consultavam a própria tabela: "infinite recursion detected".
-- A regra continua a mesma (só Super Admin), agora dentro de uma função security definer.
begin;
create or replace function public.fn_prod_eh_super_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from d_auth_user u join d_auth_roles r on r.id = u.role_id
                 where u.uuid = auth.uid() and r.name = 'Super Admin')
$$;
revoke all on function public.fn_prod_eh_super_admin() from public;
grant execute on function public.fn_prod_eh_super_admin() to anon, authenticated, service_role;
alter policy super_admin_update on public.d_auth_user using (public.fn_prod_eh_super_admin());
alter policy super_admin_insert on public.d_auth_user with check (public.fn_prod_eh_super_admin());
commit;

-- conferência (nada é gravado): Super Admin altera 1 linha, outro usuário altera 0
begin;
select set_config('request.jwt.claims', json_build_object('sub', u.uuid, 'role','authenticated')::text, true) is not null
  from d_auth_user u join d_auth_roles r on r.id=u.role_id where r.name='Super Admin' and u.ativo limit 1;
set local role authenticated;
update d_auth_user set nome = nome where email='gustavolemesmoraes@gmail.com';
reset role;
select set_config('request.jwt.claims', json_build_object('sub', u.uuid, 'role','authenticated')::text, true) is not null
  from d_auth_user u join d_auth_roles r on r.id=u.role_id where r.name<>'Super Admin' and u.ativo limit 1;
set local role authenticated;
update d_auth_user set nome = nome where email='gustavolemesmoraes@gmail.com';
rollback;
