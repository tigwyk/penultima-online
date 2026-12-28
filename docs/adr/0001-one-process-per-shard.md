# One process per shard

A shard is designed for 300 concurrent players simulated by a single server process, with 20-50 expected at launch. If demand outgrows that, we open another independent shard rather than splitting one world across processes, because distributed simulation (handoffs, cross-process trades, item duplication bugs) would cost more than a small team can afford.

## Consequences

Game logic may assume the whole world is in local memory. Growing one shard far beyond 300 players would need a redesign.
