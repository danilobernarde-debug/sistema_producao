-- A equipe do encarregado é lida direto de d_colaboradores: sai a cópia em d_auth_user.
begin;
drop trigger if exists trg_prod_usuario_equipe on public.d_auth_user;
drop trigger if exists trg_prod_colaborador_equipe_usuario on public.d_colaboradores;
drop function if exists public.fn_prod_usuario_equipe();
drop function if exists public.fn_prod_colaborador_equipe_usuario();
alter table public.d_auth_user drop column equipe_id;
notify pgrst, 'reload schema';
commit;
select count(*) as view_registro_ok from (select 1 from public.view_prod_registro limit 1) v;
