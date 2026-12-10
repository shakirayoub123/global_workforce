CREATE TABLE "worker_sign_in_links" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_by" uuid NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "worker_sign_in_links_tokenHash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "worker_sign_in_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "worker_sign_in_links" ADD CONSTRAINT "worker_sign_in_links_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worker_sign_in_links" ADD CONSTRAINT "worker_sign_in_links_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worker_sign_in_links" ADD CONSTRAINT "worker_sign_in_links_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "worker_sign_in_links_company_idx" ON "worker_sign_in_links" USING btree ("company_id","membership_id");--> statement-breakpoint
CREATE UNIQUE INDEX "worker_sign_in_links_active_member_key" ON "worker_sign_in_links" USING btree ("membership_id") WHERE revoked_at is null;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "worker_sign_in_links" AS PERMISSIVE FOR ALL TO "workforce_tenant" USING ("worker_sign_in_links"."company_id" = app_current_company_id()) WITH CHECK ("worker_sign_in_links"."company_id" = app_current_company_id());