-- Areas from which ore or wood was taken. Any that is not here is full.
CREATE TABLE resources (
  x integer NOT NULL, -- counted in areas, not tiles
  y integer NOT NULL,
  source text NOT NULL, -- rock or tree
  "full" double precision NOT NULL, -- world time at which it will be full again
  PRIMARY KEY (x, y, source)
);
