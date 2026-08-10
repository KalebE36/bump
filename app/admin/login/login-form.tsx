"use client";

import { LoaderCircle } from "lucide-react";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { loginAction, type LoginState } from "./actions";

const initialState: LoginState = {};

export function LoginForm() {
  const [state, action, pending] = useActionState(loginAction, initialState);

  return (
    <form
      action={action}
      className="rounded-xl border border-border/80 bg-card p-6 shadow-sm sm:p-7"
    >
      <div className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Admin Sign In</h1>
        <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
          Enter your admin password to continue.
        </p>
      </div>

      <div>
        <label htmlFor="password" className="text-sm font-medium">
          Password
        </label>
        <Input
          id="password"
          name="password"
          type="password"
          placeholder="Enter your password"
          autoComplete="current-password"
          autoFocus
          required
          maxLength={1024}
          disabled={pending}
          aria-invalid={Boolean(state.error)}
          aria-describedby={state.error ? "login-error" : undefined}
          className="mt-2 h-10 px-3"
        />
        <div className="min-h-7 pt-1.5">
          {state.error ? (
            <p
              id="login-error"
              role="alert"
              className="text-sm text-destructive"
            >
              {state.error}
            </p>
          ) : null}
        </div>
      </div>

      <Button
        type="submit"
        size="lg"
        className="h-10 w-full"
        disabled={pending}
      >
        {pending ? (
          <LoaderCircle aria-hidden="true" className="animate-spin" />
        ) : null}
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
