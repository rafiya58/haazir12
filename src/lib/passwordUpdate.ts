import type { User } from "@supabase/supabase-js";

export const passwordUpdateAttributes = (password: string, user: Pick<User, "user_metadata">) => ({
  password,
  ...(user.user_metadata.account_type === "campus_admin"
    && user.user_metadata.requires_password_setup === true
    ? { data: { ...user.user_metadata, requires_password_setup: false } }
    : {}),
});
