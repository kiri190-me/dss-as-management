CREATE TABLE "domestic_order_quotes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"domestic_order_id" uuid NOT NULL,
	"quote_id" uuid,
	"quote_number" text,
	"quote_issued_date" date,
	"display_order" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "domestic_order_quotes_quote_or_number" CHECK (quote_id IS NOT NULL OR (quote_number IS NOT NULL AND btrim(quote_number) <> ''))
);
--> statement-breakpoint
ALTER TABLE "domestic_order_quotes" ADD CONSTRAINT "domestic_order_quotes_domestic_order_id_domestic_orders_id_fk" FOREIGN KEY ("domestic_order_id") REFERENCES "public"."domestic_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domestic_order_quotes" ADD CONSTRAINT "domestic_order_quotes_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "domestic_order_quotes_order_id_idx" ON "domestic_order_quotes" USING btree ("domestic_order_id");--> statement-breakpoint
CREATE INDEX "domestic_order_quotes_quote_id_idx" ON "domestic_order_quotes" USING btree ("quote_id");