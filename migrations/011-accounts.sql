-- Everything here except characters.account is written at once, not with the snapshots of the world. See docs/adr/0008.
CREATE TABLE accounts (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, -- never given twice
  email text NOT NULL UNIQUE, -- in lower case
  created timestamptz NOT NULL DEFAULT now(),
  agreed timestamptz, -- to the rules, and to being old enough
  admin boolean NOT NULL DEFAULT false -- only set by `npm run admin`
);
-- Only hashes, so that nobody who reads the database can sign in as someone else.
CREATE TABLE sign_in_links (
  hash bytea PRIMARY KEY,
  email text NOT NULL,
  expires timestamptz NOT NULL
);
CREATE TABLE sessions (
  hash bytea PRIMARY KEY,
  account integer NOT NULL REFERENCES accounts ON DELETE CASCADE,
  expires timestamptz NOT NULL
);
CREATE INDEX sessions_account ON sessions (account);

-- No reference to accounts: a snapshot may still hold a character whose account was just deleted.
-- Such characters are removed when the server starts. Null for those older than accounts, whom nobody can enter.
ALTER TABLE characters ADD account integer;
CREATE INDEX characters_account ON characters (account);
-- The log outlives deleted characters.
ALTER TABLE gold_log DROP CONSTRAINT gold_log_who_fkey;

CREATE TABLE mutes (
  account integer REFERENCES accounts ON DELETE CASCADE,
  muted integer REFERENCES accounts ON DELETE CASCADE,
  name text NOT NULL, -- of the character that was muted, the only one its muter knows of
  PRIMARY KEY (account, muted)
);
CREATE INDEX mutes_muted ON mutes (muted);

CREATE TABLE chat_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  time timestamptz NOT NULL,
  speaker integer NOT NULL, -- a character
  name text NOT NULL,
  x integer NOT NULL,
  y integer NOT NULL,
  receiver text, -- the name, for a private message
  text text NOT NULL,
  heard integer[] NOT NULL -- the characters who got to read it
);
CREATE INDEX chat_log_time ON chat_log (time);
CREATE INDEX chat_log_name ON chat_log (lower(name), time);

CREATE TABLE reports (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created timestamptz NOT NULL,
  reporter integer, -- an account, like the next one
  reporter_name text NOT NULL,
  reported integer,
  reported_name text NOT NULL,
  reason text NOT NULL,
  lines jsonb NOT NULL, -- a copy, because it is kept for longer than the log
  closed timestamptz
);

-- By a hash of the address, so that a ban outlives the account.
CREATE TABLE bans (
  address bytea PRIMARY KEY,
  reason text NOT NULL,
  until timestamptz -- null for good
);
CREATE TABLE invitations (
  email text PRIMARY KEY,
  created timestamptz NOT NULL DEFAULT now()
);
-- Asked for a link without an invitation.
CREATE TABLE uninvited (
  email text PRIMARY KEY,
  asked timestamptz NOT NULL
);
CREATE TABLE admin_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  time timestamptz NOT NULL,
  admin integer NOT NULL, -- an account
  action text NOT NULL,
  account integer, -- the one it was done to
  detail text NOT NULL,
  reason text NOT NULL
);
