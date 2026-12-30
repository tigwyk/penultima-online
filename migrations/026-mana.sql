-- Those from before there was magic begin without any, and regain it.
ALTER TABLE characters ADD mana integer NOT NULL DEFAULT 0 CHECK (mana >= 0);
