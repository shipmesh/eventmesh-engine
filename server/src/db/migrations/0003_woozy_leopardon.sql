CREATE TABLE "webhook_registrations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"alchemy_webhook_id" text NOT NULL,
	"webhook_type" text NOT NULL,
	"network" text NOT NULL,
	"addresses" text[] DEFAULT '{}',
	"nft_filters" jsonb DEFAULT '[]'::jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "webhook_registrations_alchemy_webhook_id_unique" UNIQUE("alchemy_webhook_id"),
	CONSTRAINT "uq_type_network" UNIQUE("webhook_type","network")
);
