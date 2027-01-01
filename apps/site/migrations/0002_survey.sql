-- The five questions after signing up (src/survey.ts). The first one, the size of the cellar, has its column already.
alter table signups add column place text check (place in ('rack', 'fridge', 'cellar', 'everywhere'));
alter table signups add column tracks text check (tracks in ('head', 'notes', 'app', 'not'));
alter table signups add column phone text check (phone in ('iphone', 'android', 'both'));
alter table signups add column wish text check (wish in ('when', 'find', 'dinner', 'worth'));
