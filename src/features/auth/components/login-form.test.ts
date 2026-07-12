import type { Mock } from "vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hookRuntime = vi.hoisted(() => ({
  states: [] as unknown[],
  initializedStates: new Set<number>(),
  stateIndex: 0,
  beginRender() {
    this.stateIndex = 0;
  },
  reset() {
    this.states = [];
    this.initializedStates = new Set<number>();
    this.stateIndex = 0;
  },
}));

const routerState = vi.hoisted(() => ({
  replace: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();

  return {
    ...actual,
    useState<T>(initialState: T | (() => T)) {
      const index = hookRuntime.stateIndex;
      hookRuntime.stateIndex += 1;

      if (!hookRuntime.initializedStates.has(index)) {
        hookRuntime.states[index] =
          typeof initialState === "function"
            ? (initialState as () => T)()
            : initialState;
        hookRuntime.initializedStates.add(index);
      }

      const setState = (nextState: T | ((previousState: T) => T)) => {
        const previousState = hookRuntime.states[index] as T;
        hookRuntime.states[index] =
          typeof nextState === "function"
            ? (nextState as (previousState: T) => T)(previousState)
            : nextState;
      };

      return [hookRuntime.states[index] as T, setState] as const;
    },
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => routerState,
}));

const supabaseState = vi.hoisted(() => ({
  createClient: vi.fn(),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: supabaseState.createClient,
}));

import { LoginForm } from "./login-form";

type FormDataInput = {
  fields: Record<string, string>;
};

type ElementLike = {
  type: unknown;
  props: Record<string, unknown>;
};

type LoginSupabaseMock = {
  signInWithPassword: Mock<
    (credentials: { email: string; password: string }) => Promise<unknown>
  >;
  signOut: Mock<() => Promise<unknown>>;
  from: Mock<(table: string) => { select: typeof select }>;
  select: Mock<(columns: string) => { eq: typeof eq }>;
  eq: Mock<(column: string, value: string) => { maybeSingle: typeof maybeSingle }>;
  maybeSingle: Mock<() => Promise<unknown>>;
};

const submittedEmail = "disabled@example.com";
const submittedPassword = "demo-password";
const authenticatedUserId = "11111111-1111-4111-8111-111111111111";
const disabledAccountMessage =
  "Your account has been disabled. Please contact your organization administrator.";
const genericLoginError =
  "Unable to sign in. Check your credentials and try again.";

let signInWithPassword: LoginSupabaseMock["signInWithPassword"];
let signOut: LoginSupabaseMock["signOut"];
let from: LoginSupabaseMock["from"];
let select: LoginSupabaseMock["select"];
let eq: LoginSupabaseMock["eq"];
let maybeSingle: LoginSupabaseMock["maybeSingle"];

class MockFormData {
  private readonly fields: Record<string, string>;

  constructor(input: FormDataInput) {
    this.fields = input.fields;
  }

  get(name: string) {
    return this.fields[name] ?? null;
  }
}

function isElementLike(value: unknown): value is ElementLike {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    "props" in value &&
    typeof (value as { props: unknown }).props === "object" &&
    (value as { props: unknown }).props !== null
  );
}

function getNodeText(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }

  if (Array.isArray(node)) {
    return node.map(getNodeText).join("");
  }

  if (isElementLike(node)) {
    return getNodeText(node.props.children);
  }

  return "";
}

function findElementByType(node: unknown, type: string): ElementLike {
  if (isElementLike(node) && node.type === type) {
    return node;
  }

  if (isElementLike(node)) {
    const children = node.props.children;
    const childList = Array.isArray(children) ? children : [children];

    for (const child of childList) {
      try {
        return findElementByType(child, type);
      } catch {
        // Continue searching siblings.
      }
    }
  }

  throw new Error(`Expected to find <${type}>.`);
}

function createSignInResult(userId: string | null = authenticatedUserId) {
  return {
    data: {
      user: userId === null ? null : { id: userId },
    },
    error: null,
  };
}

function createProfileResult(status: string, id = authenticatedUserId) {
  return {
    data: {
      id,
      status,
    },
    error: null,
  };
}

function mockSupabase({
  signInResult = createSignInResult(),
  profileResult = createProfileResult("active"),
  signOutResult = { error: null },
}: {
  signInResult?: unknown;
  profileResult?: unknown;
  signOutResult?: unknown;
} = {}) {
  signInWithPassword = vi.fn(async () => signInResult);
  signOut = vi.fn(async () => signOutResult);
  maybeSingle = vi.fn(async () => profileResult);
  eq = vi.fn(() => ({ maybeSingle }));
  select = vi.fn(() => ({ eq }));
  from = vi.fn(() => ({ select }));

  supabaseState.createClient.mockReturnValue({
    auth: {
      signInWithPassword,
      signOut,
    },
    from,
  });
}

function createLoginHarness() {
  hookRuntime.reset();
  let tree: unknown;

  function render() {
    hookRuntime.beginRender();
    tree = LoginForm();
    return tree;
  }

  async function submit(fields: Record<string, string>) {
    const form = findElementByType(tree, "form");
    const onSubmit = form.props.onSubmit;

    if (typeof onSubmit !== "function") {
      throw new Error("Expected a submit handler.");
    }

    await (onSubmit as (event: {
      preventDefault: () => void;
      currentTarget: FormDataInput;
    }) => Promise<void>)({
      preventDefault: vi.fn(),
      currentTarget: { fields },
    });
  }

  render();

  return {
    render,
    submit,
    text() {
      return getNodeText(tree);
    },
  };
}

function expectOwnProfileQueryOnly() {
  expect(from).toHaveBeenCalledTimes(1);
  expect(from).toHaveBeenCalledWith("profiles");
  expect(select).toHaveBeenCalledTimes(1);
  expect(select).toHaveBeenCalledWith("id, status");
  expect(eq).toHaveBeenCalledTimes(1);
  expect(eq).toHaveBeenCalledWith("id", authenticatedUserId);
  expect(JSON.stringify(eq.mock.calls)).not.toContain(submittedEmail);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("FormData", MockFormData);
  mockSupabase();
  hookRuntime.reset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  hookRuntime.reset();
});

describe("LoginForm", () => {
  it("preserves generic invalid-login behavior without querying profiles", async () => {
    mockSupabase({
      signInResult: {
        data: { user: null },
        error: new Error("raw invalid credentials"),
      },
    });
    const harness = createLoginHarness();

    await harness.submit({
      email: submittedEmail,
      password: submittedPassword,
    });
    harness.render();

    expect(signInWithPassword).toHaveBeenCalledWith({
      email: submittedEmail,
      password: submittedPassword,
    });
    expect(from).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
    expect(routerState.replace).not.toHaveBeenCalled();
    expect(routerState.refresh).not.toHaveBeenCalled();
    expect(harness.text()).toContain(genericLoginError);
    expect(harness.text()).not.toContain(disabledAccountMessage);
    expect(harness.text()).not.toContain("raw invalid credentials");
  });

  it("redirects active authenticated profiles after querying only the authenticated user profile", async () => {
    const harness = createLoginHarness();

    await harness.submit({
      email: ` ${submittedEmail} `,
      password: submittedPassword,
    });

    expect(signInWithPassword).toHaveBeenCalledWith({
      email: submittedEmail,
      password: submittedPassword,
    });
    expect(
      signInWithPassword.mock.invocationCallOrder[0],
    ).toBeLessThan(from.mock.invocationCallOrder[0]);
    expectOwnProfileQueryOnly();
    expect(signOut).not.toHaveBeenCalled();
    expect(routerState.replace).toHaveBeenCalledWith("/");
    expect(routerState.replace).not.toHaveBeenCalledWith("/invite/accept");
    expect(routerState.refresh).toHaveBeenCalledTimes(1);
    harness.render();
    expect(harness.text()).not.toContain(disabledAccountMessage);
  });

  it("signs out disabled authenticated profiles and shows only the approved disabled message", async () => {
    mockSupabase({
      profileResult: createProfileResult("disabled"),
    });
    const harness = createLoginHarness();

    await harness.submit({
      email: submittedEmail,
      password: submittedPassword,
    });
    harness.render();

    expect(
      signInWithPassword.mock.invocationCallOrder[0],
    ).toBeLessThan(from.mock.invocationCallOrder[0]);
    expectOwnProfileQueryOnly();
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(routerState.replace).not.toHaveBeenCalled();
    expect(routerState.replace).not.toHaveBeenCalledWith("/");
    expect(routerState.replace).not.toHaveBeenCalledWith("/invite/accept");
    expect(routerState.refresh).not.toHaveBeenCalled();
    expect(harness.text()).toContain(disabledAccountMessage);
    expect(harness.text()).not.toContain(genericLoginError);
    expect(harness.text()).not.toContain("disabled@example.com");
    expect(harness.text()).not.toContain(authenticatedUserId);
  });

  it.each([
    {
      label: "signOut error",
      signOutResult: { error: new Error("raw sign out error") },
    },
    {
      label: "signOut throw",
      signOutResult: new Error("raw sign out throw"),
    },
  ])(
    "uses generic feedback for disabled profiles when $label occurs",
    async ({ signOutResult }) => {
      mockSupabase({
        profileResult: createProfileResult("disabled"),
      });
      if (signOutResult instanceof Error) {
        signOut.mockRejectedValueOnce(signOutResult);
      } else {
        signOut.mockResolvedValueOnce(signOutResult);
      }
      const harness = createLoginHarness();

      await harness.submit({
        email: submittedEmail,
        password: submittedPassword,
      });
      harness.render();

      expect(signOut).toHaveBeenCalledTimes(1);
      expect(routerState.replace).not.toHaveBeenCalled();
      expect(routerState.refresh).not.toHaveBeenCalled();
      expect(harness.text()).toContain(genericLoginError);
      expect(harness.text()).not.toContain(disabledAccountMessage);
      expect(harness.text()).not.toContain("raw sign out");
    },
  );

  it("keeps invited sessions and routes directly to invite acceptance", async () => {
    mockSupabase({
      profileResult: createProfileResult("invited"),
    });
    const harness = createLoginHarness();

    await harness.submit({
      email: submittedEmail,
      password: submittedPassword,
    });

    expect(
      signInWithPassword.mock.invocationCallOrder[0],
    ).toBeLessThan(from.mock.invocationCallOrder[0]);
    expectOwnProfileQueryOnly();
    expect(signOut).not.toHaveBeenCalled();
    expect(routerState.replace).toHaveBeenCalledTimes(1);
    expect(routerState.replace).toHaveBeenCalledWith("/invite/accept");
    expect(routerState.replace).not.toHaveBeenCalledWith("/");
    expect(routerState.refresh).toHaveBeenCalledTimes(1);
    harness.render();
    expect(harness.text()).not.toContain(disabledAccountMessage);
    expect(harness.text()).not.toContain(genericLoginError);
  });

  it.each([
    ["missing profile", { data: null, error: null }],
    ["mismatched profile", createProfileResult("active", "other-user-id")],
    ["malformed profile status", createProfileResult("suspended")],
    [
      "profile query error",
      { data: null, error: new Error("raw profile query error") },
    ],
  ])(
    "signs out and shows generic feedback for %s",
    async (_label, profileResult) => {
      mockSupabase({ profileResult });
      const harness = createLoginHarness();

      await harness.submit({
        email: submittedEmail,
        password: submittedPassword,
      });
      harness.render();

      expectOwnProfileQueryOnly();
      expect(signOut).toHaveBeenCalledTimes(1);
      expect(routerState.replace).not.toHaveBeenCalled();
      expect(routerState.refresh).not.toHaveBeenCalled();
      expect(harness.text()).toContain(genericLoginError);
      expect(harness.text()).not.toContain(disabledAccountMessage);
      expect(harness.text()).not.toContain("raw profile");
      expect(harness.text()).not.toContain("suspended");
    },
  );

  it("signs out and shows generic feedback when the profile query throws", async () => {
    maybeSingle.mockRejectedValueOnce(new Error("raw thrown profile query"));
    const harness = createLoginHarness();

    await harness.submit({
      email: submittedEmail,
      password: submittedPassword,
    });
    harness.render();

    expectOwnProfileQueryOnly();
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(routerState.replace).not.toHaveBeenCalled();
    expect(routerState.refresh).not.toHaveBeenCalled();
    expect(harness.text()).toContain(genericLoginError);
    expect(harness.text()).not.toContain(disabledAccountMessage);
    expect(harness.text()).not.toContain("raw thrown");
  });

  it.each([
    ["null result", null],
    ["primitive result", "unexpected"],
    ["missing user", { data: {}, error: null }],
    ["null user", createSignInResult(null)],
    ["empty user id", createSignInResult("")],
    ["whitespace user id", createSignInResult("   ")],
  ])(
    "does not query profiles or redirect for non-credible auth success: %s",
    async (_label, signInResult) => {
      mockSupabase({ signInResult });
      const harness = createLoginHarness();

      await harness.submit({
        email: submittedEmail,
        password: submittedPassword,
      });
      harness.render();

      expect(from).not.toHaveBeenCalled();
      expect(signOut).toHaveBeenCalledTimes(1);
      expect(routerState.replace).not.toHaveBeenCalled();
      expect(routerState.refresh).not.toHaveBeenCalled();
      expect(harness.text()).toContain(genericLoginError);
      expect(harness.text()).not.toContain(disabledAccountMessage);
      expect(harness.text()).not.toContain("unexpected");
    },
  );

  it("does not let URL or browser-provided values create the disabled message", async () => {
    mockSupabase({
      profileResult: createProfileResult("active"),
    });
    const harness = createLoginHarness();

    await harness.submit({
      email: "disabled=1@example.com",
      password: submittedPassword,
      status: "disabled",
      reason: "disabled",
    });
    harness.render();

    expect(signInWithPassword).toHaveBeenCalledWith({
      email: "disabled=1@example.com",
      password: submittedPassword,
    });
    expect(select).toHaveBeenCalledWith("id, status");
    expect(eq).toHaveBeenCalledWith("id", authenticatedUserId);
    expect(JSON.stringify(eq.mock.calls)).not.toContain("disabled=1@example.com");
    expect(signOut).not.toHaveBeenCalled();
    expect(routerState.replace).toHaveBeenCalledWith("/");
    expect(harness.text()).not.toContain(disabledAccountMessage);
  });
});
