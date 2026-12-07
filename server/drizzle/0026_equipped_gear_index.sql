CREATE INDEX IF NOT EXISTS "gear_items_equipped_owner_idx"
  ON "gear_items" ("owner_id") WHERE "is_equipped" = true;
