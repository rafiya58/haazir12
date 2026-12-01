import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Auth from "@/pages/Auth";

const mocks = vi.hoisted(() => ({
  signUp: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: { error: mocks.toastError, success: mocks.toastSuccess },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        order: () => Promise.resolve({
          data: [{ id: "campus-id", name: "Example University", email_domain: "example.edu" }],
          error: null,
        }),
      }),
    }),
    auth: {
      signUp: mocks.signUp,
    },
  },
}));

const openSignup = async () => {
  render(
    <MemoryRouter>
      <Auth />
    </MemoryRouter>,
  );
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Create account" }), { button: 0, ctrlKey: false });
  await screen.findByRole("radio", { name: "Student" });
};

const selectCampus = async () => {
  fireEvent.click(screen.getByRole("combobox"));
  fireEvent.click(await screen.findByRole("option", { name: "Example University" }));
};

const fillSharedSignupDetails = () => {
  fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Example User" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "person@example.edu" } });
  fireEvent.change(screen.getByLabelText("Password", { selector: "input" }), { target: { value: "password123" } });
  fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "password123" } });
};

const expectDuplicateMessageAndRetryState = async () => {
  await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith(
    "An account with this email already exists. Please log in or use another email address.",
  ));
  expect(mocks.toastError).not.toHaveBeenCalledWith("User already registered");
  expect(screen.getByRole("tab", { name: "Sign in" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
};

describe("duplicate-email signup handling", () => {
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn(),
    });
    mocks.signUp.mockReset().mockResolvedValue({ data: { session: null }, error: null });
    mocks.toastError.mockReset();
    mocks.toastSuccess.mockReset();
  });

  afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  });

  it("shows a safe error for duplicate student emails and allows retry", async () => {
    mocks.signUp.mockResolvedValue({
      data: { user: null, session: null },
      error: { message: "User already registered" },
    });
    await openSignup();
    await selectCampus();
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Example Student" } });
    fireEvent.change(screen.getByLabelText("Student email"), { target: { value: "person@example.edu" } });
    fireEvent.change(screen.getByLabelText("Student ID"), { target: { value: "12345" } });
    fireEvent.change(screen.getByLabelText("Password", { selector: "input" }), { target: { value: "password123" } });
    fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "password123" } });
    fireEvent.click(screen.getByRole("button", { name: "Create student account" }));

    await expectDuplicateMessageAndRetryState();
  });

  it("shows a safe error for duplicate vendor emails and allows retry", async () => {
    mocks.signUp.mockResolvedValue({
      data: { user: null, session: null },
      error: { code: "user_already_exists", message: "duplicate key value violates unique constraint users_email_key" },
    });
    await openSignup();
    fireEvent.click(screen.getByRole("radio", { name: "Vendor" }));
    await selectCampus();
    fillSharedSignupDetails();
    fireEvent.change(screen.getByLabelText("Business name"), { target: { value: "Example Cafe" } });
    fireEvent.change(screen.getByLabelText("Contact number"), { target: { value: "+923001234567" } });
    fireEvent.change(screen.getByLabelText("Short business description"), { target: { value: "A cafe serving campus meals." } });
    fireEvent.click(screen.getByRole("button", { name: "Create vendor account" }));

    await expectDuplicateMessageAndRetryState();
  });

  it("handles a database email unique-constraint error without exposing its details", async () => {
    mocks.signUp.mockResolvedValue({
      data: { user: null, session: null },
      error: { code: "23505", message: 'duplicate key value violates unique constraint "users_email_key"' },
    });
    await openSignup();
    await selectCampus();
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Example Student" } });
    fireEvent.change(screen.getByLabelText("Student email"), { target: { value: "person@example.edu" } });
    fireEvent.change(screen.getByLabelText("Student ID"), { target: { value: "12345" } });
    fireEvent.change(screen.getByLabelText("Password", { selector: "input" }), { target: { value: "password123" } });
    fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "password123" } });
    fireEvent.click(screen.getByRole("button", { name: "Create student account" }));

    await expectDuplicateMessageAndRetryState();
  });
});
