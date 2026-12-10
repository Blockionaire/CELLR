-- =====================================================================
-- Tiny SQL test framework. Each *.test.sql runs inside BEGIN … ROLLBACK, so tests leave no trace.
-- Output contract (parsed by scripts/db-test.sh):  NOTICE:  PASS <name>   /   NOTICE:  FAIL <name>
-- Works on plain Postgres (shim) and on a real Supabase local stack.
-- =====================================================================
drop schema if exists test cascade;
create schema test;
grant usage on schema test to public;

-- Fixed, readable user ids: test.uid(1) = aaaaaaaa-0000-0000-0000-000000000001
create function test.uid(n int) returns uuid language sql immutable as
  $$ select ('aaaaaaaa-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;

-- Creates auth users (the on_auth_user_created trigger then creates their profiles): established accounts, a month
-- old with a confirmed e-mail address. A test of new accounts makes them younger itself.
create function test.mk_users(n int) returns void language plpgsql as $$
begin
  for i in 1..n loop
    insert into auth.users (id, email, created_at, email_confirmed_at)
    values (test.uid(i), 'user' || i || '@example.test', now() - interval '30 days', now() - interval '30 days');
  end loop;
end $$;

create function test.as_user(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', test.uid(n)::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', test.uid(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function test.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  execute 'set local role anon';
end $$;
create function test.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  execute 'set local role service_role';
end $$;
create function test.su() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

-- Records a result without touching the caller's role (SECURITY DEFINER).
create function test.rec(n text, ok boolean) returns void language plpgsql security definer as $$
begin
  raise notice '% %', case when coalesce(ok, false) then 'PASS' else 'FAIL' end, n;
end $$;

-- True iff `q` raises something that means "refused": privilege (42501, incl. RLS), integrity (class 23),
-- data (class 22), program limit (54, our rate limit), or an explicit raise (P0001).
-- Anything else (syntax error, missing table…) propagates, so a broken test fails loudly instead of "passing".
create function test.denied(q text) returns boolean language plpgsql as $$
begin
  execute q;
  return false;
exception
  when insufficient_privilege or integrity_constraint_violation or data_exception
       or program_limit_exceeded or raise_exception then
    return true;
end $$;

-- SQLSTATE or message of the error `q` raises ('' when it does not raise).
create function test.error_of(q text) returns text language plpgsql as $$
begin
  execute q;
  return '';
exception when others then
  return sqlstate || ':' || sqlerrm;
end $$;

-- The one value `q` gives, as text, read at this moment: also right after a write earlier in the same expression
-- (a plain sub-select there would still look at the data as it was when the statement began).
create function test.val(q text) returns text language plpgsql as $$
declare t text;
begin
  execute q into t;
  return t;
end $$;

-- Like error_of, for rules that are only checked at COMMIT (deferred constraints): `q` runs, the deferred checks are
-- asked for now, and when one fails everything `q` did is undone. '' when all is well (and `q` stays done).
create function test.commit_error_of(q text) returns text language plpgsql as $$
begin
  execute q;
  set constraints all immediate;
  set constraints all deferred;
  return '';
exception when others then
  return sqlstate || ':' || sqlerrm;
end $$;

create function test.count_of(q text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute 'select count(*) from (' || q || ') s' into n;
  return n;
end $$;

-- True iff the caller cannot read ANY row of `q`: either refused outright (no SELECT privilege) or RLS filters everything.
create function test.cannot_read(q text) returns boolean language plpgsql as $$
begin
  return test.count_of(q) = 0;
exception when insufficient_privilege then
  return true;
end $$;

-- Rows touched by an INSERT/UPDATE/DELETE (0 means RLS silently filtered everything).
create function test.affected(q text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute q;
  get diagnostics n = row_count;
  return n;
end $$;

-- Shared racks (0066): an admin's steps on a privacy request, as the portal takes them. The register refuses a
-- decision or a closing that names no admin, and a grant before the person's identity is verified (section 2).
create function test.admin_id() returns uuid language sql immutable as
  $$ select '00000000-0000-4000-8000-00000000ad01'::uuid $$;

create function test.decide(q uuid, grant_it boolean) returns jsonb language plpgsql as $$
begin
  if grant_it then perform private.shared_rack_request_verify(q, test.admin_id()); end if;
  return private.shared_rack_request_decide(q, grant_it, test.admin_id());
end $$;

create function test.close(q uuid) returns jsonb language plpgsql as $$
begin
  return private.shared_rack_request_close(q, test.admin_id());
end $$;

-- Shared racks (0066): the signed-in person's whole history as their own export reads it, page by page
-- (public.my_shared_rack_history, its cursor the last line's id), in the order it was written.
create function test.my_history(p_page int default 1000) returns jsonb language plpgsql as $$
declare acc jsonb := '[]'; pg jsonb; cur uuid;
begin
  loop
    select coalesce(jsonb_agg(h.line order by h.n), '[]'), (array_agg(h.id order by h.n desc))[1]
      into pg, cur
      from public.my_shared_rack_history(cur, p_page) with ordinality h(id, line, n);
    exit when jsonb_array_length(pg) = 0;
    acc := acc || pg;
    exit when jsonb_array_length(pg) < least(greatest(p_page, 1), 1000);
  end loop;
  return acc;
end $$;

grant execute on all functions in schema test to public;
