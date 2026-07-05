import { beforeEach, describe, expect, it, vi } from "vitest";

import { createClient } from "@/lib/supabase/server";

import { GET } from "./route";

const adminImportState = vi.hoisted(() => ({
  imported: false,
  createSupabaseAdminClient: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => {
  adminImportState.imported = true;

  return {
    createSupabaseAdminClient: adminImportState.createSupabaseAdminClient,
  };
});

const createClientMock = vi.mocked(createClient);

function createAuthSuccess() {
  return {
    data: {
      session: { access_token: "test-session-token" },
      user: { id: "test-user-id" },
    },
    error: null,
  };
}

function createExchangeMock(result: unknown = createAuthSuccess()) {
  return vi.fn().mockResolvedValue(result);
}

function createVerifyMock(result: unknown = createAuthSuccess()) {
  return vi.fn().mockResolvedValue(result);
}

function mockSupabaseAuth({
  exchangeCodeForSession = createExchangeMock(),
  verifyOtp = createVerifyMock(),
}: {
  exchangeCodeForSession?: ReturnType<typeof vi.fn>;
  verifyOtp?: ReturnType<typeof vi.fn>;
} = {}) {
  createClientMock.mockResolvedValue({
    auth: {
      exchangeCodeForSession,
      verifyOtp,
    },
  } as Awaited<ReturnType<typeof createClient>>);

  return { exchangeCodeForSession, verifyOtp };
}

async function callCallback(url: string) {
  return GET(new Request(url));
}

function expectNoStore(response: Response) {
  expect(response.headers.get("Cache-Control")).toBe(
    "private, no-store, max-age=0, must-revalidate",
  );
}

function expectRedirect(response: Response, location: string) {
  expect(response.status).toBe(307);
  expect(response.headers.get("Location")).toBe(location);
  expectNoStore(response);
}

const malformedAuthResults: unknown[] = [
  { data: null, error: null },
  { data: {}, error: null },
  { data: { session: null, user: null }, error: null },
  {
    data: { session: { access_token: "" }, user: { id: "user-id" } },
    error: null,
  },
  {
    data: { session: { access_token: "   " }, user: { id: "user-id" } },
    error: null,
  },
  { data: { session: { access_token: "token" }, user: null }, error: null },
  {
    data: { session: { access_token: "token" }, user: { id: "" } },
    error: null,
  },
  {
    data: { session: { access_token: "token" }, user: { id: "   " } },
    error: null,
  },
  null,
  "unexpected",
  42,
];

describe("GET /auth/callback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    adminImportState.imported = false;
  });

  it("exchanges a valid code once through the cookie-aware server client and redirects to /invite/accept", async () => {
    const { exchangeCodeForSession, verifyOtp } = mockSupabaseAuth();

    const response = await callCallback(
      "http://localhost/auth/callback?code=valid-code",
    );

    expect(createClientMock).toHaveBeenCalledTimes(1);
    expect(exchangeCodeForSession).toHaveBeenCalledTimes(1);
    expect(exchangeCodeForSession).toHaveBeenCalledWith("valid-code");
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(response.headers.get("Authorization")).toBeNull();
    expect(response.headers.get("X-Access-Token")).toBeNull();
    expectRedirect(response, "http://localhost/invite/accept");
  });

  it("verifies a valid invite token hash once through the cookie-aware server client and redirects to /invite/accept", async () => {
    const { exchangeCodeForSession, verifyOtp } = mockSupabaseAuth();

    const response = await callCallback(
      "http://localhost/auth/callback?token_hash=valid-token-hash&type=invite",
    );

    expect(createClientMock).toHaveBeenCalledTimes(1);
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
    expect(verifyOtp).toHaveBeenCalledTimes(1);
    expect(verifyOtp).toHaveBeenCalledWith({
      token_hash: "valid-token-hash",
      type: "invite",
    });
    expect(response.headers.get("Authorization")).toBeNull();
    expect(response.headers.get("X-Access-Token")).toBeNull();
    expectRedirect(response, "http://localhost/invite/accept");
  });

  it.each([
    ["missing credentials", "http://localhost/auth/callback"],
    ["duplicate code", "http://localhost/auth/callback?code=one&code=two"],
    [
      "duplicate token_hash",
      "http://localhost/auth/callback?token_hash=one&token_hash=two&type=invite",
    ],
    [
      "duplicate type",
      "http://localhost/auth/callback?token_hash=valid&type=invite&type=invite",
    ],
    ["blank code", "http://localhost/auth/callback?code="],
    [
      "whitespace-only code",
      "http://localhost/auth/callback?code=%20%20%20",
    ],
    ["blank token_hash", "http://localhost/auth/callback?token_hash=&type=invite"],
    [
      "whitespace-only token_hash",
      "http://localhost/auth/callback?token_hash=%20%20%20&type=invite",
    ],
    [
      "code with type",
      "http://localhost/auth/callback?code=valid-code&type=invite",
    ],
    [
      "code with token hash",
      "http://localhost/auth/callback?code=valid-code&token_hash=valid-token-hash",
    ],
    [
      "code with token hash and type",
      "http://localhost/auth/callback?code=valid-code&token_hash=valid-token-hash&type=invite",
    ],
    [
      "token hash missing type",
      "http://localhost/auth/callback?token_hash=valid-token-hash",
    ],
    [
      "token hash with wrong type",
      "http://localhost/auth/callback?token_hash=valid-token-hash&type=recovery",
    ],
    [
      "token hash with blank type",
      "http://localhost/auth/callback?token_hash=valid-token-hash&type=",
    ],
    [
      "leading whitespace code",
      "http://localhost/auth/callback?code=%20valid-code",
    ],
    [
      "trailing whitespace code",
      "http://localhost/auth/callback?code=valid-code%20",
    ],
    [
      "leading whitespace token hash",
      "http://localhost/auth/callback?token_hash=%20valid-token-hash&type=invite",
    ],
    [
      "trailing whitespace token hash",
      "http://localhost/auth/callback?token_hash=valid-token-hash%20&type=invite",
    ],
  ])(
    "redirects invalid query combinations to /login without calling Auth: %s",
    async (_label, url) => {
      const { exchangeCodeForSession, verifyOtp } = mockSupabaseAuth();

      const response = await callCallback(url);

      expectRedirect(response, "http://localhost/login");
      expect(createClientMock).not.toHaveBeenCalled();
      expect(exchangeCodeForSession).not.toHaveBeenCalled();
      expect(verifyOtp).not.toHaveBeenCalled();
    },
  );

  it("redirects failed code exchanges to /login without exposing the Auth error", async () => {
    const { exchangeCodeForSession, verifyOtp } = mockSupabaseAuth({
      exchangeCodeForSession: createExchangeMock({
        data: null,
        error: new Error("raw provider failure"),
      }),
    });

    const response = await callCallback(
      "http://localhost/auth/callback?code=bad-code",
    );

    expect(exchangeCodeForSession).toHaveBeenCalledTimes(1);
    expect(verifyOtp).not.toHaveBeenCalled();
    expectRedirect(response, "http://localhost/login");
    expect(response.headers.get("Location")).not.toContain(
      "raw provider failure",
    );
  });

  it("redirects thrown code exchange failures to /login without exposing errors", async () => {
    const { exchangeCodeForSession, verifyOtp } = mockSupabaseAuth({
      exchangeCodeForSession: vi
        .fn()
        .mockRejectedValue(new Error("thrown exchange failure")),
    });

    const response = await callCallback(
      "http://localhost/auth/callback?code=bad-code",
    );

    expect(exchangeCodeForSession).toHaveBeenCalledTimes(1);
    expect(verifyOtp).not.toHaveBeenCalled();
    expectRedirect(response, "http://localhost/login");
    expect(response.headers.get("Location")).not.toContain(
      "thrown exchange failure",
    );
  });

  it("redirects failed invite token verification to /login without exposing errors", async () => {
    const { exchangeCodeForSession, verifyOtp } = mockSupabaseAuth({
      verifyOtp: createVerifyMock({
        data: null,
        error: new Error("raw token failure"),
      }),
    });

    const response = await callCallback(
      "http://localhost/auth/callback?token_hash=bad-token&type=invite",
    );

    expect(exchangeCodeForSession).not.toHaveBeenCalled();
    expect(verifyOtp).toHaveBeenCalledTimes(1);
    expectRedirect(response, "http://localhost/login");
    expect(response.headers.get("Location")).not.toContain(
      "raw token failure",
    );
  });

  it("redirects thrown invite token verification failures to /login without exposing errors", async () => {
    const { exchangeCodeForSession, verifyOtp } = mockSupabaseAuth({
      verifyOtp: vi.fn().mockRejectedValue(new Error("thrown verify failure")),
    });

    const response = await callCallback(
      "http://localhost/auth/callback?token_hash=bad-token&type=invite",
    );

    expect(exchangeCodeForSession).not.toHaveBeenCalled();
    expect(verifyOtp).toHaveBeenCalledTimes(1);
    expectRedirect(response, "http://localhost/login");
    expect(response.headers.get("Location")).not.toContain(
      "thrown verify failure",
    );
  });

  it.each(malformedAuthResults)(
    "redirects malformed code exchange success responses to /login: %#",
    async (malformedResult) => {
      const { exchangeCodeForSession, verifyOtp } = mockSupabaseAuth({
        exchangeCodeForSession: createExchangeMock(malformedResult),
      });

      const response = await callCallback(
        "http://localhost/auth/callback?code=valid-code",
      );

      expect(exchangeCodeForSession).toHaveBeenCalledTimes(1);
      expect(verifyOtp).not.toHaveBeenCalled();
      expectRedirect(response, "http://localhost/login");
    },
  );

  it.each(malformedAuthResults)(
    "redirects malformed invite verification success responses to /login: %#",
    async (malformedResult) => {
      const { exchangeCodeForSession, verifyOtp } = mockSupabaseAuth({
        verifyOtp: createVerifyMock(malformedResult),
      });

      const response = await callCallback(
        "http://localhost/auth/callback?token_hash=valid-token-hash&type=invite",
      );

      expect(exchangeCodeForSession).not.toHaveBeenCalled();
      expect(verifyOtp).toHaveBeenCalledTimes(1);
      expectRedirect(response, "http://localhost/login");
    },
  );

  it("ignores malicious redirect parameters after a successful code exchange", async () => {
    mockSupabaseAuth();

    const response = await callCallback(
      "http://localhost/auth/callback?code=valid-code&next=https%3A%2F%2Fevil.example%2Fsteal&redirect=/admin/users&returnTo=https%3A%2F%2Fevil.example&redirectTo=/territories",
    );

    expectRedirect(response, "http://localhost/invite/accept");
    expect(response.headers.get("Location")).not.toContain("evil.example");
  });

  it("ignores malicious redirect parameters after invite token verification", async () => {
    mockSupabaseAuth();

    const response = await callCallback(
      "http://localhost/auth/callback?token_hash=valid-token-hash&type=invite&next=https%3A%2F%2Fevil.example%2Fsteal&redirect=/admin/users&returnTo=https%3A%2F%2Fevil.example&redirectTo=/territories",
    );

    expectRedirect(response, "http://localhost/invite/accept");
    expect(response.headers.get("Location")).not.toContain("evil.example");
  });

  it("does not import or call the Supabase Admin client", async () => {
    mockSupabaseAuth();

    await callCallback("http://localhost/auth/callback?code=valid-code");

    expect(adminImportState.imported).toBe(false);
    expect(adminImportState.createSupabaseAdminClient).not.toHaveBeenCalled();
  });
});
