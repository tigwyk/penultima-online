-- A house can offer spots for vendors of others for a daily rent, which waits at its sign until its owner collects it.
ALTER TABLE houses
  ADD spots integer NOT NULL DEFAULT 0,
  ADD rent integer NOT NULL DEFAULT 0,
  ADD earned integer NOT NULL DEFAULT 0,
  -- Rented vendors that left while their renter was not in the world, until the renter has been told.
  ADD farewells jsonb NOT NULL DEFAULT '[]';
