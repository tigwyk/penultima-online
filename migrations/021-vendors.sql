-- Vendors are saved with the house they stand in, and the names of those that left until its owner has been told.
ALTER TABLE houses ADD vendors jsonb NOT NULL DEFAULT '[]', ADD departed text[] NOT NULL DEFAULT '{}';
-- What a vendor sells has a price, for all of it or for each piece. Its gold has none.
ALTER TABLE items
  DROP CONSTRAINT items_check,
  ADD vendor integer,
  ADD price integer,
  ADD each boolean NOT NULL DEFAULT false,
  ADD CHECK ((owner IS NULL AND bag IS NULL AND fixed IS NULL AND vendor IS NULL) = (expires IS NOT NULL)),
  ADD CHECK (vendor IS NULL OR (owner IS NULL AND bag IS NULL AND fixed IS NULL)),
  ADD CHECK (price IS NULL OR vendor IS NOT NULL);
