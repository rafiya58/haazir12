import { describe, expect, it } from "vitest";
import {
  authorizeVendorOrderEmail,
  ORDER_NOT_FOUND_MESSAGE,
  renderOrderStatusEmail,
} from "../../supabase/functions/_shared/order-status-email";

const order = {
  orderId: "order-id",
  restaurantName: "A&B Kitchen",
  pickupCode: "ABC123",
  pickupTime: "2026-12-04T16:20:00.000Z",
  total: 45,
  items: [{ item_name: "<Chicken Wrap>", quantity: 2, unit_price: 10 }],
};

describe("order status email content", () => {
  it("includes order details in the accepted email", () => {
    const email = renderOrderStatusEmail({ ...order, status: "order_accepted" });

    expect(email.subject).toContain("accepted");
    expect(email.text).toContain("Order ID: order-id");
    expect(email.text).toContain("2 x <Chicken Wrap>");
    expect(email.text).toContain("has been accepted");
    expect(email.html).toContain("&lt;Chicken Wrap&gt;");
    expect(email.html).not.toContain("<li>2 × <Chicken Wrap>");
  });

  it("includes pickup information in the ready email", () => {
    const email = renderOrderStatusEmail({ ...order, status: "order_ready" });

    expect(email.subject).toContain("ready for pickup");
    expect(email.text).toContain("Pickup code: ABC123");
    expect(email.text).toContain("Pickup time: Dec 4, 2026, 21:20 (Pakistan time)");
    expect(email.text).toContain("ready for pickup");
  });

  it("removes CR/LF characters from the email subject", () => {
    const email = renderOrderStatusEmail({
      ...order,
      restaurantName: "A&B Kitchen\r\nBcc: attacker@example.com",
      status: "order_ready",
    });

    expect(email.subject).not.toMatch(/[\r\n]/);
    expect(email.subject).toContain("A&B Kitchen Bcc: attacker@example.com");
    expect(email.html).toContain("A&amp;B Kitchen");
  });

  it("authorizes only vendors linked to the order restaurant", () => {
    expect(authorizeVendorOrderEmail("restaurant-1", ["restaurant-1"])).toEqual({ authorized: true });
    expect(authorizeVendorOrderEmail("restaurant-1", ["restaurant-2"])).toEqual({
      authorized: false,
      status: 404,
      message: ORDER_NOT_FOUND_MESSAGE,
    });
  });

  it("returns the same authorization result for missing and foreign-restaurant orders", () => {
    const vendorRestaurantIds = ["restaurant-1"];
    expect(authorizeVendorOrderEmail(null, vendorRestaurantIds)).toEqual(
      authorizeVendorOrderEmail("restaurant-2", vendorRestaurantIds),
    );
  });
});
