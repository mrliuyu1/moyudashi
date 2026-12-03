ALTER TABLE "gear_items" ADD COLUMN IF NOT EXISTS "special_affixes" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "gear_items" ADD COLUMN IF NOT EXISTS "cultivation_revision" integer DEFAULT 0 NOT NULL;
