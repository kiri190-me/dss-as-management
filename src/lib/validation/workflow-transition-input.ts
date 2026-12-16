import type { DeliveredDateLinkOutcome } from "@/lib/domain/delivered-date-link";
import type { DomesticCompletionLinkOutcome } from "@/lib/domain/shipment-completion-domestic-link";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidRepairCaseId(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function isValidExpectedVersion(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

/**
 * Reuses the exact 5 action codes from workflow-types.ts's ACTION_CODES
 * (STEP_ADVANCED/STEP_RETURNED/HOLD_STARTED/HOLD_RELEASED/
 * SHIPMENT_COMPLETED) rather than a parallel list — kept as a literal
 * tuple here (not imported) so this validation module has no dependency on
 * the local-demo domain layer, matching repair-case-update-input.ts's
 * existing convention of standalone literal lists.
 */
export const WORKFLOW_ACTION_CODES = [
  "STEP_ADVANCED",
  "STEP_RETURNED",
  "HOLD_STARTED",
  "HOLD_RELEASED",
  "SHIPMENT_COMPLETED",
] as const;
export type WorkflowActionCode = (typeof WORKFLOW_ACTION_CODES)[number];

export function isValidWorkflowActionCode(value: unknown): value is WorkflowActionCode {
  return typeof value === "string" && (WORKFLOW_ACTION_CODES as readonly string[]).includes(value);
}

const MAX_REASON_LENGTH = 2000;

export type ReasonValidationResult =
  | { ok: true; reason: string | null }
  | { ok: false; error: string };

/**
 * Pure format check only — whether a reason is *required* for a given
 * action/transition is a stateful (DB-dependent) decision made in
 * workflow-transitions.ts's mutation, not here.
 */
export function validateReasonFormat(value: unknown): ReasonValidationResult {
  if (value === null || value === undefined || value === "") {
    return { ok: true, reason: null };
  }
  if (typeof value !== "string") {
    return { ok: false, error: "사유 값을 확인할 수 없습니다." };
  }
  const trimmed = value.trim();
  if (trimmed.length > MAX_REASON_LENGTH) {
    return { ok: false, error: "사유 내용이 너무 깁니다." };
  }
  return { ok: true, reason: trimmed === "" ? null : trimmed };
}

export type TransitionActionResultCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "INVALID_TRANSITION"
  | "REASON_REQUIRED"
  | "CASE_LOCKED"
  | "APPROVAL_REQUIRED"
  | "APPROVAL_STALE"
  | "BILLING_DECISION_REQUIRED"
  | "DATABASE_UNAVAILABLE";

export type TransitionActionResult =
  | {
      ok: true;
      id: string;
      version: number;
      currentWorkflowStepKey: string;
      /**
       * 🔴 **이 둘이 2026-12-16 까지 여기 없었다.** mutation 은 돌려주고 있었는데
       * (mutations/workflow-transitions.ts) 액션의 타입이 좁아, 화면이
       * `result.deliveredDateLink` 를 읽으려 하면 tsc 가 막았다 — 그래서
       * **수리 건 상세에서 [출하 완료]를 눌렀을 때 「내자 납품일을 못 찍었다」가**
       * **한 번도 사람에게 안 보였다.** 오류가 안 나고 말이 사라지기만 하는 꼴이다.
       *
       * 🔵 액션은 mutation 결과를 **그대로 돌려준다** — 값은 처음부터 흐르고 있었고
       * 막힌 것은 타입뿐이었다.
       */
      deliveredDateLink?: DeliveredDateLinkOutcome;
      /** 출하 완료가 내자 줄의 **[완료]**까지 찍었는가(2026-12-16). */
      domesticCompletionLink?: DomesticCompletionLinkOutcome | { linked: true };
    }
  | { ok: false; code: TransitionActionResultCode; message: string };
