-- What a bulk order asks for and how far it is filled, and the world time from which the orders of a character are counted.
ALTER TABLE items ADD wants jsonb CHECK ((wants IS NOT NULL) = (kind = 'order'));
ALTER TABLE characters ADD orders double precision NOT NULL DEFAULT 0;
