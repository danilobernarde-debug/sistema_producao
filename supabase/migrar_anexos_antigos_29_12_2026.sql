-- Endereço antigo dos anexos do Storage, guardado antes de migrar para o SharePoint (para poder voltar):
--   update public.f_prod_arquivos a set path = b.path, fullpath = b.fullpath
--     from migracao.f_prod_arquivos_antes_sharepoint b where b.id = a.id;
create schema if not exists migracao;
create table if not exists migracao.f_prod_arquivos_antes_sharepoint as
  select id, path, fullpath, now() as guardado_em from public.f_prod_arquivos where fullpath like 'f_prod_storage/%';
select count(*) from migracao.f_prod_arquivos_antes_sharepoint;
