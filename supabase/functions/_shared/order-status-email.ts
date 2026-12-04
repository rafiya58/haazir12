export interface OrderStatusEmailOptions {
  orderId: string;
  status: "order_accepted" | "order_ready";
  restaurantName: string;
  pickupCode: string;
  pickupTime: string | null;
  total: number;
  items: Array<{ item_name: string; quantity: number; unit_price: number }>;
}

export const ORDER_NOT_FOUND_MESSAGE = "Order not found";

export type OrderEmailAuthorization =
  | { authorized: true }
  | { authorized: false; status: 404; message: typeof ORDER_NOT_FOUND_MESSAGE };

export const authorizeVendorOrderEmail = (
  orderRestaurantId: string | null,
  vendorRestaurantIds: readonly (string | null)[] | null,
): OrderEmailAuthorization => {
  if (orderRestaurantId && vendorRestaurantIds?.includes(orderRestaurantId)) {
    return { authorized: true };
  }
  return { authorized: false, status: 404, message: ORDER_NOT_FOUND_MESSAGE };
};

const escapeHtml = (value: string) => value
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#39;");

const formatPickupTime = (pickupTime: string | null) =>
  pickupTime && Number.isFinite(new Date(pickupTime).getTime())
    ? `${new Intl.DateTimeFormat("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: "Asia/Karachi",
    }).format(new Date(pickupTime))} (Pakistan time)`
    : "To be confirmed";

export const renderOrderStatusEmail = ({
  orderId,
  status,
  restaurantName,
  pickupCode,
  pickupTime,
  total,
  items,
}: OrderStatusEmailOptions) => {
  const accepted = status === "order_accepted";
  const title = accepted ? "Your order has been accepted" : "Your order is ready for pickup";
  const safeRestaurantName = escapeHtml(restaurantName);
  const safeSubjectRestaurantName = restaurantName.replace(/[\r\n]+/g, " ").trim();
  const itemRows = items.map((item) =>
    `<li>${item.quantity} × ${escapeHtml(item.item_name)} — Rs ${(item.quantity * item.unit_price).toFixed(2)}</li>`
  ).join("");
  const itemText = items.map((item) =>
    `${item.quantity} x ${item.item_name} — Rs ${(item.quantity * item.unit_price).toFixed(2)}`
  ).join("\n");
  const pickupDetails = `Pickup code: ${pickupCode}\nPickup time: ${formatPickupTime(pickupTime)}`;
  const html = `<h2>${title}</h2><p>Order ID: ${escapeHtml(orderId)}</p><p>Restaurant: ${safeRestaurantName}</p><p>${accepted
    ? `Your order has been accepted by ${safeRestaurantName} and is being prepared.`
    : `Your order from ${safeRestaurantName} is ready. Please pick it up at the scheduled time.`}</p><ul>${itemRows}</ul><p>Total: Rs ${total.toFixed(2)}</p><p>Pickup code: ${escapeHtml(pickupCode)}<br>Pickup time: ${escapeHtml(formatPickupTime(pickupTime))}</p>`;
  const text = `${title}\nOrder ID: ${orderId}\nRestaurant: ${restaurantName}\n${accepted
    ? `Your order has been accepted by ${restaurantName} and is being prepared.`
    : `Your order from ${restaurantName} is ready for pickup.`}\n\n${itemText}\n\nTotal: Rs ${total.toFixed(2)}\n${pickupDetails}`;

  return {
    subject: `${title} — ${safeSubjectRestaurantName}`,
    html,
    text,
  };
};
