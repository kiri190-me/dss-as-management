import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildShipmentApprovalChecklist,
  isShipmentApprovalChecklistComplete,
} from "./shipment-approval-checklist";

function approval(type: string, status: string, versionAtRequest: number) {
  return { approvalType: type, latest: { status, repairCaseVersionAtRequest: versionAtRequest } };
}

test("결재 기록이 하나도 없으면 둘 다 미요청이고, 출하 승인은 앞 결재에 막혀 있다", () => {
  // 개발 DB에서 '출하 승인됨' 단계에 서 있던 9건이 정확히 이 상태였다 —
  // 단계 이름 때문에 결재를 받은 것으로 오해하기 쉬운 자리다.
  const items = buildShipmentApprovalChecklist({ approvals: [], currentVersion: 1 });

  assert.deepEqual(
    items.map((item) => [item.approvalType, item.state, item.blockedByPrevious]),
    [
      ["REPAIR_INSPECTION", "NOT_REQUESTED", false],
      ["FINAL_SHIPMENT", "NOT_REQUESTED", true],
    ]
  );
  assert.equal(isShipmentApprovalChecklistComplete(items), false);
});

test("검수 승인이 결재되면 최종 출하 승인을 요청할 수 있게 된다", () => {
  const items = buildShipmentApprovalChecklist({
    approvals: [approval("REPAIR_INSPECTION", "APPROVED", 2)],
    currentVersion: 2,
  });

  assert.equal(items[0].state, "APPROVED");
  assert.equal(items[1].state, "NOT_REQUESTED");
  assert.equal(items[1].blockedByPrevious, false);
});

test("검수 승인 후 **건 내용이 바뀌면** 그 승인이 무효가 되고 출하 승인 요청이 다시 막힌다", () => {
  // 🔴 **2026-12-16 에 이 시험의 뜻이 좁아졌다.** 그 전 이름은 「단계를 진행하면」
  // 이었고, 그것이 사용자가 고쳐 달라고 한 바로 그 증상이었다 — 사람이 내용을 한
  // 글자도 안 고쳤는데 단계를 넘겼다는 이유로 승인이 무효가 됐다.
  //
  // 🔵 이제 단계 진행·내자 날짜 묶기는 **안 쓴 승인의 version 도 함께 올려**
  // (mutations/approval-version-follow.ts) 승인을 살린다. version 이 뒤처지는 것은
  // **사람이 내용을 고쳤을 때뿐**이고, 그때는 전과 같이 다시 받아야 한다.
  //
  // 🔴 그래서 이 시험은 **지금도 옳다** — 다만 가리키는 상황이 달라졌다. 숫자만
  // 보는 단위 시험이라 이름을 안 고쳤으면 **통과하면서 거짓말을 하고 있었을** 자리다.
  const items = buildShipmentApprovalChecklist({
    approvals: [approval("REPAIR_INSPECTION", "APPROVED", 2)],
    currentVersion: 3,
  });

  assert.equal(items[0].state, "STALE");
  assert.equal(items[1].blockedByPrevious, true);
});

test("🔴 쓴 승인은 version 이 뒤처져도 유효하다 — 그 건은 검수를 통과했다", () => {
  // 🔴 쓴 승인은 **따라 올리기에서 빠진다**(재사용을 막아야 하므로). 그래서
  // version 이 반드시 뒤처지는데, 서버는 그것을 「검수를 통과한 건」으로 본다
  // (repair-case-approvals.ts 의 출하 승인 사전 조건).
  // 🔴 화면만 STALE 로 그리면 **「서버는 된다는데 화면은 다시 받으라는」** 상태가
  // 되고, 그것이 이 판정 함수가 생긴 바로 그 사고다.
  const items = buildShipmentApprovalChecklist({
    approvals: [{ ...approval("REPAIR_INSPECTION", "APPROVED", 2), latest: { status: "APPROVED", repairCaseVersionAtRequest: 2, consumedAt: "2026-12-16T01:00:00.000Z" } }],
    currentVersion: 5,
  });

  assert.equal(items[0].state, "APPROVED", "쓴 승인은 유효하다");
  assert.equal(items[1].blockedByPrevious, false, "앞 결재를 통과했으므로 출하 승인을 요청할 수 있다");
});

test("결재 대기 중은 미요청과 구분한다", () => {
  const items = buildShipmentApprovalChecklist({
    approvals: [approval("REPAIR_INSPECTION", "REQUESTED", 1)],
    currentVersion: 1,
  });

  assert.equal(items[0].state, "PENDING");
  // 아직 결재 전이므로 출하 승인 요청은 여전히 막힌다.
  assert.equal(items[1].blockedByPrevious, true);
});

test("반려는 미요청과 구분한다 — 다시 요청해야 한다는 사실이 달라진다", () => {
  const items = buildShipmentApprovalChecklist({
    approvals: [approval("REPAIR_INSPECTION", "REJECTED", 1)],
    currentVersion: 1,
  });

  assert.equal(items[0].state, "REJECTED");
  assert.equal(items[1].blockedByPrevious, true);
});

test("둘 다 결재되고 version도 맞으면 출하 완료를 누를 수 있다", () => {
  const items = buildShipmentApprovalChecklist({
    approvals: [approval("REPAIR_INSPECTION", "APPROVED", 2), approval("FINAL_SHIPMENT", "APPROVED", 2)],
    currentVersion: 2,
  });

  assert.equal(isShipmentApprovalChecklistComplete(items), true);
});

test("출하 승인을 이미 받아 뒀으면 앞 결재가 무효여도 '앞 단계에 막혔다'고 말하지 않는다", () => {
  // 검수 승인이 STALE인데 출하 승인은 현재 version으로 유효한 경우다. 이때
  // 필요한 것은 재요청이 아니라 그대로 출하 완료를 누르는 것이다.
  const items = buildShipmentApprovalChecklist({
    approvals: [approval("REPAIR_INSPECTION", "APPROVED", 1), approval("FINAL_SHIPMENT", "APPROVED", 2)],
    currentVersion: 2,
  });

  assert.equal(items[0].state, "STALE");
  assert.equal(items[1].state, "APPROVED");
  assert.equal(items[1].blockedByPrevious, false);
});
