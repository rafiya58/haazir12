import { describe, expect, it } from "vitest";
import { passwordUpdateAttributes } from "@/lib/passwordUpdate";

describe("password update requirements", () => {
  it("clears the setup requirement when a campus admin successfully changes password", () => {
    expect(passwordUpdateAttributes("new-password", {
      user_metadata: { account_type: "campus_admin", requires_password_setup: true, name: "Admin" },
    })).toEqual({
      password: "new-password",
      data: { account_type: "campus_admin", requires_password_setup: false, name: "Admin" },
    });
  });

  it("does not alter metadata for users without an outstanding campus admin requirement", () => {
    expect(passwordUpdateAttributes("new-password", {
      user_metadata: { account_type: "student", requires_password_setup: true },
    })).toEqual({ password: "new-password" });
    expect(passwordUpdateAttributes("new-password", {
      user_metadata: { account_type: "campus_admin", requires_password_setup: false },
    })).toEqual({ password: "new-password" });
  });
});
