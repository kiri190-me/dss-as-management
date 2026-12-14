import "../../../../scripts/load-env";

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, like } from "drizzle-orm";

import { db, pgClient } from "../connection";
import {
  customerStatusOptions,
  customers,
  products,
  repairCaseCustomerStatus,
  repairCaseIntakeSequences,
  repairCases,
  users,
} from "../schema";
import { createRepairCase } from "../mutations/repair-cases";
import { setCustomerStatuses } from "../mutations/customer-portal";
import { listPortalItemsForCustomer } from "./customer-portal";
import { buildPortalExportRow, type PortalExportCell } from "@/lib/domain/customer-portal-export";
import { findPortalFormById, type CustomerPortalForm } from "@/lib/domain/customer-portal-forms";
import type { ValidatedCreateRepairCaseInput } from "@/lib/validation/repair-case-input";

/**
 * ============================================================================
 * 「고객 안내 현황」 — **사내 목표 완료일**이 실리고, 네 상태에서는 비고로 나간다
 * ============================================================================
 * 쓰는 분의 개선요청(2026-12-14): 「고객 안내 현황의 진행 상황이 네 가지 중 하나면
 * 그 건의 사내 목표 완료일을 비고란에 적어 달라」.
 *
 * 이 파일은 **같은 날 두 조각**을 함께 지킨다:
 *   · 앞 조각 — 조회가 그 값을 **싣는다**(①②③).
 *   · 뒤 조각 — 네 상태의 줄에서 **비고 칸에 한 줄로 붙어 나간다**(④⑤⑥⑦).
 *     문구는 쓰는 분이 정한 `목표 완료일 : YYYY-MM-DD` 이고, 판정과 합치기는
 *     domain/customer-portal-target-date-note.ts 한 곳이 한다.
 *
 * ── 🔴 왜 이 시험이 핵심인가 ────────────────────────────────────────────
 * 앞 조각을 쓸 때는 그 값을 **아무도 그리지 않았다.** 매핑이 빠지거나 엉뚱한 칸이
 * 실려도 화면에 아무 일도 일어나지 않고 오류 한 줄 나지 않는다. 지금은 그리는
 * 자리가 생겼지만 **여전히 조용히 멈출 수 있다** — 날짜가 안 실리면 비고에 줄이
 * 안 붙을 뿐이고, 「안 적힌 건이 흔한」 칸이라 사람 눈에는 그냥 빈 건으로 보인다.
 *
 * ── 🔴 왜 단위 시험으로는 못 재는가 ─────────────────────────────────────
 * 이 조회는 제 질의를 더 쏘지 않고 **접수 건 조회가 싣고 온 값**을 그대로 옮긴다
 * (queries/repair-cases.ts 의 selectRepairCaseJoin → mappers/repair-case.ts).
 * 그 배선 중 어느 한 마디가 끊겨도 가짜 객체로는 알 수 없다 — 끊기면 `undefined` 가
 * 되는데, 「비어 있는 건이 흔한」 칸이라 사람 눈에는 그냥 안 적힌 건으로 보인다.
 *
 * ── 여기서 못 박는 일곱 ─────────────────────────────────────────────────
 *  ① 적혀 있으면 **그 날짜 그대로** 실린다(변환하지 않는다).
 *  ② 🔴 **이웃 날짜 칸이 아니다.** 표본 한 건에 날짜를 다섯 개 서로 다르게 박아
 *     둔다 — 인수일 · 고객 요청 납기일 · 사내 목표 **검수** 완료일 · 사내 목표
 *     완료일 · 실제 출하일. 하나라도 같은 값이면 엉뚱한 칸을 싣는 구현도 통과한다.
 *  ③ 🔴 **비어 있으면 `null` 이다** — `undefined` 도 빈 글자도 아니다. 매핑 한 줄이
 *     빠지면 `undefined` 가 되므로, 이 단언이 그 구멍을 문다(assert/strict 다).
 *  ④ 🔴 **열로는 안 나간다.** 엑셀은 양식이 고른 열만 적고(domain/customer-portal-forms.ts
 *     의 PortalSystemField) 이 칸은 그 목록에 없다. 상태를 안 정한 줄에서는 비고도
 *     안 바뀌므로 그 줄의 **어느 칸에도** 날짜가 없다. 🔵 그 사실을 **조회가 실제로
 *     낸 줄**로 잰다 — 가짜 객체로 재면 진짜 줄의 모양이 달라진 날을 놓친다.
 *  ⑤ 🔴 **네 상태의 줄에서는 비고 칸에 붙는다** — 사람이 친 글 **뒤**에 줄바꿈으로.
 *     🔵 상태와 비고를 **진짜 저장 길**(mutations 의 setCustomerStatuses)로 넣고
 *     재므로, 화면이 실제로 만드는 줄과 같은 모양이다.
 *  ⑥ 🔴 **DB 의 비고는 한 글자도 안 바뀐다.** 합치는 일은 내보낼 때만 일어난다 —
 *     저장해 두면 날짜를 고쳐도 옛 날짜가 남고, 사람이 지워도 다시 써 넣는다.
 *     🔵 앞 조각의 「비고를 건드리지 않는다」가 이 단언으로 이어진다(지우지 않았다).
 *  ⑦ 🔴 **날짜가 없으면 꼬리표도 없고, 네 상태 밖이면 안 붙는다** — 진짜 줄로.
 *
 * ── 🔵 왜 listPortalItemsForForm 이 아니라 고객사 하나인가 ───────────────
 * 값을 싣는 일은 전부 listPortalItemsForCustomer 안에서 일어난다. 양식으로 부르면
 * 시험 DB 에 있는 남의 건까지 훑게 되고, 그중 견적발행일이 적힌 것이 있으면 조회가
 * **진짜 공유폴더를 뒤진다**(queries/repair-case-quote-numbers.ts 의
 * listArchiveQuoteNumbers). 시험이 바깥을 건드리는 길은 만들지 않는다. 🔵 이 파일이
 * 만드는 건에는 내자 줄이 아예 없으므로 그 관문을 지나지 않는다.
 *
 * 그래서 이 고객사에는 **양식을 붙이지 않는다**(`portal_form_id` 가 null). 이 조회는
 * 양식을 보지 않고, 양식이 없으면 이 줄들이 어느 양식 표에도 섞이지 않는다.
 *
 * ── 격리 규약 ────────────────────────────────────────────────────────────
 * 이 스위트만 쓰는 접수 월 "9210"(이웃 고객 안내 현황 시험이 9207 · 9208 · 9607 을
 * 쓴다), 고객사 접두사 "AS-TEST-PORTAL-TARGET-", 제품 모델 접두사
 * "PORTAL-TARGET-TEST-". 인수번호의 연월은 receivedAt 에서 나오므로
 * TEST_YEAR_MONTH 와 TEST_RECEIVED_AT 은 같은 달을 가리켜야 한다.
 *
 * 🔴 **고객 안내 상태만은 접두사를 못 붙인다.** 붙이는 판정이 그 글자 자체이기
 * 때문이다(「수리 중」). 그래서 **있으면 쓰고 없으면 만든다**(ensureStatusOption) —
 * 만든 것만 뒷정리에서 지운다. 남의 것을 지우면 그 시험이 다음 판에 깨진다.
 *
 * 🔴 디스크에는 아무것도 쓰지 않는다.
 * ============================================================================
 */

const TEST_CUSTOMER_NAME_PREFIX = "AS-TEST-PORTAL-TARGET-";
const TEST_MODEL_PREFIX = "PORTAL-TARGET-TEST-";
const TEST_YEAR_MONTH = "9210";
const TEST_RECEIVED_AT = "2092-10-05";

/**
 * 🔴 **다섯이 서로 다른 날짜여야 한다**(②). 한 건에 박아 두고, 조회가 그중 어느
 * 것을 집어 왔는지 **값만으로** 갈린다 — 이름이 비슷한 칸이 넷이다.
 */
const TARGET_SHIPMENT_DATE = "2092-11-11";
const INSPECTION_COMPLETION_DATE = "2092-10-19";
const REQUESTED_DUE_DATE = "2092-11-30";
const ACTUAL_SHIPMENT_DATE = "2092-12-24";

/** ⑤ 사람이 친 비고. 🔴 우리가 붙이는 줄은 **이 뒤**에 와야 한다. */
const HUMAN_NOTE = "부품 입고 대기 중";
/** 🔴 네 가지 중 하나(운영 실측 2026-12-14). 공백까지 운영 그대로다. */
const STATUS_WITH_TARGET_DATE = "수리 중";
/** 🔴 앞 셋 가운데 하나 — 붙으면 안 되는 쪽. */
const STATUS_WITHOUT_TARGET_DATE = "점검중";

let engineerId: string;
let customerId: string;

/** 🔴 뒷정리는 이 목록으로만 한다(이름으로 지우지 않는다). */
const createdCustomerIds: string[] = [];
/** 🔴 **이 시험이 만든 상태만** 지운다 — 이미 있던 것은 남의 것이다. */
const createdOptionIds: string[] = [];

/** ① 사내 목표 완료일이 적혀 있고, 이웃 날짜 칸도 전부 채워진 건. 🔴 상태는 없다(④). */
let filledCaseId: string;
/** ③⑦ 그 칸이 비어 있는 건. 네 상태 + 비고가 붙어 있다(날짜만 없다). */
let emptyCaseId: string;
/** ⑤⑥ 네 상태 + 사내 목표 완료일 + 사람이 친 비고가 모두 있는 건. */
let notedCaseId: string;
/** ⑦ 네 상태 **밖** + 사내 목표 완료일 + 사람이 친 비고. */
let otherStatusCaseId: string;

function baseCreateRepairCaseInput(
  internalTargetShipmentDate: string | null
): ValidatedCreateRepairCaseInput {
  const suffix = randomUUID().slice(0, 8);
  return {
    workflowType: "PAID_MATCHER",
    billingType: "PAID",
    customerId,
    endUserId: null,
    assignedEngineerId: engineerId,
    receivedAt: TEST_RECEIVED_AT,
    customerRequestedDueDate: null,
    internalTargetShipmentDate,
    modelName: `${TEST_MODEL_PREFIX}${suffix}`,
    lotNumber: `LOT-${suffix}`,
    serialNumber: `SN-${suffix}`,
    partNumber: null,
    accessoryList: null,
    externalConditionSummary: null,
    reasonForRemoval: null,
    reportedSymptom: "Bias Fwd Drop 발생",
    intakeInspectionResult: null,
    currentDiagnosisSummary: null,
    nextPlannedAction: null,
    notes: null,
    contactName: null,
    contactPhone: null,
    contactEmail: null,
  };
}

async function createTestRepairCase(internalTargetShipmentDate: string | null): Promise<string> {
  const created = await createRepairCase(baseCreateRepairCaseInput(internalTargetShipmentDate));
  assert.equal(created.ok, true, `setup repair case failed: ${JSON.stringify(created)}`);
  if (!created.ok) throw new Error("unreachable");
  return created.id;
}

/** 그 접수의 줄 하나. 못 찾으면 던진다 — 「없어서 통과」를 막는다. */
async function portalRowOf(repairCaseId: string) {
  const items = await listPortalItemsForCustomer(customerId);
  const found = items.find((item) => item.sourceId === repairCaseId);
  assert.ok(found, "고객 안내 현황 목록에서 그 접수를 못 찾았다");
  return found;
}

/**
 * 고객 안내 상태 하나 — **있으면 쓰고 없으면 만든다**(파일 머리말의 격리 규약).
 * 켜져 있는 같은 이름은 하나뿐이라(부분 unique 인덱스) 그대로 집어 쓴다.
 */
async function ensureStatusOption(label: string): Promise<string> {
  const [existing] = await db
    .select({ id: customerStatusOptions.id })
    .from(customerStatusOptions)
    .where(and(eq(customerStatusOptions.label, label), eq(customerStatusOptions.isActive, true)))
    .limit(1);
  if (existing) return existing.id;
  const [created] = await db
    .insert(customerStatusOptions)
    .values({ label, createdBy: engineerId, updatedBy: engineerId })
    .returning({ id: customerStatusOptions.id });
  createdOptionIds.push(created.id);
  return created.id;
}

/**
 * 상태와 비고를 **진짜 저장 길로** 넣는다 — 화면의 [저장]이 지나는 그 함수다
 * (mutations/customer-portal.ts). 🔴 직접 INSERT 하지 않는 까닭: 이 시험이 재려는
 * 것 가운데 하나가 「저장 길이 비고에 날짜를 적지 않는다」(⑥)이기 때문이다.
 */
async function saveStatus(repairCaseId: string, statusOptionId: string, note: string) {
  const result = await setCustomerStatuses({
    rows: [{ repairCaseId, statusOptionId, note, expectedVersion: null }],
    actorUserId: engineerId,
  });
  assert.equal(result.ok, true, `상태 저장 실패: ${JSON.stringify(result)}`);
}

/** 그 양식의 **비고 칸** 하나. 열이 없어졌으면 소리 내어 실패한다. */
function noteCellOf(form: CustomerPortalForm, cells: PortalExportCell[]): PortalExportCell {
  const index = form.columns.findIndex((column) => column.kind === "NOTE");
  assert.notEqual(index, -1, `${form.id} 양식에 비고 열이 없다`);
  return cells[index];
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
  assert.ok(engineer, "expected at least one approved AS_ENGINEER in the test DB");
  engineerId = engineer.id;

  // 🔵 양식을 붙이지 않는다(파일 머리말) — 이 조회는 양식을 보지 않고, 없으면 이
  //    줄들이 어느 양식 표에도 섞이지 않는다.
  const [customer] = await db
    .insert(customers)
    .values({ name: `${TEST_CUSTOMER_NAME_PREFIX}${randomUUID().slice(0, 8)}` })
    .returning({ id: customers.id });
  customerId = customer.id;
  createdCustomerIds.push(customer.id);

  filledCaseId = await createTestRepairCase(TARGET_SHIPMENT_DATE);
  // 🔴 나머지 날짜 칸은 접수 입력이 받지 않거나(실제 출하일) 받아도 뜻이 달라서,
  //    표본을 만드는 이 자리에서 직접 박는다. 재려는 것은 **조회가 어느 칸을
  //    집어 오는가**이지 저장 길이 아니다.
  //    ⚠️ 실제 출하일을 적어도 이 줄은 목록에서 빠지지 않는다 — 「출하 완료」 판정은
  //    이 칸이 아니라 워크플로 단계가 한다(queries/customer-portal.ts 머리말).
  //    빠지면 아래 portalRowOf 가 소리 내어 실패한다.
  await db
    .update(repairCases)
    .set({
      customerRequestedDueDate: REQUESTED_DUE_DATE,
      internalTargetInspectionCompletionDate: INSPECTION_COMPLETION_DATE,
      actualShipmentDate: ACTUAL_SHIPMENT_DATE,
    })
    .where(eq(repairCases.id, filledCaseId));

  emptyCaseId = await createTestRepairCase(null);
  notedCaseId = await createTestRepairCase(TARGET_SHIPMENT_DATE);
  otherStatusCaseId = await createTestRepairCase(TARGET_SHIPMENT_DATE);

  // 🔴 filledCaseId 에는 상태를 **안 붙인다** — ④ 가 「상태가 없으면 비고도 안
  //    바뀐다」를 그 줄로 재기 때문이다.
  const carryingOptionId = await ensureStatusOption(STATUS_WITH_TARGET_DATE);
  const plainOptionId = await ensureStatusOption(STATUS_WITHOUT_TARGET_DATE);
  await saveStatus(notedCaseId, carryingOptionId, HUMAN_NOTE);
  await saveStatus(emptyCaseId, carryingOptionId, HUMAN_NOTE);
  await saveStatus(otherStatusCaseId, plainOptionId, HUMAN_NOTE);
});

after(async () => {
  // 접수를 지우면 상태 줄이 cascade 로 함께 간다 — 상태 목록을 지우기 전에 비워야
  // 한다(status_option_id 가 RESTRICT 다).
  await db.delete(repairCases).where(like(repairCases.intakeNumber, `D${TEST_YEAR_MONTH}%`));
  await db.delete(products).where(like(products.modelName, `${TEST_MODEL_PREFIX}%`));
  await db
    .delete(repairCaseIntakeSequences)
    .where(eq(repairCaseIntakeSequences.yearMonth, TEST_YEAR_MONTH));
  if (createdCustomerIds.length > 0) {
    await db.delete(customers).where(inArray(customers.id, createdCustomerIds));
  }
  if (createdOptionIds.length > 0) {
    await db.delete(customerStatusOptions).where(inArray(customerStatusOptions.id, createdOptionIds));
  }
  await pgClient.end({ timeout: 5 });
});

describe("🔴 고객 안내 현황 — 사내 목표 완료일을 싣고, 네 상태에서는 비고로 내보낸다 (2026-12-14)", () => {
  test("🔵 먼저 — 표본의 날짜 다섯이 **서로 다르다**(아래가 칸을 가릴 수 있다)", () => {
    const dates = [
      TEST_RECEIVED_AT,
      INSPECTION_COMPLETION_DATE,
      TARGET_SHIPMENT_DATE,
      REQUESTED_DUE_DATE,
      ACTUAL_SHIPMENT_DATE,
    ];
    assert.equal(
      new Set(dates).size,
      dates.length,
      "표본의 날짜가 겹친다 — 엉뚱한 칸을 싣는 구현도 통과한다"
    );
  });

  test("🔵 먼저 — 표본이 DB 에 **정말 그렇게** 박혀 있다", async () => {
    const [stored] = await db
      .select({
        receivedAt: repairCases.receivedAt,
        requested: repairCases.customerRequestedDueDate,
        inspection: repairCases.internalTargetInspectionCompletionDate,
        target: repairCases.internalTargetShipmentDate,
        actual: repairCases.actualShipmentDate,
      })
      .from(repairCases)
      .where(eq(repairCases.id, filledCaseId));
    assert.deepEqual(stored, {
      receivedAt: TEST_RECEIVED_AT,
      requested: REQUESTED_DUE_DATE,
      inspection: INSPECTION_COMPLETION_DATE,
      target: TARGET_SHIPMENT_DATE,
      actual: ACTUAL_SHIPMENT_DATE,
    });
  });

  test("🔴 ① 적혀 있으면 **그 날짜 그대로** 실린다", async () => {
    const row = await portalRowOf(filledCaseId);
    assert.equal(row.internalTargetShipmentDate, TARGET_SHIPMENT_DATE);
  });

  test("🔴 ② 이웃 날짜 칸을 싣지 않는다 — 넷 중 어느 것도 아니다", async () => {
    const row = await portalRowOf(filledCaseId);
    for (const [label, wrong] of [
      ["사내 목표 검수 완료일", INSPECTION_COMPLETION_DATE],
      ["고객 요청 납기일", REQUESTED_DUE_DATE],
      ["실제 출하일", ACTUAL_SHIPMENT_DATE],
      ["인수일", TEST_RECEIVED_AT],
    ] as const) {
      assert.notEqual(
        row.internalTargetShipmentDate,
        wrong,
        `${label} 을 사내 목표 완료일 자리에 실었다`
      );
    }
    // 🔵 짝 — 그 이웃 값들이 **이 줄에 실제로 실려 있어야** 위 단언이 뜻이 있다.
    //    안 실려 있으면 「표본이 비어서」 통과한 것이다.
    assert.equal(row.customerRequestedDueDate, REQUESTED_DUE_DATE);
    assert.equal(row.receivedAt, TEST_RECEIVED_AT);
  });

  test("🔴 ③ 비어 있으면 **null** 이다 — undefined 도 빈 글자도 아니다", async () => {
    const row = await portalRowOf(emptyCaseId);
    // assert/strict 라 undefined 는 여기서 걸린다 — 매핑 한 줄이 빠지면 그 모양이다.
    assert.equal(row.internalTargetShipmentDate, null, "매핑이 빠졌거나 빈 글자로 바뀌었다");
    // 🔵 짝 — 「언제나 null」이라서 통과한 것이 아니다.
    const filled = await portalRowOf(filledCaseId);
    assert.notEqual(filled.internalTargetShipmentDate, null);
  });

  test("🔴 ④ 상태를 안 정한 줄은 **한 칸도 안 바뀐다** — 조회가 낸 진짜 줄로 잰다", async () => {
    const row = await portalRowOf(filledCaseId);
    // 🔵 짝 — 이 줄에는 상태가 없다. 그래서 아래가 「열로도 비고로도 안 나간다」를 잰다.
    assert.equal(row.statusLabel, null, "표본에 상태가 생겼다 — 이 단언의 뜻이 달라진다");
    assert.notEqual(row.internalTargetShipmentDate, null, "표본에 날짜가 없다 — 공짜로 통과한다");
    for (const formId of ["ICD", "INVENIA", "JUSUNG"] as const) {
      const form = findPortalFormById(formId);
      assert.ok(form, `${formId} 양식이 없어졌다`);
      // 🔵 울타리 — 양식이 고른 열 어디에도 이 칸을 가리키는 것이 없다.
      const systemFields = form.columns
        .filter((column) => column.kind === "SYSTEM")
        .map((column) => String(column.field));
      assert.ok(systemFields.length > 0, `${formId} 에 시스템 열이 하나도 없다`);
      assert.equal(
        systemFields.includes("internalTargetShipmentDate"),
        false,
        `${formId} 양식이 이 칸을 열로 쓰기 시작했다 — 고객사 파일에 나간다`
      );

      const cells = buildPortalExportRow(form, row, 1);
      assert.equal(cells.length, form.columns.length, `${formId} 칸 수가 열 수와 다르다`);
      for (const cell of cells) {
        const written =
          cell.kind === "text" ? cell.text : cell.kind === "date" ? cell.iso : null;
        assert.notEqual(
          written,
          TARGET_SHIPMENT_DATE,
          `${formId} 엑셀 줄에 사내 목표 완료일이 적혔다`
        );
      }
    }
  });

  /*
   * 🔴 앞 조각의 마지막 시험은 「비고는 건드리지 않는다 — 값만 싣는다」였다. 그 조각이
   *    **문구가 정해지지 않아** 값만 실었기 때문이고, 거기에 「다음 조각이 이 단언을
   *    고쳐야 한다」고 적어 두었다. 지우지 않고 아래 셋으로 **옮겨 적는다**:
   *      · ⑤ 네 상태의 줄에서 **무엇이 붙는가**
   *      · ⑥ 🔴 그러면서도 DB 의 비고는 **한 글자도 안 바뀐다**(앞 조각의 그 단언이
   *           여기로 왔다 — 재는 자리만 「조회가 낸 줄」에서 「표에 저장된 값」으로 옮겼다)
   *      · ⑦ 안 붙어야 할 두 자리
   */

  test("🔴 ⑤ 네 상태의 줄 — 비고 칸이 **사람이 친 글 + 목표 완료일** 두 줄이 된다", async () => {
    const row = await portalRowOf(notedCaseId);
    // 🔵 먼저 — 표본이 정말 그 모양이다(상태 · 날짜 · 사람이 친 비고).
    assert.equal(row.statusLabel, STATUS_WITH_TARGET_DATE);
    assert.equal(row.internalTargetShipmentDate, TARGET_SHIPMENT_DATE);
    assert.equal(row.statusNote, HUMAN_NOTE);

    for (const formId of ["ICD", "INVENIA", "JUSUNG"] as const) {
      const form = findPortalFormById(formId);
      assert.ok(form, `${formId} 양식이 없어졌다`);
      assert.deepEqual(
        noteCellOf(form, buildPortalExportRow(form, row, 1)),
        { kind: "text", text: `${HUMAN_NOTE}\n목표 완료일 : ${TARGET_SHIPMENT_DATE}` },
        `${formId} 비고 칸이 다르다`
      );
    }
  });

  test("🔴 ⑥ 그런데 **DB 의 비고는 사람이 친 그대로다** — 합치는 일은 내보낼 때만", async () => {
    const [stored] = await db
      .select({ note: repairCaseCustomerStatus.note })
      .from(repairCaseCustomerStatus)
      .where(eq(repairCaseCustomerStatus.repairCaseId, notedCaseId));
    assert.deepEqual(
      stored,
      { note: HUMAN_NOTE },
      "사내 목표 완료일이 저장된 비고로 새어 들어갔다 — 날짜를 고쳐도 옛 날짜가 남는다"
    );
  });

  test("🔴 ⑦ 날짜가 없으면 꼬리표도 없다 — 네 상태인데도", async () => {
    const row = await portalRowOf(emptyCaseId);
    assert.equal(row.statusLabel, STATUS_WITH_TARGET_DATE, "표본의 상태가 넷 밖이다");
    assert.equal(row.internalTargetShipmentDate, null);
    const form = findPortalFormById("ICD")!;
    assert.deepEqual(noteCellOf(form, buildPortalExportRow(form, row, 1)), {
      kind: "text",
      text: HUMAN_NOTE,
    });
  });

  test("🔴 ⑦ 네 상태 밖이면 안 붙는다 — 날짜가 있어도", async () => {
    const row = await portalRowOf(otherStatusCaseId);
    assert.equal(row.statusLabel, STATUS_WITHOUT_TARGET_DATE);
    assert.equal(row.internalTargetShipmentDate, TARGET_SHIPMENT_DATE);
    for (const formId of ["ICD", "INVENIA", "JUSUNG"] as const) {
      const form = findPortalFormById(formId)!;
      assert.deepEqual(
        noteCellOf(form, buildPortalExportRow(form, row, 1)),
        { kind: "text", text: HUMAN_NOTE },
        `${formId} 의 「${STATUS_WITHOUT_TARGET_DATE}」 줄에 날짜가 붙었다`
      );
    }
  });
});
