CREATE TABLE characters (
  id integer PRIMARY KEY,
  name text NOT NULL,
  tint smallint NOT NULL, -- hue in degrees
  x integer NOT NULL,
  y integer NOT NULL,
  z integer NOT NULL,
  direction smallint NOT NULL
);
CREATE UNIQUE INDEX characters_name ON characters (lower(name));
