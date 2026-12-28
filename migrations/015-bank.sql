-- What is directly in someone's bank box has its owner, but is neither carried nor worn.
ALTER TABLE items ADD COLUMN banked boolean NOT NULL DEFAULT false, ADD CHECK (NOT banked OR (owner IS NOT NULL AND slot IS NULL));
