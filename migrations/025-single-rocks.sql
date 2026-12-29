-- Each rock and tree now has a supply of its own, with x and y in tiles. What was saved is counted in areas, so all start full.
-- What an area holds has a row of its own, from source 'rock area' or 'tree area', until "full", when it is drawn anew.
DELETE FROM resources WHERE source IN ('rock', 'tree');
