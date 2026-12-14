"use server";

import { revalidatePath } from "next/cache";
import { readSession } from "@/lib/auth/session";
import { resolveActingUserForSession } from "@/lib/auth/acting-user";
import { getAuthSource } from "@/lib/config/auth-source";
import { hasPermission } from "@/lib/auth/permission-resolver";
import {
  isValidDomesticOrderId,
  isValidExpectedVersion,
  validateDomesticOrderFields,
} from "@/lib/validation/domestic-order-input";
// setDomesticOrderCompletion 은 여기서 직접 부르지 않는다 — **줄 단위** 완료 처리·완료
// 해제 둘 다 서비스를 거치고(아래 두 import), 그 서비스가 마지막 한 걸음으로
// 이 mutation 을 부른다.
// 🔴 **회차 단위는 다르다**(2026-11-08). 기타건 전용이라 함께 움직일 수리 건이 애초에
// 없어서, 서비스를 거치지 않고 mutation 을 바로 부른다 — 까닭 전문은
// setDomesticOrderDueDateRowCompletionAction 머리말에 있다.
import {
  createDomesticOrder,
  setDomesticOrderDueDateRowCompletion,
  setDomesticOrderDueDateRowConfirmation,
  updateDomesticOrder,
} from "@/lib/db/mutations/domestic-orders";
import {
  permanentlyDeleteDomesticOrder,
  restoreDomesticOrder,
  softDeleteDomesticOrder,
  type DomesticOrderTrashResult,
} from "@/lib/db/mutations/domestic-orders-trash";
import { completeDomesticOrderWithShipment } from "@/lib/server/services/complete-domestic-order";
import { releaseDomesticOrderWithShipment } from "@/lib/server/services/release-domestic-order";
import { saveDomesticOrderSheetHeading } from "@/lib/db/mutations/domestic-order-sheet-settings";
import { saveRepairCaseDomesticOrderIssueDates } from "@/lib/db/mutations/domestic-order-issue-dates";
import { normalizeDomesticOrderIssueDateInput } from "@/lib/domain/domestic-order-issue-date-edit";
import {
  validateDomesticOrderSheetHeadingInput,
  type DomesticOrderSheetHeadingFieldErrors,
} from "@/lib/domain/domestic-order-sheet-heading";
import type { RequestedDueDateLinkOutcome } from "@/lib/domain/requested-due-date-link";
import type { DeliveredDateLinkOutcome } from "@/lib/domain/delivered-date-link";
import type { ConfirmedDueDateTargetOutcome } from "@/lib/domain/confirmed-due-date-target-link";

/**
 * ============================================================================
 * 내자 정리 — 행 추가·수정 서버 액션 (정책 계층)
 * ============================================================================
 * end-users.ts 와 같은 형식이다: 세션 확인 → 인가 확인 → 입력 검증 →
 * mutation 호출. 순서가 곧 규칙이다 — 검증을 먼저 하면 로그인하지 않은 요청이
 * 어떤 값이 유효한지를 알아낼 수 있게 된다.
 *
 * ── 관문이 둘인 이유 ────────────────────────────────────────────────────
 * canEditDomesticOrders(역할 정책)와 hasPermission("domesticOrders", "WRITE")
 * (관리자가 설정한 수준)를 **둘 다** 통과해야 저장된다.
 *
 * 내자 정리는 아직 permission-features.ts 의 '설정이 최종 판정' 목록에 없다.
 * 그 목록에 없는 메뉴는 기존 역할 함수가 여전히 최종 관문이고, 설정으로는
 * 좁힐 수만 있다 — 여기 두 검사를 AND 로 두는 것이 정확히 그 뜻이다. 설정
 * 화면도 이 사실을 그대로 표시하므로, 관리자가 "열어 줬다고 믿는데 막혀 있는"
 * 상태가 생기지 않는다.
 *
 * ── 화면이 감춘 것은 경계가 아니다 ──────────────────────────────────────
 * 목록 화면은 고칠 수 없는 역할에게 '행 추가' 버튼과 편집 폼을 그리지 않는다.
 * 그것은 편의일 뿐이고, 이 액션은 화면이 무엇을 보여 줬든 상관없이 매번 처음부터
 * 다시 검사한다.
 * ============================================================================
 */

export type DomesticOrderActionResultCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "DATABASE_UNAVAILABLE";

export type DomesticOrderActionResult =
  | {
      ok: true;
      id: string;
      version: number;
      /**
       * 🔴 이번 저장이 **수리 건의 고객 요청 납기일까지 맞췄는가**(2026-10-30).
       * mutation 이 그대로 실어 보낸다(db/mutations/domestic-orders.ts). 화면은
       * `linked: false` 일 때 **읽어야 닫히는 알림**을 띄운다 — 저장 팝업은 0.5초
       * 뒤에 사라져 경고를 전할 수 없다(components/common/NoticePopup.tsx 머리말).
       */
      requestedDueDateLink?: RequestedDueDateLinkOutcome;
      /**
       * 🔴 이번 저장이 **수리 건의 실제 출하일까지 맞췄는가**(2026-11-08). 위 짝과
       * 같은 성질이고, **한 저장에 둘 다 올 수 있다** — 화면은 둘을 모아서 한 상자에
       * 띄운다(components/domestic-orders/domestic-order-link-notices.ts).
       */
      deliveredDateLink?: DeliveredDateLinkOutcome;
    }
  | {
      ok: false;
      code: DomesticOrderActionResultCode;
      fieldErrors?: Record<string, string>;
      message: string;
    };

const VALIDATION_MESSAGE = "입력값을 확인해 주세요.";
const DATABASE_UNAVAILABLE_MESSAGE = "일시적으로 저장할 수 없습니다. 잠시 후 다시 시도해 주세요.";

async function resolveAuthorizedActingUser() {
  if (getAuthSource() !== "database") {
    return { ok: false as const, code: "FORBIDDEN" as const, message: "데이터베이스 저장 모드가 아닙니다." };
  }
  const session = await readSession();
  if (!session) {
    return { ok: false as const, code: "UNAUTHORIZED" as const, message: "로그인이 필요합니다." };
  }
  if (session.approvalStatus !== "APPROVED") {
    return { ok: false as const, code: "FORBIDDEN" as const, message: "계정이 아직 승인되지 않았습니다." };
  }
  // 세션에 박혀 있는 role 이 아니라 **살아 있는 계정을 다시 읽는다** —
  // 강등된 계정이 토큰 만료 전까지 예전 권한으로 저장하는 구멍을 막는다
  // (area-guard.ts 의 currentRole 과 같은 이유).
  const actingUser = await resolveActingUserForSession(session);
  if (!actingUser) {
    return { ok: false as const, code: "UNAUTHORIZED" as const, message: "로그인이 필요합니다." };
  }
  // 관문은 하나다 — 관리자가 설정한 수준(2026-08-31 전환). 예전에는
  // canEditDomesticOrders(역할)와 AND 였고, 그래서 넓혀 줘도 열리지 않았다.
  // 기본값은 그대로다 — permission-baseline.ts 의 기본값이 바로 그 역할 함수라,
  // 설정을 건드리지 않으면 같은 답을 낸다.
  //
  // 🔴 2026-11-12(둘째)에 `domesticOrders` → `domesticOrders.edit` 로 내려왔다.
  // 그날 그 메뉴가 잎 넷으로 쪼개졌고(permission-features.ts), 쓰기 칸이 그대로
  // 이 잎이 됐다 — **통과하는 역할이 한 명도 달라지지 않는다.** 메뉴 키로 두면 안
  // 되는 까닭: 쪼갠 뒤 메뉴 수준은 **잎들의 최대값**이라, 수정은 닫고 삭제만 열어
  // 둔 역할에게도 참이 된다(MANAGE ≥ WRITE).
  if (!(await hasPermission(actingUser, "domesticOrders.edit", "WRITE"))) {
    return { ok: false as const, code: "FORBIDDEN" as const, message: "이 작업을 수행할 권한이 없습니다." };
  }
  return { ok: true as const, actingUser };
}

export async function createDomesticOrderAction(input: {
  fields: Record<string, unknown>;
}): Promise<DomesticOrderActionResult> {
  const auth = await resolveAuthorizedActingUser();
  if (!auth.ok) return { ok: false, code: auth.code, message: auth.message };

  const validation = validateDomesticOrderFields(input.fields ?? {});
  if (!validation.ok) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      fieldErrors: validation.fieldErrors,
      message: VALIDATION_MESSAGE,
    };
  }

  try {
    return await createDomesticOrder({ fields: validation.data, actorUserId: auth.actingUser.id });
  } catch (err) {
    // 값 자체는 절대 로그에 담지 않는다 — 현황·이력·기타·납품자에 사람 이름이
    // 섞일 수 있다(schema/domestic-orders.ts 의 PII 항목).
    console.error("createDomesticOrderAction: unexpected DB error", err);
    return { ok: false, code: "DATABASE_UNAVAILABLE", message: DATABASE_UNAVAILABLE_MESSAGE };
  }
}

export async function updateDomesticOrderAction(input: {
  id: string;
  expectedVersion: number;
  fields: Record<string, unknown>;
}): Promise<DomesticOrderActionResult> {
  const auth = await resolveAuthorizedActingUser();
  if (!auth.ok) return { ok: false, code: auth.code, message: auth.message };

  if (!isValidDomesticOrderId(input.id)) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      fieldErrors: { id: "항목을 확인할 수 없습니다." },
      message: VALIDATION_MESSAGE,
    };
  }
  if (!isValidExpectedVersion(input.expectedVersion)) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      fieldErrors: { expectedVersion: "수정 시점 정보를 확인할 수 없습니다." },
      message: VALIDATION_MESSAGE,
    };
  }

  const validation = validateDomesticOrderFields(input.fields ?? {});
  if (!validation.ok) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      fieldErrors: validation.fieldErrors,
      message: VALIDATION_MESSAGE,
    };
  }

  try {
    return await updateDomesticOrder({
      id: input.id,
      expectedVersion: input.expectedVersion,
      fields: validation.data,
      actorUserId: auth.actingUser.id,
    });
  } catch (err) {
    console.error("updateDomesticOrderAction: unexpected DB error", err);
    return { ok: false, code: "DATABASE_UNAVAILABLE", message: DATABASE_UNAVAILABLE_MESSAGE };
  }
}

/**
 * 완료 처리 · 완료 해제.
 *
 * 관문은 위 둘과 **똑같다** — canEditDomesticOrders AND
 * hasPermission("domesticOrders", "WRITE"). 권한 상한을 따로 올리지 않는다:
 * 완료는 누른 그 자리에서 다시 눌러 되돌릴 수 있는 조작이고, 값이 사라지지도
 * 않는다. 되돌릴 수 없는 조작(삭제 등)이 생기면 그때 별도의 수준을 논한다.
 *
 * ── 🔴 완료 처리도 완료 해제도 수리 건까지 함께 움직인다 (2026-10-18) ───
 * completed === true 는 **서비스**로 보낸다
 * (server/services/complete-domestic-order.ts). 거기서 붙어 있는 수리 건을
 * 먼저 출하 완료로 넘기고, 넘어간 뒤에만 내자 줄을 완료한다 — 차례와 그
 * 까닭은 그 파일 머리말에 있다. 이 액션이 하는 일은 그대로다: 세션 → 인가 →
 * 형식 검증 → 오류 가리기.
 *
 * 🔴 **기타건은 승인이 있어야 완료된다**(2026-11-07 사용자 결정). 이 액션은 그
 * 판정을 하지 않는다 — 서비스 아래 mutation 이 잠근 행을 보고 거절하고
 * (setDomesticOrderCompletion), 여기로는 `APPROVAL_REQUIRED` 가 그대로 올라온다.
 * 액션이 관문을 한 벌 더 가지면 화면 경로와 PO 통로가 서로 다른 조건으로 막힌다.
 *
 * completed === false 도 **거울 서비스**로 보낸다
 * (server/services/release-domestic-order.ts). 붙어 있는 수리 건이 출하
 * 완료 상태면 그것부터 되돌리고, 되돌아간 뒤에만 내자 줄의 완료 표시를 푼다.
 * 🔴 되돌리기는 transitionWorkflow 가 하지 못한다(잠금이 모든 전이를 막는다)
 * — 전용 mutation 이 한다(mutations/workflow-transitions.ts 의
 * revertShipmentCompletion).
 */
export type DomesticOrderCompletionActionResultCode =
  | DomesticOrderActionResultCode
  /**
   * 🔴 **기타건인데 [기타건 최종 출하 승인]이 유효하지 않아 완료되지 않았다**
   * (2026-11-07 사용자 결정). 관문은 서버 한 곳(mutations/domestic-orders.ts)이고
   * 이 액션은 그 답을 그대로 나른다.
   *
   * 화면은 이 코드를 보고 **읽고 닫아야 하는 알림**(NoticePopup)을 띄운다 — 아래
   * SHIPMENT_COMPLETION_BLOCKED 와 같은 까닭이고, 코드를 가른 까닭은 **할 일이 다르기
   * 때문**이다(저쪽은 수리 건을 처리하러, 이쪽은 [승인] 탭으로 가야 한다).
   */
  | "APPROVAL_REQUIRED"
  /**
   * 붙어 있는 수리 건의 출하 완료 상태를 바꾸지 못해 **내자 줄도 그대로다.**
   * 두 방향이 같은 코드를 쓴다 — 완료 처리에서는 "넘기지 못했다", 완료 해제
   * 에서는 "되돌리지 못했다"이고, 어느 쪽인지는 화면이 이미 안다(지금 누른
   * 단추가 무엇인지). 화면은 이 코드를 보고 "읽고 닫아야 하는
   * 알림"(NoticePopup)을 띄운다 — 승인이 남았다거나 역할이 모자라다는 말은
   * 줄 위 빨간 글씨 한 줄로는 놓치기 쉽고, 무엇보다 **내자 줄도 안 됐다**는
   * 사실을 함께 전해야 한다.
   */
  | "SHIPMENT_COMPLETION_BLOCKED";

export type DomesticOrderCompletionActionResult =
  | {
      ok: true;
      id: string;
      version: number;
      /** 이번 누름으로 수리 건까지 함께 출하 완료됐는가(화면의 성공 문구가 갈린다). */
      repairCaseShipmentCompleted: boolean;
      /** 이번 누름으로 수리 건의 출하 완료까지 되돌렸는가(완료 해제 쪽 문구가 갈린다). */
      repairCaseShipmentReverted: boolean;
    }
  | {
      ok: false;
      code: DomesticOrderCompletionActionResultCode;
      fieldErrors?: Record<string, string>;
      message: string;
    };

export async function setDomesticOrderCompletionAction(input: {
  id: string;
  expectedVersion: number;
  completed: boolean;
}): Promise<DomesticOrderCompletionActionResult> {
  const auth = await resolveAuthorizedActingUser();
  if (!auth.ok) return { ok: false, code: auth.code, message: auth.message };

  if (!isValidDomesticOrderId(input.id)) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      fieldErrors: { id: "항목을 확인할 수 없습니다." },
      message: VALIDATION_MESSAGE,
    };
  }
  if (!isValidExpectedVersion(input.expectedVersion)) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      fieldErrors: { expectedVersion: "수정 시점 정보를 확인할 수 없습니다." },
      message: VALIDATION_MESSAGE,
    };
  }
  // 불리언이 아닌 값을 받아 두면 undefined 가 "해제"로 조용히 읽힌다.
  if (typeof input.completed !== "boolean") {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      fieldErrors: { completed: "완료 여부를 확인할 수 없습니다." },
      message: VALIDATION_MESSAGE,
    };
  }

  try {
    if (!input.completed) {
      // 완료 해제 — 붙어 있는 수리 건의 출하 완료를 **먼저** 되돌린다(위 머리말).
      const released = await releaseDomesticOrderWithShipment({
        id: input.id,
        expectedVersion: input.expectedVersion,
        actorUserId: auth.actingUser.id,
      });
      return released.ok
        ? {
            ok: true,
            id: released.id,
            version: released.version,
            repairCaseShipmentCompleted: false,
            repairCaseShipmentReverted: released.repairCaseShipmentReverted,
          }
        : { ok: false, code: released.code, message: released.message };
    }
    const completed = await completeDomesticOrderWithShipment({
      id: input.id,
      expectedVersion: input.expectedVersion,
      actorUserId: auth.actingUser.id,
    });
    return completed.ok
      ? {
          ok: true,
          id: completed.id,
          version: completed.version,
          repairCaseShipmentCompleted: completed.repairCaseShipmentCompleted,
          repairCaseShipmentReverted: false,
        }
      : { ok: false, code: completed.code, message: completed.message };
  } catch (err) {
    console.error("setDomesticOrderCompletionAction: unexpected DB error", err);
    return { ok: false, code: "DATABASE_UNAVAILABLE", message: DATABASE_UNAVAILABLE_MESSAGE };
  }
}

/**
 * ============================================================================
 * 🔴 **회차 하나의 완료 처리 · 완료 해제** (2026-11-08)
 * ============================================================================
 * 사용자 결정 7: 「납품일이 여러개라면 **각각에 [완료처리]버튼**을 만들어줘」.
 *
 * 관문은 바로 위 줄 단위 완료와 **똑같다**(canEditDomesticOrders AND
 * `domesticOrders` WRITE). 🔴 올리지도 내리지도 않는다 — 같은 뜻의 조작을 단위만
 * 바꿔 부르는 것이라, 열쇠가 갈리면 「줄은 끝낼 수 있는데 회차는 못 끝내는」(또는 그
 * 반대의) 사람이 생긴다.
 *
 * ── 🔴 **서비스를 거치지 않는다** ───────────────────────────────────────
 * 줄 단위 완료는 서비스 둘을 거친다 — 붙어 있는 수리 건을 함께 출하 완료로 넘기고
 * 되돌리기 위해서다(complete-domestic-order.ts · release-domestic-order.ts).
 * 회차별 완료는 **기타건 전용**이라(mutation 이 그것을 강제한다) 넘길 수리 건이 애초에
 * 없다. 서비스를 억지로 태우면 「수리 건이 없다」는 길이 그 안에 한 벌 더 생기고,
 * 그 길은 영영 돌지 않는 죽은 가지가 된다.
 *
 * 🔴 승인 관문은 여기서 보지 않는다 — mutation 이 잠근 행을 보고 거절하고
 * (`APPROVAL_REQUIRED`), 이 액션은 그 답을 그대로 나른다. 액션이 한 벌 더 가지면
 * 화면 경로와 서버가 서로 다른 조건으로 막힌다(줄 단위와 같은 규칙).
 * ============================================================================
 */
export async function setDomesticOrderDueDateRowCompletionAction(input: {
  id: string;
  expectedVersion: number;
  /** 몇 번째 회차인가(1부터). 화면의 「N차」와 같은 번호다. */
  dueDateRowOrder: number;
  completed: boolean;
}): Promise<DomesticOrderCompletionActionResult> {
  const auth = await resolveAuthorizedActingUser();
  if (!auth.ok) return { ok: false, code: auth.code, message: auth.message };

  if (!isValidDomesticOrderId(input.id)) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      fieldErrors: { id: "항목을 확인할 수 없습니다." },
      message: VALIDATION_MESSAGE,
    };
  }
  if (!isValidExpectedVersion(input.expectedVersion)) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      fieldErrors: { expectedVersion: "수정 시점 정보를 확인할 수 없습니다." },
      message: VALIDATION_MESSAGE,
    };
  }
  // 🔴 **형식만** 본다 — 「그 줄에 그 회차가 있는가」는 줄을 읽어야 아는 판단이라
  //    mutation 이 잠근 줄에서 다시 센다. 그래도 여기서 한 겹 거르는 까닭은, 소수·
  //    음수가 그대로 내려가면 SQL 비교가 조용히 아무 행도 못 찾기 때문이다.
  if (!Number.isInteger(input.dueDateRowOrder) || input.dueDateRowOrder < 1) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      fieldErrors: { dueDateRowOrder: "회차를 확인할 수 없습니다." },
      message: VALIDATION_MESSAGE,
    };
  }
  // 불리언이 아닌 값을 받아 두면 undefined 가 "해제"로 조용히 읽힌다(줄 단위와 같다).
  if (typeof input.completed !== "boolean") {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      fieldErrors: { completed: "완료 여부를 확인할 수 없습니다." },
      message: VALIDATION_MESSAGE,
    };
  }

  try {
    const result = await setDomesticOrderDueDateRowCompletion({
      id: input.id,
      expectedVersion: input.expectedVersion,
      dueDateRowOrder: input.dueDateRowOrder,
      completed: input.completed,
      actorUserId: auth.actingUser.id,
    });
    return result.ok
      ? {
          ok: true,
          id: result.id,
          version: result.version,
          // 🔴 기타건 전용이라 수리 건이 함께 움직이는 일이 **없다**. 그래도 두 깃발을
          //    돌려주는 것은 화면이 줄 단위 결과와 **같은 타입**을 받게 하기 위해서다 —
          //    타입이 갈리면 성공 팝업을 그리는 자리가 두 벌이 된다.
          repairCaseShipmentCompleted: false,
          repairCaseShipmentReverted: false,
        }
      : { ok: false, code: result.code, message: result.message };
  } catch (err) {
    console.error("setDomesticOrderDueDateRowCompletionAction: unexpected DB error", err);
    return { ok: false, code: "DATABASE_UNAVAILABLE", message: DATABASE_UNAVAILABLE_MESSAGE };
  }
}

/**
 * ============================================================================
 * 🔴 **회차 하나의 [납기일 확정] · [확정 해제]** (2026-11-25)
 * ============================================================================
 * 사용자 요구: 「납기 요청일 옆에 **[납기일 확정] 버튼**을 만들어줘 … 이 버튼을 누르면
 * 포털의 알림 중에 **[납기 임박] 알림이 뜨지 않도록** 해줘.」
 *
 * 관문은 바로 위 회차 완료와 **똑같다**(resolveAuthorizedActingUser —
 * `domesticOrders.edit` WRITE). 🔴 올리지도 내리지도 않는다: 확정은 **그 줄을 고치는
 * 일**이고, 되돌릴 수 있으며(바로 옆 [확정 해제]), 값이 사라지지도 않는다.
 * 🔴 **감사 로그를 따로 쓰지 않는 것도 회차 완료와 같다** — 누가 언제 확정했는지는
 * 그 행의 `confirmed_at`·`confirmed_by` 가 그대로 기록이다(그 표의 완료 두 칸과 같은
 * 모양). 이 길에만 로그를 더하면 같은 표의 같은 성질인 조작 둘이 서로 다른 흔적을
 * 남기고, 「완료는 왜 안 남지」가 된다.
 *
 * ── 🔴 **서비스를 거치지 않는다** ───────────────────────────────────────
 * 회차 완료와 같은 까닭이다 — 함께 움직일 수리 건 전이가 **없다.** 확정은 이 표의 두
 * 칸을 찍는 일이 전부이고, 수리 건 쪽에는 그에 해당하는 상태가 아예 없다.
 *
 * 🔴 **서버가 하나 더 본다**(이 액션이 하지 않는다): 완료된 줄이면 「완료 시 수정」이
 * 있어야 한다. 판정도 거절 문구도 mutation 한 곳이 쥐고(FORBIDDEN), 이 액션은 그 답을
 * 그대로 나른다 — 액션이 관문을 한 벌 더 가지면 화면 경로와 서버가 서로 다른 조건으로
 * 막힌다(회차 완료와 같은 규칙).
 * ============================================================================
 */
export type DomesticOrderDueDateRowConfirmationActionResult =
  | {
      ok: true;
      id: string;
      version: number;
      /**
       * 🔴 이번 확정이 **수리 건의 사내 목표 완료일까지 맞췄는가**(2026-12-14).
       * mutation 이 준 답을 **한 글자도 안 바꾸고** 나른다 — 액션이 다시 판정하면
       * 같은 규칙이 두 벌이 된다(이 파일이 줄 저장에서 묶기 둘을 나르는 방식과 같다).
       * 🔴 **조용히 버리지 마라**: `linked: false` 면 확정은 찍혔는데 수리 건의 그 칸이
       * 옛 날짜 그대로라, 화면이 읽어야 닫히는 알림으로 띄워야 한다.
       */
      internalTargetLink?: ConfirmedDueDateTargetOutcome;
    }
  | {
      ok: false;
      code: DomesticOrderActionResultCode;
      fieldErrors?: Record<string, string>;
      message: string;
    };

export async function setDomesticOrderDueDateRowConfirmationAction(input: {
  id: string;
  expectedVersion: number;
  /** 몇 번째 회차인가(1부터). 화면의 「N차」와 같은 번호다. */
  dueDateRowOrder: number;
  confirmed: boolean;
}): Promise<DomesticOrderDueDateRowConfirmationActionResult> {
  const auth = await resolveAuthorizedActingUser();
  if (!auth.ok) return { ok: false, code: auth.code, message: auth.message };

  if (!isValidDomesticOrderId(input.id)) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      fieldErrors: { id: "항목을 확인할 수 없습니다." },
      message: VALIDATION_MESSAGE,
    };
  }
  if (!isValidExpectedVersion(input.expectedVersion)) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      fieldErrors: { expectedVersion: "수정 시점 정보를 확인할 수 없습니다." },
      message: VALIDATION_MESSAGE,
    };
  }
  // 🔴 **형식만** 본다(회차 완료와 같다) — 「그 줄에 그 회차가 있는가」는 줄을 읽어야
  //    아는 판단이라 mutation 이 잠근 줄에서 다시 센다. 그래도 한 겹 거르는 까닭은
  //    소수·음수가 그대로 내려가면 SQL 비교가 조용히 아무 행도 못 찾기 때문이다.
  if (!Number.isInteger(input.dueDateRowOrder) || input.dueDateRowOrder < 1) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      fieldErrors: { dueDateRowOrder: "회차를 확인할 수 없습니다." },
      message: VALIDATION_MESSAGE,
    };
  }
  // 불리언이 아닌 값을 받아 두면 undefined 가 "해제"로 조용히 읽힌다(완료와 같다).
  if (typeof input.confirmed !== "boolean") {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      fieldErrors: { confirmed: "확정 여부를 확인할 수 없습니다." },
      message: VALIDATION_MESSAGE,
    };
  }

  try {
    const result = await setDomesticOrderDueDateRowConfirmation({
      id: input.id,
      expectedVersion: input.expectedVersion,
      dueDateRowOrder: input.dueDateRowOrder,
      confirmed: input.confirmed,
      actorUserId: auth.actingUser.id,
    });
    return result.ok
      ? {
          ok: true,
          id: result.id,
          version: result.version,
          ...(result.internalTargetLink ? { internalTargetLink: result.internalTargetLink } : {}),
        }
      : { ok: false, code: result.code, message: result.message };
  } catch (err) {
    // 값 자체는 로그에 담지 않는다(이 파일의 다른 액션과 같은 이유).
    console.error("setDomesticOrderDueDateRowConfirmationAction: unexpected DB error", err);
    return { ok: false, code: "DATABASE_UNAVAILABLE", message: DATABASE_UNAVAILABLE_MESSAGE };
  }
}

/**
 * ============================================================================
 * 휴지통 — 보내기 · 되살리기 · 완전 삭제 (2026-09-11)
 * ============================================================================
 * 관문이 한 칸 좁다. 추가·수정·완료는 `domesticOrders` WRITE 지만, 이 셋은
 * `domesticOrders` MANAGE 다 — 15일이 지나면 세금계산서·입금 기록이 영구히
 * 사라지는 조작이라 지우는 판단을 담당자 각자에게 맡기지 않는다
 * (domestic-order-authorization.ts 의 canDeleteDomesticOrders). 판정 방식은
 * 견적서 휴지통(actions/quotes.ts 의 resolveDeletingUser)과 같다.
 *
 * ── 모양은 다른 휴지통 액션과 같다 ──────────────────────────────────────
 * 여러 건을 받아 **한 건씩 제 트랜잭션에서** 처리하고 건마다 결과를 돌려준다
 * (actions/inventory-trash.ts · customer-trash.ts). 그래서 화면은 고객사·부품이
 * 쓰는 훅(useMasterDataTrash)과 확인 창을 그대로 쓴다. 지금 화면은 한 번에 한
 * 줄만 보내지만, 모양을 맞춰 두면 창과 오류 요약이 화면마다 달라지지 않는다.
 *
 * ── 예기치 못한 오류는 그 한 건의 실패로 적는다 ─────────────────────────
 * Postgres 오류를 그대로 브라우저로 넘기지 않고, 로그에는 오류 코드만 남긴다 —
 * 이 표의 자유 입력 칸(현황·이력·기타·납품자)에 사람 이름이 섞일 수 있어
 * 값이 로그로 새지 않게 한다(inventory.ts 의 withErrorRedaction 과 같은 판단).
 *
 * ── 성공하면 목록 화면을 다시 그리게 한다 ───────────────────────────────
 * 한 건이라도 바뀌었으면 revalidatePath("/domestic-orders"). 화면도 훅이
 * router.refresh() 를 부르지만, 다른 탭에 열린 같은 화면이 낡은 캐시를 보지
 * 않게 서버 쪽에서도 무효화한다. 아무것도 안 바뀐 요청(관문·검증에서 막힘,
 * 전부 실패)에는 부르지 않는다.
 * ============================================================================
 */

const MAX_TRASH_ITEMS = 200;
const MAX_TRASH_REASON_LENGTH = 2000;
const DOMESTIC_ORDERS_PATH = "/domestic-orders";

/** 한 건. 수정·완료와 같은 version 대조를 쓴다(mutations/domestic-orders-trash.ts). */
export type DomesticOrderTrashItem = { id: string; expectedVersion: number };

export type DomesticOrderTrashItemResult = {
  id: string;
  ok: boolean;
  code?: string;
  message?: string;
};

export type DomesticOrderTrashActionResult =
  | { ok: true; results: DomesticOrderTrashItemResult[] }
  | { ok: false; code: "UNAUTHORIZED" | "FORBIDDEN" | "VALIDATION_ERROR"; message: string };

async function resolveManagingActingUser() {
  if (getAuthSource() !== "database") {
    return { ok: false as const, code: "FORBIDDEN" as const, message: "데이터베이스 저장 모드가 아닙니다." };
  }
  const session = await readSession();
  if (!session) {
    return { ok: false as const, code: "UNAUTHORIZED" as const, message: "로그인이 필요합니다." };
  }
  if (session.approvalStatus !== "APPROVED") {
    return { ok: false as const, code: "FORBIDDEN" as const, message: "계정이 아직 승인되지 않았습니다." };
  }
  // 살아 있는 계정을 다시 읽는다 — 위 resolveAuthorizedActingUser 와 같은 이유.
  const actingUser = await resolveActingUserForSession(session);
  if (!actingUser) {
    return { ok: false as const, code: "UNAUTHORIZED" as const, message: "로그인이 필요합니다." };
  }
  // 🔴 2026-11-12(둘째)에 `domesticOrders` → `domesticOrders.lifecycle` 로 내려왔다.
  //    관리 칸이 그대로 이 잎이 됐다 — 통과하는 역할(관리자 이상)은 그대로다.
  if (!(await hasPermission(actingUser, "domesticOrders.lifecycle", "MANAGE"))) {
    return { ok: false as const, code: "FORBIDDEN" as const, message: "내자 정리 항목을 지울 권한이 없습니다." };
  }
  return { ok: true as const, actingUser };
}

function validateTrashItems(
  items: unknown,
  emptyMessage: string
): { ok: true; items: DomesticOrderTrashItem[] } | { ok: false; result: DomesticOrderTrashActionResult } {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, result: { ok: false, code: "VALIDATION_ERROR", message: emptyMessage } };
  }
  if (items.length > MAX_TRASH_ITEMS) {
    return {
      ok: false,
      result: {
        ok: false,
        code: "VALIDATION_ERROR",
        message: `한 번에 최대 ${MAX_TRASH_ITEMS}건까지 처리할 수 있습니다.`,
      },
    };
  }
  const checked: DomesticOrderTrashItem[] = [];
  for (const item of items as { id?: unknown; expectedVersion?: unknown }[]) {
    if (!isValidDomesticOrderId(item?.id) || !isValidExpectedVersion(item?.expectedVersion)) {
      return {
        ok: false,
        result: { ok: false, code: "VALIDATION_ERROR", message: "선택한 항목 정보를 확인할 수 없습니다." },
      };
    }
    // 받은 객체를 그대로 넘기지 않고 두 칸만 옮겨 담는다 — 화면이 덧붙인 다른
    // 값이 mutation 까지 흘러가지 않게 한다.
    checked.push({ id: item.id, expectedVersion: item.expectedVersion });
  }
  return { ok: true, items: checked };
}

/**
 * 건마다 실행하고 건마다 결과를 담는다. 한 건이라도 성공했으면 목록 화면을
 * 무효화한다(위 머리말).
 */
async function runEachTrashItem(
  items: DomesticOrderTrashItem[],
  label: string,
  run: (item: DomesticOrderTrashItem) => Promise<DomesticOrderTrashResult>
): Promise<DomesticOrderTrashItemResult[]> {
  const results: DomesticOrderTrashItemResult[] = [];
  for (const item of items) {
    try {
      const result = await run(item);
      results.push(
        result.ok ? { id: item.id, ok: true } : { id: item.id, ok: false, code: result.code, message: result.message }
      );
    } catch (err) {
      const code = typeof err === "object" && err !== null && "code" in err ? (err as { code?: unknown }).code : undefined;
      console.error(`${label}: unexpected DB error`, { id: item.id, code });
      results.push({ id: item.id, ok: false, code: "DATABASE_UNAVAILABLE", message: DATABASE_UNAVAILABLE_MESSAGE });
    }
  }
  if (results.some((result) => result.ok)) revalidatePath(DOMESTIC_ORDERS_PATH);
  return results;
}

/** 휴지통으로 보낸다. 되돌릴 수 있는 조작이라 사유는 선택이다. */
export async function deleteDomesticOrdersAction(input: {
  items: DomesticOrderTrashItem[];
  reason: string | null;
}): Promise<DomesticOrderTrashActionResult> {
  const auth = await resolveManagingActingUser();
  if (!auth.ok) return { ok: false, code: auth.code, message: auth.message };

  const validated = validateTrashItems(input?.items, "휴지통으로 보낼 항목을 선택해 주세요.");
  if (!validated.ok) return validated.result;

  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length > MAX_TRASH_REASON_LENGTH) {
    return { ok: false, code: "VALIDATION_ERROR", message: "삭제 사유가 너무 깁니다." };
  }

  const results = await runEachTrashItem(validated.items, "deleteDomesticOrdersAction", (item) =>
    softDeleteDomesticOrder({
      id: item.id,
      expectedVersion: item.expectedVersion,
      actorUserId: auth.actingUser.id,
      reason: reason || null,
    })
  );
  return { ok: true, results };
}

/** 휴지통에서 되살린다. */
export async function restoreDomesticOrdersAction(input: {
  items: DomesticOrderTrashItem[];
}): Promise<DomesticOrderTrashActionResult> {
  const auth = await resolveManagingActingUser();
  if (!auth.ok) return { ok: false, code: auth.code, message: auth.message };

  const validated = validateTrashItems(input?.items, "복원할 항목을 선택해 주세요.");
  if (!validated.ok) return validated.result;

  const results = await runEachTrashItem(validated.items, "restoreDomesticOrdersAction", (item) =>
    restoreDomesticOrder({ id: item.id, expectedVersion: item.expectedVersion, actorUserId: auth.actingUser.id })
  );
  return { ok: true, results };
}

/** 15일을 기다리지 않고 휴지통의 줄을 완전히 지운다. 되돌릴 수 없으므로 사유가 필수다. */
export async function permanentlyDeleteDomesticOrdersAction(input: {
  items: DomesticOrderTrashItem[];
  reason: string;
}): Promise<DomesticOrderTrashActionResult> {
  const auth = await resolveManagingActingUser();
  if (!auth.ok) return { ok: false, code: auth.code, message: auth.message };

  const validated = validateTrashItems(input?.items, "완전 삭제할 항목을 선택해 주세요.");
  if (!validated.ok) return validated.result;

  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason === "") {
    return { ok: false, code: "VALIDATION_ERROR", message: "완전 삭제 사유를 입력해 주세요." };
  }
  if (reason.length > MAX_TRASH_REASON_LENGTH) {
    return { ok: false, code: "VALIDATION_ERROR", message: "완전 삭제 사유가 너무 깁니다." };
  }

  const results = await runEachTrashItem(validated.items, "permanentlyDeleteDomesticOrdersAction", (item) =>
    permanentlyDeleteDomesticOrder({
      id: item.id,
      expectedVersion: item.expectedVersion,
      actorUserId: auth.actingUser.id,
      reason,
    })
  );
  return { ok: true, results };
}

/**
 * ============================================================================
 * 머리말(인사문 · 내부 메모) 저장 (2026-09-11)
 * ============================================================================
 * 관문은 **행 추가·수정과 같다**(resolveAuthorizedActingUser — domesticOrders WRITE).
 * 머리말은 이 화면을 고치는 사람이 함께 고치는 문서의 일부이고, 되돌릴 수 있는
 * 조작이라(기본 문구로 · 감사 로그의 전후 문구) 휴지통처럼 한 칸 좁힐 이유가 없다.
 * 화면의 [머리말 편집] 단추도 같은 판정(page.tsx 의 canEdit)으로만 보인다.
 *
 * 순서는 이 파일의 다른 액션과 같다: 세션 → 인가 → 입력 검증 → mutation. mutation
 * 이 트랜잭션 안에서 행위자와 권한을 한 번 더 본다(mutations/domestic-order-sheet-
 * settings.ts) — 세션을 읽은 뒤 강등된 계정이 그 사이에 저장하는 구멍을 막는다.
 *
 * 🔴 오류 로그에 문구를 싣지 않는다 — 인사문에 사람 이름이 들어 있다. 오류 코드만 남긴다.
 * ============================================================================
 */

export type DomesticOrderSheetHeadingActionResult =
  | { ok: true; revertedToDefault: boolean }
  | {
      ok: false;
      code: "VALIDATION_ERROR" | "UNAUTHORIZED" | "FORBIDDEN" | "DATABASE_UNAVAILABLE";
      message: string;
      fieldErrors?: DomesticOrderSheetHeadingFieldErrors;
    };

export async function saveDomesticOrderSheetHeadingAction(input: {
  greetingText: string;
  internalMemo: string;
}): Promise<DomesticOrderSheetHeadingActionResult> {
  const auth = await resolveAuthorizedActingUser();
  if (!auth.ok) return { ok: false, code: auth.code, message: auth.message };

  const validation = validateDomesticOrderSheetHeadingInput(input);
  if (!validation.ok) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      fieldErrors: validation.fieldErrors,
      message: VALIDATION_MESSAGE,
    };
  }

  try {
    const result = await saveDomesticOrderSheetHeading({
      greetingText: validation.data.greetingText,
      internalMemo: validation.data.internalMemo,
      actorUserId: auth.actingUser.id,
    });
    if (!result.ok) {
      return {
        ok: false,
        code: result.code === "FORBIDDEN" ? "FORBIDDEN" : "VALIDATION_ERROR",
        fieldErrors: result.fieldErrors,
        message: result.message,
      };
    }
    if (result.changed) revalidatePath(DOMESTIC_ORDERS_PATH);
    return { ok: true, revertedToDefault: result.revertedToDefault };
  } catch (err) {
    const code = typeof err === "object" && err !== null && "code" in err ? (err as { code?: unknown }).code : undefined;
    console.error("saveDomesticOrderSheetHeadingAction: unexpected DB error", { code });
    return { ok: false, code: "DATABASE_UNAVAILABLE", message: DATABASE_UNAVAILABLE_MESSAGE };
  }
}

/**
 * ============================================================================
 * 수리 건 상세 「내자 정리 발행일」 — 두 날짜만 저장 (2026-09-29)
 * ============================================================================
 * 관문은 **행 추가·수정과 똑같다**(resolveAuthorizedActingUser —
 * domesticOrders WRITE). 고치는 것이 이 표의 칸이므로 상한을 따로 올리거나
 * 내리지 않는다. 🔴 역할 이름을 여기서 비교하지 않는다 — 이 파일의 다른
 * 액션들과 같이 설정 축 하나만 묻는다.
 *
 * 🔴 **화면이 수정 단추를 감춘 것은 경계가 아니다.** 이 액션은 화면이 무엇을
 * 보여 줬든 상관없이 매번 처음부터 다시 검사하고, 줄이 여럿인가 · 견적서가
 * 붙었는가 · version 이 맞는가는 mutation 이 **트랜잭션 안에서 다시 읽은 줄**로
 * 한 번 더 판정한다(db/mutations/domestic-order-issue-dates.ts).
 *
 * ⚠️ 저장하는 곳은 updateDomesticOrderAction 이 아니라 **전용 경로**다. 그쪽은
 * 줄 전체를 SET 하므로, 두 칸만 들고 있는 이 화면이 쓰면 그 줄의 금액·입금·
 * 납품일·세금계산서가 지워진다(그 mutation 파일 헤더).
 * ============================================================================
 */

export type RepairCaseDomesticOrderIssueDatesResultCode =
  | DomesticOrderActionResultCode
  /** 줄이 둘 이상이라 여기서는 고칠 수 없다 — 내자 정리로 보낸다. */
  | "MULTIPLE_ROWS"
  /** 견적서가 연결된 줄이라 견적서 발행일을 바꿀 수 없다. */
  | "QUOTE_LOCKED";

export type RepairCaseDomesticOrderIssueDatesActionResult =
  | { ok: true; id: string; version: number; created: boolean }
  | {
      ok: false;
      code: RepairCaseDomesticOrderIssueDatesResultCode;
      /** 키는 화면의 칸 이름 그대로(quoteIssuedDate · orderIssuedDate)다. */
      fieldErrors?: Record<string, string>;
      message: string;
    };

export async function saveRepairCaseDomesticOrderIssueDatesAction(input: {
  repairCaseId: string;
  /**
   * 화면이 보고 있던 **내자 줄의 version**. 🔴 repair_cases.version 이 아니다.
   * 줄이 아직 없다고 본 화면은 null 을 보낸다.
   */
  expectedVersion: number | null;
  /** 둘 다 **언제나 함께** 온다. 빈 문자열·null 은 "지웠다"이고, 키 없음은 거절이다. */
  quoteIssuedDate: string | null;
  orderIssuedDate: string | null;
}): Promise<RepairCaseDomesticOrderIssueDatesActionResult> {
  const auth = await resolveAuthorizedActingUser();
  if (!auth.ok) return { ok: false, code: auth.code, message: auth.message };

  // 수리 건 id 도 UUID 다 — 같은 형식 검사를 쓴다(이 파일의 다른 액션과 같다).
  if (!isValidDomesticOrderId(input.repairCaseId)) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      fieldErrors: { repairCaseId: "수리 건을 확인할 수 없습니다." },
      message: VALIDATION_MESSAGE,
    };
  }
  // null 은 "줄이 없다고 보고 왔다"는 뜻이라 정상이다. 그 밖에는 1 이상의 정수여야 한다.
  if (input.expectedVersion !== null && !isValidExpectedVersion(input.expectedVersion)) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      fieldErrors: { expectedVersion: "수정 시점 정보를 확인할 수 없습니다." },
      message: VALIDATION_MESSAGE,
    };
  }

  const quote = normalizeDomesticOrderIssueDateInput(input.quoteIssuedDate);
  const order = normalizeDomesticOrderIssueDateInput(input.orderIssuedDate);
  if (!quote.ok || !order.ok) {
    const fieldErrors: Record<string, string> = {};
    if (!quote.ok) fieldErrors.quoteIssuedDate = quote.message;
    if (!order.ok) fieldErrors.orderIssuedDate = order.message;
    return { ok: false, code: "VALIDATION_ERROR", fieldErrors, message: VALIDATION_MESSAGE };
  }

  try {
    const result = await saveRepairCaseDomesticOrderIssueDates({
      repairCaseId: input.repairCaseId,
      quoteIssuedDate: quote.value,
      orderIssuedDate: order.value,
      expectedVersion: input.expectedVersion,
      actorUserId: auth.actingUser.id,
    });
    if (!result.ok) {
      // EMPTY 는 "적은 것이 없다"라 입력 문제로 접는다. 나머지는 코드가 그대로 나간다.
      return {
        ok: false,
        code: result.code === "EMPTY" ? "VALIDATION_ERROR" : result.code,
        message: result.message,
      };
    }
    // 같은 줄이 내자 정리 목록에도 보인다 — 다른 탭의 낡은 캐시를 지운다.
    revalidatePath(DOMESTIC_ORDERS_PATH);
    return { ok: true, id: result.id, version: result.version, created: result.created };
  } catch (err) {
    // 값 자체는 로그에 담지 않는다(이 파일의 다른 액션과 같은 이유).
    console.error("saveRepairCaseDomesticOrderIssueDatesAction: unexpected DB error", err);
    return { ok: false, code: "DATABASE_UNAVAILABLE", message: DATABASE_UNAVAILABLE_MESSAGE };
  }
}
