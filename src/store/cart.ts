import { create } from "zustand";
import { persist } from "zustand/middleware";

export interface CartItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
  restaurantId: string;
  restaurantName: string;
  universityId: string;
  isAvailable: boolean;
}

interface CartState {
  items: CartItem[];
  ownerUserId: string | null;
  universityId: string | null;
  addItem: (userId: string, item: Omit<CartItem, "quantity">) => void;
  removeItem: (id: string) => void;
  updateQty: (id: string, qty: number) => void;
  updateItem: (id: string, item: Partial<Pick<CartItem, "name" | "price" | "isAvailable">>) => void;
  clear: () => void;
  total: () => number;
}

export const useCart = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      ownerUserId: null,
      universityId: null,
      addItem: (userId, item) =>
        set((state) => {
          const differentScope = state.ownerUserId !== userId || state.universityId !== item.universityId;
          const differentVendor = state.items.length > 0 && state.items[0].restaurantId !== item.restaurantId;
          const items = differentScope || differentVendor ? [] : state.items;
          const existing = items.find((i) => i.id === item.id);
          if (existing) {
            return {
              ownerUserId: userId,
              universityId: item.universityId,
              items: items.map((i) => (i.id === item.id ? { ...i, quantity: i.quantity + 1 } : i)),
            };
          }
          return {
            ownerUserId: userId,
            universityId: item.universityId,
            items: [...items, { ...item, quantity: 1 }],
          };
        }),
      removeItem: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
      updateQty: (id, qty) =>
        set((s) => ({
          items: qty <= 0 ? s.items.filter((i) => i.id !== id) : s.items.map((i) => (i.id === id ? { ...i, quantity: qty } : i)),
        })),
      updateItem: (id, item) =>
        set((s) => ({ items: s.items.map((current) => (current.id === id ? { ...current, ...item } : current)) })),
      clear: () => set({ items: [], ownerUserId: null, universityId: null }),
      total: () => get().items.reduce((sum, i) => sum + i.price * i.quantity, 0),
    }),
    { name: "haazir-cart" }
  )
);
