CREATE TYPE "public"."regularization_status" AS ENUM('pending', 'approved', 'rejected', 'cancelled');--> statement-breakpoint
CREATE TABLE "regularization_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"date" date NOT NULL,
	"check_in_at" timestamp with time zone,
	"check_out_at" timestamp with time zone,
	"reason" text NOT NULL,
	"status" "regularization_status" DEFAULT 'pending' NOT NULL,
	"requested_by" uuid NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "regularization_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "attendance_days" ADD COLUMN "regularized" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "regularization_requests" ADD CONSTRAINT "regularization_requests_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "regularization_requests" ADD CONSTRAINT "regularization_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "regularization_requests" ADD CONSTRAINT "regularization_requests_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "regularization_requests" ADD CONSTRAINT "regularization_requests_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "regularization_requests_company_status_idx" ON "regularization_requests" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "regularization_requests_company_user_date_idx" ON "regularization_requests" USING btree ("company_id","user_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "regularization_requests_one_pending_key" ON "regularization_requests" USING btree ("company_id","user_id","date") WHERE "regularization_requests"."status" = 'pending' and "regularization_requests"."deleted_at" is null;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "regularization_requests" AS PERMISSIVE FOR ALL TO "workforce_tenant" USING ("regularization_requests"."company_id" = app_current_company_id()) WITH CHECK ("regularization_requests"."company_id" = app_current_company_id());