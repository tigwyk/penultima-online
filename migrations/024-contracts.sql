-- What a repair contract is for: a craft, and how well its writer knew it, in tenths of a point.
ALTER TABLE items ADD repairs jsonb CHECK ((repairs IS NOT NULL) = (kind = 'contract'));
