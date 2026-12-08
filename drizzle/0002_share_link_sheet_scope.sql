ALTER TABLE "share_links" ADD COLUMN "allowed_sheet_ids" uuid[];
--> statement-breakpoint
ALTER TABLE "share_links" ADD COLUMN "allow_annotations" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "share_links"
SET "allowed_sheet_ids" = ARRAY["sheet_id"]
WHERE "sheet_id" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "share_links" DROP COLUMN "sheet_id";