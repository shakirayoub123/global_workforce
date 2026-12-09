CREATE TABLE "attendance_refusals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"site_id" uuid,
	"client_id" uuid NOT NULL,
	"type" "attendance_event_type" NOT NULL,
	"captured_at" timestamp with time zone NOT NULL,
	"location" geography(Point, 4326) NOT NULL,
	"accuracy_m" real NOT NULL,
	"is_mocked" boolean DEFAULT false NOT NULL,
	"distance_m" integer NOT NULL,
	"allowed_m" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_refusals_company_client_key" UNIQUE("company_id","client_id")
);
--> statement-breakpoint
ALTER TABLE "attendance_refusals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "attendance_refusals" ADD CONSTRAINT "attendance_refusals_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_refusals" ADD CONSTRAINT "attendance_refusals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_refusals" ADD CONSTRAINT "attendance_refusals_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_refusals" ADD CONSTRAINT "attendance_refusals_site_id_project_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."project_sites"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attendance_refusals_company_time_idx" ON "attendance_refusals" USING btree ("company_id","captured_at");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "attendance_refusals" AS PERMISSIVE FOR ALL TO "workforce_tenant" USING ("attendance_refusals"."company_id" = app_current_company_id()) WITH CHECK ("attendance_refusals"."company_id" = app_current_company_id());