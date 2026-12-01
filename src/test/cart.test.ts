import { beforeEach, describe, expect, it } from "vitest";
import { useCart } from "@/store/cart";

const makeItem = (universityId: string, restaurantId = "restaurant-a") => ({
  id: "menu-item-a",
  name: "Lunch",
  price: 500,
  restaurantId,
  restaurantName: "Campus Cafe",
  universityId,
  isAvailable: true,
});

describe("cart university and user isolation", () => {
  beforeEach(() => {
    useCart.setState({ items: [], ownerUserId: null, universityId: null });
  });

  it("replaces a cart instead of mixing items across universities", () => {
    useCart.getState().addItem("student-a", makeItem("iba"));
    useCart.getState().addItem("student-a", { ...makeItem("habib"), id: "menu-item-b" });

    expect(useCart.getState().items.map((item) => item.id)).toEqual(["menu-item-b"]);
    expect(useCart.getState().universityId).toBe("habib");
  });

  it("does not keep another user's persisted items when adding to the cart", () => {
    useCart.getState().addItem("student-a", makeItem("iba"));
    useCart.getState().addItem("student-b", { ...makeItem("iba"), id: "menu-item-b" });

    expect(useCart.getState().ownerUserId).toBe("student-b");
    expect(useCart.getState().items.map((item) => item.id)).toEqual(["menu-item-b"]);
  });

  it("keeps a single restaurant in a cart", () => {
    useCart.getState().addItem("student-a", makeItem("iba"));
    useCart.getState().addItem("student-a", { ...makeItem("iba", "restaurant-b"), id: "menu-item-b" });

    expect(useCart.getState().items.map((item) => item.id)).toEqual(["menu-item-b"]);
  });
});
