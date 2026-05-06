CREATE TABLE "twitter_filter_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"filter_hash" text NOT NULL,
	"external_rule_id" text NOT NULL,
	"query" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "twitter_filter_rules_filter_hash_unique" UNIQUE("filter_hash")
);
