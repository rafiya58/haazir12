import { describe, expect, it } from "vitest";
import { getDiscardedRoute, isRecoverableAppPath } from "@/lib/routeRecovery";

describe("discarded tab route recovery", () => {
  it("restores an app route after a discarded page or reload", () => {
    expect(getDiscardedRoute(true, "/", "/cart")).toBe("/cart");
    expect(getDiscardedRoute(false, "/", "/cart")).toBeNull();
    expect(getDiscardedRoute(true, "/cart", "/orders")).toBeNull();
  });

  it("does not restore auth, reset, or arbitrary external paths", () => {
    expect(isRecoverableAppPath("/cart")).toBe(true);
    expect(getDiscardedRoute(true, "/", "/auth")).toBeNull();
    expect(getDiscardedRoute(true, "/", "//example.test")).toBeNull();
  });
});
