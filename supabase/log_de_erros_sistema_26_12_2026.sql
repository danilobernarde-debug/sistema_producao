-- De qual sistema veio o erro.
alter table public.d_log_erros add column if not exists sistema text not null default 'Produção' check (length(sistema) <= 50);
grant insert (sistema) on public.d_log_erros to authenticated;
notify pgrst, 'reload schema';
