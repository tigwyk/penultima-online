-- Guilds, with their members in the order in which they joined, and the wars between them. The characters are not
-- references, because a server from before this may delete one of them.
CREATE TABLE guilds (
  id integer PRIMARY KEY,
  name text NOT NULL,
  sign text NOT NULL,
  won integer NOT NULL,
  lost integer NOT NULL,
  members jsonb NOT NULL
);
CREATE TABLE wars (
  id integer PRIMARY KEY,
  by integer NOT NULL REFERENCES guilds (id), -- the guild that challenged
  against integer NOT NULL REFERENCES guilds (id),
  asked double precision NOT NULL, -- world time
  since double precision, -- the same; null for a challenge that nobody has accepted yet
  by_count integer NOT NULL,
  against_count integer NOT NULL,
  fallen jsonb NOT NULL, -- when each character last counted, by its id
  peace integer -- the guild that has offered it
);
