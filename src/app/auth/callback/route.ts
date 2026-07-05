import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const cacheControlHeader = "private, no-store, max-age=0, must-revalidate";

type CallbackCredential = {
  kind: "code";
  value: string;
} | {
  kind: "invite";
  value: string;
};

function redirectWithNoStore(requestUrl: URL, pathname: "/invite/accept" | "/login") {
  const response = NextResponse.redirect(new URL(pathname, requestUrl.origin));

  response.headers.set("Cache-Control", cacheControlHeader);

  return response;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidCredential(value: string) {
  return value !== "" && value === value.trim();
}

function getCallbackCredential(searchParams: URLSearchParams): CallbackCredential | null {
  const codeValues = searchParams.getAll("code");
  const tokenHashValues = searchParams.getAll("token_hash");
  const typeValues = searchParams.getAll("type");

  if (
    codeValues.length > 1 ||
    tokenHashValues.length > 1 ||
    typeValues.length > 1
  ) {
    return null;
  }

  const code = codeValues[0];
  const tokenHash = tokenHashValues[0];
  const type = typeValues[0];

  if (code !== undefined) {
    if (tokenHash !== undefined || type !== undefined || !isValidCredential(code)) {
      return null;
    }

    return { kind: "code", value: code };
  }

  if (tokenHash !== undefined) {
    if (type !== "invite" || !isValidCredential(tokenHash)) {
      return null;
    }

    return { kind: "invite", value: tokenHash };
  }

  return null;
}

function isSuccessfulAuthResponse(result: unknown) {
  if (!isRecord(result)) {
    return false;
  }

  if ("error" in result && result.error !== null) {
    return false;
  }

  if (!isRecord(result.data)) {
    return false;
  }

  const { session, user } = result.data;

  return (
    isRecord(session) &&
    typeof session.access_token === "string" &&
    session.access_token.trim() !== "" &&
    isRecord(user) &&
    typeof user.id === "string" &&
    user.id.trim() !== ""
  );
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const credential = getCallbackCredential(requestUrl.searchParams);

  if (!credential) {
    return redirectWithNoStore(requestUrl, "/login");
  }

  if (credential.kind === "code") {
    const supabase = await createClient();
    let result: unknown;

    try {
      result = await supabase.auth.exchangeCodeForSession(credential.value);
    } catch {
      return redirectWithNoStore(requestUrl, "/login");
    }

    if (!isSuccessfulAuthResponse(result)) {
      return redirectWithNoStore(requestUrl, "/login");
    }

    return redirectWithNoStore(requestUrl, "/invite/accept");
  }

  const supabase = await createClient();
  let result: unknown;

  try {
    result = await supabase.auth.verifyOtp({
      token_hash: credential.value,
      type: "invite",
    });
  } catch {
    return redirectWithNoStore(requestUrl, "/login");
  }

  if (!isSuccessfulAuthResponse(result)) {
    return redirectWithNoStore(requestUrl, "/login");
  }

  return redirectWithNoStore(requestUrl, "/invite/accept");
}
