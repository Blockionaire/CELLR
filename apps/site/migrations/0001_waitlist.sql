-- The waitlist. One row is one person; a row that is deleted leaves nothing behind.
create table signups (
  id integer primary key,
  email text not null unique, -- trimmed, lower case
  founder integer unique check (founder between 1 and 100), -- null: on the normal waitlist
  link text not null unique, -- in the e-mail: confirms the address, or takes it off the list
  key text not null unique, -- in the browser that signed up: shows its own spot, answers the question
  cellar text check (cellar in ('under-25', '25-100', 'over-100')),
  created_at integer not null, -- all times in milliseconds
  mailed_at integer, -- the last confirmation e-mail; null: still to be sent
  confirmed_at integer
);
create index signups_to_mail on signups (created_at) where mailed_at is null;
create index signups_unconfirmed on signups (mailed_at) where confirmed_at is null;
