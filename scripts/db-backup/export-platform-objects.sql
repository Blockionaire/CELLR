-- READ-ONLY. Run against the SOURCE (production: in the SQL Editor, or psql in a read-only session) when taking a
-- logical dump, and save the single column "statement" as platform-objects.sql next to roles.sql/schema.sql/data.sql.
-- docs/BACKUP-RECOVERY.md §6.4.
--
-- `supabase db dump` leaves out Supabase-managed schemas, so CELLR's own objects inside them are NOT in schema.sql:
--   - the row-level security policies on storage.objects (who may read which photo),
--   - CELLR's triggers on auth.users (profile creation, the sign-up allowlist) and on storage tables,
--   - the pg_cron job(s) (catalog-scan-reads-purge, and the others the migrations schedule).
-- Without them a restored project has no photo access at all and new sign-ups get no profile. This query writes them
-- out as SQL, to be run LAST in the restore (after data.sql). It reads catalogue tables only; it changes nothing.
--
-- One job is left out on purpose: unfinished-accounts-purge (0093), which deletes accounts and is switched on by hand
-- only after its counts were compared (docs/MIGRATIONS.md, "Release 0093"). The last statement switches it off in the
-- restored database, inside the restore's transaction: a restore never deletes an account before anyone looked.
select statement from (
  select 1 as part, format('create policy %I on %I.%I as %s for %s to %s%s%s;',
                           p.policyname, p.schemaname, p.tablename, p.permissive, p.cmd,
                           (select string_agg(quote_ident(r), ', ' order by r) from unnest(p.roles) r),
                           coalesce(' using (' || p.qual || ')', ''),
                           coalesce(' with check (' || p.with_check || ')', '')) as statement,
         p.tablename || p.policyname as sort
    from pg_policies p
   where p.schemaname = 'storage'
  union all
  select 2, pg_get_triggerdef(t.oid) || ';', c.relname || t.tgname
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_proc f on f.oid = t.tgfoid
    join pg_namespace fn on fn.oid = f.pronamespace
   where n.nspname in ('auth', 'storage') and not t.tgisinternal and fn.nspname in ('public', 'private')
  union all
  select 3, format('select cron.schedule(%L, %L, %L);', j.jobname, j.schedule, j.command), j.jobname
    from cron.job j
   where j.jobname is not null and j.jobname <> 'unfinished-accounts-purge'
  union all
  -- always written, and guarded where it runs: a dump set taken across the moment 0093 is applied (schema.sql without
  -- the table, this export with it, or the other way round) still restores
  select 4, 'do $$ begin if to_regclass(''private.unfinished_accounts_cursor'') is not null then '
            || 'update private.unfinished_accounts_cursor set switched_on = null, after_created = null where one; '
            || 'end if; end $$;',
         'unfinished-accounts-switched-off'
) s
order by part, sort;
