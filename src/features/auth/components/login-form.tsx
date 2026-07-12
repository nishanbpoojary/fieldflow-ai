"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { createClient } from "@/lib/supabase/client";

const genericLoginError =
  "Unable to sign in. Check your credentials and try again.";
const disabledAccountMessage =
  "Your account has been disabled. Please contact your organization administrator.";

type BrowserSupabaseClient = ReturnType<typeof createClient>;
type LoginResult = "active" | "invited" | "disabled" | "invalid" | "unavailable";
type TrustedProfileStatus = "active" | "invited" | "disabled";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTrustedProfileStatus(
  status: unknown,
): status is TrustedProfileStatus {
  return status === "active" || status === "invited" || status === "disabled";
}

function getAuthenticatedUserId(signInResult: unknown) {
  if (!isRecord(signInResult)) {
    return null;
  }

  if ("error" in signInResult && signInResult.error !== null) {
    return null;
  }

  if (!isRecord(signInResult.data) || !isRecord(signInResult.data.user)) {
    return null;
  }

  const userId = signInResult.data.user.id;

  return typeof userId === "string" && userId.trim() !== "" ? userId : null;
}

function hasSignInError(signInResult: unknown) {
  return isRecord(signInResult) && "error" in signInResult
    ? signInResult.error !== null
    : false;
}

function getTrustedProfileStatus(profileResult: unknown, userId: string) {
  if (!isRecord(profileResult)) {
    return null;
  }

  if ("error" in profileResult && profileResult.error !== null) {
    return null;
  }

  if (!isRecord(profileResult.data)) {
    return null;
  }

  if (
    profileResult.data.id !== userId ||
    !isTrustedProfileStatus(profileResult.data.status)
  ) {
    return null;
  }

  return profileResult.data.status;
}

async function signOutSafely(supabase: BrowserSupabaseClient) {
  try {
    const result = (await supabase.auth.signOut()) as unknown;

    return !isRecord(result) || !("error" in result) || result.error === null;
  } catch {
    return false;
  }
}

export async function resolvePasswordLogin(
  supabase: BrowserSupabaseClient,
  email: string,
  password: string,
): Promise<LoginResult> {
  let signInResult: unknown;

  try {
    signInResult = await supabase.auth.signInWithPassword({
      email,
      password,
    });
  } catch {
    return "invalid";
  }

  if (hasSignInError(signInResult)) {
    return "invalid";
  }

  const userId = getAuthenticatedUserId(signInResult);

  if (!userId) {
    await signOutSafely(supabase);
    return "unavailable";
  }

  let profileResult: unknown;

  try {
    profileResult = await supabase
      .from("profiles")
      .select("id, status")
      .eq("id", userId)
      .maybeSingle();
  } catch {
    await signOutSafely(supabase);
    return "unavailable";
  }

  const profileStatus = getTrustedProfileStatus(profileResult, userId);

  if (!profileStatus) {
    await signOutSafely(supabase);
    return "unavailable";
  }

  if (profileStatus === "disabled") {
    const signedOut = await signOutSafely(supabase);

    return signedOut ? "disabled" : "unavailable";
  }

  return profileStatus;
}

export function LoginForm() {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setIsLoading(true);

    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") ?? "").trim();
    const password = String(formData.get("password") ?? "");

    try {
      const supabase = createClient();
      const result = await resolvePasswordLogin(supabase, email, password);

      if (result === "active") {
        router.replace("/");
        router.refresh();
        return;
      }

      if (result === "invited") {
        router.replace("/invite/accept");
        router.refresh();
        return;
      }

      if (result === "disabled") {
        setErrorMessage(disabledAccountMessage);
        return;
      }

      if (result === "invalid" || result === "unavailable") {
        setErrorMessage(genericLoginError);
        return;
      }
    } catch {
      setErrorMessage(genericLoginError);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <form className="mt-8 space-y-5" onSubmit={handleSubmit}>
      <div>
        <label
          htmlFor="email"
          className="block text-sm font-semibold text-slate-800"
        >
          Email address
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          disabled={isLoading}
          className="mt-2 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-950 outline-none transition focus:border-blue-600 focus:ring-3 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-100"
        />
      </div>

      <div>
        <label
          htmlFor="password"
          className="block text-sm font-semibold text-slate-800"
        >
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          disabled={isLoading}
          className="mt-2 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-950 outline-none transition focus:border-blue-600 focus:ring-3 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-100"
        />
      </div>

      <div aria-live="polite" className="min-h-6">
        {errorMessage ? (
          <p
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
          >
            {errorMessage}
          </p>
        ) : null}
      </div>

      <button
        type="submit"
        disabled={isLoading}
        className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:bg-blue-400"
      >
        {isLoading ? "Signing in..." : "Sign in"}
      </button>
    </form>
  );
}
