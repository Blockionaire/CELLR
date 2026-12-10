-- Shared racks (0066) and the Privacy Recovery Ledger (0067): when the ledger's capture function exists, a rack stay
-- that ends and a privacy request decided are captured, whichever migration ran first (0066 creates the triggers
-- itself when 0067 came before it). Asserts only where the ledger is installed; without it there is nothing to check.
begin;
do $$
begin
  if to_regprocedure('private.privacy_ledger_capture()') is null then
    return;
  end if;
  perform test.rec('shared racks + ledger: a rack stay that ends is captured (exactly one capture trigger)',
    (select count(*) from pg_trigger
      where tgrelid = 'private.shared_rack_members'::regclass and tgname = 'a_privacy_ledger_capture') = 1);
  perform test.rec('shared racks + ledger: a privacy request decided is captured (exactly one capture trigger)',
    (select count(*) from pg_trigger
      where tgrelid = 'private.shared_rack_privacy_requests'::regclass and tgname = 'a_privacy_ledger_capture') = 1);
  perform test.rec('shared racks + ledger: the capture triggers fire after the row is written, for each row',
    not exists (select 1 from pg_trigger
                 where tgname = 'a_privacy_ledger_capture'
                   and tgrelid in ('private.shared_rack_members'::regclass, 'private.shared_rack_privacy_requests'::regclass)
                   and ((tgtype & 2) <> 0 or (tgtype & 1) = 0)));
end $$;
rollback;
