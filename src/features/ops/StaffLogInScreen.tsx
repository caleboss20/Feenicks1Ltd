"use client";

/**
 * Staff log-in, step 1 (`/ops/login`): email and password.
 *
 * In simple words: staff log in here, never on the customer log-in page.
 * There is no "remember me" (a staff session ends with the browser) and no
 * sign-up link (staff accounts are made by an admin). A customer account, or
 * a wrong password, gets the same "incorrect email or password", so this page
 * never tells anyone which emails belong to staff. Next: the authenticator code.
 */

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { ROUTES } from "@/config/routes";
import { staffLogIn } from "./opsService";

export function StaffLogInScreen() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  const logIn = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSending(true);
    setProblem(null);
    const result = await staffLogIn(email, password);
    setIsSending(false);
    if (!result.ok) {
      setProblem(result.message);
      return;
    }
    // The password is never kept after this point.
    setPassword("");
    router.push(ROUTES.opsTwoStep);
  };

  return (
    <div className="mx-auto max-w-sm">
      <h1 className="font-display text-2xl font-semibold">Staff log-in</h1>
      <p className="mt-1 mb-6 text-sm text-neutral-500">For Feenicks1 staff only. You&apos;ll need your authenticator app.</p>

      <form onSubmit={logIn} className="space-y-4" noValidate>
        <TextField
          label="Work email"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
        {problem && (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
            {problem}
          </p>
        )}
        <Button type="submit" size="lg" fullWidth isLoading={isSending} loadingLabel="Logging in" disabled={!email || !password}>
          Continue
        </Button>
      </form>
      <p className="mt-6 text-xs text-neutral-500">
        Forgot your password or lost your authenticator? Ask an admin: staff access is never reset from this page.
      </p>
    </div>
  );
}
