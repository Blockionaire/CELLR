-- Direct-client hardening, step (c), last: the one-off repair of 0074 has run. Its triggers and checks stay; the
-- function that repaired existing rows goes. The tests rehearse the repair by replaying 0074 in a transaction.
drop function private.repair_catalog_scope();
