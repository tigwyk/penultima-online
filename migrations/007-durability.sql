-- Both null for what cannot wear out, and for items older than this, which are as new.
ALTER TABLE items
  ADD durability integer,
  ADD maximum integer,
  ADD CHECK ((durability IS NULL) = (maximum IS NULL)),
  ADD CHECK (durability BETWEEN 1 AND maximum);
