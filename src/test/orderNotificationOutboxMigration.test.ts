import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  "supabase/migrations/20261204000100_add_customer_order_notifications.sql",
  "utf8",
);

const outboxDefinition = migration.split("CREATE TABLE public.order_notification_email_outbox (")[1]
  ?.split("CREATE OR REPLACE FUNCTION public.claim_order_notification_email")[0] ?? "";

describe("order email outbox migration security", () => {
  it("enables RLS without client policies and keeps service-role access", () => {
    expect(outboxDefinition).toContain("ALTER TABLE public.order_notification_email_outbox ENABLE ROW LEVEL SECURITY;");
    expect(outboxDefinition).toContain("REVOKE ALL ON public.order_notification_email_outbox FROM PUBLIC, anon, authenticated;");
    expect(outboxDefinition).toContain("GRANT ALL ON public.order_notification_email_outbox TO service_role;");
    expect(outboxDefinition).not.toMatch(/CREATE POLICY[\s\S]*ON public\.order_notification_email_outbox/);
  });

  it("formats notification pickup times explicitly in Pakistan time", () => {
    expect(migration).toContain("_order.pickup_time AT TIME ZONE 'Asia/Karachi', 'YYYY-MM-DD HH24:MI'");
    expect(migration).toContain("'pickup_time', NEW.pickup_time");
  });
});
