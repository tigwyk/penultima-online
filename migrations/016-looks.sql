-- Null until its player has chosen, as for characters older than this. Only those still use the tint.
ALTER TABLE characters ADD looks jsonb;
