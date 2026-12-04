export interface CheckoutDraft {
  notes: string;
  pickupIso: string;
  proofUrl: string | null;
  proofTotal: number | null;
}

const EMPTY_DRAFT: CheckoutDraft = {
  notes: "",
  pickupIso: "",
  proofUrl: null,
  proofTotal: null,
};

const storageKey = (userId: string) => `haazir-checkout-draft:${userId}`;
const hasTimezone = (value: string) => /T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value);

export const loadCheckoutDraft = (userId: string | null): CheckoutDraft => {
  if (!userId) return { ...EMPTY_DRAFT };

  try {
    const stored = sessionStorage.getItem(storageKey(userId));
    if (!stored) return { ...EMPTY_DRAFT };

    const value: unknown = JSON.parse(stored);
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return { ...EMPTY_DRAFT };
    }

    const draft = value as Partial<CheckoutDraft>;
    const pickupIso = typeof draft.pickupIso === "string"
      && hasTimezone(draft.pickupIso)
      && Number.isFinite(new Date(draft.pickupIso).getTime())
      ? draft.pickupIso
      : "";

    return {
      notes: typeof draft.notes === "string" ? draft.notes.slice(0, 200) : "",
      pickupIso,
      proofUrl: typeof draft.proofUrl === "string" ? draft.proofUrl : null,
      proofTotal: typeof draft.proofTotal === "number" && Number.isFinite(draft.proofTotal)
        ? draft.proofTotal
        : null,
    };
  } catch (error) {
    console.warn("Unable to restore the checkout draft:", error);
    return { ...EMPTY_DRAFT };
  }
};

export const saveCheckoutDraft = (userId: string, draft: CheckoutDraft) => {
  try {
    sessionStorage.setItem(storageKey(userId), JSON.stringify(draft));
  } catch (error) {
    console.warn("Unable to save the checkout draft:", error);
  }
};

export const clearCheckoutDraft = (userId: string) => {
  try {
    sessionStorage.removeItem(storageKey(userId));
  } catch (error) {
    console.warn("Unable to clear the checkout draft:", error);
  }
};
