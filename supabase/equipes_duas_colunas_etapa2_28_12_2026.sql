-- Etapa 2 (depois de publicar o app): apaga as colunas repetidas.

begin;

alter table public.d_equipes drop column sistema_producao, drop column sistema_uau;

notify pgrst, 'reload schema';

commit;
