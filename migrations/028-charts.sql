-- What a map shows. Empty for one that nobody has read yet, and for all other things.
ALTER TABLE items ADD chart jsonb CHECK (chart IS NULL OR kind IN ('map', 'fadedmap', 'ancientmap'));
