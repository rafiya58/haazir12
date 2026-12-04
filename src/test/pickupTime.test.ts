import { describe, expect, it } from "vitest";
import { formatPickupTime, PICKUP_TIME_ZONE } from "@/lib/pickupTime";

describe("pickup time formatting", () => {
  it("formats ISO instants as Pakistan wall-clock time without changing the instant", () => {
    expect(PICKUP_TIME_ZONE).toBe("Asia/Karachi");
    expect(formatPickupTime("2026-12-04T16:20:00.000Z")).toBe("21:20");
    expect(formatPickupTime(new Date("2026-12-04T16:20:00.000Z"))).toBe("21:20");
  });

  it("falls back safely for invalid dates", () => {
    expect(formatPickupTime("not-a-date")).toBe("To be confirmed");
    expect(formatPickupTime(new Date(Number.NaN))).toBe("To be confirmed");
  });
});
