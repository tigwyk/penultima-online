-- Furniture can face four ways: how many quarter turns it was given.
ALTER TABLE items ADD turned integer NOT NULL DEFAULT 0 CHECK (turned BETWEEN 0 AND 3);
