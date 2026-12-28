ALTER TABLE characters ADD health integer; -- 0 for a ghost
UPDATE characters SET health = 50 + (attributes->>'strength')::integer / 2;
ALTER TABLE characters ALTER health SET NOT NULL, ADD CHECK (health >= 0);
