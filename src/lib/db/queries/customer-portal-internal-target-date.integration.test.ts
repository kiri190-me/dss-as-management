import "../../../../scripts/load-env";

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, like } from "drizzle-orm";

import { db, pgClient } from "../connection";
import { customers, products, repairCaseIntakeSequences, repairCases, users } from "../schema";
import { createRepairCase } from "../mutations/repair-cases";
import { listPortalItemsForCustomer } from "./customer-portal";
import { buildPortalExportRow } from "@/lib/domain/customer-portal-export";
import { findPortalFormById } from "@/lib/domain/customer-portal-forms";
import type { ValidatedCreateRepairCaseInput } from "@/lib/validation/repair-case-input";

/**
 * ============================================================================
 * 「고객 안내 현황」 조회가 **사내 목표 완료일**을 싣는가 (2026-12-14)
 * ============================================================================
 * 쓰는 분의 개선요청(2026-12-14): 「고객 안내 현황의 진행 상황이 네 가지 중 하나면
 * 그 건의 사내 목표 완료일을 비고란에 적어 달라」. 고객에게 나가는 **문구**를 아직
 * 정하는 중이라 이 조각은 **값을 끌어오는 데까지만** 했다 — 어느 문구로 정해지든
 * 싣는 일은 똑같이 필요하기 때문이다.
 *
 * ── 🔴 왜 이 시험이 이 조각의 핵심인가 ──────────────────────────────────
 * 그 값을 **아직 아무도 그리지 않는다.** 그래서 매핑이 빠지거나 엉뚱한 칸이 실려도
 * 화면에 아무 일도 일어나지 않고, 오류 한 줄 나지 않는다. 그 상태로 다음 조각(비고에
 * 문구를 붙이는 일)이 시작되면 「값이 비었다」를 **제 버그로 읽는다.** 여기서
 * 못 박아 두는 것이 그 하루를 막는다.
 *
 * ── 🔴 왜 단위 시험으로는 못 재는가 ─────────────────────────────────────
 * 이 조회는 제 질의를 더 쏘지 않고 **접수 건 조회가 싣고 온 값**을 그대로 옮긴다
 * (queries/repair-cases.ts 의 selectRepairCaseJoin → mappers/repair-case.ts).
 * 그 배선 중 어느 한 마디가 끊겨도 가짜 객체로는 알 수 없다 — 끊기면 `undefined` 가
 * 되는데, 「비어 있는 건이 흔한」 칸이라 사람 눈에는 그냥 안 적힌 건으로 보인다.
 *
 * ── 여기서 못 박는 넷 ───────────────────────────────────────────────────
 *  ① 적혀 있으면 **그 날짜 그대로** 실린다(변환하지 않는다).
 *  ② 🔴 **이웃 날짜 칸이 아니다.** 표본 한 건에 날짜를 다섯 개 서로 다르게 박아
 *     둔다 — 인수일 · 고객 요청 납기일 · 사내 목표 **검수** 완료일 · 사내 목표
 *     완료일 · 실제 출하일. 하나라도 같은 값이면 엉뚱한 칸을 싣는 구현도 통과한다.
 *  ③ 🔴 **비어 있으면 `null` 이다** — `undefined` 도 빈 글자도 아니다. 매핑 한 줄이
 *     빠지면 `undefined` 가 되므로, 이 단언이 그 구멍을 문다(assert/strict 다).
 *  ④ 🔴 **고객사 엑셀은 한 칸도 안 바뀐다.** 엑셀은 양식이 고른 열만 적고
 *     (domain/customer-portal-forms.ts 의 PortalSystemField) 이 칸은 그 목록에
 *     없다. 🔵 그 사실을 **조회가 실제로 낸 줄**로 잰다 — 가짜 객체로 재면 진짜 줄의
 *     모양이 달라진 날을 놓친다.
 *
 * 🔵 **비고(`repair_case_customer_status.note`)는 이 조각이 건드리지 않는다**는 것도
 * 함께 잰다. 🔴 다음 조각이 바로 그 칸에 문구를 붙일 것이므로, 그때 이 단언을 **고쳐야
 * 한다** — 지우지 말고 「무엇이 붙는가」를 재는 쪽으로 바꿀 것.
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

let engineerId: string;
let customerId: string;

/** 🔴 뒷정리는 이 목록으로만 한다(이름으로 지우지 않는다). */
const createdCustomerIds: string[] = [];

/** ① 사내 목표 완료일이 적혀 있고, 이웃 날짜 칸도 전부 채워진 건. */
let filledCaseId: string;
/** ③ 그 칸이 비어 있는 건. */
let emptyCaseId: string;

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
});

after(async () => {
  await db.delete(repairCases).where(like(repairCases.intakeNumber, `D${TEST_YEAR_MONTH}%`));
  await db.delete(products).where(like(products.modelName, `${TEST_MODEL_PREFIX}%`));
  await db
    .delete(repairCaseIntakeSequences)
    .where(eq(repairCaseIntakeSequences.yearMonth, TEST_YEAR_MONTH));
  if (createdCustomerIds.length > 0) {
    await db.delete(customers).where(inArray(customers.id, createdCustomerIds));
  }
  await pgClient.end({ timeout: 5 });
});

describe("🔴 고객 안내 현황 — 조회가 사내 목표 완료일을 싣는다 (2026-12-14)", () => {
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

  test("🔴 ④ 고객사 엑셀은 **한 칸도 안 바뀐다** — 조회가 낸 진짜 줄로 잰다", async () => {
    const row = await portalRowOf(filledCaseId);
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

  test("🔴 비고는 이 조각이 건드리지 않는다 — 값만 싣는다", async () => {
    const row = await portalRowOf(filledCaseId);
    // 이 건에는 고객 안내 상태 행 자체가 없다(아무도 상태를 고른 적이 없다).
    assert.equal(row.statusLabel, null);
    assert.equal(
      row.statusNote,
      null,
      "사내 목표 완료일이 비고로 새어 나갔다 — 문구는 아직 정해지지 않았다"
    );
    // 🔴 다음 조각(진행 상황이 네 가지 중 하나면 비고에 적는다)이 이 단언을 **고쳐야
    //    한다** — 지우지 말고 「무엇이 붙는가」를 재는 쪽으로 바꿀 것.
  });
});
