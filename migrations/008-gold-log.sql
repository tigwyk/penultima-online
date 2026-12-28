-- Every creation (positive) and destruction (negative) of gold. The sum is the gold in the world.
CREATE TABLE gold_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  saved timestamptz NOT NULL DEFAULT now(),
  time double precision NOT NULL, -- world time
  who integer REFERENCES characters (id), -- null when nobody did it
  reason text NOT NULL,
  amount integer NOT NULL CHECK (amount <> 0)
);
-- What existed before there was a log.
INSERT INTO gold_log (time, reason, amount)
SELECT (SELECT time FROM world), 'before the log', sum(amount) FROM items WHERE kind = 'gold' HAVING count(*) > 0;
