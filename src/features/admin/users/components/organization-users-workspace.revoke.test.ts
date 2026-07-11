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

import type { OrganizationInvitationRecord } from "@/features/admin/invitations/data/organization-invitations";

import {
  applyRevokeResultToInvitation,
  buildRevokeInvitationRequestPayload,
  getRevokeInvitationResultMessage,
  InvitationRevokeButton,
  parseRevokeInvitationApiResult,
} from "./organization-users-workspace";

type FetchMock = Mock<
  (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
>;

type ConfirmMock = Mock<(message?: string) => boolean>;

type ElementLike = {
  type: unknown;
  props: Record<string, unknown>;
};

const invitationId = "33333333-3333-4333-8333-333333333333";
const invitationEmail = "manager@example.com";
const genericUnavailableMessage = "Invitations are currently unavailable.";

let fetchMock: FetchMock;
let confirmMock: ConfirmMock;

function invitation(
  overrides: Partial<OrganizationInvitationRecord> = {},
): OrganizationInvitationRecord {
  return {
    invitationId,
    invitedEmail: invitationEmail,
    roleLabel: "Manager",
    teamName: "Metro South",
    jobTitle: "Regional Lead",
    statusLabel: "Sent",
    statusVariant: "progress",
    canRevoke: true,
    createdAt: "2026-06-27T10:00:00.000Z",
    expiresAt: "2026-07-04T10:00:00.000Z",
    ...overrides,
  };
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

function createButtonHarness(
  record: OrganizationInvitationRecord = invitation(),
) {
  hookRuntime.reset();
  const onResolved = vi.fn();
  let tree: unknown;

  function render() {
    hookRuntime.beginRender();
    tree = InvitationRevokeButton({
      invitation: record,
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

function getOnlyRevokeRequestBody() {
  expect(fetchMock).toHaveBeenCalledTimes(1);

  const [url, init] = fetchMock.mock.calls[0];
  const headers = init?.headers as Record<string, string>;
  const body = JSON.parse(String(init?.body)) as Record<string, unknown>;

  expect(url).toBe("/api/admin/invitations/revoke");
  expect(init?.method).toBe("POST");
  expect(headers["Content-Type"]).toBe("application/json");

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

describe("InvitationRevokeButton", () => {
  it("does not render a revoke button for non-revocable rows", () => {
    const harness = createButtonHarness(
      invitation({
        statusLabel: "Accepted",
        statusVariant: "success",
        canRevoke: false,
      }),
    );

    expect(harness.text()).toBe("No action");
    expect(harness.hasClickHandler()).toBe(false);
  });

  it("does not expose clicking behavior for rows expired by date", () => {
    const harness = createButtonHarness(
      invitation({
        statusLabel: "Expired",
        statusVariant: "warning",
        canRevoke: false,
      }),
    );

    expect(harness.text()).toBe("No action");
    expect(harness.hasClickHandler()).toBe(false);
    expect(confirmMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("cancels before fetch when the confirmation is rejected", async () => {
    confirmMock.mockReturnValueOnce(false);
    const harness = createButtonHarness();

    await harness.click();

    expect(confirmMock).toHaveBeenCalledWith(
      "Revoke the invitation for manager@example.com?",
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(harness.onResolved).not.toHaveBeenCalled();
  });

  it("sends the exact revoke POST payload after confirmation", async () => {
    fetchMock.mockResolvedValueOnce(createJsonResponse({ result: "revoked" }));
    const harness = createButtonHarness();

    await harness.click();

    const body = getOnlyRevokeRequestBody();

    expect(body).toEqual({ invitationId });
    expect(Object.keys(body)).toEqual(["invitationId"]);
    expect(JSON.stringify(body)).not.toContain(invitationEmail);
    expect(JSON.stringify(body)).not.toContain("organizationId");
    expect(JSON.stringify(body)).not.toContain("teamId");
    expect(JSON.stringify(body)).not.toContain("status");
    expect(harness.onResolved).toHaveBeenCalledWith(invitationId, "revoked");
  });

  it("locks the clicked button while pending and prevents duplicate requests", async () => {
    const deferred = createDeferred<Response>();
    const harness = createButtonHarness();

    fetchMock.mockReturnValueOnce(deferred.promise);

    const firstClick = harness.click();
    harness.render();

    expect(harness.isDisabled()).toBe(true);

    await harness.click();

    expect(fetchMock).toHaveBeenCalledTimes(1);

    deferred.resolve(createJsonResponse({ result: "revoked" }));
    await firstClick;
    harness.render();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(harness.onResolved).toHaveBeenCalledWith(invitationId, "revoked");
  });

  it.each([
    {
      label: "network failure",
      setupFetch() {
        fetchMock.mockRejectedValueOnce(new Error("raw network"));
      },
    },
    {
      label: "json failure",
      setupFetch() {
        fetchMock.mockResolvedValueOnce(
          createRejectingJsonResponse(new Error("raw json")),
        );
      },
    },
    {
      label: "malformed response",
      setupFetch() {
        fetchMock.mockResolvedValueOnce(
          createJsonResponse({ result: "revoked", raw: "extra" }),
        );
      },
    },
    {
      label: "unknown result",
      setupFetch() {
        fetchMock.mockResolvedValueOnce(
          createJsonResponse({ result: "unexpected" }),
        );
      },
    },
  ])("maps $label to generic unavailable without retrying", async ({ setupFetch }) => {
    setupFetch();
    const harness = createButtonHarness();

    await harness.click();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(harness.onResolved).toHaveBeenCalledWith(
      invitationId,
      "unavailable",
    );
  });
});

describe("revoke invitation helpers", () => {
  it("builds only the narrow revoke-route payload", () => {
    const payload = buildRevokeInvitationRequestPayload(invitationId);

    expect(payload).toEqual({ invitationId });
    expect(Object.keys(payload)).toEqual(["invitationId"]);
  });

  it("maps every allow-listed revoke result to safe user-facing copy", () => {
    expect(getRevokeInvitationResultMessage("revoked")).toEqual({
      tone: "success",
      message: "Invitation revoked.",
    });
    expect(getRevokeInvitationResultMessage("already_revoked").message).toBe(
      "Invitation was already revoked.",
    );
    expect(getRevokeInvitationResultMessage("already_expired").message).toBe(
      "Invitation has already expired.",
    );
    expect(getRevokeInvitationResultMessage("invalid_request").message).toBe(
      "Unable to revoke this invitation.",
    );
    expect(getRevokeInvitationResultMessage("unauthenticated").message).toBe(
      "Please sign in again.",
    );
    expect(getRevokeInvitationResultMessage("forbidden").message).toBe(
      "You do not have permission to revoke invitations.",
    );
    expect(getRevokeInvitationResultMessage("unavailable").message).toBe(
      genericUnavailableMessage,
    );
  });

  it("treats malformed route responses as generic unavailable", () => {
    expect(parseRevokeInvitationApiResult({ result: "revoked" })).toBe(
      "revoked",
    );

    for (const body of [
      null,
      undefined,
      "unexpected",
      42,
      [],
      {},
      { result: null },
      { result: "raw_provider_error" },
      { result: "revoked", invitationId: "hidden" },
    ]) {
      expect(parseRevokeInvitationApiResult(body)).toBe("unavailable");
    }
  });

  it("updates successful terminal revoke outcomes without inventing timestamps", () => {
    const original = invitation();

    expect(applyRevokeResultToInvitation(original, "revoked")).toEqual({
      ...original,
      statusLabel: "Revoked",
      statusVariant: "neutral",
      canRevoke: false,
    });
    expect(applyRevokeResultToInvitation(original, "already_revoked")).toEqual({
      ...original,
      statusLabel: "Revoked",
      statusVariant: "neutral",
      canRevoke: false,
    });
    expect(applyRevokeResultToInvitation(original, "already_expired")).toEqual({
      ...original,
      statusLabel: "Expired",
      statusVariant: "warning",
      canRevoke: false,
    });
    expect(applyRevokeResultToInvitation(original, "unavailable")).toBe(
      original,
    );
  });
});
