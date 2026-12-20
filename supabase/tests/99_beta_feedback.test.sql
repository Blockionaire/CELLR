begin;
do $$
declare h1 uuid; s jsonb;
begin
  perform test.mk_users(3);
  -- Users 1 and 2 share a household; feedback must still never be visible between them.
  perform test.as_user(1); h1 := public.create_household('Shared');

  -- ---- adding: the server, for the signed-in person, after its budget (20261228000078) -------------------------
  perform test.as_user(1);
  perform test.rec('a session cannot store feedback directly, not even its own',
    test.denied('insert into public.beta_feedback (category, message) values (''idea'', ''A way to sort my journal by region.'')')
    and test.denied(format(
      'insert into public.beta_feedback (user_id, category, message) values (%L, ''other'', ''Pretending to be someone else.'')',
      test.uid(2))));
  perform test.as_service();
  perform test.rec('the server stores feedback for a person', test.affected(format(
    'insert into public.beta_feedback (user_id, category, message, location, device) values (%L, ''bug'', ''The shutter did nothing after the second photo.'', ''Scan'', ''iPhone · Safari'')',
    test.uid(1))) = 1);
  perform test.rec('optional context may be left out', test.affected(format(
    'insert into public.beta_feedback (user_id, category, message) values (%L, ''idea'', ''A way to sort my journal by region.'')',
    test.uid(1))) = 1);
  perform test.rec('nonsense is refused: unknown category, too short, too long',
    test.denied(format('insert into public.beta_feedback (user_id, category, message) values (%L, ''praise'', ''This is long enough to pass.'')', test.uid(1)))
    and test.denied(format('insert into public.beta_feedback (user_id, category, message) values (%L, ''bug'', ''   short   '')', test.uid(1)))
    and test.denied(format('insert into public.beta_feedback (user_id, category, message) values (%L, ''bug'', %L)', test.uid(1), repeat('x', 2001)))
    and test.denied(format('insert into public.beta_feedback (user_id, category, message, location) values (%L, ''bug'', ''Long enough message here.'', %L)', test.uid(1), repeat('x', 121))));

  -- ---- reading, changing, deleting: nobody through the app ---------------------------------------------------
  perform test.as_user(1);
  perform test.rec('I cannot read it back', test.denied('select 1 from public.beta_feedback'));
  perform test.rec('nor change or delete it',
    test.denied('update public.beta_feedback set message = ''Changed after the fact.''')
    and test.denied('delete from public.beta_feedback'));
  perform test.as_user(2);
  perform test.rec('another person cannot read it either', test.denied('select 1 from public.beta_feedback'));
  perform test.as_user(3);
  perform test.rec('nor can anyone else', test.denied('select 1 from public.beta_feedback'));
  perform test.as_anon();
  perform test.rec('visitors can neither send nor read',
    test.denied('insert into public.beta_feedback (category, message) values (''bug'', ''Anonymous feedback attempt.'')')
    and test.denied('select 1 from public.beta_feedback'));

  -- ---- the admin inbox: the service role only, bounded -------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('people cannot open the inbox', test.denied('select public.admin_beta_feedback(null, 10, 0)'));
  perform test.as_anon();
  perform test.rec('visitors cannot open the inbox', test.denied('select public.admin_beta_feedback(null, 10, 0)'));
  perform test.as_service();
  perform test.rec('pages and filters are bounded',
    test.denied('select public.admin_beta_feedback(null, 0, 0)')
    and test.denied('select public.admin_beta_feedback(null, 101, 0)')
    and test.denied('select public.admin_beta_feedback(''praise'', 10, 0)'));
  -- Both rows share now() inside this transaction: make the bug report clearly older.
  update public.beta_feedback set created_at = now() - interval '1 minute' where category = 'bug';
  s := public.admin_beta_feedback(null, 10, 0);
  perform test.rec('newest first, with the total and counts per category',
    (s->>'total')::int = 2 and (s->'counts'->>'bug')::int = 1 and (s->'counts'->>'idea')::int = 1
    and s->'rows'->0->>'category' = 'idea' and s->'rows'->1->>'location' = 'Scan');
  perform test.rec('no one is identified in the inbox', not (s->'rows'->0 ? 'user_id'));
  s := public.admin_beta_feedback('bug', 10, 0);
  perform test.rec('filtered by category', (s->>'total')::int = 1 and jsonb_array_length(s->'rows') = 1);

  -- ---- deleting the account deletes the feedback -------------------------------------------------------------
  perform test.su();
  delete from auth.users where id = test.uid(1);
  perform test.rec('an erased account leaves no feedback behind',
    (select count(*) from public.beta_feedback where user_id = test.uid(1)) = 0);
end $$;
rollback;
