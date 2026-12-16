"use client";

import { useState } from "react";
import NoticePopup from "@/components/common/NoticePopup";
import {
  domesticOrderLinkNoticeText,
  domesticOrderLinkNotices,
} from "@/components/domestic-orders/domestic-order-link-notices";
import { useRouter } from "next/navigation";
import { showSavePopup } from "@/components/common/SavePopup";

import { useUiText } from "@/components/providers/UiTextProvider";
import type { ActingUser } from "@/lib/domain/local/approval/transitions";
import { roleForCategory } from "@/lib/domain/local/workflow/step-category";
import { findTransitionInDto, type WorkflowRulesDto } from "@/lib/domain/workflow-rules-view";
import type { HoldState } from "@/lib/domain/local/workflow/workflow-types";
import {
  evaluateAddCaseStepAvailability,
  evaluateHoldAvailabilityForCategory,
  evaluateTransitionAvailability,
  explainUnavailableWorkflowActions,
  type ApprovalGateStatus,
} from "@/lib/domain/local/workflow/workflow-action-availability";
import type { ResolvedRepairCase } from "@/lib/domain/local/resolved-repair-case";
import type { CurrentHoldState } from "@/lib/db/queries/workflow-history";
import type { CurrentApprovalState } from "@/lib/db/queries/repair-case-approvals";
import { addCaseWorkflowStepAction } from "@/lib/server/actions/case-workflow-steps";
import { transitionWorkflowAction } from "@/lib/server/actions/transition-workflow";
import type { WorkflowActionCode } from "@/lib/validation/workflow-transition-input";
import CaseWorkflowStepDialog from "./CaseWorkflowStepDialog";
import HoldDialog from "./HoldDialog";
import ReleaseHoldDialog from "./ReleaseHoldDialog";
import ShipmentApprovalChecklist from "./ShipmentApprovalChecklist";
import ShipmentCompletionDialog from "./ShipmentCompletionDialog";
import TransitionDialog from "./TransitionDialog";
import WorkflowActionList, { type WorkflowActionItem } from "./WorkflowActionList";
import WorkflowStageStatus from "./WorkflowStageStatus";

/**
 * Phase 2d: 단계 라벨·순서를 mock-data의 TS 표가 아니라 서버가 내려준 규칙
 * (DB)에서 찾는다. 이 패널은 DATABASE 모드 전용이므로 TS 표를 볼 이유가 없다 —
 * 로컬 데모 모드에는 WorkflowControlPanel.tsx가 따로 있다.
 */
function stepLabelAndOrder(rules: WorkflowRulesDto, stepKey: string) {
  const step = rules.steps.find((s) => s.key === stepKey);
  return { label: step?.label ?? stepKey, order: step?.order ?? null };
}

function toHoldState(current: CurrentHoldState): HoldState {
  return {
    isOnHold: current.isOnHold,
    reason: current.reason,
    startedByUserId: current.startedByUserId,
    startedByNameSnapshot: current.startedByName,
    startedAt: current.startedAt,
  };
}

type StatusMessage = { type: "success" | "error"; text: string };
type DialogKind = "advance" | "return" | "hold" | "release" | "ship" | "addStep" | null;

/**
 * Database-mode counterpart to WorkflowControlPanel.tsx (local mode) —
 * rendered on the /execution ("작업내용") screen for a DATABASE-sourced case
 * (execution/page.tsx), not on 기본 정보 (Phase 5C-1 moved it off that
 * screen). Reuses WorkflowActionList and all four transition dialogs
 * verbatim (already pure/prop-driven, no localStorage coupling) and the
 * same eligibility-computation functions the local panel uses
 * (findTransitionDefinition/checkTransitionEligibility/
 * checkHoldEligibility) purely for UI hints — the Server Action
 * independently re-evaluates everything; nothing here is trusted. History
 * (DatabaseWorkflowHistoryList) is rendered separately by the page as a
 * collapsible "워크플로 변경 이력" section, not by this component.
 *
 * Approval-gated transitions (requiredApprovalType set) check
 * currentApprovals (repair_case_approvals, fetched server-side) for a
 * matching APPROVED, still-current-version row — same UI-hint-only
 * discipline as every other check here: transitionWorkflow() (the Server
 * Action's mutation) independently re-derives and re-verifies this from
 * the DB, never trusting what this component computed.
 *
 * The four availability checks (evaluate/evaluateHold) and the "why is
 * everything disabled" summary banner (actionExplanation) both delegate to
 * workflow-action-availability.ts — pure, unit-tested functions, extracted
 * so this exact behavior can be verified without a router-dependent
 * component render. isCaseLocked is checked first and unconditionally in
 * both (no admin/superadmin bypass, matching workflow-transitions.ts's own
 * `if (current.isLocked)` check, which has always applied backend-side to
 * every action code). The banner never shows for a role/hold reason a
 * per-button message already covers more specifically — see that file's
 * doc comment for the exact priority.
 */
export default function DatabaseWorkflowControlPanel({
  resolved,
  actingUser,
  holdState,
  currentApprovals,
  isCaseLocked,
  rules,
}: {
  resolved: ResolvedRepairCase;
  actingUser: ActingUser | null;
  holdState: CurrentHoldState;
  currentApprovals: CurrentApprovalState[];
  /** Authoritative repair_cases.is_locked, already loaded by execution/page.tsx (same value the WorkRecordsSection lock-hint already uses) — reused here rather than re-fetched, per the disabled-buttons audit's finding that this panel never checked it. */
  isCaseLocked: boolean;
  /**
   * 서버가 이 접수 건의 workflow_version에서 읽어 내려준 규칙(Phase 2d).
   * 화면 표시는 어차피 힌트일 뿐이지만, 그 힌트가 서버 판정과 다른 표를 보면
   * "버튼은 눌리는데 서버가 거부한다"(또는 그 반대)가 된다.
   */
  rules: WorkflowRulesDto;
}) {
  const router = useRouter();
  // "관리자 또는 …" 안내에 들어가는 역할 이름 — 저장된 문구를 따른다.
  const uiText = useUiText();
  const [openDialog, setOpenDialog] = useState<DialogKind>(null);
  const [statusMessage, setStatusMessage] = useState<StatusMessage | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isConflict, setIsConflict] = useState(false);
  /**
   * 🔴 **「출하는 됐는데 내자 쪽이 못 따라갔다」**(2026-12-16). 0.5초 저장 팝업으로는
   * 못 전한다 — 해야 할 일이 **다른 화면**에 있다(내자 정리로 가서 완료 처리).
   * 그래서 **읽어야 닫히는 알림**을 쓴다(components/common/NoticePopup.tsx 머리말).
   */
  const [linkNotice, setLinkNotice] = useState<string | null>(null);

  const currentStepKey = resolved.currentWorkflowStepKey;
  const holdStateForCheck = toHoldState(holdState);

  const advanceTransition = findTransitionInDto(rules, "STEP_ADVANCED", currentStepKey);
  const returnTransition = findTransitionInDto(rules, "STEP_RETURNED", currentStepKey);
  const shipmentTransition = findTransitionInDto(rules, "SHIPMENT_COMPLETED", currentStepKey);

  const stepInfo = stepLabelAndOrder(rules, currentStepKey);
  const category = rules.steps.find((s) => s.key === currentStepKey)?.category ?? null;
  const responsibleRoleLabel = category
    ? `관리자 또는 ${uiText.role[roleForCategory(category)]}`
    : "관리자(SUPER_ADMIN/ADMIN)";

  function approvalGateStatusFor(transition: ReturnType<typeof findTransitionInDto> | null): ApprovalGateStatus {
    if (!transition?.requiredApprovalType) return "SATISFIED";
    const approval = currentApprovals.find((a) => a.approvalType === transition.requiredApprovalType)?.latest ?? null;
    if (!approval || approval.status !== "APPROVED") return "NOT_APPROVED";
    /**
     * 🔴 **이미 쓴 승인은 이 전이에 못 쓴다**(2026-12-16). 서버의 전이 게이트가
     * `consumed_at` 을 보고 거절하므로(workflow-transitions.ts), 여기서 안 보면
     * **화면은 「진행 가능」인데 눌러 보면 거절당하는** 상태가 된다.
     *
     * 🔴 **이 판정은 `resolveApprovalState` 와 뜻이 다르다 — 그래서 안 합쳤다.**
     *  · 저쪽: 「이 결재가 유효한가」 → 쓴 승인도 **유효**(검수를 통과한 건이다)
     *  · 여기: 「지금 이 전이에 쓸 수 있는가」 → 쓴 승인은 **못 쓴다**
     * 두 물음의 답이 쓴 승인에서 갈린다. 한 함수로 묶으면 둘 중 하나가 반드시
     * 틀린 말을 한다.
     */
    if (approval.consumedAt != null) return "STALE";
    if (approval.repairCaseVersionAtRequest !== resolved.version) return "STALE";
    return "SATISFIED";
  }

  function evaluate(actionCode: "STEP_ADVANCED" | "STEP_RETURNED" | "SHIPMENT_COMPLETED") {
    const transition =
      (actionCode === "STEP_ADVANCED" ? advanceTransition : actionCode === "STEP_RETURNED" ? returnTransition : shipmentTransition) ?? null;
    return evaluateTransitionAvailability({
      transition,
      actionCode,
      actingUser,
      assignedEngineerId: resolved.assignedEngineerId,
      holdState: holdStateForCheck,
      isCaseLocked,
      approvalGateStatus: approvalGateStatusFor(transition),
    });
  }

  function evaluateHold(isRelease: boolean) {
    // 분류는 이 건의 DB 규칙(rules)에서 온다 — TS 분류표에는 건별로 추가한
    // 단계(case_step_N)가 없어서, 표로 찾으면 서버가 허용하는 보류를 화면이
    // 잠근다.
    return evaluateHoldAvailabilityForCategory({
      isRelease,
      actingUser,
      holdState: holdStateForCheck,
      stepCategory: category,
      assignedEngineerId: resolved.assignedEngineerId,
      isCaseLocked,
    });
  }

  const advanceAvailability = evaluate("STEP_ADVANCED");
  const returnAvailability = evaluate("STEP_RETURNED");
  const shipAvailability = evaluate("SHIPMENT_COMPLETED");
  const holdStartAvailability = evaluateHold(false);
  const holdReleaseAvailability = evaluateHold(true);
  const addStepAvailability = evaluateAddCaseStepAvailability({
    actingUser,
    assignedEngineerId: resolved.assignedEngineerId,
    isCaseLocked,
  });

  // 안내 배너도 보류 판정과 **같은 분류**(DB 의 workflow_steps.category)를 쓴다.
  // 예전에는 이 함수만 TS 표(step-category.ts)를 조회해서, 바로 윗줄의
  // 「담당: …」 글자는 DB 값으로 맞게 적히는데 배너는 다른 역할을 말했다
  // (2026-11-03 — 되돌리기·보류가 되는 A/S 엔지니어에게 「재고/출하 담당자가
  // 진행할 수 있습니다」). 넘길 값이 이미 여기 있었다.
  const actionExplanation = actingUser
    ? explainUnavailableWorkflowActions({
        stepCategory: category,
        actingRole: actingUser.role,
        isCaseLocked,
        isOnHold: holdState.isOnHold,
      })
    : null;

  async function submit(actionCode: WorkflowActionCode, reason: string | null, successText: string) {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setStatusMessage(null);
    try {
      const result = await transitionWorkflowAction({
        repairCaseId: resolved.id,
        expectedVersion: resolved.version,
        actionCode,
        reason,
      });
      if (!result.ok) {
        if (result.code === "CONFLICT") {
          setIsConflict(true);
        }
        setStatusMessage({ type: "error", text: result.message });
        return;
      }
      setOpenDialog(null);
      router.refresh();
      /**
       * 🔴 **출하는 됐는데 내자 줄의 [완료]를 못 찍은 경우**(2026-12-16) —
       * 그 건에 내자 줄이 여럿이라 어느 줄이 끝난 것인지 사람만 안다.
       *
       * 🔴 그 글은 **읽어야 닫히는 알림**이어야 한다. 해야 할 일이 다른 화면에
       * 있고(내자 정리로 가서 완료), 0.5초 저장 팝업으로는 읽기 전에 사라진다.
       * 🔵 글 첫머리가 「출하 완료했습니다」라 성공 알림까지 함께 전한다.
       */
      /**
       * 🔴 **묶기가 둘이다** — 내자 줄의 납품일(2026-11-08)과 [완료](2026-12-16).
       * 공용 수집기로 **둘 다 모아서** 띄운다. 하나만 보면 나머지가 조용히
       * 사라진다(domestic-order-link-notices.ts 머리말).
       *
       * 🔴 **납품일 쪽은 여기서 한 번도 안 보이고 있었다** — mutation 은 돌려주는데
       * 액션의 타입이 좁아 화면이 읽을 수 없었다(validation/workflow-transition-input.ts
       * 의 그 주석). 2026-12-16 에 타입을 열면서 함께 살아났다.
       */
      const noticeText = domesticOrderLinkNoticeText(domesticOrderLinkNotices(result));
      if (noticeText !== null) {
        setLinkNotice(noticeText);
        return;
      }
      // 성공은 저장 팝업으로 알린다(common/SavePopup.tsx). 오류는 지금처럼 화면에.
      showSavePopup({ message: successText, redirectTo: null });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function submitAddStep(input: { label: string; status: string; category: string | null }) {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setStatusMessage(null);
    try {
      const result = await addCaseWorkflowStepAction({
        repairCaseId: resolved.id,
        expectedVersion: resolved.version,
        label: input.label,
        status: input.status,
        category: input.category,
      });
      if (!result.ok) {
        setStatusMessage({ type: "error", text: result.message });
        return;
      }
      setOpenDialog(null);
      showSavePopup({ message: result.message, redirectTo: null });
      // 단계를 끼워넣으면 이 건의 workflow_version이 통째로 바뀐다 —
      // 화면이 들고 있는 rules가 곧바로 낡으므로 반드시 다시 읽어야 한다.
      router.refresh();
    } finally {
      setIsSubmitting(false);
    }
  }

  function reloadAfterConflict() {
    router.refresh();
    setIsConflict(false);
    setOpenDialog(null);
  }

  const actions: WorkflowActionItem[] = [
    {
      key: "advance",
      label: advanceTransition
        ? `다음 단계로 진행 (${stepLabelAndOrder(rules, advanceTransition.toStepKey).label})`
        : "다음 단계로 진행",
      availability: isConflict ? { available: false, reason: "최신 정보를 다시 불러와야 합니다." } : advanceAvailability,
      onClick: () => setOpenDialog("advance"),
    },
    {
      key: "return",
      label: returnTransition
        ? `이전 단계로 되돌리기 (${stepLabelAndOrder(rules, returnTransition.toStepKey).label})`
        : "이전 단계로 되돌리기",
      availability: isConflict ? { available: false, reason: "최신 정보를 다시 불러와야 합니다." } : returnAvailability,
      onClick: () => setOpenDialog("return"),
      tone: "warning",
    },
    holdState.isOnHold
      ? {
          key: "release",
          label: "보류 해제",
          availability: isConflict ? { available: false, reason: "최신 정보를 다시 불러와야 합니다." } : holdReleaseAvailability,
          onClick: () => setOpenDialog("release"),
          tone: "success",
        }
      : {
          key: "hold",
          label: "보류 시작",
          availability: isConflict ? { available: false, reason: "최신 정보를 다시 불러와야 합니다." } : holdStartAvailability,
          onClick: () => setOpenDialog("hold"),
          tone: "warning",
        },
    {
      key: "add-step",
      label: "이 건에만 단계 추가",
      availability: isConflict ? { available: false, reason: "최신 정보를 다시 불러와야 합니다." } : addStepAvailability,
      onClick: () => setOpenDialog("addStep"),
    },
    {
      key: "ship",
      label: "출하 완료 처리",
      availability: isConflict ? { available: false, reason: "최신 정보를 다시 불러와야 합니다." } : shipAvailability,
      onClick: () => setOpenDialog("ship"),
      tone: "success",
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <WorkflowStageStatus
        stepLabel={stepInfo.label}
        stepOrder={stepInfo.order}
        responsibleRoleLabel={responsibleRoleLabel}
        isOnHold={holdState.isOnHold}
        holdReason={holdState.reason}
        holdStartedByName={holdState.startedByName}
      />

      {/* 출하 완료를 할 수 있는 단계에 서 있을 때만, 그때 필요한 결재 두 개의
          상태를 미리 보여 준다. 버튼이 막힌 이유("최종 출하 승인이 완료되어야
          합니다")만으로는 어디서 받는지도, 그 앞에 수리 검수 승인이 먼저
          필요하다는 것도 알 수 없어 승인 화면에서 다시 막혔다. */}
      {shipmentTransition?.requiredApprovalType && !isCaseLocked && (
        <ShipmentApprovalChecklist
          repairCaseId={resolved.id}
          approvals={currentApprovals}
          currentVersion={resolved.version}
        />
      )}

      {statusMessage && (
        <p
          role={statusMessage.type === "error" ? "alert" : "status"}
          aria-live="polite"
          className={
            statusMessage.type === "error"
              ? "rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-400"
              : "rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-700 dark:border-green-900 dark:bg-green-950 dark:text-green-400"
          }
        >
          {statusMessage.text}
        </p>
      )}

      {isConflict && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={reloadAfterConflict}
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            최신 정보 다시 불러오기
          </button>
        </div>
      )}

      {actionExplanation && (
        <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300">
          {actionExplanation.message}
        </p>
      )}

      <WorkflowActionList actions={actions} />

      <TransitionDialog
        isOpen={openDialog === "advance"}
        mode="advance"
        fromStepLabel={stepInfo.label}
        toStepLabel={advanceTransition ? stepLabelAndOrder(rules, advanceTransition.toStepKey).label : ""}
        toStatusLabel={advanceTransition?.toStatus ?? ""}
        requiresApprovalLabel={
          advanceTransition?.requiredApprovalType === "REPAIR_INSPECTION"
            ? "수리 검수 승인이 완료되어 있어야 진행할 수 있습니다."
            : null
        }
        isSubmitting={isSubmitting}
        onConfirm={() => void submit("STEP_ADVANCED", null, "다음 단계로 진행했습니다.")}
        onCancel={() => setOpenDialog(null)}
      />

      <TransitionDialog
        isOpen={openDialog === "return"}
        mode="return"
        fromStepLabel={stepInfo.label}
        toStepLabel={returnTransition ? stepLabelAndOrder(rules, returnTransition.toStepKey).label : ""}
        toStatusLabel={returnTransition?.toStatus ?? ""}
        requiresApprovalLabel={null}
        isSubmitting={isSubmitting}
        onConfirm={(reason) => void submit("STEP_RETURNED", reason, "이전 단계로 되돌렸습니다.")}
        onCancel={() => setOpenDialog(null)}
      />

      <HoldDialog
        isOpen={openDialog === "hold"}
        isSubmitting={isSubmitting}
        onConfirm={(reason) => void submit("HOLD_STARTED", reason, "보류를 시작했습니다.")}
        onCancel={() => setOpenDialog(null)}
      />

      <ReleaseHoldDialog
        isOpen={openDialog === "release"}
        holdReason={holdState.reason}
        isSubmitting={isSubmitting}
        onConfirm={(reason) => void submit("HOLD_RELEASED", reason, "보류를 해제했습니다.")}
        onCancel={() => setOpenDialog(null)}
      />

      <CaseWorkflowStepDialog
        isOpen={openDialog === "addStep"}
        currentStepLabel={stepInfo.label}
        nextStepLabel={advanceTransition ? stepLabelAndOrder(rules, advanceTransition.toStepKey).label : null}
        isSubmitting={isSubmitting}
        onConfirm={(input) => void submitAddStep(input)}
        onCancel={() => setOpenDialog(null)}
      />

      <ShipmentCompletionDialog
        isOpen={openDialog === "ship"}
        isSubmitting={isSubmitting}
        onConfirm={(note) => void submit("SHIPMENT_COMPLETED", note, "출하 완료로 처리했습니다.")}
        onCancel={() => setOpenDialog(null)}
      />
      {/* 🔴 출하는 됐는데 내자 줄의 [완료]를 못 찍었을 때만 선다(2026-12-16). */}
      {linkNotice !== null && (
        <NoticePopup
          title="출하 완료"
          lines={[linkNotice]}
          onClose={() => setLinkNotice(null)}
        />
      )}
    </div>
  );
}
