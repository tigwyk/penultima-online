ALTER TABLE characters
  ADD template text, -- null until its player has chosen one, as for characters older than this
  ADD skills jsonb NOT NULL DEFAULT '{}', -- in tenths of a point; one that is missing is 0
  ADD attributes jsonb NOT NULL DEFAULT '{"strength": 50, "dexterity": 10, "intelligence": 10}';
