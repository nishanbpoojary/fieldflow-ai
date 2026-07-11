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

vi.mock("@/features/dashboard/components/app-sidebar", () => ({
  AppSidebar: vi.fn(() => null),
}));

vi.mock("@/features/admin/invitations/components/invite-user-form", () => ({
  InviteUserForm: vi.fn(() => null),
}));

import type { OrganizationUserRecord } from "@/features/admin/users/types";

import {
  applyUserAccountLifecycleResultToUser,
  buildUserAccountLifecycleRequestPayload,
  getUserAccountLifecycleResultMessage,
  parseUserAccountLifecycleApiResult,
  UserAccountLifecycleAction,
} from "./organization-users-workspace";

type FetchMock = Mock<
  (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
>;

type ConfirmMock = Mock<(message?: string) => boolean>;

type ElementLike = {
  type: unknown;
  props: Record<string, unknown>;
};

const activeUserId = "99999999-9999-4999-8999-999999999999";
const disabledUserId = "88888888-8888-4888-8888-888888888888";
const rawNetworkError = "raw network details";

let fetchMock: FetchMock;
let confirmMock: ConfirmMock;

function user(overrides: Partial<OrganizationUserRecord> = {}) {
  return {
    userId: activeUserId,
    name: "Maya Chen",
    roleLabel: "Sales Executive",
    statusLabel: "Active",
    statusVariant: "success",
    teamName: "Metro North",
    isOrganizationAdmin: false,
    accountAction: "disable",
    ...overrides,
  } satisfies OrganizationUserRecord;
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

function createJsonResponse(body: unknown): Response {
  return {
    json: async () => body,
  } as unknown as Response;
}

function createRejectingJsonResponse(error: Error): Response {
  return {
    json: async () => {
      throw error;
    },
  } as unknown as Response;
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve;
  });

  return { promise, resolve };
}

function createButtonHarness(record: OrganizationUserRecord = user()) {
  hookRuntime.reset();
  const onResolved = vi.fn();
  let tree: unknown;

  function render() {
    hookRuntime.beginRender();
    tree = UserAccountLifecycleAction({
      user: record,
      onResolved,
    });
    return tree;
  }

  function element() {
    if (!isElementLike(tree)) {
      throw new Error("Expected an element.");
    }

    return tree;
  }

  render();

  return {
    onResolved,
    render,
    text() {
      return getNodeText(tree);
    },
    isDisabled() {
      return element().props.disabled === true;
    },
    hasClickHandler() {
      return typeof element().props.onClick === "function";
    },
    async click() {
      const onClick = element().props.onClick;

      if (typeof onClick !== "function") {
        throw new Error("Expected an onClick handler.");
      }

      await (onClick as () => Promise<void>)();
    },
  };
}

function getOnlyUserLifecycleRequestBody(expectedUrl: string) {
  expect(fetchMock).toHaveBeenCalledTimes(1);

  const [url, init] = fetchMock.mock.calls[0];
  const body = JSON.parse(String(init?.body)) as Record<string, unknown>;

  expect(url).toBe(expectedUrl);
  expect(init).toEqual({
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: expect.any(String),
  });

  return body;
}

beforeEach(() => {
  fetchMock = vi.fn();
  confirmMock = vi.fn(() => true);
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("window", { confirm: confirmMock });
  hookRuntime.reset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  hookRuntime.reset();
});

describe("UserAccountLifecycleAction", () => {
  it("does not render a lifecycle action when accountAction is null", () => {
    const harness = createButtonHarness(
      user({
        userId: "77777777-7777-4777-8777-777777777777",
        name: "Invited User",
        statusLabel: "Invited",
        statusVariant: "info",
        accountAction: null,
      }),
    );

    expect(harness.text()).toBe("No action");
    expect(harness.hasClickHandler()).toBe(false);
  });

  it("cancels before fetch without mutating when confirmation is rejected", async () => {
    confirmMock.mockReturnValueOnce(false);
    const harness = createButtonHarness();

    await harness.click();

    expect(confirmMock).toHaveBeenCalledWith("Disable access for Maya Chen?");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(harness.onResolved).not.toHaveBeenCalled();
  });

  it("sends the exact disable request payload after confirmation", async () => {
    fetchMock.mockResolvedValueOnce(createJsonResponse({ result: "disabled" }));
    const harness = createButtonHarness();

    await harness.click();

    const body = getOnlyUserLifecycleRequestBody("/api/admin/users/disable");

    expect(body).toEqual({ userId: activeUserId });
    expect(Object.keys(body)).toEqual(["userId"]);
    expect(JSON.stringify(body)).not.toContain("Maya Chen");
    expect(JSON.stringify(body)).not.toContain("organizationId");
    expect(JSON.stringify(body)).not.toContain("teamName");
    expect(JSON.stringify(body)).not.toContain("role");
    expect(JSON.stringify(body)).not.toContain("status");
    expect(harness.onResolved).toHaveBeenCalledWith(
      activeUserId,
      "disable",
      "disabled",
    );
  });

  it("sends the exact reactivate request payload after confirmation", async () => {
    fetchMock.mockResolvedValueOnce(
      createJsonResponse({ result: "reactivated" }),
    );
    const harness = createButtonHarness(
      user({
        userId: disabledUserId,
        name: "Disabled User",
        statusLabel: "Disabled",
        statusVariant: "neutral",
        accountAction: "reactivate",
      }),
    );

    await harness.click();

    const body = getOnlyUserLifecycleRequestBody(
      "/api/admin/users/reactivate",
    );

    expect(confirmMock).toHaveBeenCalledWith(
      "Reactivate access for Disabled User?",
    );
    expect(body).toEqual({ userId: disabledUserId });
    expect(Object.keys(body)).toEqual(["userId"]);
    expect(JSON.stringify(body)).not.toContain("Disabled User");
    expect(JSON.stringify(body)).not.toContain("organizationId");
    expect(JSON.stringify(body)).not.toContain("role");
    expect(JSON.stringify(body)).not.toContain("status");
    expect(harness.onResolved).toHaveBeenCalledWith(
      disabledUserId,
      "reactivate",
      "reactivated",
    );
  });

  it("locks the clicked row action while pending and prevents duplicate requests", async () => {
    const deferred = createDeferred<Response>();
    const harness = createButtonHarness();

    fetchMock.mockReturnValueOnce(deferred.promise);

    const firstClick = harness.click();
    harness.render();

    expect(harness.text()).toBe("Disabling...");
    expect(harness.isDisabled()).toBe(true);

    await harness.click();

    expect(fetchMock).toHaveBeenCalledTimes(1);

    deferred.resolve(createJsonResponse({ result: "disabled" }));
    await firstClick;
    harness.render();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(harness.onResolved).toHaveBeenCalledWith(
      activeUserId,
      "disable",
      "disabled",
    );
  });

  it.each([
    {
      label: "network failure",
      setupFetch() {
        fetchMock.mockRejectedValueOnce(new Error(rawNetworkError));
      },
    },
    {
      label: "json failure",
      setupFetch() {
        fetchMock.mockResolvedValueOnce(
          createRejectingJsonResponse(new Error("raw json failure")),
        );
      },
    },
    {
      label: "malformed response",
      setupFetch() {
        fetchMock.mockResolvedValueOnce(
          createJsonResponse({ result: "disabled", raw: "extra" }),
        );
      },
    },
    {
      label: "unknown result",
      setupFetch() {
        fetchMock.mockResolvedValueOnce(
          createJsonResponse({ result: "raw_rpc_outcome" }),
        );
      },
    },
  ])("maps $label to generic unavailable without retrying", async ({ setupFetch }) => {
    setupFetch();
    const harness = createButtonHarness();

    await harness.click();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(harness.onResolved).toHaveBeenCalledWith(
      activeUserId,
      "disable",
      "unavailable",
    );
  });
});

describe("user account lifecycle helpers", () => {
  it("builds only the narrow user lifecycle payload", () => {
    const payload = buildUserAccountLifecycleRequestPayload(activeUserId);

    expect(payload).toEqual({ userId: activeUserId });
    expect(Object.keys(payload)).toEqual(["userId"]);
  });

  it("maps every allow-listed route result to safe user-facing copy", () => {
    expect(getUserAccountLifecycleResultMessage("disable", "disabled")).toEqual({
      tone: "success",
      message: "User disabled.",
    });
    expect(
      getUserAccountLifecycleResultMessage("disable", "already_disabled")
        .message,
    ).toBe("User was already disabled.");
    expect(
      getUserAccountLifecycleResultMessage("reactivate", "reactivated")
        .message,
    ).toBe("User reactivated.");
    expect(
      getUserAccountLifecycleResultMessage("reactivate", "already_active")
        .message,
    ).toBe("User was already active.");
    expect(
      getUserAccountLifecycleResultMessage(
        "reactivate",
        "manager_unavailable",
      ).message,
    ).toBe("A manager is already assigned to this team.");

    for (const action of ["disable", "reactivate"] as const) {
      expect(
        getUserAccountLifecycleResultMessage(action, "not_allowed").message,
      ).toBe("This user cannot be changed here.");
      expect(
        getUserAccountLifecycleResultMessage(action, "invalid_request").message,
      ).toBe("Unable to update this user.");
      expect(
        getUserAccountLifecycleResultMessage(action, "unauthenticated").message,
      ).toBe("Please sign in again.");
      expect(
        getUserAccountLifecycleResultMessage(action, "forbidden").message,
      ).toBe("You do not have permission to change user access.");
      expect(
        getUserAccountLifecycleResultMessage(action, "unavailable").message,
      ).toBe("User access changes are currently unavailable.");
    }
  });

  it("treats malformed route responses as generic unavailable", () => {
    expect(parseUserAccountLifecycleApiResult("disable", { result: "disabled" }))
      .toBe("disabled");
    expect(
      parseUserAccountLifecycleApiResult("reactivate", {
        result: "reactivated",
      }),
    ).toBe("reactivated");

    for (const body of [
      null,
      undefined,
      "unexpected",
      42,
      [],
      {},
      { result: null },
      { result: "raw_database_error" },
      { result: "disabled", userId: "hidden" },
    ]) {
      expect(parseUserAccountLifecycleApiResult("disable", body)).toBe(
        "unavailable",
      );
    }
  });

  it("updates only success-like terminal states", () => {
    const activeUser = user();
    const disabledUser = user({
      userId: disabledUserId,
      name: "Disabled User",
      statusLabel: "Disabled",
      statusVariant: "neutral",
      accountAction: "reactivate",
    });

    const disabledAfterSuccess = applyUserAccountLifecycleResultToUser(
      activeUser,
      "disable",
      "disabled",
    );

    expect(disabledAfterSuccess).toEqual({
      ...activeUser,
      statusLabel: "Disabled",
      statusVariant: "neutral",
      accountAction: "reactivate",
    });
    expect(createButtonHarness(disabledAfterSuccess).text()).toBe(
      "Reactivate",
    );
    expect(
      applyUserAccountLifecycleResultToUser(
        activeUser,
        "disable",
        "already_disabled",
      ),
    ).toEqual({
      ...activeUser,
      statusLabel: "Disabled",
      statusVariant: "neutral",
      accountAction: "reactivate",
    });
    const reactivatedAfterSuccess = applyUserAccountLifecycleResultToUser(
      disabledUser,
      "reactivate",
      "reactivated",
    );

    expect(reactivatedAfterSuccess).toEqual({
      ...disabledUser,
      statusLabel: "Active",
      statusVariant: "success",
      accountAction: "disable",
    });
    expect(createButtonHarness(reactivatedAfterSuccess).text()).toBe(
      "Disable",
    );
    expect(
      applyUserAccountLifecycleResultToUser(
        disabledUser,
        "reactivate",
        "already_active",
      ),
    ).toEqual({
      ...disabledUser,
      statusLabel: "Active",
      statusVariant: "success",
      accountAction: "disable",
    });
    expect(
      applyUserAccountLifecycleResultToUser(
        disabledUser,
        "reactivate",
        "manager_unavailable",
      ),
    ).toBe(disabledUser);
    expect(
      applyUserAccountLifecycleResultToUser(
        activeUser,
        "disable",
        "not_allowed",
      ),
    ).toBe(activeUser);
  });
});
