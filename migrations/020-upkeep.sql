-- World time until which the upkeep of a house is paid. Those that stand already get their first week.
ALTER TABLE houses ADD paid double precision;
UPDATE houses SET paid = (SELECT time FROM world) + 7 * 24 * 60 * 60 * 1000;
ALTER TABLE houses ALTER paid SET NOT NULL;
