-- Armour was one suit, worn on the body. Each becomes the piece that covers the most, as good and as worn as it was.
UPDATE items SET kind = 'platetunic', slot = CASE slot WHEN 'body' THEN 'chest' ELSE slot END WHERE kind = 'armour';
