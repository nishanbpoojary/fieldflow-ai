export type UserAccountLifecycleRequestValues = {
  userId: string;
};

export type UserAccountLifecycleRequestValidationResult =
  | { success: true; values: UserAccountLifecycleRequestValues }
  | { success: false };

const allowedKeys = new Set(["userId"]);
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateUserAccountLifecycleRequestBody(
  body: unknown,
): UserAccountLifecycleRequestValidationResult {
  if (
    !isRecord(body) ||
    !Object.keys(body).every((key) => allowedKeys.has(key))
  ) {
    return { success: false };
  }

  const { userId } = body;

  if (typeof userId !== "string") {
    return { success: false };
  }

  const normalizedUserId = userId.trim();

  if (!uuidPattern.test(normalizedUserId)) {
    return { success: false };
  }

  return {
    success: true,
    values: {
      userId: normalizedUserId,
    },
  };
}
