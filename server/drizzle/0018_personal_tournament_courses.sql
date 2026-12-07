ALTER TABLE "tournaments" ADD COLUMN "rookie_biome_id" varchar(16);--> statement-breakpoint
ALTER TABLE "tournaments" ADD COLUMN "rookie_targets" jsonb;--> statement-breakpoint

WITH available_biomes AS (
  SELECT b.id, b.order_index
  FROM biomes b
  WHERE b.order_index < 12 AND (
    b.id = 'b_001' OR EXISTS (
      SELECT 1 FROM player_biomes pb WHERE pb.biome_id = b.id AND pb.is_unlocked
    )
  )
), pools AS (
  SELECT
    array_agg(id ORDER BY order_index, id) FILTER (WHERE order_index < 4) AS rookie,
    array_agg(id ORDER BY order_index, id) AS advanced
  FROM available_biomes
), courses AS (
  SELECT
    t.id,
    pools.rookie[1 + (t.sequence::bigint * 7 % cardinality(pools.rookie))::int] AS rookie_biome_id,
    CASE WHEN b.order_index < 12 THEN t.biome_id
      ELSE pools.advanced[1 + (t.sequence::bigint * 7 % cardinality(pools.advanced))::int]
    END AS advanced_biome_id
  FROM tournaments t
  LEFT JOIN biomes b ON b.id = t.biome_id
  CROSS JOIN pools
  WHERE t.type = 'personal' AND t.status = 'scheduled'
    AND t.end_at > (now() AT TIME ZONE 'UTC')
    AND cardinality(pools.rookie) > 0
), rarity_points(rarity, points, sort_order) AS (
  VALUES ('common', 1, 1), ('uncommon', 2, 2), ('fine', 5, 3),
         ('rare', 10, 4), ('epic', 25, 5), ('legendary', 50, 6),
         ('mythic', 100, 7), ('exotic', 250, 8), ('arcane', 500, 9)
), target_fish AS (
  SELECT DISTINCT ON (f.biome_id, f.rarity) f.biome_id, f.id, f.rarity, r.points, r.sort_order
  FROM fish f
  JOIN rarity_points r ON r.rarity = f.rarity
  WHERE f.biome_id IN (SELECT rookie_biome_id FROM courses UNION SELECT advanced_biome_id FROM courses)
  ORDER BY f.biome_id, f.rarity, f.id
), course_targets AS (
  SELECT biome_id, jsonb_agg(jsonb_build_object(
    'fishId', id, 'rarity', rarity, 'pointsPerFish', points
  ) ORDER BY sort_order) AS targets
  FROM target_fish
  GROUP BY biome_id
)
UPDATE tournaments t
SET rookie_biome_id = c.rookie_biome_id,
    rookie_targets = COALESCE(rookie.targets, '[]'::jsonb),
    biome_id = c.advanced_biome_id,
    targets = CASE WHEN t.biome_id = c.advanced_biome_id THEN t.targets
      ELSE COALESCE(advanced.targets, '[]'::jsonb)
    END
FROM courses c
LEFT JOIN course_targets rookie ON rookie.biome_id = c.rookie_biome_id
LEFT JOIN course_targets advanced ON advanced.biome_id = c.advanced_biome_id
WHERE t.id = c.id;
--> statement-breakpoint

UPDATE tournament_registrations r
SET group_id = NULL
FROM tournaments t
WHERE r.tournament_id = t.id AND t.type = 'personal' AND t.status = 'scheduled'
  AND t.rookie_biome_id IS NOT NULL;
