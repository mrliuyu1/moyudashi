CREATE INDEX IF NOT EXISTS "weekly_groups_player_cycle_idx" ON "weekly_tournament_groups" ("player_id", "cycle_sequence");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "weekly_catches_player_cycle_idx" ON "weekly_tournament_catch_events" ("player_id", "cycle_sequence", "group_public_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "weekly_catches_group_idx" ON "weekly_tournament_catch_events" ("cycle_sequence", "group_public_id");
