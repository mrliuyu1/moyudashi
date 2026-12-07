ALTER TABLE "mastery_targets" ALTER COLUMN "xp_bonus_basis_points" SET DEFAULT 100;
--> statement-breakpoint
ALTER TABLE "mastery_targets" ALTER COLUMN "direct_gold_bonus_basis_points" SET DEFAULT 100;
--> statement-breakpoint
UPDATE "mastery_targets"
SET "xp_bonus_basis_points" = CASE WHEN "rarity" IN ('exotic','arcane') THEN 150 ELSE 100 END,
    "direct_gold_bonus_basis_points" = CASE WHEN "rarity" IN ('exotic','arcane') THEN 150 ELSE 100 END
WHERE "xp_bonus_basis_points" IS DISTINCT FROM CASE WHEN "rarity" IN ('exotic','arcane') THEN 150 ELSE 100 END
   OR "direct_gold_bonus_basis_points" IS DISTINCT FROM CASE WHEN "rarity" IN ('exotic','arcane') THEN 150 ELSE 100 END;
--> statement-breakpoint
WITH completed AS (
  SELECT p."player_id",t."biome_id",
         sum(t."xp_bonus_basis_points")::integer AS xp,
         sum(t."direct_gold_bonus_basis_points")::integer AS gold
  FROM "player_mastery_progress" p JOIN "mastery_targets" t ON t."id"=p."target_id"
  WHERE p."completed_level">=1 GROUP BY p."player_id",t."biome_id"
), expected AS (
  SELECT b."player_id",b."biome_id",coalesce(c.xp,0) AS xp,coalesce(c.gold,0) AS gold
  FROM "player_biomes" b LEFT JOIN completed c ON c."player_id"=b."player_id" AND c."biome_id"=b."biome_id"
)
UPDATE "player_biomes" b SET "xp_bonus_basis_points"=e.xp,"direct_gold_basis_points"=e.gold
FROM expected e WHERE b."player_id"=e."player_id" AND b."biome_id"=e."biome_id"
  AND (b."xp_bonus_basis_points" IS DISTINCT FROM e.xp OR b."direct_gold_basis_points" IS DISTINCT FROM e.gold);
--> statement-breakpoint
UPDATE "fishing_runs" r
SET "snapshot"=jsonb_set(r."snapshot",'{effects}',
      (CASE WHEN jsonb_typeof(r."snapshot"->'effects')='object' THEN r."snapshot"->'effects' ELSE '{}'::jsonb END)
      || jsonb_build_object('mapXpBonusBasisPoints',b."xp_bonus_basis_points",'mapDirectGoldBonusBasisPoints',b."direct_gold_basis_points"),true)
FROM "player_biomes" b WHERE r."status"='running' AND r."player_id"=b."player_id" AND r."biome_id"=b."biome_id"
  AND (r."snapshot"#>>'{effects,mapXpBonusBasisPoints}' IS DISTINCT FROM b."xp_bonus_basis_points"::text
    OR r."snapshot"#>>'{effects,mapDirectGoldBonusBasisPoints}' IS DISTINCT FROM b."direct_gold_basis_points"::text);
