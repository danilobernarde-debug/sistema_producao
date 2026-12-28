-- Vínculo de d_equipes com o UAU pelo código da composição (frota_uau_composicoes.cod_comp, ex.: COTO01), que é o
-- código da equipe no UAU: não muda se o nome, o item ou a obra mudarem. sistema_uau passa a ser a cópia do nome,
-- preenchida e atualizada por gatilho. Sem chave estrangeira: o código se repete quando a equipe está em várias obras.
--
-- Desfazer:
--   drop trigger trg_prod_uau_renomeou on public.frota_uau_composicoes;
--   drop trigger trg_prod_equipe_nome_uau on public.d_equipes;
--   drop function public.fn_prod_uau_renomeou(), public.fn_prod_equipe_nome_uau(), public.fn_prod_equipes_uau(),
--     public.fn_prod_nome_uau(text);
--   alter table public.d_equipes drop column uau_composicao;
--   update public.d_equipes e set sistema_uau = b.sistema_uau from public.d_equipes_bkp_uau b where b.id = e.id;

begin;

create table public.d_equipes_bkp_uau as select id, sistema_uau from public.d_equipes;
alter table public.d_equipes_bkp_uau enable row level security;
revoke all on public.d_equipes_bkp_uau from anon, authenticated;

alter table public.d_equipes add column uau_composicao text;

-- Nome atual de um código no UAU: prefere a linha que ainda está no UAU e a leitura mais recente.
create function public.fn_prod_nome_uau(p_cod text)
returns text
language sql stable security definer set search_path = public
as $$
  select trim(descricao) from frota_uau_composicoes
   where cod_comp = p_cod and descricao not ilike 'PLACA%'
   order by no_uau desc, sincronizado_em desc, obra, item
   limit 1
$$;
revoke all on function public.fn_prod_nome_uau(text) from public, anon, authenticated;

-- Opções da tela (a lista do UAU é fechada para o navegador): uma linha por código, com as obras onde aparece.
create function public.fn_prod_equipes_uau()
returns table (valor text, label text)
language sql stable security definer set search_path = public
as $$
  select c.cod_comp,
         fn_prod_nome_uau(c.cod_comp) || ' · ' || string_agg(distinct c.obra, ', ')
    from frota_uau_composicoes c
   where fn_prod_usuario_ativo()
     and c.descricao not ilike 'PLACA%'
     and (c.no_uau or exists (select 1 from d_equipes e where e.uau_composicao = c.cod_comp))
   group by c.cod_comp
   order by 2
$$;
revoke all on function public.fn_prod_equipes_uau() from public, anon;
grant execute on function public.fn_prod_equipes_uau() to authenticated;

create function public.fn_prod_equipe_nome_uau()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.uau_composicao is not null then
    new.sistema_uau := coalesce(fn_prod_nome_uau(new.uau_composicao), new.sistema_uau);
  elsif tg_op = 'UPDATE' and old.uau_composicao is not null then
    new.sistema_uau := null;
  end if;
  return new;
end;
$$;
revoke all on function public.fn_prod_equipe_nome_uau() from public, anon, authenticated;

create trigger trg_prod_equipe_nome_uau
  before insert or update of uau_composicao on public.d_equipes
  for each row execute function public.fn_prod_equipe_nome_uau();

-- Quando o Frotas relê a lista do UAU e o nome mudou, a cópia em d_equipes acompanha.
create function public.fn_prod_uau_renomeou()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  update d_equipes
     set sistema_uau = fn_prod_nome_uau(new.cod_comp)
   where uau_composicao = new.cod_comp
     and sistema_uau is distinct from fn_prod_nome_uau(new.cod_comp);
  return null;
end;
$$;
revoke all on function public.fn_prod_uau_renomeou() from public, anon, authenticated;

create trigger trg_prod_uau_renomeou
  after insert or update of descricao, cod_comp, no_uau on public.frota_uau_composicoes
  for each row execute function public.fn_prod_uau_renomeou();

-- Carga inicial: só equipes ativas cujo nome corresponde a UM único código (ignorando espaço, hífen e ponto).
with comp as (
  select cod_comp, upper(regexp_replace(descricao, '[^A-Za-z0-9]', '', 'g')) as chave
    from public.frota_uau_composicoes
   where no_uau and descricao not ilike 'PLACA%'
), unico as (
  select e.id, min(c.cod_comp) as cod
    from public.d_equipes e
    join comp c on c.chave = upper(regexp_replace(coalesce(nullif(trim(e.sistema_uau), ''), e.sistema_producao), '[^A-Za-z0-9]', '', 'g'))
   where e.is_ativo
   group by e.id
  having count(distinct c.cod_comp) = 1
)
update public.d_equipes e
   set uau_composicao = u.cod
  from unico u
 where e.id = u.id;

notify pgrst, 'reload schema';

select count(*) filter (where uau_composicao is not null) as vinculadas,
       count(*) filter (where uau_composicao is null and is_ativo) as ativas_sem_vinculo,
       string_agg(sistema_producao, ', ' order by sistema_producao) filter (where uau_composicao is null and is_ativo) as quais
  from public.d_equipes;

commit;
