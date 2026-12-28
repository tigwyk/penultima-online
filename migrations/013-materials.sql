ALTER TABLE items ADD material text; -- null for iron, plain wood and the like
-- What is found there besides the plain material: 'plain' for nothing, and null until the next piece is taken.
ALTER TABLE resources ADD holds text;
