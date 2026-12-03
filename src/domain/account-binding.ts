import { z } from "zod";

export const UnverifiedAccountReasonSchema = z.enum([
  "disconnected",
  "empty_calendar_unverified",
  "identity_lookup_failed",
  "account_switched",
  "scope_insufficient"
]);
export type UnverifiedAccountReason = z.infer<typeof UnverifiedAccountReasonSchema>;

export const VerifiedAccountBindingSchema = z
  .object({
    status: z.literal("verified"),
    providerAccountId: z.string().trim().min(1).max(128),
    calendarId: z.literal("primary"),
    boundAt: z.number().int().nonnegative()
  })
  .strict();
export type VerifiedAccountBinding = z.infer<typeof VerifiedAccountBindingSchema>;

export const UnverifiedAccountBindingSchema = z
  .object({
    status: z.literal("unverified"),
    calendarId: z.literal("primary"),
    reason: UnverifiedAccountReasonSchema
  })
  .strict();
export type UnverifiedAccountBinding = z.infer<typeof UnverifiedAccountBindingSchema>;

export const AccountBindingSchema = z.discriminatedUnion("status", [
  VerifiedAccountBindingSchema,
  UnverifiedAccountBindingSchema
]);
export type AccountBinding = z.infer<typeof AccountBindingSchema>;

export const AuthSessionRecordSchema = z
  .object({
    schemaVersion: z.literal("1.0.0"),
    authEpochId: z.string().trim().min(1).max(128),
    binding: AccountBindingSchema,
    updatedAt: z.number().int().nonnegative()
  })
  .strict();
export type AuthSessionRecord = z.infer<typeof AuthSessionRecordSchema>;

export const WriteAccountScopeSchema = z
  .object({
    bindingStatus: z.enum(["verified", "unverified"]),
    providerAccountId: z.string().trim().min(1).max(128).nullable(),
    calendarId: z.literal("primary"),
    authEpochId: z.string().trim().min(1).max(128)
  })
  .strict();
export type WriteAccountScope = z.infer<typeof WriteAccountScopeSchema>;

export type ReconciliationEligibility =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly reason:
        | "UNVERIFIED_CURRENT_ACCOUNT"
        | "UNVERIFIED_WRITE_RECORD"
        | "ACCOUNT_MISMATCH"
        | "AUTH_EPOCH_ROTATED";
    };

export function isVerifiedAccountBinding(
  binding: AccountBinding
): binding is VerifiedAccountBinding {
  return binding.status === "verified";
}

export function createWriteAccountScope(session: AuthSessionRecord): WriteAccountScope {
  if (isVerifiedAccountBinding(session.binding)) {
    return {
      bindingStatus: "verified",
      providerAccountId: session.binding.providerAccountId,
      calendarId: session.binding.calendarId,
      authEpochId: session.authEpochId
    };
  }
  return {
    bindingStatus: "unverified",
    providerAccountId: null,
    calendarId: session.binding.calendarId,
    authEpochId: session.authEpochId
  };
}

export function evaluateReconciliationEligibility(
  writeScope: WriteAccountScope,
  currentSession: AuthSessionRecord
): ReconciliationEligibility {
  if (!isVerifiedAccountBinding(currentSession.binding)) {
    return { allowed: false, reason: "UNVERIFIED_CURRENT_ACCOUNT" };
  }
  if (writeScope.bindingStatus !== "verified" || writeScope.providerAccountId === null) {
    return { allowed: false, reason: "UNVERIFIED_WRITE_RECORD" };
  }
  if (
    writeScope.providerAccountId !== currentSession.binding.providerAccountId ||
    writeScope.calendarId !== currentSession.binding.calendarId
  ) {
    return { allowed: false, reason: "ACCOUNT_MISMATCH" };
  }
  if (writeScope.authEpochId !== currentSession.authEpochId) {
    return { allowed: false, reason: "AUTH_EPOCH_ROTATED" };
  }
  return { allowed: true };
}
