-- Who a corpse was, for whom it is, and the world time from which anyone may open it. Null for other items.
ALTER TABLE items ADD corpse jsonb, ADD CHECK ((kind = 'corpse') = (corpse IS NOT NULL));
