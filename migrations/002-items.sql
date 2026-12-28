-- Time in the world, in milliseconds. It stands still while the server is down.
CREATE TABLE world (
  only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
  time double precision NOT NULL
);
INSERT INTO world (time) VALUES (0);

CREATE TABLE items (
  id integer PRIMARY KEY,
  kind text NOT NULL,
  amount integer NOT NULL CHECK (amount > 0),
  owner integer REFERENCES characters (id), -- whose backpack it is in; null on the ground
  x integer NOT NULL,
  y integer NOT NULL,
  z integer NOT NULL,
  expires double precision, -- world time at which it vanishes from the ground
  CHECK ((owner IS NULL) = (expires IS NOT NULL))
);
