ALTER TABLE "accounts" ADD COLUMN "fingerprint" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_fingerprint_unique" UNIQUE("fingerprint");