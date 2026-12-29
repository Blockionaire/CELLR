-- Migration 0094: more grapes. New rows only, the same ones as the seed; it can be run again; and it stops, with nothing
-- changed, when a name already means another grape, a grape is there with other data, or the id counter is behind.
begin;
select test.su();

create temporary table before_grapes as select * from public.grapes;

do $$ begin
  perform test.rec('0094: the new grapes are there, with their other names',
    (select color = 'red' and aliases = '{}' from public.grapes where name = 'Marselan')
    and (select color = 'red' and 'Petite Sirah' = any (aliases) from public.grapes where name = 'Durif')
    and (select color = 'white' from public.grapes where name = 'Fernão Pires'));
  perform test.rec('...no name means two grapes', not exists (
    select 1 from public.grapes g cross join lateral unnest(g.name || g.aliases) as n (name)
    group by private.normalize_text(n.name) having count(distinct g.id) > 1));
end $$;

do $$ begin
  perform test.rec('...and a name of several grapes is nobody''s', not exists (
    select 1 from public.grapes g cross join lateral unnest(g.name || g.aliases) as n (name)
    where private.normalize_text(n.name) in ('lairen', 'humagne', 'pinela', 'morrastel', 'auxerrois', 'petite syrah',
      'cabernet gernischt', 'maturana tinta', 'pelaverga')));
  perform test.rec('...with grapes of their own where the source has them',
    (select count(*) from public.grapes
      where name in ('Moreto', 'Malvasia Preta', 'Refosco', 'Refosco dal Peduncolo Rosso') and color = 'red') = 4);
end $$;

-- run again, exactly as shipped, with one of its rows gone
delete from public.grapes where name = 'Marselan';
\ir ../migrations/20270113000094_more_grapes.sql

do $$ begin
  perform test.rec('run again: it adds what is missing',
    (select count(*) from public.grapes) = (select count(*) from before_grapes)
    and exists (select 1 from public.grapes where name = 'Marselan' and color = 'red'));
  perform test.rec('...and leaves every row that is there as it is',
    not exists (select 1 from before_grapes b left join public.grapes g using (id)
                where b.name <> 'Marselan' and to_jsonb(g) is distinct from to_jsonb(b)));
end $$;

-- from here on every run has one row to add, and must not add it
delete from public.grapes where name = 'Marselan';
\set migration `cat :'root'/supabase/migrations/20270113000094_more_grapes.sql`

savepoint clean;
update public.grapes set aliases = array['Airen'] where name = 'Syrah';
delete from public.grapes where name = 'Airén';
select test.rec('a new name that already means another grape: it stops and names it',
  test.error_of(:'migration') = '23505:more_grapes: these names already mean another grape: airen');
select test.rec('...and has added nothing', not exists (select 1 from public.grapes where name in ('Marselan', 'Airén')));
rollback to clean;

update public.grapes set aliases = array['Changed since'] where name = 'Durif';
update public.grapes set color = 'white' where name = 'Catawba';
select test.rec('a grape that is there with another colour or other names: it stops and names it',
  test.error_of(:'migration') = '23505:more_grapes: these grapes are there with another colour or other names: Catawba, Durif');
select test.rec('...and has added nothing', not exists (select 1 from public.grapes where name = 'Marselan'));
rollback to clean;

insert into public.grapes (id, name, color) overriding system value
  select max(id) + 1000, 'A grape with an id of its own', 'red' from public.grapes;
select test.rec('an id counter that is behind the rows: it stops',
  test.error_of(:'migration') = '55000:more_grapes: the id counter of public.grapes is behind its rows');
select test.rec('...and has added nothing', not exists (select 1 from public.grapes where name = 'Marselan'));
rollback to clean;

-- a row that does not arrive, without an error
create function pg_temp.lose_marselan() returns trigger language plpgsql as
  $f$ begin if new.name = 'Marselan' then return null; end if; return new; end $f$;
create trigger lose_marselan before insert on public.grapes for each row execute function pg_temp.lose_marselan();
select test.rec('a row that is not there afterwards: it stops and names it',
  test.error_of(:'migration') = '55000:more_grapes: these grapes are not there after all: Marselan');
rollback to clean;

rollback;
