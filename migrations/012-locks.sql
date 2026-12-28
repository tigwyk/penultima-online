ALTER TABLE characters ADD locks jsonb NOT NULL DEFAULT '{}'; -- 'rise', 'fall' or 'stay' for each skill and attribute; one that is missing rises
