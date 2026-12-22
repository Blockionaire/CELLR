-- Direct-client hardening, step (c): CLOSE app budgets and processed uploads. Apply only after the app that spends
-- through consume_app_rate_limit (0070) and stores processed images with the service role is deployed
-- (docs/MIGRATIONS.md, "0070-0075"). The app before that release spends through the function dropped here.

-- The client-callable budget function: the caller chose the window and the limit. The server now spends through
-- consume_app_rate_limit (0070), with windows and budgets fixed in the database.
drop function public.consume_rate_limit(text, integer, integer);

-- Counters of app buckets that no budget uses any more. Current allowances and the internal buckets stay.
delete from private.rate_events e
 where e.bucket like 'app:%'
   and not exists (select from private.app_rate_limits() r where e.bucket = 'app:' || r.bucket);

-- The server validates and stores processed images. Members keep their read and delete policies, and the
-- platform's table grants are left as they are.
drop policy cellr_household_files_insert on storage.objects;
drop policy cellr_household_files_update on storage.objects;
drop policy cellr_avatars_insert on storage.objects;
drop policy cellr_avatars_update on storage.objects;
