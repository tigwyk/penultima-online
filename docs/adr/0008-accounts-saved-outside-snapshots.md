# Accounts are saved at once, outside the world's snapshots

Accounts, sign-in links, sessions, bans and chat logs are written to PostgreSQL the moment they change, over their own connection, while the world keeps its one snapshot every 30 seconds. Someone who was just banned or signed out must stay so after a crash, and a used sign-in link must never work twice, so these cannot rewind with the world. Nothing in them can duplicate an item, which is why the world must rewind as a whole (ADR 0005).

## Consequences

Which account a character belongs to is part of the character, and is saved with the snapshot. After a crash an account can therefore exist without the character that was made in the last seconds; the client asks for it again. Nothing the world needs in order to be consistent may ever move to this side.
