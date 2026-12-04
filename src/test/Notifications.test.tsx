import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Notifications from "@/pages/Notifications";

const mocks = vi.hoisted(() => ({
  user: { id: "student-id" },
  notifications: [{
    id: "notification-id",
    order_id: "order-id",
    type: "order_ready",
    title: "Order ready for pickup",
    message: "Order #order-id is ready.",
    data: { pickup_time: "2026-12-04T16:20:00.000Z" },
    read_at: null,
    created_at: "2026-12-04T10:00:00.000Z",
  }],
  updates: [] as unknown[],
  updateError: null as { message: string } | null,
  toastError: vi.fn(),
}));

vi.mock("@/components/TopBar", () => ({ TopBar: () => null }));
vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: mocks.user }),
}));
vi.mock("sonner", () => ({
  toast: { error: mocks.toastError },
}));
vi.mock("@/integrations/supabase/client", () => {
  class QueryBuilder {
    select() {
      return this;
    }

    update(values: unknown) {
      mocks.updates.push(values);
      return this;
    }

    eq() {
      return this;
    }

    is() {
      return Promise.resolve({ error: mocks.updateError });
    }

    order() {
      return Promise.resolve({ data: mocks.notifications, error: null });
    }
  }

  return {
    supabase: {
      from: () => new QueryBuilder(),
      channel: () => ({
        on() {
          return this;
        },
        subscribe() {
          return this;
        },
      }),
      removeChannel: vi.fn(),
    },
  };
});

describe("customer order notifications", () => {
  beforeEach(() => {
    mocks.updates = [];
    mocks.updateError = null;
    mocks.toastError.mockReset();
  });

  it("shows a saved order update and marks it as read", async () => {
    render(
      <MemoryRouter>
        <Notifications />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Order ready for pickup")).toBeInTheDocument();
    expect(screen.getByText("Pickup at 21:20 (Pakistan time)")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View order" })).toHaveAttribute("href", "/order/order-id");

    fireEvent.click(screen.getByRole("button", { name: "Mark as read" }));

    await waitFor(() => expect(mocks.updates).toHaveLength(1));
    expect(mocks.updates[0]).toEqual({ read_at: expect.any(String) });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Mark as read" })).not.toBeInTheDocument());
  });
});
