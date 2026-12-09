CREATE TYPE "public"."worker_pay_type" AS ENUM('daily', 'monthly');--> statement-breakpoint
CREATE TABLE "worker_profiles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"phone" text,
	"date_of_birth" date,
	"address" text,
	"pay_type" "worker_pay_type" DEFAULT 'daily' NOT NULL,
	"rate_minor" bigint DEFAULT 0 NOT NULL,
	"emergency_contact_name" text,
	"emergency_contact_phone" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "worker_profiles_membershipId_unique" UNIQUE("membership_id")
);
--> statement-breakpoint
ALTER TABLE "worker_profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "worker_profiles" ADD CONSTRAINT "worker_profiles_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worker_profiles" ADD CONSTRAINT "worker_profiles_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "worker_profiles_company_idx" ON "worker_profiles" USING btree ("company_id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "worker_profiles" AS PERMISSIVE FOR ALL TO "workforce_tenant" USING ("worker_profiles"."company_id" = app_current_company_id()) WITH CHECK ("worker_profiles"."company_id" = app_current_company_id());