CREATE TABLE IF NOT EXISTS "player_mastery_fish" (
  "player_id" uuid NOT NULL REFERENCES "players"("id") ON DELETE CASCADE,
  "target_id" varchar(64) NOT NULL REFERENCES "mastery_targets"("id") ON DELETE CASCADE,
  "fish_id" varchar(64) NOT NULL REFERENCES "fish"("id"),
  "assigned_at" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("player_id", "target_id")
);
--> statement-breakpoint
-- Preserve the fish species behind every existing partial or completed contribution.
INSERT INTO "player_mastery_fish" ("player_id", "target_id", "fish_id")
SELECT p."player_id", p."target_id", t."fish_id"
FROM "player_mastery_progress" p JOIN "mastery_targets" t ON t."id" = p."target_id"
WHERE p."contributed_quantity" > 0 OR p."completed_level" > 0
ON CONFLICT ("player_id", "target_id") DO NOTHING;
