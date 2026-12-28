-- Migration 0094: more grapes. New rows only, the same ones as the seed; it can be run again; and it stops, with nothing
-- changed, when a new name already means another grape.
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

-- run again, exactly as shipped, with one of its rows gone and one that somebody changed since
delete from public.grapes where name = 'Marselan';
update public.grapes set aliases = array['Changed since'] where name = 'Durif';
\ir ../migrations/20270113000094_more_grapes.sql

do $$ begin
  perform test.rec('run again: it adds what is missing',
    (select count(*) from public.grapes) = (select count(*) from before_grapes)
    and exists (select 1 from public.grapes where name = 'Marselan' and color = 'red'));
  perform test.rec('...and leaves every row that is there as it is',
    (select aliases = array['Changed since'] from public.grapes where name = 'Durif')
    and not exists (select 1 from before_grapes b left join public.grapes g using (id)
                    where b.name not in ('Marselan', 'Durif') and to_jsonb(g) is distinct from to_jsonb(b)));
end $$;

-- a new name that already means another grape: it stops
update public.grapes set aliases = array['Airen'] where name = 'Syrah';
delete from public.grapes where name in ('Marselan', 'Airén');
\set migration `cat :'root'/supabase/migrations/20270113000094_more_grapes.sql`
select test.rec('a new name that already means another grape: it stops and names it',
  test.error_of(:'migration') = '23505:more_grapes: these names already mean another grape: airen');
select test.rec('...and has added nothing', not exists (select 1 from public.grapes where name in ('Marselan', 'Airén')));

rollback;
