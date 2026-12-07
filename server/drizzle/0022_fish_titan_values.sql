ALTER TABLE "player_inventory_fish" ADD COLUMN IF NOT EXISTS "titan_values" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "market_orders" ADD COLUMN IF NOT EXISTS "titan_values" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "barter_order_entries" ADD COLUMN IF NOT EXISTS "titan_values" jsonb DEFAULT '[]'::jsonb NOT NULL;
