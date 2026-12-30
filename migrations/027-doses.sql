-- How many hits the poison on a blade still lasts for.
ALTER TABLE items ADD doses integer NOT NULL DEFAULT 0 CHECK (doses >= 0);
