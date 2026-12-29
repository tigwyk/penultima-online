ALTER TABLE houses ADD friends integer[] NOT NULL DEFAULT '{}'; -- the characters its owner lets in
-- Who may use it while it is fixed on the ground in a house, where it does not vanish.
ALTER TABLE items
  DROP CONSTRAINT items_check,
  ADD fixed text,
  ADD CHECK ((owner IS NULL AND bag IS NULL AND fixed IS NULL) = (expires IS NOT NULL)),
  ADD CHECK (fixed IS NULL OR (owner IS NULL AND bag IS NULL));
