-- No Supabase local o pgcrypto fica no schema extensions: sem search_path, gen_salt não é encontrado.
alter function public.criar_usuario_auth(text, text, text, bigint) set search_path = public, extensions, auth;
