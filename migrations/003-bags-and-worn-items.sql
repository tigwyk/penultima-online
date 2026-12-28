ALTER TABLE items
  DROP CONSTRAINT items_check,
  ADD bag integer REFERENCES items (id), -- the bag it is in
  ADD slot text, -- where its owner wears it; null in the backpack
  ADD CHECK ((owner IS NULL AND bag IS NULL) = (expires IS NOT NULL)),
  ADD CHECK (owner IS NULL OR bag IS NULL),
  ADD CHECK (slot IS NULL OR owner IS NOT NULL),
  -- Checked at the end of a snapshot, because two worn items may have been exchanged.
  ADD UNIQUE (owner, slot) DEFERRABLE INITIALLY DEFERRED;
-- Without it, removing an item would search the whole table for things inside it.
CREATE INDEX items_bag ON items (bag);
