-- Foto de registro rejeitado do app de campo: vai para o SharePoint e sai do bucket campo-fotos.
-- sharepoint_path guarda onde o arquivo ficou. Pode ser repetido sem problema.
alter table public.campo_registro_fotos add column if not exists sharepoint_path text;
notify pgrst, 'reload schema';
