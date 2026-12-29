-- The houses that players built. Their place never changes.
CREATE TABLE houses (
  id integer PRIMARY KEY,
  x integer NOT NULL,
  y integer NOT NULL,
  size text NOT NULL,
  design text NOT NULL,
  door text NOT NULL,
  name text NOT NULL,
  builder text NOT NULL,
  account integer, -- one that no longer exists loses its house at the next start
  open boolean NOT NULL
);
