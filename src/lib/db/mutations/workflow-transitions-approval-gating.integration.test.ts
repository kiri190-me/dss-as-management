import "../../../../scripts/load-env";

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { and, eq, like, sql } from "drizzle-orm";
import { db, pgClient } from "../connection";
import {
  customers,
  users,
  products,
  repairCases,
  repairCaseIntakeSequences,
  repairCaseApprovals,
  statusChangeHistories,
  workflowSteps,
  workflowTemplates,
  workflowVersions,
} from "../schema";
import { createRepairCase } from "./repair-cases";
import { requestRepairCaseApproval, decideRepairCaseApproval } from "./repair-case-approvals";
import { transitionWorkflow } from "./workflow-transitions";
import type { ValidatedCreateRepairCaseInput } from "@/lib/validation/repair-case-input";

/**
 * Real-DB integration test proving transitionWorkflow() actually enforces
 * (rather than unconditionally blocking) approval-gated transitions —
 * REPAIR_INSPECTION on PAID_MATCHER's power_on_test->waiting_kyosan_shipment_
 * approval advance, and FINAL_SHIPMENT on the terminal SHIPMENT_COMPLETED
 * action from waiting_shipment. This is the direct proof of the approval-
 * persistence task's core requirement: approval-gated transitions must work
 * end-to-end against real repair_case_approvals rows.
 *
 * Arrange-only direct SQL is used to place a case at power_on_test/
 * waiting_shipment — same documented, no-legitimate-path-exists pattern
 * workflow-transitions.integration.test.ts's tests 12/13 already use (a
 * full legitimate PAID_MATCHER chain is 16+ transitions deep and not the
 * behavior under test here).
 *
 * Self-cleaning and isolated to test month "9907" / product prefix
 * "APPROVALGATE-TEST-", distinct from every other isolated-month suite in
 * this directory.
 */

const TEST_RECEIVED_AT = "2099-07-10";
const TEST_SHIPMENT_DATE = "2099-07-20";
const TEST_MODEL_PREFIX = "APPROVALGATE-TEST-";
const TEST_YEAR_MONTH = "9907";

let customerId: string;
let engineerId: string;
let adminId: string;
let representativeId: string;
let matcherWorkflowVersionId: string;

before(async () => {
  const [customer] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.isDeleted, false))
    .limit(1);
  assert.ok(customer, "expected at least one non-deleted customer in the dev DB");
  customerId = customer.id;

  const [engineer] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, "AS_ENGINEER"), eq(users.approvalStatus, "APPROVED"), eq(users.isDeleted, false)))
    .limit(1);
  assert.ok(engineer, "expected at least one approved AS_ENGINEER in the dev DB");
  engineerId = engineer.id;

  const [admin] = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.role, "ADMIN"),
        eq(users.approvalStatus, "APPROVED"),
        eq(users.isDeleted, false),
        eq(users.isShipmentRepresentative, false)
      )
    )
    .limit(1);
  assert.ok(admin, "expected at least one approved, non-representative ADMIN in the dev DB");
  adminId = admin.id;

  const [representative] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.isShipmentRepresentative, true), eq(users.isDeleted, false)))
    .limit(1);
  assert.ok(representative, "expected a seeded users.is_shipment_representative = true row");
  representativeId = representative.id;

  const [version] = await db
    .select({ id: workflowVersions.id })
    .from(workflowVersions)
    .innerJoin(workflowTemplates, eq(workflowVersions.workflowTemplateId, workflowTemplates.id))
    .where(and(eq(workflowTemplates.code, "PAID_MATCHER"), eq(workflowVersions.isCurrent, true)));
  assert.ok(version, "expected a PUBLISHED/current PAID_MATCHER workflow_versions row");
  matcherWorkflowVersionId = version.id;
});

after(async () => {
  const testCaseIds = await db
    .select({ id: repairCases.id })
    .from(repairCases)
    .where(like(repairCases.intakeNumber, "D9907%"));
  for (const { id } of testCaseIds) {
    await db.delete(repairCaseApprovals).where(eq(repairCaseApprovals.repairCaseId, id));
    await db.delete(statusChangeHistories).where(eq(statusChangeHistories.repairCaseId, id));
  }
  await db.delete(repairCases).where(like(repairCases.intakeNumber, "D9907%"));
  await db.delete(products).where(like(products.modelName, `${TEST_MODEL_PREFIX}%`));
  await db.delete(repairCaseIntakeSequences).where(eq(repairCaseIntakeSequences.yearMonth, TEST_YEAR_MONTH));
  await pgClient.end({ timeout: 5 });
});

function baseCreateInput(): ValidatedCreateRepairCaseInput {
  const suffix = randomUUID().slice(0, 8);
  return {
    workflowType: "PAID_MATCHER",
    billingType: "PAID",
    customerId,
    endUserId: null,
    assignedEngineerId: engineerId,
    receivedAt: TEST_RECEIVED_AT,
    customerRequestedDueDate: null,
    internalTargetShipmentDate: TEST_SHIPMENT_DATE,
    modelName: `${TEST_MODEL_PREFIX}${randomUUID().slice(0, 8)}`,
    lotNumber: `LOT-${suffix}`,
    serialNumber: `SN-${suffix}`,
    partNumber: null,
    accessoryList: null,
    externalConditionSummary: null,
    reasonForRemoval: null,
    reportedSymptom: null,
    intakeInspectionResult: null,
    currentDiagnosisSummary: null,
    nextPlannedAction: null,
    notes: null,
    contactName: null,
    contactPhone: null,
    contactEmail: null,
  };
}

async function createTestCase() {
  const result = await createRepairCase(baseCreateInput());
  assert.equal(result.ok, true, `setup create failed: ${JSON.stringify(result)}`);
  if (!result.ok) throw new Error("unreachable");
  return result.id;
}

async function stepIdForKey(key: string): Promise<string> {
  const [step] = await db
    .select({ id: workflowSteps.id })
    .from(workflowSteps)
    .where(and(eq(workflowSteps.workflowVersionId, matcherWorkflowVersionId), eq(workflowSteps.key, key)));
  assert.ok(step, `expected workflow_steps row for PAID_MATCHER/${key}`);
  return step!.id;
}

async function placeCaseAtStep(caseId: string, key: string) {
  const stepId = await stepIdForKey(key);
  await db.update(repairCases).set({ currentWorkflowStepId: stepId }).where(eq(repairCases.id, caseId));
}

describe("transitionWorkflow: approval-gated transitions", () => {
  test("12. REPAIR_INSPECTION-gated advance is blocked with APPROVAL_REQUIRED when no approval exists", async () => {
    const caseId = await createTestCase();
    await placeCaseAtStep(caseId, "power_on_test");

    const result = await transitionWorkflow(caseId, 1, "STEP_ADVANCED", engineerId, null);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "APPROVAL_REQUIRED");
  });

  test("REPAIR_INSPECTION-gated advance is blocked with APPROVAL_REQUIRED when the request was rejected", async () => {
    const caseId = await createTestCase();
    await placeCaseAtStep(caseId, "power_on_test");
    await requestRepairCaseApproval(caseId, "REPAIR_INSPECTION", engineerId, null);
    await decideRepairCaseApproval(caseId, "REPAIR_INSPECTION", "REJECTED", adminId, "재점검 필요");

    const result = await transitionWorkflow(caseId, 1, "STEP_ADVANCED", engineerId, null);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "APPROVAL_REQUIRED");
  });

  test("13. REPAIR_INSPECTION-gated advance succeeds once a valid APPROVED approval exists", async () => {
    const caseId = await createTestCase();
    await placeCaseAtStep(caseId, "power_on_test");
    await requestRepairCaseApproval(caseId, "REPAIR_INSPECTION", engineerId, null);
    const decision = await decideRepairCaseApproval(caseId, "REPAIR_INSPECTION", "APPROVED", adminId, null);
    assert.equal(decision.ok, true);

    const result = await transitionWorkflow(caseId, 1, "STEP_ADVANCED", engineerId, null);
    assert.equal(result.ok, true, `transition failed: ${JSON.stringify(result)}`);
    if (!result.ok) return;
    assert.equal(result.version, 2);
    assert.equal(result.currentWorkflowStepKey, "waiting_kyosan_shipment_approval");
  });

  test("14. an approval requested before a material case edit is APPROVAL_STALE and blocks reuse", async () => {
    const caseId = await createTestCase();
    await placeCaseAtStep(caseId, "power_on_test");
    await requestRepairCaseApproval(caseId, "REPAIR_INSPECTION", engineerId, null);
    const decision = await decideRepairCaseApproval(caseId, "REPAIR_INSPECTION", "APPROVED", adminId, null);
    assert.equal(decision.ok, true);

    // Arrange-only: simulate a material edit to the case bumping its
    // version, independent of the approval that was granted against
    // version 1 — mirrors what update-repair-case.ts's Server Action does
    // to repair_cases.version on every field edit.
    await db
      .update(repairCases)
      .set({ version: sql`${repairCases.version} + 1` })
      .where(eq(repairCases.id, caseId));

    const result = await transitionWorkflow(caseId, 2, "STEP_ADVANCED", engineerId, null);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "APPROVAL_STALE");
  });

  test("15/16/17. FINAL_SHIPMENT-gated SHIPMENT_COMPLETED sets actualShipmentDate/isLocked, writes history, preserves approvals", async () => {
    const caseId = await createTestCase();
    await placeCaseAtStep(caseId, "waiting_shipment");

    await requestRepairCaseApproval(caseId, "REPAIR_INSPECTION", engineerId, null);
    const inspectionDecision = await decideRepairCaseApproval(caseId, "REPAIR_INSPECTION", "APPROVED", adminId, null);
    assert.equal(inspectionDecision.ok, true);

    const shipmentRequest = await requestRepairCaseApproval(caseId, "FINAL_SHIPMENT", engineerId, null);
    assert.equal(shipmentRequest.ok, true, `shipment request failed: ${JSON.stringify(shipmentRequest)}`);
    const shipmentDecision = await decideRepairCaseApproval(caseId, "FINAL_SHIPMENT", "APPROVED", representativeId, null);
    assert.equal(shipmentDecision.ok, true, `shipment decision failed: ${JSON.stringify(shipmentDecision)}`);

    const result = await transitionWorkflow(caseId, 1, "SHIPMENT_COMPLETED", representativeId, "출하 완료 메모");
    assert.equal(result.ok, true, `shipment completion failed: ${JSON.stringify(result)}`);
    if (!result.ok) return;
    assert.equal(result.currentWorkflowStepKey, "shipment_completed");

    const [row] = await db.select().from(repairCases).where(eq(repairCases.id, caseId));
    assert.ok(row);
    assert.equal(row!.isLocked, true);
    assert.ok(row!.actualShipmentDate, "actualShipmentDate must be set on shipment completion");
    assert.equal(row!.version, 2);

    const historyRows = await db
      .select()
      .from(statusChangeHistories)
      .where(eq(statusChangeHistories.repairCaseId, caseId));
    assert.equal(historyRows.filter((h) => h.actionType === "SHIPMENT_COMPLETED").length, 1);

    const approvalRows = await db
      .select()
      .from(repairCaseApprovals)
      .where(eq(repairCaseApprovals.repairCaseId, caseId));
    assert.equal(approvalRows.length, 2, "both approval rows (inspection + shipment) must be preserved, not deleted");
    assert.ok(approvalRows.every((r) => r.status === "APPROVED"));

    // 18. Locked case blocks further transitions.
    const blocked = await transitionWorkflow(caseId, 2, "STEP_ADVANCED", engineerId, null);
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.equal(blocked.code, "CASE_LOCKED");
  });

  /**
   * ──────────────────────────────────────────────────────────────────────
   * 🔴 승인의 **「썼다」 표시**(`consumed_at`) — 2026-12-16
   * ──────────────────────────────────────────────────────────────────────
   * 그 전에는 「같은 승인을 두 번 쓰지 못하게」를 **곁다리로** 지켰다: 전이가 늘
   * `repair_cases.version` 을 올리므로 같은 승인이 다음 순간 STALE 로 읽혔다.
   *
   * 🔴 그 곁다리 때문에 **작업 단계가 움직였다는 이유만으로도** 승인이 무효가
   * 됐고, 그것이 사용자가 고쳐 달라고 한 바로 그 증상이다. 재사용 방지를
   * `consumed_at` 으로 **떼어 내야** version 쪽을 풀 수 있다.
   *
   * 🔵 그래서 아래 셋은 **version 이 따라 오르기 시작한 뒤에도** 재사용이 막혀
   * 있는지를 미리 박아 두는 자리다.
   */
  test("19. 승인을 쓴 전이는 그 승인 행에 「썼다」를 찍는다", async () => {
    const caseId = await createTestCase();
    await placeCaseAtStep(caseId, "power_on_test");
    await requestRepairCaseApproval(caseId, "REPAIR_INSPECTION", engineerId, null);
    const decision = await decideRepairCaseApproval(caseId, "REPAIR_INSPECTION", "APPROVED", adminId, null);
    assert.equal(decision.ok, true);

    const [beforeRow] = await db
      .select({ consumedAt: repairCaseApprovals.consumedAt })
      .from(repairCaseApprovals)
      .where(eq(repairCaseApprovals.repairCaseId, caseId));
    assert.equal(beforeRow?.consumedAt, null, "승인이 나기만 해서는 아직 쓰인 것이 아니다");

    const result = await transitionWorkflow(caseId, 1, "STEP_ADVANCED", engineerId, null);
    assert.equal(result.ok, true, `advance failed: ${JSON.stringify(result)}`);

    const [afterRow] = await db
      .select({ consumedAt: repairCaseApprovals.consumedAt, status: repairCaseApprovals.status })
      .from(repairCaseApprovals)
      .where(eq(repairCaseApprovals.repairCaseId, caseId));
    assert.ok(afterRow?.consumedAt instanceof Date, "전이가 성공하면 「썼다」가 찍혀야 한다");
    assert.equal(afterRow?.status, "APPROVED", "「썼다」는 결재 상태를 바꾸지 않는다");
  });

  test("20. 승인이 필요 없는 전이는 어느 승인에도 「썼다」를 안 찍는다", async () => {
    const caseId = await createTestCase();
    await placeCaseAtStep(caseId, "power_on_test");
    await requestRepairCaseApproval(caseId, "REPAIR_INSPECTION", engineerId, null);
    const decision = await decideRepairCaseApproval(caseId, "REPAIR_INSPECTION", "APPROVED", adminId, null);
    assert.equal(decision.ok, true);

    // 🔵 되돌리기(STEP_RETURNED)는 전이표에 승인이 안 걸려 있다. 승인을 받아 둔
    //    건에서 그 전이를 밟아도 승인은 **쓰이지 않은 채로** 남아야 한다 —
    //    안 그러면 되돌리기 한 번에 승인이 사라진다.
    const result = await transitionWorkflow(caseId, 1, "STEP_RETURNED", engineerId, "되돌리기 사유");
    assert.equal(result.ok, true, `return failed: ${JSON.stringify(result)}`);

    const [row] = await db
      .select({ consumedAt: repairCaseApprovals.consumedAt })
      .from(repairCaseApprovals)
      .where(eq(repairCaseApprovals.repairCaseId, caseId));
    assert.equal(row?.consumedAt, null, "승인을 안 쓴 전이는 「썼다」를 찍지 않는다");
  });

  test("21. 🔴 이미 쓴 승인은 version 을 맞춰 놓아도 다시 쓸 수 없다", async () => {
    const caseId = await createTestCase();
    await placeCaseAtStep(caseId, "power_on_test");
    await requestRepairCaseApproval(caseId, "REPAIR_INSPECTION", engineerId, null);
    const decision = await decideRepairCaseApproval(caseId, "REPAIR_INSPECTION", "APPROVED", adminId, null);
    assert.equal(decision.ok, true);

    const first = await transitionWorkflow(caseId, 1, "STEP_ADVANCED", engineerId, null);
    assert.equal(first.ok, true, `first advance failed: ${JSON.stringify(first)}`);

    // Arrange-only: 단계를 원래 자리로 되돌리고 승인의 version 을 **지금 값으로
    // 맞춘다** — 조각 2(version 따라 올리기)가 들어온 뒤의 세상을 미리 만든 것이다.
    // 🔴 그 세상에서도 재사용이 막혀야 한다. 막는 것은 오직 `consumed_at` 이다.
    await placeCaseAtStep(caseId, "power_on_test");
    const [caseRow] = await db
      .select({ version: repairCases.version })
      .from(repairCases)
      .where(eq(repairCases.id, caseId));
    assert.ok(caseRow);
    await db
      .update(repairCaseApprovals)
      .set({ repairCaseVersionAtRequest: caseRow!.version })
      .where(eq(repairCaseApprovals.repairCaseId, caseId));

    const second = await transitionWorkflow(caseId, caseRow!.version, "STEP_ADVANCED", engineerId, null);
    assert.equal(second.ok, false, "이미 쓴 승인으로 또 전이되면 안 된다");
    if (!second.ok) {
      assert.equal(second.code, "APPROVAL_STALE");
      assert.match(
        second.message,
        /이미 사용/,
        "「내용이 바뀌었다」가 아니라 「이미 썼다」로 말해야 한다 — 사람이 할 일이 다르다"
      );
    }
  });

  /**
   * ──────────────────────────────────────────────────────────────────────
   * 🔴 **사용자가 겪은 증상 그대로** — 2026-12-16
   * ──────────────────────────────────────────────────────────────────────
   * 「승인 중에 작업 단계가 바뀌어도 승인을 다시 받거나, 이미 승인 받은 것을
   * 다시 승인받아야 하지 않도록 해줘.」
   *
   * 🔴 아래 둘이 그 문장의 **두 쪽**이다. 22 는 「이미 받은 것」, 23 은
   * 「승인 중」이다. 둘 다 고치기 전에는 실패했다.
   */
  test("22. 🔴 검수 승인을 받고 단계를 진행해도 출하 승인 요청이 막히지 않는다", async () => {
    const caseId = await createTestCase();
    await placeCaseAtStep(caseId, "power_on_test");
    await requestRepairCaseApproval(caseId, "REPAIR_INSPECTION", engineerId, null);
    const decision = await decideRepairCaseApproval(caseId, "REPAIR_INSPECTION", "APPROVED", adminId, null);
    assert.equal(decision.ok, true);

    // 🔴 **여기가 전에 깨지던 자리다.** 이 전이가 version 을 올려, 방금 받은
    //    검수 승인이 곧바로 STALE 이 됐다.
    const advanced = await transitionWorkflow(caseId, 1, "STEP_ADVANCED", engineerId, null);
    assert.equal(advanced.ok, true, `advance failed: ${JSON.stringify(advanced)}`);

    // 출하 승인 요청의 사전 조건은 「검수 승인이 났고 그 뒤로 건이 안 바뀌었는가」다
    // (repair-case-approvals.ts). 단계를 진행한 것은 「건이 바뀐 것」이 아니다.
    await placeCaseAtStep(caseId, "waiting_shipment");
    const shipmentRequest = await requestRepairCaseApproval(caseId, "FINAL_SHIPMENT", engineerId, null);
    assert.equal(
      shipmentRequest.ok,
      true,
      `단계를 진행했다는 이유로 출하 승인 요청이 막히면 안 된다: ${JSON.stringify(shipmentRequest)}`
    );
  });

  test("23. 🔴 승인을 기다리는 사이 단계가 바뀌어도, 난 승인을 바로 쓸 수 있다", async () => {
    const caseId = await createTestCase();
    await placeCaseAtStep(caseId, "power_on_test");
    const request = await requestRepairCaseApproval(caseId, "REPAIR_INSPECTION", engineerId, null);
    assert.equal(request.ok, true);

    // 🔴 **승인이 아직 안 난 사이에** 단계가 움직인다. 전에는 이 한 번으로
    //    요청 당시 version 이 뒤처져, 결재자가 승인한 **바로 그 순간 이미 무효**였다.
    //    🔵 여기서는 승인이 필요 없는 되돌리기로 단계를 움직인다 — 승인 게이트를
    //       지나지 않고 version 만 오르는, 가장 순수한 모양이다.
    const moved = await transitionWorkflow(caseId, 1, "STEP_RETURNED", engineerId, "되돌리기 사유");
    assert.equal(moved.ok, true, `return failed: ${JSON.stringify(moved)}`);

    const [afterMove] = await db
      .select({
        versionAtRequest: repairCaseApprovals.repairCaseVersionAtRequest,
        status: repairCaseApprovals.status,
      })
      .from(repairCaseApprovals)
      .where(eq(repairCaseApprovals.repairCaseId, caseId));
    const [caseRow] = await db
      .select({ version: repairCases.version })
      .from(repairCases)
      .where(eq(repairCases.id, caseId));
    assert.equal(afterMove?.status, "REQUESTED", "아직 대기 중이다");
    assert.equal(
      afterMove?.versionAtRequest,
      caseRow?.version,
      "대기 중인 요청의 version 이 따라 올라가야 한다 — 안 그러면 승인되자마자 무효다"
    );

    // 이제 결재한다. 그리고 **곧바로** 쓸 수 있어야 한다.
    await placeCaseAtStep(caseId, "power_on_test");
    const decision = await decideRepairCaseApproval(caseId, "REPAIR_INSPECTION", "APPROVED", adminId, null);
    assert.equal(decision.ok, true);

    const [current] = await db
      .select({ version: repairCases.version })
      .from(repairCases)
      .where(eq(repairCases.id, caseId));
    const advanced = await transitionWorkflow(caseId, current!.version, "STEP_ADVANCED", engineerId, null);
    assert.equal(
      advanced.ok,
      true,
      `기다리는 사이 단계가 바뀌었다는 이유로 승인이 무효가 되면 안 된다: ${JSON.stringify(advanced)}`
    );
  });
});
