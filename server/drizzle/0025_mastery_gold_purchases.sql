CREATE TABLE IF NOT EXISTS "mastery_gold_purchases" (
  "player_id" uuid NOT NULL REFERENCES "players"("id") ON DELETE CASCADE,
  "request_id" uuid NOT NULL,
  "target_id" varchar(64) NOT NULL REFERENCES "mastery_targets"("id"),
  "fish_id" varchar(64) NOT NULL REFERENCES "fish"("id"),
  "quantity" bigint NOT NULL CHECK ("quantity" > 0),
  "unit_price" integer NOT NULL CHECK ("unit_price" > 0),
  "gold_spent" bigint NOT NULL CHECK ("gold_spent" > 0 AND "gold_spent" = "quantity" * "unit_price"),
  "result" jsonb NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("player_id", "request_id")
);
