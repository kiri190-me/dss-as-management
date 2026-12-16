"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { showSavePopup } from "@/components/common/SavePopup";
import DatabaseApprovalCard, { type DatabaseApprovalActionButton } from "./DatabaseApprovalCard";
import { APPROVAL_REQUEST_NOT_PERMITTED_TEXT } from "./approval-texts";
import ApprovalActionDialog, { type ApprovalAssigneeOption } from "./ApprovalActionDialog";
import { requestRepairCaseApprovalAction, decideRepairCaseApprovalAction } from "@/lib/server/actions/repair-case-approvals";
import type { ActingUser } from "@/lib/domain/local/approval/transitions";
import { actorHasAllowedRole } from "@/lib/auth/developer-promotion";
import {
  mayDecideAssignedApproval,
  NO_ROUTE_DELEGATIONS,
  standsInForAssignedApprover,
} from "@/lib/auth/approval-assignment";
import type { ApprovalRecordRow } from "@/lib/db/queries/repair-case-approvals";
import type { DatabaseDisplayApprovalStatus } from "./DatabaseApprovalStatusBadge";
import { resolveApprovalState } from "@/lib/domain/local/workflow/shipment-approval-checklist";

/**
 * 🔴 **요청 자격 목록(REQUEST_ELIGIBLE_ROLES)은 여기서 걷어냈다**(2026-11-12 셋째).
 * 이제 서버가 [역할별 접근 권한]의 `repairCases.approval` 쓰기로 판정해
 * `canRequestApproval` 로 내려준다 — 화면이 역할을 다시 세면 설정을 넓혀도 단추가
 * 안 생기거나(또는 그 반대) 하는 어긋남이 생긴다.
 *
 * 🔵 **결재 자격은 그대로 여기 있다.** 검수 승인을 누를 수 있는 역할은 이번 변경과
 * 아무 상관이 없고(결재선·출하 위임·지정 관문이 정하는 영역), 서버의 같은 목록
 * (mutations/repair-case-approvals.ts 의 INSPECTION_DECIDE_ELIGIBLE_ROLES)과 짝이다.
 */
const DECIDE_ELIGIBLE_ROLES = ["SUPER_ADMIN", "ADMIN", "AS_ENGINEER"] as const;

type DialogState = "REQUEST" | "APPROVED" | "REJECTED" | null;

const DIALOG_TITLES: Record<Exclude<DialogState, null>, string> = {
  REQUEST: "검수 승인 요청",
  APPROVED: "검수 승인",
  REJECTED: "검수 반려",
};

/**
 * 상태 판정은 도메인 함수 하나만 쓴다 — 전에는 여기서 record.status만 봤고,
 * 그래서 version이 바뀌어 서버가 무효로 보는 승인도 "승인 완료"로 보였다.
 * 그 상태에서는 재요청 버튼이 없어 화면에서 빠져나갈 길이 없었다.
 */
function displayStatusOf(record: ApprovalRecordRow | null, currentVersion: number): DatabaseDisplayApprovalStatus {
  const state = resolveApprovalState(record, currentVersion);
  return state === "PENDING" ? "REQUESTED" : state;
}

/**
 * Database-mode counterpart to RepairInspectionCard.tsx — same UI shape and
 * dialog flow, backed by Server Actions instead of a localStorage action
 * module. router.refresh() after every successful action re-fetches the
 * server-rendered approval state, same pattern DatabaseWorkflowControlPanel
 * already uses.
 */
export default function DatabaseRepairInspectionCard({
  repairCaseId,
  record,
  actingUser,
  currentVersion,
  assigneeCandidates,
  canRequestApproval,
}: {
  repairCaseId: string;
  record: ApprovalRecordRow | null;
  actingUser: ActingUser;
  /** 지금 접수 건의 version — 이 값과 다른 승인은 서버가 무효로 본다. */
  currentVersion: number;
  /**
   * 「누구에게 보낼까요」 후보 — 지금 검수 승인을 처리할 수 있는 사람들이다.
   * 서버에서 계산해 내려온다(page.tsx). 지정은 선택이라 비어 있어도 요청은
   * 그대로 된다.
   */
  assigneeCandidates: ApprovalAssigneeOption[];
  /**
   * 🔴 **승인을 올릴 수 있는가** — 서버가 [역할별 접근 권한]의 `repairCases.approval`
   * 쓰기로 구해 내려준다(repair-cases/[id]/approval/page.tsx). 요청을 실제로 받는
   * mutation 이 보는 것과 **같은 열쇠**다.
   *
   * 🔵 이 카드가 들어 있는 탭에 **들어오는** 문턱은 같은 잎의 **읽기**다 — 요청을 못
   * 하는 사람도 이 카드를 본다(결재만 하는 사람, 종 알림을 따라온 사람).
   */
  canRequestApproval: boolean;
}) {
  const router = useRouter();
  const [dialogState, setDialogState] = useState<DialogState>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const displayStatus = displayStatusOf(record, currentVersion);
  const decideEligible = actorHasAllowedRole(actingUser, DECIDE_ELIGIBLE_ROLES);
  // 자격(위)을 통과한 **뒤** 보는 관문이다. 서버가 실제로 강제하는 것과 같은
  // 함수를 부른다 — 여기서 따로 계산하면 「단추는 보이는데 누르면 거절」이나
  // 그 반대가 된다. 지정이 없으면(null) 언제나 참이라 지금까지와 같다.
  //
  // 🔴 **결재선 단계 위임은 검수 승인에 걸리지 않는다**(NO_ROUTE_DELEGATIONS).
  // 검수 승인은 결재선을 탈 수 없어(표의
  // `repair_case_approvals_route_only_for_final_shipment` CHECK) 대신할 「단계」가
  // 애초에 없다 — 서버(decideRepairCaseApproval)도 같은 까닭으로 같은 값을
  // 넘긴다. 그래서 이 카드에는 「위임받아 처리합니다」 안내도 없다.
  const assignedGateOpen = mayDecideAssignedApproval(
    record?.assignedApproverUserId ?? null,
    actingUser,
    NO_ROUTE_DELEGATIONS
  );
  // 지정된 사람이 따로 있는데 내가 그 자리에 서 있는가. 「그래도 되는가」는 위
  // 지정 관문이 이미 답했다 — 이것은 **모양**만 묻는 판정이고, 이력의 「지정자
  // 대신 처리」 배지와 출하 카드의 안내가 같은 함수를 본다.
  const standingInForAssignee = standsInForAssignedApprover(
    record?.assignedApproverUserId ?? null,
    actingUser.id
  );

  const actions: DatabaseApprovalActionButton[] = [];
  let disabledReason: string | null = null;
  let blockedNotice: string | null = null;

  // STALE도 요청을 다시 열어야 하는 상태다. 서버는 이미 재요청을 받아 준다
  // (대기 중인 요청이 있을 때만 막는다) — 막고 있던 것은 화면뿐이었다.
  // 🔵 **CONSUMED 도 다시 열어야 한다**(2026-12-16) — 그 결재로 단계를 넘겼고,
  //    되돌리면 다시 받아야 한다. 안 열면 「이미 승인 완료되어 추가 처리를 할 수
  //    없습니다」만 뜨고 화면에서 빠져나갈 길이 없다(실제로 그렇게 막혔다).
  if (
    displayStatus === "NOT_REQUESTED" ||
    displayStatus === "REJECTED" ||
    displayStatus === "STALE" ||
    displayStatus === "CONSUMED"
  ) {
    if (canRequestApproval) {
      actions.push({
        key: "request",
        label: displayStatus === "NOT_REQUESTED" ? "검수 승인 요청" : "재요청",
        onClick: () => setDialogState("REQUEST"),
      });
      if (displayStatus === "CONSUMED") {
        // 🔵 STALE 과 자리는 같고 **까닭이 다르다** — 건이 바뀐 것이 아니라
        //    그 결재로 단계를 이미 넘긴 것이다.
        blockedNotice = "이 승인은 단계를 넘기는 데 이미 사용되었습니다. 다시 진행하려면 승인을 새로 요청해 주세요.";
      } else if (displayStatus === "STALE") {
        // 🔴 이 안내를 disabledReason 으로 내보내면 **아무 데도 보이지 않는다** —
        // 껍데기(DatabaseApprovalCard)는 그 문구를 단추가 하나도 없을 때만 그리는데,
        // 여기는 바로 위에서 「재요청」 단추를 밀어 넣은 자리다. 그래서 단추와 함께
        // 그려지는 blockedNotice 로 낸다(출하 카드가 같은 상황에 쓰는 자리와 같다).
        // 문구는 그대로다 — 자리만 옮겼다.
        blockedNotice = "승인 이후 접수 건이 변경되어(단계 진행 포함) 이 승인은 더 이상 유효하지 않습니다. 다시 요청해 주세요.";
      }
    } else {
      // 🔴 **역할 이름을 적지 않는다**(2026-11-12 셋째). 이 자리가 설정으로 열리고
      // 닫히게 된 뒤로 「최고관리자·관리자·A/S 엔지니어만」은 거짓이 될 수 있다 —
      // 관리자가 엔지니어에게서 쓰기를 걷어 간 순간, 엔지니어가 「A/S 엔지니어만 요청할
      // 수 있습니다」를 읽는다. 대신 **어느 칸을 열어야 하는지**를 적는다(출하 카드와
      // 같은 문구이고, 기타건 쪽도 같은 모양이다 — DomesticOrderApprovalPanel).
      // 🔴 글자를 여기 적지 않는다 — 두 카드가 **같은 상수 한 곳**을 부른다.
      disabledReason = APPROVAL_REQUEST_NOT_PERMITTED_TEXT;
    }
  } else if (displayStatus === "REQUESTED") {
    if (!decideEligible) {
      disabledReason = "최고관리자·관리자·A/S 엔지니어만 처리할 수 있습니다.";
    } else if (!assignedGateOpen) {
      // 자격은 있는데 이 요청이 남에게 지정돼 있는 경우. 단추를 감추기만 하면
      // 사람은 왜 못 누르는지 모른다 — 누구에게 갔는지 이름을 적는다.
      disabledReason = record?.assignedApproverName
        ? `이 요청은 ${record.assignedApproverName} 님에게 지정되어 있습니다.`
        : "이 요청은 지정된 승인자만 처리할 수 있습니다.";
    } else {
      // 🔴 비상구를 **누르기 전에** 말한다. 지정 관문이 열렸는데 지정된 사람이
      // 따로 있다는 것은, 지금 보고 있는 사람이 최고관리자 권한으로 남의 자리에
      // 서 있다는 뜻이다(그 길이 mayDecideAssignedApproval 의 유일한 예외다).
      //
      // 🔴 이 안내를 disabledReason 으로 내보내면 **아무 데도 보이지 않는다** —
      // 껍데기(DatabaseApprovalCard)는 그 문구를 단추가 하나도 없을 때만 그리는데,
      // 여기는 단추가 **있는** 자리다. 그래서 단추와 함께 그려지는 blockedNotice
      // 로 낸다. 문구는 출하 카드와 글자 그대로 같다 — 같은 상황에 두 가지 말이
      // 생기면 안 된다.
      //
      // 지정이 없으면(NULL) 판정이 언제나 거짓이라, 이 칸이 생기기 전 화면에
      // 없던 문구가 끼어들지 않는다.
      if (standingInForAssignee) {
        blockedNotice = `지금 차례는 ${
          record?.assignedApproverName ?? "다른 승인자"
        } 님입니다. 최고관리자 권한으로 대신 처리합니다.`;
      }
      actions.push(
        { key: "approve", label: "검수 승인", onClick: () => setDialogState("APPROVED") },
        { key: "reject", label: "반려", onClick: () => setDialogState("REJECTED"), tone: "danger" }
      );
    }
  } else if (displayStatus === "APPROVED") {
    disabledReason = "이미 승인 완료되어 추가 처리를 할 수 없습니다.";
  }

  async function handleConfirm(comment: string | null, assignedApproverUserId: string | null) {
    if (!dialogState || isSubmitting) return;
    setIsSubmitting(true);
    const result =
      dialogState === "REQUEST"
        ? await requestRepairCaseApprovalAction({
            repairCaseId,
            approvalType: "REPAIR_INSPECTION",
            reason: comment,
            assignedApproverUserId,
          })
        : await decideRepairCaseApprovalAction({
            repairCaseId,
            approvalType: "REPAIR_INSPECTION",
            decision: dialogState,
            reason: comment,
          });
    setIsSubmitting(false);
    if (!result.ok) {
      setStatusMessage(result.message);
      return;
    }
    // 성공은 저장 팝업으로 알린다(common/SavePopup.tsx). 거절 이유는 지금처럼 카드 안에.
    setStatusMessage(null);
    showSavePopup({
      message: dialogState === "REQUEST" ? "검수 승인을 요청했습니다." : `검수 ${DIALOG_TITLES[dialogState]}이 처리되었습니다.`,
      redirectTo: null,
    });
    setDialogState(null);
    router.refresh();
  }

  return (
    <>
      <DatabaseApprovalCard
        title="수리 검수 승인"
        record={record}
        displayStatus={displayStatus}
        blockedNotice={blockedNotice}
        actions={actions}
        disabledReason={disabledReason}
        // 확인 창이 떠 있는 동안에는 보이지 않는다 — 창 뒤에서 지난 결과가
        // 새 결과처럼 읽히지 않게 하려는 것이다(원래 동작 그대로).
        statusMessage={dialogState ? null : statusMessage}
      />
      {/*
        읽어 주기 통로. 값이 없을 때도 빈 문자열로 **항상 DOM 에 남아 있어야**
        내용이 바뀔 때 읽힌다. 절대배치(sr-only)라 격자 칸을 먹지 않는다.
      */}
      <p role="status" aria-live="polite" className="sr-only">
        {statusMessage ?? ""}
      </p>
      <ApprovalActionDialog
        isOpen={dialogState !== null}
        title={dialogState ? DIALOG_TITLES[dialogState] : ""}
        requireComment={dialogState === "REJECTED"}
        isSubmitting={isSubmitting}
        // 고르는 자리는 **요청일 때만** 나온다 — 같은 창을 승인·반려에도
        // 쓰는데, 그때는 지정할 것이 없다(이미 정해진 요청을 처리할 뿐이다).
        assigneeOptions={dialogState === "REQUEST" ? assigneeCandidates : undefined}
        onConfirm={(comment, assignedApproverUserId) => void handleConfirm(comment, assignedApproverUserId)}
        onCancel={() => setDialogState(null)}
      />
    </>
  );
}
