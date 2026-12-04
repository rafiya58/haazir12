import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  authorizeVendorOrderEmail,
  renderOrderStatusEmail,
} from "../_shared/order-status-email.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const jsonError = (error: string, status: number) =>
  Response.json({ error }, { status, headers: corsHeaders });

const isUuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") return jsonError("Method not allowed", 405);

  const bearer = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!bearer) return jsonError("Authentication required", 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const brevoApiKey = Deno.env.get("BREVO_API_KEY");
  const senderEmail = Deno.env.get("BREVO_SENDER_EMAIL");
  const senderName = Deno.env.get("BREVO_SENDER_NAME");
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !brevoApiKey || !senderEmail || !senderName) {
    console.error("[order-status-email] Required environment configuration is missing");
    return jsonError("Order email service is not configured", 500);
  }

  let body: { order_id?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request body", 400);
  }
  if (!isUuid(body.order_id)) return jsonError("A valid order_id is required", 400);

  const callerClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: { user: caller }, error: callerError } = await callerClient.auth.getUser(bearer);
  if (callerError || !caller) return jsonError("Invalid session", 401);

  const { data: order, error: orderError } = await adminClient
    .from("orders")
    .select("id,student_id,restaurant_id,status,total,pickup_code,pickup_time,order_items(item_name,quantity,unit_price),restaurants(name)")
    .eq("id", body.order_id)
    .maybeSingle();
  if (orderError) {
    console.error("[order-status-email] Could not load order:", orderError.message);
    return jsonError("Unable to load order details", 500);
  }
  const { data: vendorRoles, error: roleError } = await adminClient
    .from("user_roles")
    .select("restaurant_id")
    .eq("user_id", caller.id)
    .eq("role", "vendor");
  if (roleError) {
    console.error("[order-status-email] Could not verify vendor role:", roleError.message);
    return jsonError("Unable to verify permission", 500);
  }
  const orderAuthorization = authorizeVendorOrderEmail(
    order?.restaurant_id ?? null,
    vendorRoles?.map((role) => role.restaurant_id) ?? null,
  );
  if (!orderAuthorization.authorized) {
    return jsonError(orderAuthorization.message, orderAuthorization.status);
  }

  if (!order) return jsonError("Order not found", 404);
  const { data: customerResponse, error: customerError } = await adminClient.auth.admin.getUserById(order.student_id);
  if (customerError || !customerResponse.user?.email) {
    console.error("[order-status-email] Could not load customer email:", customerError?.message ?? "No email address");
    return jsonError("Customer email address is unavailable", 500);
  }

  const { data: queuedEmails, error: queueError } = await adminClient
    .from("order_notification_email_outbox")
    .select("id")
    .eq("order_id", order.id)
    .neq("delivery_status", "sent")
    .order("created_at", { ascending: true });
  if (queueError) {
    console.error("[order-status-email] Could not load queued emails:", queueError.message);
    return jsonError("Unable to load queued order emails", 500);
  }

  let sent = 0;
  let failed = false;
  for (const queuedEmail of queuedEmails ?? []) {
    const { data: claimRows, error: claimError } = await adminClient
      .rpc("claim_order_notification_email", { _outbox_id: queuedEmail.id });
    if (claimError) {
      console.error("[order-status-email] Could not claim queued email:", claimError.message);
      failed = true;
      continue;
    }

    const claim = claimRows?.[0];
    if (!claim) continue;

    const type = claim.notification_type;
    if (type !== "order_accepted" && type !== "order_ready") {
      await adminClient.from("order_notification_email_outbox")
        .update({ delivery_status: "failed", last_error: "Unsupported email type" })
        .eq("id", claim.id);
      failed = true;
      continue;
    }

    const email = renderOrderStatusEmail({
      orderId: order.id,
      status: type,
      restaurantName: order.restaurants?.name ?? "Restaurant",
      pickupCode: order.pickup_code,
      pickupTime: order.pickup_time,
      total: Number(order.total),
      items: order.order_items ?? [],
    });

    try {
      const emailResponse = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": brevoApiKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          sender: { email: senderEmail, name: senderName },
          to: [{ email: customerResponse.user.email }],
          subject: email.subject,
          htmlContent: email.html,
          textContent: email.text,
        }),
      });

      if (!emailResponse.ok) {
        throw new Error(`Brevo returned HTTP ${emailResponse.status}`);
      }

      const { error: sentUpdateError } = await adminClient
        .from("order_notification_email_outbox")
        .update({ delivery_status: "sent", sent_at: new Date().toISOString(), last_error: null })
        .eq("id", claim.id)
        .eq("delivery_status", "sending");
      if (sentUpdateError) {
        console.error("[order-status-email] Email sent but delivery state could not be saved:", sentUpdateError.message);
        failed = true;
      } else {
        sent += 1;
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Email delivery failed";
      const { error: failedUpdateError } = await adminClient
        .from("order_notification_email_outbox")
        .update({ delivery_status: "failed", last_error: errorMessage })
        .eq("id", claim.id)
        .eq("delivery_status", "sending");
      if (failedUpdateError) {
        console.error("[order-status-email] Could not save email failure state:", failedUpdateError.message);
      }
      console.error("[order-status-email] Brevo email request failed:", errorMessage);
      failed = true;
    }
  }

  return Response.json(
    failed ? { error: "One or more order emails could not be sent", sent } : { sent },
    { status: failed ? 502 : 200, headers: corsHeaders },
  );
});
