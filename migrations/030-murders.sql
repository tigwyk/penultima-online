-- How many murders are remembered, and how many milliseconds must still be played until one fewer is.
ALTER TABLE characters ADD murders integer NOT NULL DEFAULT 0 CHECK (murders >= 0), ADD fades integer NOT NULL DEFAULT 0;
