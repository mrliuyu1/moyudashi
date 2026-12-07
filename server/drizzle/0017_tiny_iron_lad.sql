CREATE TABLE "guild_trophies" (
	"guild_id" uuid NOT NULL,
	"trophy_type" varchar(16) NOT NULL,
	"tournament_id" uuid NOT NULL,
	"rank" integer NOT NULL,
	"awarded_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "guild_trophies_guild_id_tournament_id_pk" PRIMARY KEY("guild_id","tournament_id")
);
--> statement-breakpoint
CREATE TABLE "personal_tournament_medals" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"name" varchar(64) NOT NULL,
	"all_stat_bonus" integer DEFAULT 0 NOT NULL,
	"order_index" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_personal_medals" (
	"player_id" uuid NOT NULL,
	"medal_id" varchar(64) NOT NULL,
	"tournament_id" uuid NOT NULL,
	"rank" integer NOT NULL,
	"earned_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "player_personal_medals_player_id_tournament_id_pk" PRIMARY KEY("player_id","tournament_id")
);
--> statement-breakpoint
ALTER TABLE "guild_trophies" ADD CONSTRAINT "guild_trophies_guild_id_guilds_id_fk" FOREIGN KEY ("guild_id") REFERENCES "public"."guilds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_personal_medals" ADD CONSTRAINT "player_personal_medals_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_personal_medals" ADD CONSTRAINT "player_personal_medals_medal_id_personal_tournament_medals_id_fk" FOREIGN KEY ("medal_id") REFERENCES "public"."personal_tournament_medals"("id") ON DELETE no action ON UPDATE no action;