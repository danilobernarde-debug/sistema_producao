-- Placa do lançamento validada contra o cadastro de veículos do Frotas (mesmo banco).
-- Não abre as tabelas frota_* : as funções devolvem só a placa.
-- Aceita veículo ATIVO, em OFICINA ou PARADO, de qualquer regional.
-- Desfazer: drop function fn_prod_placa_existe(text); drop function fn_prod_placas();
begin;

-- usada pelo app de campo, que guarda as placas no aparelho para validar sem internet (não mostra a lista)
create or replace function public.fn_prod_placas()
returns setof text
language sql stable security definer set search_path = public
as $$
  with cadastro as (
    select upper(regexp_replace(v.placa, '[^A-Za-z0-9]', '', 'g')) as p
      from public.frota_veiculos v
     where v.status::text in ('ATIVO', 'OFICINA', 'PARADO')
       and exists (select 1 from public.d_auth_user u where u.uuid = auth.uid() and u.ativo)
  )
  -- aceita a placa antiga e a Mercosul: o 5º caractere muda de número para letra (0=A ... 9=J)
  select p from cadastro
  union
  select overlay(p placing chr(65 + substr(p, 5, 1)::int) from 5 for 1) from cadastro
   where p ~ '^[A-Z]{3}[0-9]{4}$'
  union
  select overlay(p placing (ascii(substr(p, 5, 1)) - 65)::text from 5 for 1) from cadastro
   where p ~ '^[A-Z]{3}[0-9][A-J][0-9]{2}$'
$$;

-- usada pela web: só responde se a placa digitada existe
create or replace function public.fn_prod_placa_existe(p_placa text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.fn_prod_placas() p
     where p = upper(regexp_replace(coalesce(p_placa, ''), '[^A-Za-z0-9]', '', 'g')))
$$;

revoke all on function public.fn_prod_placas(), public.fn_prod_placa_existe(text) from public, anon;
grant execute on function public.fn_prod_placas(), public.fn_prod_placa_existe(text) to authenticated;

notify pgrst, 'reload schema';
commit;
