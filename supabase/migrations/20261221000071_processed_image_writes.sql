-- The web server validates and stores processed images. Keep household and
-- avatar read/delete policies, and leave the platform's table grants intact.
drop policy cellr_household_files_insert on storage.objects;
drop policy cellr_household_files_update on storage.objects;
drop policy cellr_avatars_insert on storage.objects;
drop policy cellr_avatars_update on storage.objects;
