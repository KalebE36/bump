"use server";

import { redirect } from "next/navigation";
import { createAdminSession, verifyAdminPassword } from "@/lib/auth";

const MAX_PASSWORD_LENGTH = 1024;

export type LoginState = {
  error?: string;
};

export async function loginAction(
  _previousState: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const password = formData.get("password");

  if (
    typeof password !== "string" ||
    password.length === 0 ||
    password.length > MAX_PASSWORD_LENGTH ||
    !verifyAdminPassword(password)
  ) {
    return { error: "Invalid password." };
  }

  await createAdminSession();
  redirect("/admin");
}
