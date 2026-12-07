CREATE TABLE IF NOT EXISTS "guild_daily_taxes" (
	"guild_id" uuid NOT NULL,
	"date" varchar(10) NOT NULL,
	"amount" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "guild_daily_taxes_guild_id_date_pk" PRIMARY KEY("guild_id","date"),
	CONSTRAINT "guild_daily_taxes_guild_id_guilds_id_fk" FOREIGN KEY ("guild_id") REFERENCES "public"."guilds"("id") ON DELETE cascade ON UPDATE no action
);
