# In-memory world with consistent snapshots

The live world is held in the shard's memory, and all changes are written to PostgreSQL together, in one transaction, at least every 60 seconds. A crash rewinds everyone to the same moment and loses at most 60 seconds. We accept that loss because saving entities separately can persist half a trade and duplicate items, while saving every action immediately is slower and more complex.

## Consequences

Never save one player or item on its own, including at logout: that breaks the consistency that prevents duplication.

Two processes must never run the same shard at once. Railway keeps the old deployment alive until the new one is active, so a starting process must take an exclusive database lock, and wait for the old one's final snapshot, before it loads the world.
