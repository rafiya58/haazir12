import { beforeEach, describe, expect, it } from "vitest";
import { clearCheckoutDraft, loadCheckoutDraft, saveCheckoutDraft } from "@/lib/checkoutDraft";

describe("checkout draft persistence", () => {
  beforeEach(() => sessionStorage.clear());

  it("restores checkout fields for the same signed-in user", () => {
    saveCheckoutDraft("student-1", {
      notes: "No onions",
      pickupIso: "2026-12-04T16:20:00.000Z",
      proofUrl: "https://example.test/receipt.jpg",
      proofTotal: 125,
    });

    expect(loadCheckoutDraft("student-1")).toEqual({
      notes: "No onions",
      pickupIso: "2026-12-04T16:20:00.000Z",
      proofUrl: "https://example.test/receipt.jpg",
      proofTotal: 125,
    });
    expect(loadCheckoutDraft("student-2").notes).toBe("");
  });

  it("ignores malformed persisted values and clears a completed checkout draft", () => {
    sessionStorage.setItem("haazir-checkout-draft:student-1", "{invalid");
    expect(loadCheckoutDraft("student-1").pickupIso).toBe("");

    saveCheckoutDraft("student-1", {
      notes: "No onions",
      pickupIso: "2026-12-04T16:20:00.000Z",
      proofUrl: null,
      proofTotal: null,
    });
    clearCheckoutDraft("student-1");
    expect(loadCheckoutDraft("student-1").notes).toBe("");
  });
});
