CREATE TABLE IF NOT EXISTS "barter_order_entries" (
  "order_id" uuid NOT NULL REFERENCES "barter_offers"("id"),
  "side" varchar(8) NOT NULL,
  "fish_id" varchar(64) NOT NULL REFERENCES "fish"("id"),
  "position" integer NOT NULL DEFAULT 0,
  "initial_quantity" integer NOT NULL,
  "remaining_quantity" integer NOT NULL,
  PRIMARY KEY ("order_id", "side", "fish_id")
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "barter_entries_fish_idx" ON "barter_order_entries" ("side", "fish_id", "order_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "barter_operations" (
  "player_id" uuid NOT NULL REFERENCES "players"("id"),
  "key" varchar(128) NOT NULL,
  "request_hash" varchar(64) NOT NULL,
  "order_id" uuid NOT NULL REFERENCES "barter_offers"("id"),
  "trade_id" uuid REFERENCES "barter_trades"("id"),
  "created_at" timestamp NOT NULL DEFAULT now(),
  PRIMARY KEY ("player_id", "key")
);
