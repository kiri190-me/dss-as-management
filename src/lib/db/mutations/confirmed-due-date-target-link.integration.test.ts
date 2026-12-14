import "../../../../scripts/load-env";

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, like } from "drizzle-orm";

import { db, pgClient } from "../connection";
import {
  customers,
  domesticOrderDueDates,
  domesticOrders,
  products,
  repairCaseIntakeSequences,
  repairCases,
  users,
} from "../schema";
import { createDomesticOrder, setDomesticOrderDueDateRowConfirmation } from "./domestic-orders";
import { createRepairCase } from "./repair-cases";
import {
  INTERNAL_TARGET_BLOCKED_BY_RECEIVED_AT_MESSAGE,
  INTERNAL_TARGET_NOT_LINKED_MESSAGE,
} from "@/lib/domain/confirmed-due-date-target-link";
import type { DomesticOrderFields } from "@/lib/validation/domestic-order-input";
import type { ValidatedCreateRepairCaseInput } from "@/lib/validation/repair-case-input";

/**
 * ============================================================================
 * 🔴 **[납기일 확정] → 수리 건 `사내 목표 완료일`** — DB 에 정말 그렇게 쓰이는가
 * ============================================================================
 * 쓰는 분 요구 원문(2026-12-14): 「내자정리에서 **납기일 확정**을 누르면 수리건 상세의
 * **[사내 목표 완료일]**도 그 확정된 날짜가 되도록 해 줘.」
 *
 * 갈림(언제 쓰고 언제 멈추는가)은 순수 함수 한 벌이 가지고 unit 쪽 시험이 전부 보므로
 * (domain/confirmed-due-date-target-link.test.ts), 여기서는 **진짜 DB 위에서만 잴 수
 * 있는 것**을 본다:
 *
 *  ① 🔴 **확정하면 그 날짜가 들어간다** — 그리고 🔴 **수리 건의 version 까지 오른다**
 *     (안 오르면 열려 있던 수리 건 상세가 낡은 값으로 방금 적은 날짜를 되돌린다).
 *  ② 🔴 **이미 값이 있어도 덮는다.** 🔴 **이 파일에서 가장 중요한 한 줄이다** —
 *     선례 둘(출하 완료 전이 · 회차 [완료 처리])은 「빈 칸에만」인데 이 조각은 **일부러
 *     다르다**(2026-12-14 운영 실측: 확정된 수리 건 18건이 전부 이미 차 있었다).
 *     이 시험이 없으면 다음 사람이 선례를 보고 「빈 칸에만」으로 되돌리고, 그러면 이
 *     기능은 **오류 한 줄 없이** 운영의 모든 건에서 아무 일도 하지 않는다.
 *  ③ 🔴 **확정이 여럿이면 안 쓰고 사람에게 알린다** — 그리고 🔵 **그 앞에 짝**이 있다:
 *     줄이 여럿이어도 **확정이 하나뿐일 때는 쓴다**. 짝이 없으면 「줄이 여럿이면 무조건
 *     안 쓴다」는 구현이 그대로 통과한다.
 *  ④ 🔴 **[확정 해제]는 아무것도 안 쓴다 — 지우지도 않는다.** 지우면 사람이 원래
 *     쓰던 값까지 사라진다(쓰는 분 결정).
 *  ⑤ 🔵 **회차 0개인 줄에서 눌러 회차를 만들며 확정하는 갈래**도 같은 일을 한다 —
 *     그 길을 빠뜨리면 **빌려 온 날짜로 확정한 줄에서만** 목표 완료일이 안 바뀌고,
 *     그 다름은 화면 어디에도 안 적혀 있다.
 *  ⑥ 🔴 **인수일보다 이른 날짜는 안 들어간다** — 수리 건 저장이 날짜 넷에 거는 그
 *     잣대를 우회하지 않는다. 🔵 **같은 날은 통과한다**(짝).
 *  ⑦ 🔵 **기타건은 아무 일도 안 한다** — 맞출 수리 건이 없다. 그래도 확정은 찍힌다.
 *  ⑧ 🔵 **같은 날짜를 다시 확정하면 수리 건이 안 흔들린다**(version 이 안 오른다) —
 *     끊긴 요청을 다시 보내도 안전하다는 그 성질이 이 묶기에서도 그대로다.
 *
 * ── 🔴 「확정이 여럿」은 **분할 발주로만** 만들어진다 ────────────────────
 * 수리 건이 붙은 줄에는 납기요청일을 하나만 둘 수 있다
 * (domain/domestic-order-due-date-rows.ts 의 둘째 울타리). 그래서 ③ 의 표본은 **한 줄에
 * 회차 둘**이 아니라 **같은 건에 붙은 줄 둘**이다 — 이웃
 * queries/due-date-near-confirmation.integration.test.ts 가 같은 자리에서 같은 모양을
 * 쓴다. 🔵 한 줄에 회차가 여럿인 기타건에는 맞출 수리 건이 애초에 없다.
 *
 * ── 격리 규약 ────────────────────────────────────────────────────────────
 * 이 스위트만 쓰는 접수 월 "9507"(2026-12-14 실측 — 쓰는 시험이 없다), 고객사 접두사
 * "AS-TEST-TARGET-LINK-", 제품 모델 접두사 "TARGET-LINK-TEST-". 인수번호의 연월은
 * receivedAt 에서 나오므로 TEST_YEAR_MONTH 와 TEST_RECEIVED_AT 은 같은 달을 가리켜야
 * 한다. 만드는 내자 줄은 id 를 모아 두었다가 그대로 지운다(납기요청일 행은 CASCADE).
 *
 * 🔴 **계정을 만들지 않는다** — 이웃 repair-case-due-date-confirmed-guard.integration
 * .test.ts 와 같이 이미 있는 승인된 엔지니어 하나를 빌려 쓴다. 이 파일은 인가를 재지
 * 않는다(그 관문은 domestic-order-due-date-confirmation.integration.test.ts ⑥ 이 잰다).
 *
 * 🔴 값은 전부 지어낸 것이다 — 실제 고객사·모델명은 한 글자도 쓰지 않는다.
 * ============================================================================
 */

const TEST_CUSTOMER_NAME_PREFIX = "AS-TEST-TARGET-LINK-";
const TEST_MODEL_PREFIX = "TARGET-LINK-TEST-";
const TEST_YEAR_MONTH = "9507";
const TEST_RECEIVED_AT = "2095-07-03";

/** 확정할 납기일. **이 날짜가 사내 목표 완료일에 들어가야 한다.** */
const DUE_1 = "2095-08-10";
/** 다른 줄의 납기일 — ③ 의 둘째 확정이 이 날짜를 들고 온다(그래서 안 들어가야 한다). */
const DUE_2 = "2095-09-20";
/**
 * 🔴 **이미 적혀 있는** 사내 목표 완료일. ② 의 핵심 — 확정 뒤에 이 값이 **남아 있으면
 * 실패**다. DUE_1 과 달라야 뜻이 있다.
 */
const EXISTING_TARGET = "2095-08-01";
/** 🔴 인수일보다 **하루 이른** 납기일. ⑥ 이 이 날짜로 막힌다. */
const EARLIER_THAN_RECEIVED = "2095-07-02";

let actorUserId: string;
let engineerId: string;
let customerId: string;
const createdOrderIds: string[] = [];

function baseCreateRepairCaseInput(overrides: {
  customerRequestedDueDate?: string | null;
  internalTargetShipmentDate?: string | null;
} = {}): ValidatedCreateRepairCaseInput {
  const suffix = randomUUID().slice(0, 8);
  return {
    workflowType: "PAID_MATCHER",
    billingType: "PAID",
    customerId,
    endUserId: null,
    assignedEngineerId: engineerId,
    receivedAt: TEST_RECEIVED_AT,
    customerRequestedDueDate: overrides.customerRequestedDueDate ?? null,
    internalTargetShipmentDate: overrides.internalTargetShipmentDate ?? null,
    modelName: `${TEST_MODEL_PREFIX}${suffix}`,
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

/** 전부 비어 있는 한 줄. 이 표에는 필수 칸이 하나도 없다. */
function emptyFields(): DomesticOrderFields {
  return {
    repairCaseId: null,
    quoteId: null,
    intakeNumberText: null,
    customerId: null,
    modelNameText: null,
    lotNumberText: null,
    serialNumberText: null,
    faultDescriptionText: null,
    displayOrder: null,
    purchaseOrderNumber: null,
    projectName: null,
    orderIssuedDate: null,
    dueDates: [],
    quoteIssuedDate: null,
    quoteNumber: null,
    progressNote: null,
    deliveredDate: null,
    deliveredBy: null,
    taxInvoiceDate: null,
    amountExcludingVat: null,
    paymentCompleted: false,
    japanRemittanceNote: null,
    historyNote: null,
    etcNote: null,
  };
}

function fields(overrides: Partial<DomesticOrderFields> = {}): DomesticOrderFields {
  return { ...emptyFields(), ...overrides };
}

/** 납기요청일 한 줄. 보내는 모양은 네 칸이다(확정도 완료도 여기 없다). */
function dueDateInput(dueDate: string) {
  return { dueDate, note: null, deliveredDate: null, deliveredBy: null };
}

async function createCase(
  overrides: {
    customerRequestedDueDate?: string | null;
    internalTargetShipmentDate?: string | null;
  } = {}
): Promise<string> {
  const result = await createRepairCase(baseCreateRepairCaseInput(overrides));
  assert.equal(result.ok, true, `접수 건 만들기 실패: ${JSON.stringify(result)}`);
  if (!result.ok) throw new Error("unreachable");
  return result.id;
}

async function createOrder(overrides: Partial<DomesticOrderFields> = {}) {
  const result = await createDomesticOrder({ fields: fields(overrides), actorUserId });
  assert.equal(result.ok, true, `내자 줄 만들기 실패: ${JSON.stringify(result)}`);
  if (!result.ok) throw new Error("unreachable");
  createdOrderIds.push(result.id);
  return { id: result.id, version: result.version };
}

/** 조회 매퍼를 거치지 않은 **DB 그대로의 건**. 대조는 언제나 이 값으로 한다. */
async function readCase(id: string) {
  const [row] = await db
    .select({
      internalTargetShipmentDate: repairCases.internalTargetShipmentDate,
      customerRequestedDueDate: repairCases.customerRequestedDueDate,
      version: repairCases.version,
    })
    .from(repairCases)
    .where(eq(repairCases.id, id));
  return row;
}

/** 그 줄의 회차들 — 차례대로, 확정 두 칸까지. */
async function readRows(orderId: string) {
  return db
    .select({
      displayOrder: domesticOrderDueDates.displayOrder,
      dueDate: domesticOrderDueDates.dueDate,
      confirmedAt: domesticOrderDueDates.confirmedAt,
    })
    .from(domesticOrderDueDates)
    .where(eq(domesticOrderDueDates.domesticOrderId, orderId))
    .orderBy(asc(domesticOrderDueDates.displayOrder));
}

/**
 * 그 회차의 확정을 찍거나 푼다. 🔴 **성공을 여기서 못 박는다** — 밑자락이 안 깔리면
 * 아래 단언들이 전부 공짜로 통과한다.
 */
async function setConfirmation(
  order: { id: string; version: number },
  rowOrder: number,
  confirmed: boolean
) {
  const result = await setDomesticOrderDueDateRowConfirmation({
    id: order.id,
    expectedVersion: order.version,
    dueDateRowOrder: rowOrder,
    confirmed,
    actorUserId,
  });
  assert.equal(
    result.ok,
    true,
    `확정 ${confirmed ? "찍기" : "풀기"} 실패(${rowOrder}차): ${JSON.stringify(result)}`
  );
  if (!result.ok) throw new Error("unreachable");
  return result;
}

before(async () => {
  const [engineer] = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.role, "AS_ENGINEER"),
        eq(users.approvalStatus, "APPROVED"),
        eq(users.isDeleted, false)
      )
    )
    .limit(1);
  assert.ok(engineer, "전제가 깨졌다: 시험 DB 에 승인된 AS_ENGINEER 가 없다");
  engineerId = engineer.id;
  // created_by/updated_by 는 users 를 RESTRICT 로 가리킨다 — 실재하는 계정이어야 한다.
  actorUserId = engineer.id;

  const [customer] = await db
    .insert(customers)
    .values({ name: `${TEST_CUSTOMER_NAME_PREFIX}${randomUUID().slice(0, 8)}` })
    .returning({ id: customers.id });
  customerId = customer.id;
});

after(async () => {
  if (createdOrderIds.length > 0) {
    // 납기요청일 행은 ON DELETE CASCADE 라 따라 사라진다.
    await db.delete(domesticOrders).where(inArray(domesticOrders.id, createdOrderIds));
  }
  await db.delete(repairCases).where(like(repairCases.intakeNumber, `D${TEST_YEAR_MONTH}%`));
  await db.delete(products).where(like(products.modelName, `${TEST_MODEL_PREFIX}%`));
  await db
    .delete(repairCaseIntakeSequences)
    .where(eq(repairCaseIntakeSequences.yearMonth, TEST_YEAR_MONTH));
  await db.delete(customers).where(like(customers.name, `${TEST_CUSTOMER_NAME_PREFIX}%`));
  await pgClient.end({ timeout: 5 });
});

test("🔴 밑자락 점검 — 날짜 넷이 서로 다른 뜻을 가진다", () => {
  // 이 못이 없으면 아래 「덮였다」·「막혔다」가 날짜를 잘못 적은 채로 통과한다.
  assert.ok(EARLIER_THAN_RECEIVED < TEST_RECEIVED_AT, "⑥ 이 잴 날짜가 인수일보다 이르지 않다");
  assert.ok(TEST_RECEIVED_AT < EXISTING_TARGET, "밑자락의 목표 완료일이 인수일보다 이르다");
  assert.notEqual(EXISTING_TARGET, DUE_1, "② 가 「덮였다」를 가를 수 없다 — 두 날짜가 같다");
  assert.notEqual(DUE_1, DUE_2, "③ 이 「어느 날짜가 들어갔나」를 가를 수 없다");
});

// ── ① 🔴 확정하면 그 날짜가 들어간다 ──────────────────────────────────────

describe("① 🔴 확정하면 사내 목표 완료일이 그 날짜가 된다", () => {
  test("🔴 비어 있던 칸이 **확정한 날짜**로 차고, 수리 건의 version 도 오른다", async () => {
    const caseId = await createCase();
    const order = await createOrder({ repairCaseId: caseId, dueDates: [dueDateInput(DUE_1)] });
    const before = await readCase(caseId);
    // 전제 — 비어 있지 않으면 이 시험은 ② 를 재는 셈이 된다.
    assert.equal(before.internalTargetShipmentDate, null, "밑자락의 목표 완료일이 이미 차 있다");

    const result = await setConfirmation(order, 1, true);
    // 🔴 「맞췄다」가 결과에 실려 나온다 — 화면이 이 값으로 알림을 가른다.
    assert.deepEqual(result.internalTargetLink, { linked: true });

    const afterConfirm = await readCase(caseId);
    assert.equal(afterConfirm.internalTargetShipmentDate, DUE_1, "🔴 확정한 날짜가 안 들어갔다");
    assert.equal(
      afterConfirm.version,
      before.version + 1,
      "🔴 수리 건의 version 이 안 올랐다 — 열려 있던 상세가 낡은 값으로 이 날짜를 되돌린다"
    );
    // 🔵 **고객 요청 납기일은 안 건드린다** — 이 묶기는 칸 하나짜리다.
    assert.equal(afterConfirm.customerRequestedDueDate, before.customerRequestedDueDate);
    // 🔵 확정 자체도 제자리에 찍혔다(밑자락이 아니라 이 조작의 결과다).
    assert.notEqual((await readRows(order.id))[0].confirmedAt, null, "확정이 안 찍혔다");
  });
});

// ── ② 🔴 **덮어쓰기** — 이 파일에서 가장 중요한 자리 ──────────────────────

describe("② 🔴 이미 적힌 값도 덮는다 — 선례 둘과 일부러 다르다", () => {
  test("🔴 사람이 적어 둔 목표 완료일이 **확정한 날짜로 바뀐다**", async () => {
    // 🔴 이 시험이 없으면 다음 사람이 이웃(출하 완료 전이 · 회차 [완료 처리])을 보고
    //    「빈 칸에만 쓴다」로 되돌린다. 그러면 운영의 **모든 건**에서 이 단추는 아무
    //    일도 하지 않는다(2026-12-14 실측: 확정된 18건이 전부 이미 차 있었다).
    const caseId = await createCase({ internalTargetShipmentDate: EXISTING_TARGET });
    const order = await createOrder({ repairCaseId: caseId, dueDates: [dueDateInput(DUE_1)] });
    const before = await readCase(caseId);
    // 전제 — 값이 들어 있어야 「덮는다」가 뜻을 가진다.
    assert.equal(
      before.internalTargetShipmentDate,
      EXISTING_TARGET,
      "밑자락에 목표 완료일이 안 적혔다 — 이 시험은 아무것도 못 잰다"
    );

    const result = await setConfirmation(order, 1, true);
    assert.deepEqual(result.internalTargetLink, { linked: true });

    const afterConfirm = await readCase(caseId);
    assert.equal(
      afterConfirm.internalTargetShipmentDate,
      DUE_1,
      "🔴 이미 값이 있다고 멈췄다 — 「빈 칸에만」 규칙이 되살아났다"
    );
    assert.equal(afterConfirm.version, before.version + 1);
  });
});

// ── ③ 🔴 확정이 여럿이면 안 쓰고 알린다 ───────────────────────────────────

describe("③ 🔴 확정이 여럿이면 쓰지 않고 사람에게 알린다", () => {
  test("🔵 **짝이 먼저다** — 줄이 둘이어도 확정이 하나면 그대로 쓴다", async () => {
    // 🔴 이 짝이 없으면 「줄이 여럿이면 무조건 안 쓴다」는 구현이 아래 시험을 그대로
    //    통과한다. 분할 발주 건에서 한 줄만 확정하는 모양은 운영에 실제로 있다.
    const caseId = await createCase();
    const lineA = await createOrder({ repairCaseId: caseId, dueDates: [dueDateInput(DUE_1)] });
    await createOrder({ repairCaseId: caseId, dueDates: [dueDateInput(DUE_2)] });

    const result = await setConfirmation(lineA, 1, true);
    assert.deepEqual(result.internalTargetLink, { linked: true });
    assert.equal(
      (await readCase(caseId)).internalTargetShipmentDate,
      DUE_1,
      "확정이 하나뿐인데 「줄이 여럿」이라고 멈췄다"
    );
  });

  test("🔴 **둘째 확정**은 쓰지 않고, 까닭을 결과에 실어 보낸다", async () => {
    const caseId = await createCase();
    const lineA = await createOrder({ repairCaseId: caseId, dueDates: [dueDateInput(DUE_1)] });
    const lineB = await createOrder({ repairCaseId: caseId, dueDates: [dueDateInput(DUE_2)] });
    await setConfirmation(lineA, 1, true);
    const afterFirst = await readCase(caseId);
    assert.equal(afterFirst.internalTargetShipmentDate, DUE_1, "밑자락이 안 깔렸다");

    const result = await setConfirmation(lineB, 1, true);
    // 🔴 **확정 자체는 된다** — 막는 것은 목표 완료일 하나다.
    assert.notEqual((await readRows(lineB.id))[0].confirmedAt, null, "둘째 확정이 거절됐다");
    // 🔴 글자를 여기서 다시 적지 않는다 — 베껴 적으면 문구를 다듬는 날 둘이 갈린다.
    assert.deepEqual(result.internalTargetLink, {
      linked: false,
      reason: "AMBIGUOUS",
      message: INTERNAL_TARGET_NOT_LINKED_MESSAGE,
    });
    // 🔴 그 글에 **셋**이 들어 있어야 한다: 확정은 됐다 · 무엇이 안 됐다 · 어디서 할까.
    assert.ok(
      INTERNAL_TARGET_NOT_LINKED_MESSAGE.includes("확정했습니다"),
      "확정이 성공했다는 사실을 안 말한다 — 사람은 조작이 실패한 줄 안다"
    );
    assert.ok(INTERNAL_TARGET_NOT_LINKED_MESSAGE.includes("사내 목표 완료일"));
    assert.ok(INTERNAL_TARGET_NOT_LINKED_MESSAGE.includes("수리 건 상세"));

    const afterSecond = await readCase(caseId);
    assert.equal(
      afterSecond.internalTargetShipmentDate,
      DUE_1,
      "🔴 둘째 확정이 목표 완료일을 덮었다 — 어느 날짜가 목표인지 사람만 아는 자리다"
    );
    assert.equal(afterSecond.version, afterFirst.version, "안 썼는데 version 이 올랐다");
  });
});

// ── ④ 🔴 [확정 해제]는 아무것도 안 쓴다 ───────────────────────────────────

describe("④ 🔴 확정을 풀어도 사내 목표 완료일은 그대로다", () => {
  test("🔴 **지우지 않는다** — 사람이 원래 쓰던 값까지 사라지면 안 된다", async () => {
    const caseId = await createCase();
    const order = await createOrder({ repairCaseId: caseId, dueDates: [dueDateInput(DUE_1)] });
    await setConfirmation(order, 1, true);
    const confirmed = await readCase(caseId);
    assert.equal(confirmed.internalTargetShipmentDate, DUE_1, "밑자락이 안 깔렸다");

    const released = await setConfirmation(order, 1, false);
    // 🔴 해제 갈래에서는 묶기를 **아예 묻지 않는다** — 결과에 실릴 것도 없다.
    assert.equal(released.internalTargetLink, undefined, "해제가 묶기를 깨웠다");

    const afterRelease = await readCase(caseId);
    assert.equal(
      afterRelease.internalTargetShipmentDate,
      DUE_1,
      "🔴 확정을 풀었더니 목표 완료일이 지워졌다"
    );
    assert.equal(afterRelease.version, confirmed.version, "해제가 수리 건을 건드렸다");
    // 🔵 확정 두 칸은 실제로 풀렸다(해제가 안 돌았는데 통과하는 것을 막는다).
    assert.equal((await readRows(order.id))[0].confirmedAt, null, "확정이 안 풀렸다");
  });

  test("🔴 해제가 **남은 회차의 날짜를 밀어 넣지도 않는다** — 묶기를 아예 안 깨운다", async () => {
    // 🔴 **바로 위 시험만으로는 「해제에서도 묶기를 부른다」가 안 잡힌다.** 줄이 하나인
    //    건에서는 풀고 나면 확정이 0이라 판정이 어차피 「할 일 없음」으로 끝나기
    //    때문이다. 🔴 **줄이 둘일 때 비로소 드러난다**: 2차 줄의 확정을 풀면 남는 확정이
    //    1차 하나라 모양이 **SINGLE 로 바뀌고**, 그때 묶기를 부르면 **방금 푼 그 줄의
    //    날짜**(DUE_2)가 목표 완료일에 써진다 — 확정한 적 없는 날짜가 들어가는 것이다.
    const caseId = await createCase();
    const lineA = await createOrder({ repairCaseId: caseId, dueDates: [dueDateInput(DUE_1)] });
    const lineB = await createOrder({ repairCaseId: caseId, dueDates: [dueDateInput(DUE_2)] });
    await setConfirmation(lineA, 1, true);
    await setConfirmation(lineB, 1, true); // 여기서는 모호해서 안 써진다(③).
    const before = await readCase(caseId);
    assert.equal(before.internalTargetShipmentDate, DUE_1, "밑자락이 안 깔렸다");

    const released = await setConfirmation(lineB, 1, false);
    assert.equal(released.internalTargetLink, undefined, "해제가 묶기를 깨웠다");

    const afterRelease = await readCase(caseId);
    assert.equal(
      afterRelease.internalTargetShipmentDate,
      DUE_1,
      "🔴 해제가 **방금 푼 회차의 날짜**를 목표 완료일에 적었다 — 확정한 적 없는 날짜다"
    );
    assert.equal(afterRelease.version, before.version, "해제가 수리 건을 고쳤다");
  });
});

// ── ⑤ 🔵 회차 0개인 줄 — 만들면서 확정하는 갈래 ───────────────────────────

describe("⑤ 🔵 빌려 온 날짜에서 확정해도 같은 일이 일어난다", () => {
  test("🔴 회차가 생기고, **그 날짜가 목표 완료일을 덮는다**", async () => {
    // 🔴 이 길을 빠뜨리면 **빌려 온 날짜로 확정한 줄에서만** 목표 완료일이 안 바뀐다.
    const caseId = await createCase({
      customerRequestedDueDate: DUE_1,
      internalTargetShipmentDate: EXISTING_TARGET,
    });
    const order = await createOrder({ repairCaseId: caseId, dueDates: [] });
    const before = await readCase(caseId);
    assert.equal((await readRows(order.id)).length, 0, "밑자락에 이미 회차가 있다");
    assert.equal(before.internalTargetShipmentDate, EXISTING_TARGET, "밑자락이 안 깔렸다");

    const result = await setConfirmation(order, 1, true);
    assert.deepEqual(result.internalTargetLink, { linked: true });

    const rows = await readRows(order.id);
    assert.equal(rows.length, 1, "회차가 생기지 않았다");
    assert.equal(rows[0].dueDate, DUE_1, "생긴 회차의 날짜가 수리 건의 값과 다르다");
    const afterConfirm = await readCase(caseId);
    assert.equal(
      afterConfirm.internalTargetShipmentDate,
      DUE_1,
      "🔴 회차를 만드는 갈래에 묶기가 빠졌다"
    );
    assert.equal(afterConfirm.version, before.version + 1);
    // 🔵 고객 요청 납기일은 그대로다 — 넣은 값이 그 칸의 값 그대로라 고칠 것이 없다.
    assert.equal(afterConfirm.customerRequestedDueDate, DUE_1);
  });
});

// ── ⑥ 🔴 인수일 잣대 ──────────────────────────────────────────────────────

describe("⑥ 🔴 인수일보다 이른 날짜는 밀어 넣지 않는다", () => {
  test("🔴 확정은 되고, 목표 완료일은 그대로이며, 까닭이 결과에 실린다", async () => {
    // 🔴 내자 납기요청일에는 인수일 잣대가 없어 **이 모양이 실제로 만들어진다**.
    //    우회하면 사람이 수리 건 상세에서는 적을 수 없는 날짜가 이 단추로 들어간다.
    const caseId = await createCase({ internalTargetShipmentDate: EXISTING_TARGET });
    const order = await createOrder({
      repairCaseId: caseId,
      dueDates: [dueDateInput(EARLIER_THAN_RECEIVED)],
    });
    const before = await readCase(caseId);

    const result = await setConfirmation(order, 1, true);
    assert.notEqual((await readRows(order.id))[0].confirmedAt, null, "확정까지 거절됐다");
    assert.deepEqual(result.internalTargetLink, {
      linked: false,
      reason: "BLOCKED_BY_RECEIVED_AT",
      message: INTERNAL_TARGET_BLOCKED_BY_RECEIVED_AT_MESSAGE,
    });

    const afterConfirm = await readCase(caseId);
    assert.equal(
      afterConfirm.internalTargetShipmentDate,
      EXISTING_TARGET,
      "🔴 인수일보다 이른 날짜가 들어갔다 — 수리 건 저장이 막아 둔 문을 뒤로 열었다"
    );
    assert.equal(afterConfirm.version, before.version, "안 썼는데 version 이 올랐다");
  });

  test("🔵 **인수일과 같은 날은 통과한다** — 잣대가 '이르지 않으면 된다'이기 때문이다", async () => {
    // 🔴 짝이 없으면 「인수일보다 뒤여야 한다」로 한 칸 좁힌 구현도 위 시험을 통과한다.
    const caseId = await createCase();
    const order = await createOrder({
      repairCaseId: caseId,
      dueDates: [dueDateInput(TEST_RECEIVED_AT)],
    });

    const result = await setConfirmation(order, 1, true);
    assert.deepEqual(result.internalTargetLink, { linked: true });
    assert.equal(
      (await readCase(caseId)).internalTargetShipmentDate,
      TEST_RECEIVED_AT,
      "인수일과 같은 날짜가 막혔다"
    );
  });
});

// ── ⑦ 🔵 기타건 · ⑧ 🔵 같은 날짜를 다시 ───────────────────────────────────

describe("⑦⑧ 🔵 할 일이 없는 자리 — 확정은 그대로 찍힌다", () => {
  test("🔵 **기타건**(수리 건이 안 붙은 줄)에서는 아무 일도 안 일어난다", async () => {
    const order = await createOrder({ dueDates: [dueDateInput(DUE_1)] });
    const result = await setConfirmation(order, 1, true);
    assert.equal(result.internalTargetLink, undefined, "맞출 수리 건이 없는데 결과가 실렸다");
    assert.notEqual((await readRows(order.id))[0].confirmedAt, null, "기타건의 확정이 막혔다");
  });

  test("🔵 **같은 날짜를 다시 확정**해도 수리 건은 안 흔들린다 — 끊긴 요청을 다시 보내도 안전하다", async () => {
    const caseId = await createCase();
    const order = await createOrder({ repairCaseId: caseId, dueDates: [dueDateInput(DUE_1)] });
    await setConfirmation(order, 1, true);
    const afterFirst = await readCase(caseId);
    assert.equal(afterFirst.internalTargetShipmentDate, DUE_1, "밑자락이 안 깔렸다");

    // 확정은 줄의 version 을 안 올리므로 같은 값을 그대로 쓴다.
    const again = await setConfirmation(order, 1, true);
    assert.equal(again.internalTargetLink, undefined, "같은 날짜인데 묶기가 다시 돌았다");

    const afterSecond = await readCase(caseId);
    assert.equal(afterSecond.internalTargetShipmentDate, DUE_1);
    assert.equal(
      afterSecond.version,
      afterFirst.version,
      "같은 날짜를 다시 써서 수리 건의 version 이 올랐다 — 열려 있던 상세가 까닭 없이 막힌다"
    );
  });
});
