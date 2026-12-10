import "../../../../scripts/load-env";

import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { and, eq, like } from "drizzle-orm";

import { db, pgClient } from "../connection";
import {
  customers,
  domesticOrderDueDates,
  domesticOrders,
  products,
  quotes,
  repairCaseIntakeSequences,
  repairCases,
  users,
  workflowSteps,
} from "../schema";
import { createRepairCase } from "../mutations/repair-cases";
import { createDomesticOrder, updateDomesticOrder } from "../mutations/domestic-orders";
import { createQuote } from "../mutations/quotes";
import {
  listDomesticOrderDueDatesForRepairCase,
  listDomesticOrders,
  listQuoteInfoForRepairCases,
  listRepairCaseIdsWithOrderIssuedDate,
} from "./domestic-orders";
import type { ValidatedCreateRepairCaseInput } from "@/lib/validation/repair-case-input";
import {
  validateDomesticOrderFields,
  type DomesticOrderFields,
} from "@/lib/validation/domestic-order-input";
import type { QuoteFields } from "@/lib/validation/quote-input";
import { buildDomesticOrderCellUpdateFields } from "@/lib/domain/domestic-order-cell-edit";
import { isDomesticOrderDueDateInverted } from "@/lib/domain/due-date-inversion";

/**
 * ============================================================================
 * listDomesticOrders — `납품일` 이 어디에서 오는가
 * ============================================================================
 * 수리 건이 연결된 줄의 `납품일` 은 **그 건의 실제 출하일**
 * (repair_cases.actual_shipment_date)이고, 그 줄에 손으로 적혀 있는
 * `domestic_orders.delivered_date` 는 화면에 나오지 않는다. **연결 없는 줄은
 * 그 손 값이 곧 납품일이다**(2026-09-11 사용자 결정). 고르는 규칙 자체는
 * domain/domestic-order-list.test.ts 가 본다 — 여기서 확인하는 것은 **조회가 그
 * 값들을 실제로 실어 와 매퍼에 넘기는가**다. 도메인 함수가 아무리 맞아도 조회가
 * 그 칸을 안 골라 오면 화면은 늘 빈칸이고, 그것을 잡는 자리는 여기뿐이다.
 *
 * 확인하는 것 넷:
 *
 *  1. 연결된 건에 실제 출하일이 있으면 그 날짜가 displayDeliveredDate 로 온다.
 *  2. ⚠️ **연결된 줄은 delivered_date 가 적혀 있어도** 실제 출하일이 이긴다 —
 *     그리고 원본 칼럼은 **지워지지 않고 그대로 실려 온다**(저장이 되실어
 *     보내야 하는 값이다).
 *  3. 연결이 없으면 그 줄의 delivered_date 가 displayDeliveredDate 로 온다
 *     (2026-09-11 전에는 null 이었다).
 *  4. 연결은 있어도 아직 안 나갔으면 null 이다 — 손 값으로 메우지 않는다.
 *
 * ── 납기요청일이 두 화면을 오간다 ───────────────────────────────────────
 * 뒤쪽 시험 묶음은 **납기요청일 잇기**를 본다. 고르는 규칙 자체는
 * domain/requested-due-date-link.test.ts 가 보고, 여기서 확인하는 것은 위와
 * 같은 이유로 **조회가 재료를 실제로 실어 오는가**다:
 *
 *  5. 내자 목록이 연결된 건의 `고객 요청 납기일` 을 실어 온다 — 이 값이 없으면
 *     `납기요청일` 칸이 비어 있는 줄은 영영 빈칸이다.
 *  6. listDomesticOrderDueDatesForRepairCase 가 그 건에 붙은 **모든 내자 줄의
 *     날짜를 통틀어** 걷어 온다(분할 발주 · 분할 납품).
 *  7. **지운 발주 줄의 날짜는 세지 않는다** — 화면에 없는 줄이 다른 화면의
 *     값을 정하면 안 된다.
 *
 * ── 견적서가 연결된 줄의 세 칸 ──────────────────────────────────────────
 *  8. 연결된 줄은 견적서번호 · 견적발행일 · 금액의 **원본 칸이 손 값 그대로**
 *     오고, 화면에 그릴 값(display* 셋)만 견적서 값이다.
 *  9. 🔴 그 줄에서 다른 칸 하나를 고쳐 저장해도 DB 의 손 값 셋이 견적서 값으로
 *     바뀌지 않고, 연결을 풀면 목록이 다시 손 값을 그린다.
 *
 * ── 실제 출하일은 손으로 못 넣는다 ──────────────────────────────────────
 * 그 값은 워크플로가 출하 완료 시점에 찍고(mutations/workflow-transitions.ts)
 * updateRepairCase 로도 고칠 수 없다. 그래서 준비 단계에서 그 칼럼만 직접
 * UPDATE 한다 — 여기서 확인하려는 것은 출하 워크플로가 아니라 **조회가 그 칼럼을
 * 읽어 오는가**이므로, 전체 전이를 태우면 시험이 보려는 것과 무관한 이유로
 * 깨진다.
 *
 * ── 격리 규약 ────────────────────────────────────────────────────────────
 * 이 디렉터리의 다른 통합 테스트와 같다 — 이 스위트만 쓰는 접수 월 "9607",
 * 제품 모델 접두사 "DOMESTIC-ORDER-QUERY-TEST-". 인수번호의 연월은 receivedAt
 * 에서 나오므로 TEST_YEAR_MONTH 와 TEST_RECEIVED_AT 은 같은 달을 가리킨다.
 * 견적서는 발행번호 접두사 TEST_QUOTE_NUMBER_PREFIX(실행마다 다른 토큰)로 가른다.
 * after() 는 이 스위트가 만든 행만 FK 순서대로 지운다 — domestic_orders 를 먼저
 * 지운다(그 표가 repair_cases 와 quotes 를 가리킨다).
 *
 * 이 조회는 **지워지지 않은 내자 줄 전부**를 돌려주므로 시드 자료의 줄도 함께
 * 나온다. 단언은 언제나 **이 스위트가 만든 id 를 찾아서** 한다(목록 전체와의
 * 같음이 아니다).
 * ============================================================================
 */

const TEST_YEAR_MONTH = "9607";
const TEST_RECEIVED_AT = "2096-07-05";
const TEST_MODEL_PREFIX = "DOMESTIC-ORDER-QUERY-TEST-";
const TEST_QUOTE_NUMBER_PREFIX = `DOMESTIC-ORDER-QUERY-TEST-QUOTE-${randomUUID()}-`;

let customerId: string;
let engineerId: string;
const createdCaseIds: string[] = [];
const createdOrderIds: string[] = [];

function baseCreateInput(
  /**
   * 접수 때 적는 `고객 요청 납기일`. 인수일보다 이전이면 검증이 거절하므로
   * (validation/repair-case-input.ts) 넘길 때는 TEST_RECEIVED_AT 이후여야 한다.
   */
  customerRequestedDueDate: string | null = null,
  /**
   * 우리가 잡아 둔 `사내 목표 완료일`. 위 날짜보다 **늦으면** 「납기 역전」이고
   * (domain/due-date-inversion.ts), 내자 목록의 `납기요청일` 칸이 붉어진다.
   */
  internalTargetShipmentDate: string | null = null
): ValidatedCreateRepairCaseInput {
  const suffix = randomUUID().slice(0, 8);
  return {
    workflowType: "PAID_MATCHER",
    billingType: "PAID",
    customerId,
    endUserId: null,
    assignedEngineerId: engineerId,
    receivedAt: TEST_RECEIVED_AT,
    customerRequestedDueDate,
    internalTargetShipmentDate,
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

/**
 * 접수 건 하나. `actualShipmentDate` 를 주면 그 칼럼만 직접 UPDATE 한다 —
 * 사람이 넣을 수 있는 값이 아니라서 생성 입력에 자리가 없다(파일 헤더).
 */
async function createTestCase(
  actualShipmentDate: string | null = null,
  customerRequestedDueDate: string | null = null,
  internalTargetShipmentDate: string | null = null
): Promise<string> {
  const created = await createRepairCase(
    baseCreateInput(customerRequestedDueDate, internalTargetShipmentDate)
  );
  assert.equal(created.ok, true, `setup create failed: ${JSON.stringify(created)}`);
  if (!created.ok) throw new Error("unreachable");
  createdCaseIds.push(created.id);
  if (actualShipmentDate !== null) {
    await db.update(repairCases).set({ actualShipmentDate }).where(eq(repairCases.id, created.id));
  }
  return created.id;
}

/** 내자 줄 한 개. 주지 않은 칸은 전부 기본값(NULL)이다. */
async function insertOrder(fields: {
  repairCaseId?: string | null;
  deliveredDate?: string | null;
  /** 소프트 삭제된 줄을 만들 때만 준다 — 화면에서 지운 줄이다. */
  isDeleted?: boolean;
  /** 아래 listQuoteInfoForRepairCases 묶음이 쓰는 칸들. */
  quoteNumber?: string | null;
  quoteIssuedDate?: string | null;
  orderIssuedDate?: string | null;
  /**
   * 완료 처리한 시각. 상태는 이 칸 한 곳에만 있다
   * (schema/domestic-orders.ts 의 completed_at 주석).
   */
  completedAt?: Date | null;
}): Promise<string> {
  const [inserted] = await db
    .insert(domesticOrders)
    .values({
      repairCaseId: fields.repairCaseId ?? null,
      deliveredDate: fields.deliveredDate ?? null,
      isDeleted: fields.isDeleted ?? false,
      quoteNumber: fields.quoteNumber ?? null,
      quoteIssuedDate: fields.quoteIssuedDate ?? null,
      orderIssuedDate: fields.orderIssuedDate ?? null,
      completedAt: fields.completedAt ?? null,
    })
    .returning({ id: domesticOrders.id });
  createdOrderIds.push(inserted.id);
  return inserted.id;
}

/**
 * 그 내자 줄에 납기요청일을 붙인다. 딸린 표라 부모를 지우면 CASCADE 로 함께
 * 사라지므로(schema/domestic-order-due-dates.ts) 뒷정리 목록에 따로 담지 않는다.
 */
async function insertDueDates(orderId: string, dates: readonly string[]): Promise<void> {
  if (dates.length === 0) return;
  await db.insert(domesticOrderDueDates).values(
    dates.map((dueDate, index) => ({
      domesticOrderId: orderId,
      dueDate,
      displayOrder: index + 1,
    }))
  );
}

/**
 * 🔴 **납품 기록이 달린 납기요청일 행**을 붙인다(2026-11-08). 납품일·납품자는
 * 그 행의 칼럼이라(schema/domestic-order-due-dates.ts) 이 길 말고는 만들 자리가
 * 없다 — 위 insertDueDates 와 나눠 둔 것은, 그쪽이 「납품 기록 없는 행」이라는
 * 다른 모양을 만드는 자리이기 때문이다.
 */
async function insertDeliveries(
  orderId: string,
  rows: readonly { dueDate: string; deliveredDate?: string | null; deliveredBy?: string | null }[]
): Promise<void> {
  if (rows.length === 0) return;
  await db.insert(domesticOrderDueDates).values(
    rows.map((row, index) => ({
      domesticOrderId: orderId,
      dueDate: row.dueDate,
      deliveredDate: row.deliveredDate ?? null,
      deliveredBy: row.deliveredBy ?? null,
      displayOrder: index + 1,
    }))
  );
}

/** 목록에서 이 스위트가 만든 한 줄을 찾아 온다. 못 찾으면 그 자리에서 멈춘다. */
async function loadOrder(orderId: string) {
  const found = (await listDomesticOrders()).find((item) => item.id === orderId);
  assert.ok(found, "방금 만든 내자 줄이 목록에 없다");
  return found;
}

before(async () => {
  const [customer] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.isDeleted, false))
    .limit(1);
  assert.ok(customer, "expected at least one non-deleted customer in the test DB");
  customerId = customer.id;

  const [engineer] = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.role, "AS_ENGINEER"),
        eq(users.approvalStatus, "APPROVED"),
        eq(users.isDeleted, false),
        eq(users.isActive, true)
      )
    )
    .limit(1);
  assert.ok(engineer, "expected an approved AS_ENGINEER in the test DB");
  engineerId = engineer.id;
});

after(async () => {
  for (const orderId of createdOrderIds) {
    await db.delete(domesticOrders).where(eq(domesticOrders.id, orderId));
  }
  // 딸린 부품 줄 등은 CASCADE 로 함께 사라진다. 내자 줄을 먼저 지웠으므로 막는 것이 없다.
  await db.delete(quotes).where(like(quotes.quoteNumber, `${TEST_QUOTE_NUMBER_PREFIX}%`));
  await db.delete(repairCases).where(like(repairCases.intakeNumber, `D${TEST_YEAR_MONTH}%`));
  await db.delete(products).where(like(products.modelName, `${TEST_MODEL_PREFIX}%`));
  await db
    .delete(repairCaseIntakeSequences)
    .where(eq(repairCaseIntakeSequences.yearMonth, TEST_YEAR_MONTH));

  await pgClient.end({ timeout: 5 });
});

test("납기요청일 행에 납품 기록이 없으면 수리 건의 실제 출하일을 빌려 그린다", async () => {
  const caseId = await createTestCase("2096-07-20");
  const orderId = await insertOrder({ repairCaseId: caseId });

  const found = await loadOrder(orderId);
  assert.equal(found.repairCaseActualShipmentDate, "2096-07-20", "조인이 그 칼럼을 안 골라 왔다");
  assert.deepEqual(found.deliveredDateLines, ["2096-07-20"]);
  assert.equal(found.deliveredDateBorrowed, true, "빌려 온 값에 표시가 안 붙었다");
  // 🔵 수리 건에는 「누가 보냈는가」가 없다 — 그 칸은 빈 채로 자리만 맞춘다.
  assert.deepEqual(found.deliveredByLines, [null]);
});

test("🔴 행에 적힌 납품일이 **이긴다** — 2026-09-11 의 결정이 뒤집힌 자리다 (2026-11-08)", async () => {
  /**
   * ── 이 시험은 무엇을 재고 있었나 ────────────────────────────────────────
   * 이름이 「⚠️ 그 줄에 납품일이 적혀 있어도 실제 출하일이 보인다」였고, 연결된
   * 줄에서는 손으로 적은 값을 **안 보여 주는** 것이 요점이었다. 까닭은 「둘이
   * 어긋나는 줄이 생기면 어느 쪽이 맞는지 화면만 봐서는 알 길이 없다」였다.
   *
   * ── 🔴 왜 뒤집혔나 ─────────────────────────────────────────────────────
   * 사용자 결정 2(2026-11-07): 연동은 **양방향**. 어긋남을 숨기는 대신 **맞춘다**.
   * 그리고 납품일이 줄의 칼럼이 아니라 **납기요청일 행**에 달리면서, 연결된
   * 줄에서도 사람이 적는 값이 되었다.
   *
   * 🔵 **지워지지 않는다는 약속은 그대로다** — 옛 칼럼은 PO 가 쓰므로(사용자 결정
   * 11) 남아 있어야 하고, 다만 A/S 가 그리지 않는다.
   */
  const caseId = await createTestCase("2095-11-14");
  const orderId = await insertOrder({ repairCaseId: caseId, deliveredDate: "2090-01-01" });
  await insertDeliveries(orderId, [
    { dueDate: "2096-03-20", deliveredDate: "2096-03-31", deliveredBy: "담당자1" },
  ]);

  const found = await loadOrder(orderId);
  assert.deepEqual(found.deliveredDateLines, ["2096-03-31"], "행에 적은 납품일이 안 보인다");
  assert.deepEqual(found.deliveredByLines, ["담당자1"]);
  assert.equal(found.deliveredDateBorrowed, false, "행에 적힌 값에 '빌려 옴' 표시가 붙었다");
  // 🔴 옛 칼럼은 **그려지지 않지만 지워지지도 않는다**(PO 가 쓴다).
  assert.equal(found.deliveredDate, "2090-01-01", "옛 칼럼이 조회에서 사라졌다");
});

test("🔴 분할 납품 — 행마다 하나씩, 두 칸의 줄 수가 같다", async () => {
  // 운영에서 쓰는 그 모양이다(사용자: 「납품을 여러 날짜에 나눠서 하게 되는건
  // 기타건 밖에 없어」) — 수리 건이 안 붙은 줄에 납기요청일 둘, 1차분만 보냈다.
  const orderId = await insertOrder({ repairCaseId: null });
  await insertDeliveries(orderId, [
    { dueDate: "2096-01-20", deliveredDate: "2096-01-22", deliveredBy: "담당자1" },
    { dueDate: "2096-02-15" },
  ]);

  const found = await loadOrder(orderId);
  assert.deepEqual(found.deliveredDateLines, ["2096-01-22", null]);
  assert.deepEqual(found.deliveredByLines, ["담당자1", null]);
  assert.equal(
    found.deliveredDateLines.length,
    found.deliveredByLines.length,
    "두 칸의 줄 수가 어긋나면 표가 세로로 밀린다"
  );
  // 1번 줄의 납기요청일 옆이 1번 줄의 납품일이다(사용자 결정 1).
  assert.deepEqual(
    found.dueDates.map((entry) => entry.dueDate),
    ["2096-01-20", "2096-02-15"]
  );
  assert.equal(found.deliveredDateBorrowed, false);
});

test("🔴 납품자만 적힌 행도 「적혀 있다」로 친다 — 한 줄에 두 출처가 섞이면 안 된다", async () => {
  // 「누가 보냈는지는 아는데 언제인지 아직 모른다」는 줄이다. 날짜만 보고 가르면
  // 납품자 칸만 값이 있고 날짜 칸은 수리 건에서 빌려 온 값이 된다.
  const caseId = await createTestCase("2096-07-20");
  const orderId = await insertOrder({ repairCaseId: caseId });
  await insertDeliveries(orderId, [{ dueDate: "2096-07-01", deliveredBy: "담당자1" }]);

  const found = await loadOrder(orderId);
  assert.deepEqual(found.deliveredDateLines, [null], "빌려 온 날짜가 새어 들어왔다");
  assert.deepEqual(found.deliveredByLines, ["담당자1"]);
  assert.equal(found.deliveredDateBorrowed, false);
});

test("수리 건 연결이 없고 행에도 납품 기록이 없으면 납품일은 비어 있다", async () => {
  const orderId = await insertOrder({ repairCaseId: null });

  const found = await loadOrder(orderId);
  assert.deepEqual(found.deliveredDateLines, []);
  assert.deepEqual(found.deliveredByLines, []);
  assert.equal(found.deliveredDateBorrowed, false);
});

test("🔴 연결은 있어도 아직 안 나갔으면 납품일은 비어 있다 — 옛 칼럼으로 메우지 않는다", async () => {
  // 🔴 옛 칼럼에 값이 남아 있어도 화면에 새어 나오면 안 된다(A/S 는 그 칸을 안
  //    그린다 — 사용자 결정 11 로 남겨 둔 PO 의 칸이다).
  const caseId = await createTestCase();
  const orderId = await insertOrder({ repairCaseId: caseId, deliveredDate: "2096-03-31" });

  const found = await loadOrder(orderId);
  assert.deepEqual(found.deliveredDateLines, [], "옛 칼럼이 화면 값으로 새어 나왔다");
  assert.equal(found.deliveredDate, "2096-03-31");

  // 대조 — 그 건이 나가면 같은 줄에 날짜가 생긴다. 이것이 없으면 위 단언은
  // 조회가 그 칼럼을 통째로 안 읽어 와도 초록색이다.
  await db
    .update(repairCases)
    .set({ actualShipmentDate: "2096-08-01" })
    .where(eq(repairCases.id, caseId));
  const shipped = await loadOrder(orderId);
  assert.deepEqual(shipped.deliveredDateLines, ["2096-08-01"]);
  assert.equal(shipped.deliveredDateBorrowed, true);
});

test("같은 수리 건에 붙은 두 줄이 같은 날짜를 빌려 본다 — 줄마다 다르게 보이면 안 된다", async () => {
  // 한 접수 건에 내자 줄이 여럿인 것은 흔하다(분할 발주). 두 줄 다 제 행에 적은
  // 것이 없으면 둘 다 그 건의 출하일을 빌리므로 언제나 같은 날짜여야 한다.
  const caseId = await createTestCase("2096-07-25");
  const first = await insertOrder({ repairCaseId: caseId, deliveredDate: "2096-01-01" });
  const second = await insertOrder({ repairCaseId: caseId });

  assert.deepEqual((await loadOrder(first)).deliveredDateLines, ["2096-07-25"]);
  assert.deepEqual((await loadOrder(second)).deliveredDateLines, ["2096-07-25"]);
});

// ── 연결 없는 줄을 손으로 채운다 — 폼 → 검증 → 저장 → 조회(2026-09-11) ────
//
// 위 시험들은 줄을 직접 INSERT 한다. 여기서는 **폼이 보내는 모양**을 검증에
// 태우고 실제 저장 함수로 넣는다 — 폼이 연결 없는 줄에 납품일 입력칸을 열게
// 되었으므로, 그 값이 검증·저장을 지나 목록 조회에 원본 그대로 실려 오는지를
// 한 번에 본다. 조회가 원본 칸을 안 실어 오면 폼은 다음에 열 때 빈칸으로
// 시작하고, 그 상태로 저장하면 적어 둔 값이 지워진다.

/**
 * 폼의 collectFields 가 만드는 모양 — 안 적은 칸은 빈 문자열, 연결 없음은
 * null 이다. 검증을 거쳐 저장 함수가 받는 값으로 바꾼다.
 */
function formFields(overrides: Record<string, unknown>): DomesticOrderFields {
  const result = validateDomesticOrderFields({
    repairCaseId: null,
    intakeNumberText: "",
    customerId: null,
    modelNameText: "",
    lotNumberText: "",
    serialNumberText: "",
    faultDescriptionText: "",
    displayOrder: "",
    purchaseOrderNumber: "",
    projectName: "",
    orderIssuedDate: "",
    dueDates: [],
    quoteIssuedDate: "",
    quoteNumber: "",
    quoteId: null,
    progressNote: "",
    deliveredDate: "",
    deliveredBy: "",
    taxInvoiceDate: "",
    amountExcludingVat: "",
    paymentCompleted: false,
    japanRemittanceNote: "",
    historyNote: "",
    etcNote: "",
    ...overrides,
  });
  assert.equal(result.ok, true, `검증 실패: ${JSON.stringify(result)}`);
  if (!result.ok) throw new Error("unreachable");
  return result.data;
}

async function customerName(id: string): Promise<string> {
  const [row] = await db.select({ name: customers.name }).from(customers).where(eq(customers.id, id));
  assert.ok(row, "시험 고객사를 찾지 못했다");
  return row.name;
}

test("연결 없이 추가한 줄 — 손으로 적은 고객사·식별 칸·납품일이 저장되고 목록에 실린다", async () => {
  const created = await createDomesticOrder({
    fields: formFields({
      customerId,
      intakeNumberText: "D9607-손으로",
      modelNameText: "ARC-손형식",
      lotNumberText: "LN-손",
      serialNumberText: "SN-손",
      faultDescriptionText: "손으로 적은 고장내역",
      deliveredDate: "2096-07-28",
    }),
    actorUserId: engineerId,
  });
  assert.equal(created.ok, true, `추가 실패: ${JSON.stringify(created)}`);
  if (!created.ok) return;
  createdOrderIds.push(created.id);

  const found = await loadOrder(created.id);
  assert.equal(found.repairCaseId, null);
  // 목록이 그리는 값 — 연결이 없으니 이 줄에 적힌 값이 그대로 정해진다.
  assert.equal(found.customerName, await customerName(customerId));
  assert.equal(found.displayIntakeNumber, "D9607-손으로");
  assert.equal(found.modelName, "ARC-손형식");
  assert.equal(found.lotNumber, "LN-손");
  assert.equal(found.serialNumber, "SN-손");
  assert.equal(found.reportedSymptom, "손으로 적은 고장내역");
  // 🔴 목록의 `납품일` 은 **옛 칼럼을 안 그린다**(2026-11-08) — 행에 적은 것이
  //    없으므로 비어 있다. 그려지지 않는 것과 지워지는 것은 다르다.
  assert.deepEqual(found.deliveredDateLines, []);
  // 폼이 되실어 보내는 옛 칸. 이것이 안 실려 오면 저장 한 번에 PO 가 쓰는
  // 칼럼이 지워진다(사용자 결정 11).
  assert.equal(found.deliveredDate, "2096-07-28");
  assert.equal(found.customerId, customerId);
});

test("연결을 붙였다 떼도 손으로 적은 납품일은 남는다 — 붙어 있는 동안 목록의 납품일은 출하일이다", async () => {
  // 폼은 연결을 켰다 꺼도 납품일 state 를 비우지 않고 늘 싣는다
  // (DomesticOrderEditForm 의 deliveredDate 선언). 여기서는 그 payload 그대로
  // 저장을 두 번 태운다.
  const caseId = await createTestCase("2096-07-30");
  const created = await createDomesticOrder({
    fields: formFields({ customerId, deliveredDate: "2096-07-28" }),
    actorUserId: engineerId,
  });
  assert.equal(created.ok, true, `추가 실패: ${JSON.stringify(created)}`);
  if (!created.ok) return;
  createdOrderIds.push(created.id);

  const linked = await updateDomesticOrder({
    id: created.id,
    expectedVersion: created.version,
    fields: formFields({ repairCaseId: caseId, customerId, deliveredDate: "2096-07-28" }),
    actorUserId: engineerId,
  });
  assert.equal(linked.ok, true, `연결 실패: ${JSON.stringify(linked)}`);
  if (!linked.ok) return;

  const whileLinked = await loadOrder(created.id);
  // 🔴 연결된 줄의 납품일은 그 건의 실제 출하일을 **빌려** 그린다 — 이 줄의 행에
  //    적은 것이 없기 때문이다(옛 칼럼은 어느 쪽이든 안 그린다).
  assert.deepEqual(whileLinked.deliveredDateLines, ["2096-07-30"]);
  assert.equal(whileLinked.deliveredDateBorrowed, true);
  assert.equal(whileLinked.deliveredDate, "2096-07-28", "연결하는 저장이 옛 칼럼을 지웠다");

  const unlinked = await updateDomesticOrder({
    id: created.id,
    expectedVersion: linked.version,
    fields: formFields({ repairCaseId: null, customerId, deliveredDate: "2096-07-28" }),
    actorUserId: engineerId,
  });
  assert.equal(unlinked.ok, true, `연결 풀기 실패: ${JSON.stringify(unlinked)}`);

  const afterUnlink = await loadOrder(created.id);
  assert.equal(afterUnlink.repairCaseId, null);
  assert.equal(afterUnlink.repairCaseActualShipmentDate, null);
  assert.equal(afterUnlink.deliveredDate, "2096-07-28", "연결을 푼 뒤 옛 칼럼이 사라졌다");
  // 🔴 연결을 풀어도 그 옛 값은 **화면에 안 나온다**(2026-11-08). 빌려 올 수리 건이
  //    없어졌으니 이 줄의 납품일은 비어 있고, 적는 자리는 납기요청일 행이다.
  assert.deepEqual(afterUnlink.deliveredDateLines, []);
  assert.equal(afterUnlink.customerName, await customerName(customerId));
});

// ── 견적서가 연결된 줄 — 저장이 손으로 적은 세 칸을 덮지 않는다 ──────────
//
// 연결된 견적서가 있으면 목록의 견적서번호 · 견적발행일 · 금액은 **견적서 값**을
// 그린다. 예전에는 조회가 그 값을 원본 칸 이름(quoteNumber · quoteIssuedDate ·
// amountExcludingVat) 그대로 덮어 실었고, 이 화면의 저장은 줄 전체를 SET 하므로
// **다른 칸 하나를 고치는 저장 한 번에** 손으로 적은 옛 값이 DB 에서 견적서 값으로
// 바뀌었다. 연결을 풀어도 옛 값은 돌아오지 않았다. 이제 그리는 값은
// display* 셋으로 따로 오고, 원본 칸은 손 값 그대로 온다.

/** 작업비만 있는 한 장 — 공급가가 곧 작업비라 금액 단언이 셈법에 흔들리지 않는다. */
function quoteFields(suffix: string): QuoteFields {
  return {
    quoteNumber: `${TEST_QUOTE_NUMBER_PREFIX}${suffix}`,
    kind: "DOMESTIC",
    quoteDate: "2096-07-10",
    repairCaseId: null,
    intakeNumberText: null,
    customerId: null,
    customerNameText: "시험 고객사",
    // 「새 고객사로 등록」을 누르지 않은 장(2026-11-06) — 고객사를 만들지 않는다.
    newCustomerName: null,
    modelNameText: null,
    lotNumberText: null,
    serialNumberText: null,
    faultDescriptionText: null,
    subject: "시험 품명",
    validity: null,
    delivery: null,
    payment: null,
    // 특이사항 — 케이블 견적서 양식 10번(2026-09-16). 내자 · OH 는 늘 비어 있다.
    remarks: null,
    workCost: "1200000.00",
    laborEquipmentKind: null,
    laborBaseCost: null,
    investigationExcluded: false,
    // 출하 검사 제외(2026-12-10). 기본은 "빼지 않음" — 옛 견적서와 같은 상태다.
    outgoingInspectionExcluded: false,
    powerTestExcluded: false,
    laborPowerTestDeduction: null,
    documentExcluded: false,
    isExcelOnly: false,
    manualSupplyAmount: null,
    repairTasks: [],
    workScopeLines: [],
    items: [],
  };
}

/**
 * 견적서 한 장과 그것을 가리키는 내자 줄 하나. 내자 줄의 손 값 셋은 **견적서 값과
 * 일부러 다르게** 적는다 — 같으면 덮였는지 아닌지 단언이 가려내지 못한다.
 */
async function createQuoteLinkedOrder(suffix: string) {
  const quote = await createQuote({ fields: quoteFields(suffix), actorUserId: engineerId });
  assert.equal(quote.ok, true, `견적서 만들기 실패: ${JSON.stringify(quote)}`);
  if (!quote.ok) throw new Error("unreachable");

  const created = await createDomesticOrder({
    fields: formFields({
      quoteId: quote.id,
      quoteNumber: "손으로 적은 견적서번호",
      quoteIssuedDate: "2096-01-05",
      amountExcludingVat: "777000.00",
    }),
    actorUserId: engineerId,
  });
  assert.equal(created.ok, true, `추가 실패: ${JSON.stringify(created)}`);
  if (!created.ok) throw new Error("unreachable");
  createdOrderIds.push(created.id);
  return { quoteId: quote.id, quoteNumber: `${TEST_QUOTE_NUMBER_PREFIX}${suffix}`, orderId: created.id };
}

/** 조회의 매퍼를 거치지 않은 DB 그대로의 칸. */
async function readRawQuoteColumns(orderId: string) {
  const [row] = await db
    .select({
      quoteId: domesticOrders.quoteId,
      quoteNumber: domesticOrders.quoteNumber,
      quoteIssuedDate: domesticOrders.quoteIssuedDate,
      amountExcludingVat: domesticOrders.amountExcludingVat,
      progressNote: domesticOrders.progressNote,
    })
    .from(domesticOrders)
    .where(eq(domesticOrders.id, orderId));
  assert.ok(row, "내자 줄이 DB 에 없다");
  return row;
}

/** 칸 편집이 만드는 fields 를 서버 액션처럼 검증에 태워 저장한다. */
async function saveCellEdit(item: Awaited<ReturnType<typeof loadOrder>>, fields: Record<string, unknown>) {
  const validated = validateDomesticOrderFields(fields);
  assert.equal(validated.ok, true, `검증 실패: ${JSON.stringify(validated)}`);
  if (!validated.ok) throw new Error("unreachable");
  const saved = await updateDomesticOrder({
    id: item.id,
    expectedVersion: item.version,
    fields: validated.data,
    actorUserId: engineerId,
  });
  assert.equal(saved.ok, true, `저장 실패: ${JSON.stringify(saved)}`);
}

test("견적서가 연결된 줄 — 원본 세 칸은 손 값으로, 화면에 그릴 세 값은 견적서 값으로 실려 온다", async () => {
  const { quoteNumber, orderId } = await createQuoteLinkedOrder("LIST-SHAPE");

  const item = await loadOrder(orderId);
  // 원본 칸 — 저장이 되실어 보낼 값이다. 여기가 견적서 값이면 저장 한 번에 손 값이 덮인다.
  assert.equal(item.quoteNumber, "손으로 적은 견적서번호", "원본 견적서번호 칸이 견적서 값으로 덮여 왔다");
  assert.equal(item.quoteIssuedDate, "2096-01-05", "원본 견적발행일 칸이 견적서 값으로 덮여 왔다");
  assert.equal(item.amountExcludingVat, "777000.00", "원본 금액 칸이 견적서 값으로 덮여 왔다");
  // 화면이 그리는 값 — 연결된 견적서가 이긴다.
  assert.equal(item.displayQuoteNumber, quoteNumber);
  assert.equal(item.displayQuoteIssuedDate, "2096-07-10");
  assert.equal(item.displayAmountExcludingVat, "1200000.00");
});

test("🔴 견적서가 연결된 줄에서 다른 칸을 고쳐 저장해도 손으로 적은 세 칸은 DB 에 그대로다 — 연결을 풀면 다시 보인다", async () => {
  const { quoteId, orderId } = await createQuoteLinkedOrder("CELL-SAVE");

  // 표에서 `현황` 칸 하나를 고친다 — 칸 편집은 목록 한 줄을 통째로 실어 보낸다.
  const linked = await loadOrder(orderId);
  await saveCellEdit(linked, buildDomesticOrderCellUpdateFields(linked, "progressNote", "현황을 고쳤다"));

  const raw = await readRawQuoteColumns(orderId);
  assert.equal(raw.progressNote, "현황을 고쳤다", "전제가 깨졌다 — 고친 칸이 저장되지 않았다");
  assert.equal(raw.quoteId, quoteId, "칸 하나 고치는 저장에 견적서 연결이 풀렸다");
  assert.equal(raw.quoteNumber, "손으로 적은 견적서번호", "저장 한 번에 손 견적서번호가 견적서 값으로 덮였다");
  assert.equal(raw.quoteIssuedDate, "2096-01-05", "저장 한 번에 손 견적발행일이 견적서 값으로 덮였다");
  assert.equal(raw.amountExcludingVat, "777000.00", "저장 한 번에 손 금액이 견적서 값으로 덮였다");

  // 연결을 푼다 — 나머지 칸은 읽어 온 원본 그대로 싣고 quoteId 만 비운다.
  const beforeUnlink = await loadOrder(orderId);
  await saveCellEdit(
    beforeUnlink,
    buildDomesticOrderCellUpdateFields({ ...beforeUnlink, quoteId: null }, "progressNote", "현황을 고쳤다")
  );

  const unlinked = await loadOrder(orderId);
  assert.equal(unlinked.quoteId, null);
  // 연결이 풀리면 화면에 그리는 값이 다시 손 값이다(폼 안내문의 약속).
  assert.equal(unlinked.displayQuoteNumber, "손으로 적은 견적서번호");
  assert.equal(unlinked.displayQuoteIssuedDate, "2096-01-05");
  assert.equal(unlinked.displayAmountExcludingVat, "777000.00");
});

// ── 납기요청일 잇기 — 조회가 재료를 실어 오는가(파일 헤더) ────────────────

test("내자 목록이 연결된 건의 고객 요청 납기일을 실어 온다 — 빈 줄이 빌려 쓸 값이다", async () => {
  const caseId = await createTestCase(null, "2096-09-30");
  const orderId = await insertOrder({ repairCaseId: caseId });

  const found = await loadOrder(orderId);
  assert.equal(
    found.repairCaseCustomerRequestedDueDate,
    "2096-09-30",
    "조인이 그 칼럼을 안 골라 왔다 — 이 줄의 납기요청일 칸은 영영 빈칸이다"
  );
  // 이 줄에는 아직 납기요청일이 없다. 화면이 빌려 오는 조건이 바로 이것이다.
  assert.deepEqual(found.dueDates, []);
});

test("이 줄에 납기요청일이 있으면 두 벌이 다 실려 온다 — 고르는 일은 화면 쪽이다", async () => {
  // ⚠️ 조회가 한쪽을 미리 접어 버리면 화면은 그 날짜가 어디서 왔는지 알 수 없고
  // '빌려 온 값' 표시를 붙일 수 없게 된다.
  const caseId = await createTestCase(null, "2096-09-30");
  const orderId = await insertOrder({ repairCaseId: caseId });
  await insertDueDates(orderId, ["2096-08-20"]);

  const found = await loadOrder(orderId);
  assert.equal(found.repairCaseCustomerRequestedDueDate, "2096-09-30");
  assert.deepEqual(
    found.dueDates.map((entry) => entry.dueDate),
    ["2096-08-20"]
  );
});

test("수리 건 연결이 없으면 빌려 올 값도 없다", async () => {
  const orderId = await insertOrder({ repairCaseId: null });

  const found = await loadOrder(orderId);
  assert.equal(found.repairCaseCustomerRequestedDueDate, null);
  assert.deepEqual(found.dueDates, []);
});

test("한 건에 붙은 내자 날짜를 통틀어 걷어 온다 — 줄이 여럿이고 줄마다 날짜가 여럿이다", async () => {
  // 분할 발주(줄 여럿) × 분할 납품(줄 하나에 날짜 여럿). 수리 건 상세정보는
  // 이 묶음에서 가장 이른 하루를 고른다(도메인 함수).
  const caseId = await createTestCase();
  const first = await insertOrder({ repairCaseId: caseId });
  const second = await insertOrder({ repairCaseId: caseId });
  await insertDueDates(first, ["2096-09-30", "2096-11-01"]);
  await insertDueDates(second, ["2096-08-20"]);

  const dueDates = await listDomesticOrderDueDatesForRepairCase(caseId);
  assert.deepEqual([...dueDates].sort(), ["2096-08-20", "2096-09-30", "2096-11-01"]);
});

test("⚠️ 지운 발주 줄의 날짜는 세지 않는다 — 화면에 없는 줄이 값을 정하면 안 된다", async () => {
  const caseId = await createTestCase();
  const alive = await insertOrder({ repairCaseId: caseId });
  const removed = await insertOrder({ repairCaseId: caseId, isDeleted: true });
  await insertDueDates(alive, ["2096-09-30"]);
  // 지운 줄에 더 이른 날짜가 붙어 있다 — 세면 결과가 이 날짜로 뒤집힌다.
  await insertDueDates(removed, ["2096-01-05"]);

  const dueDates = await listDomesticOrderDueDatesForRepairCase(caseId);
  assert.deepEqual(dueDates, ["2096-09-30"]);
});

test("붙은 내자 줄이 없으면 빈 배열이다 — 오류가 아니라 '아직 없다'이다", async () => {
  const caseId = await createTestCase();

  assert.deepEqual(await listDomesticOrderDueDatesForRepairCase(caseId), []);
});

test("내자 줄은 있어도 날짜를 아직 안 적었으면 빈 배열이다", async () => {
  const caseId = await createTestCase();
  await insertOrder({ repairCaseId: caseId });

  assert.deepEqual(await listDomesticOrderDueDatesForRepairCase(caseId), []);
});

test("다른 건에 붙은 날짜는 섞이지 않는다", async () => {
  const mine = await createTestCase();
  const other = await createTestCase();
  const myOrder = await insertOrder({ repairCaseId: mine });
  const otherOrder = await insertOrder({ repairCaseId: other });
  await insertDueDates(myOrder, ["2096-09-30"]);
  await insertDueDates(otherOrder, ["2096-01-05"]);

  assert.deepEqual(await listDomesticOrderDueDatesForRepairCase(mine), ["2096-09-30"]);
  assert.deepEqual(await listDomesticOrderDueDatesForRepairCase(other), ["2096-01-05"]);
});

test("연결이 없는 내자 줄의 날짜는 어느 건에도 붙지 않는다", async () => {
  const caseId = await createTestCase();
  const orphan = await insertOrder({ repairCaseId: null });
  await insertDueDates(orphan, ["2096-01-05"]);

  assert.deepEqual(await listDomesticOrderDueDatesForRepairCase(caseId), []);
});

// ── 🔴 「납기 역전」을 재는 재료가 실제로 실려 오는가 (2026-10-30) ──────────
//
// 사내 목표 완료일이 `납기요청일` 칸에 보이는 날짜보다 늦으면 그 날짜가 굵은
// 붉은색이 되고 「협의 필요」가 붙는다(사용자 요구). 판정 자체는 값으로 도는
// 시험이 보고(domain/due-date-inversion.test.ts), 화면까지 닿는 사슬은 글자로 보는
// 시험이 본다(components/domestic-orders/domestic-order-due-date-inversion.test.ts).
//
// 🔴 **여기서만 잡히는 결함이 따로 있다.** 재료는 셋이고(사내 목표 완료일 · 지금
// 상태 · 실제 출하일) 셋 다 **연결된 수리 건**에서 오는데, 질의가 그중 하나를 안
// 골라 오면 아무 오류 없이 null 이 내려온다 — 그러면 경보가 조용히 안 뜨거나(목표
// 출하일이 빠진 경우) 이미 나간 건에까지 붉은 글이 남는다(상태가 빠진 경우). 화면
// 시험은 손으로 만든 줄을 넘기므로 그 둘을 전부 통과시킨다.
//
// 🔵 상태는 **단계를 조인해야** 온다. 그 조인을 빠뜨려도 null 이 내려오므로, 아래
// 첫 시험은 DB 가 말하는 그 건의 단계 상태와 **맞대어** 본다 — null 인지만 보면
// 조인이 통째로 없어도 초록색이다.

test("🔴 역전을 재는 재료 셋이 목록에 실려 온다 — 그리고 그 줄은 역전으로 판정된다", async () => {
  // 고객이 8월 31일을 달라고 했는데 우리가 잡아 둔 출하일은 9월 10일이다.
  const caseId = await createTestCase(null, "2096-08-31", "2096-09-10");
  const orderId = await insertOrder({ repairCaseId: caseId });

  const found = await loadOrder(orderId);
  assert.equal(
    found.repairCaseInternalTargetShipmentDate,
    "2096-09-10",
    "조인이 사내 목표 완료일을 안 골라 왔다 — 경보가 영영 안 뜬다"
  );
  assert.equal(found.repairCaseActualShipmentDate, null, "아직 안 나간 건이어야 한다");

  // 🔴 상태는 DB 가 말하는 값과 맞대어 본다(null 인지만 보면 조인이 없어도 통과한다).
  const [step] = await db
    .select({ repairStatus: workflowSteps.repairStatus })
    .from(repairCases)
    .innerJoin(workflowSteps, eq(workflowSteps.id, repairCases.currentWorkflowStepId))
    .where(eq(repairCases.id, caseId));
  assert.ok(step, "표본 확인 — 방금 만든 건에 단계가 붙어 있어야 한다");
  assert.notEqual(step.repairStatus, null, "표본이 비었다 — 그 단계에 상태가 없다");
  assert.equal(found.repairCaseStatus, step.repairStatus, "단계 조인이 상태를 안 실어 온다");

  // 재료가 다 왔으니 판정이 선다 — 이 줄에 날짜가 없어 수리 건의 8월 31일을 빌린다.
  assert.equal(isDomesticOrderDueDateInverted(found), true);
});

test("🔴 이 줄에 적힌 납기요청일이 이긴다 — 그 날짜가 목표일보다 늦으면 역전이 아니다", async () => {
  const caseId = await createTestCase(null, "2096-08-31", "2096-09-10");
  const orderId = await insertOrder({ repairCaseId: caseId });
  // 발주서에 적힌 날은 12월 1일이다. 수리 건의 8월 31일로 재면 역전이지만, 이 칸에
  // 보이는 것은 12월 1일이고 그 날로 재면 역전이 아니다.
  await insertDueDates(orderId, ["2096-12-01"]);

  assert.equal(isDomesticOrderDueDateInverted(await loadOrder(orderId)), false);

  // 대조 — 같은 줄의 날짜를 목표일보다 이르게 바꾸면 경보가 선다. 이것이 없으면 위
  // 단언은 재료가 통째로 안 와도 초록색이다.
  const second = await insertOrder({ repairCaseId: caseId });
  await insertDueDates(second, ["2096-09-20", "2096-09-01"]);
  assert.equal(
    isDomesticOrderDueDateInverted(await loadOrder(second)),
    true,
    "가장 이른 9월 1일이 목표일 9월 10일보다 이른데 경보가 안 선다"
  );
});

test("🔴 이미 나간 건에는 뜨지 않는다 — 이 화면에서도", async () => {
  const caseId = await createTestCase("2096-09-11", "2096-08-31", "2096-09-10");
  const orderId = await insertOrder({ repairCaseId: caseId });

  const found = await loadOrder(orderId);
  assert.equal(found.repairCaseActualShipmentDate, "2096-09-11", "출하일이 안 실려 왔다");
  assert.equal(
    isDomesticOrderDueDateInverted(found),
    false,
    "나간 건에 「협의 필요」가 남았다 — 할 일이 없는 말이다"
  );
});

test("🔴 수리 건이 없는 줄(별도 건)은 역전을 재지 않는다 — 잴 재료가 없다", async () => {
  // 분할 납품하는 별도 건이 이 모양이다(납기일은 여럿인데 사내 목표 완료일이 없다).
  const orderId = await insertOrder({ repairCaseId: null });
  await insertDueDates(orderId, ["2096-01-05", "2096-02-05"]);

  const found = await loadOrder(orderId);
  assert.equal(found.repairCaseInternalTargetShipmentDate, null);
  assert.equal(found.repairCaseStatus, null, "연결이 없는데 단계 상태가 실려 왔다");
  assert.equal(isDomesticOrderDueDateInverted(found), false);
});

// ── listQuoteInfoForRepairCases — 완료된 줄은 후보에서 빠진다 (2026-10-07) ──
//
// 「고객 안내 현황」이 쓰는 조회다. 내자 정리에서 **완료 처리된 줄은 이미 출하가
// 끝났다**는 뜻이므로(사용자 설명 2026-10-07), 진행 중인 건의 견적서 번호를 묻는
// 이 화면에 그 줄의 값이 나오면 안 된다. 완료 판정은 completed_at 한 곳이다
// (schema/domestic-orders.ts · domain/domestic-order-list.ts 의
// isDomesticOrderCompleted).
//
// 🔴 여기서 꼭 지켜야 하는 것은 **거르는 자리가 "가장 늦은 줄 고르기"보다
// 앞**이라는 점이다. 뒤에서 번호만 지우면 완료된 줄이 견적발행일이 더 늦을 때
// 조용히 다시 이긴다 — 아래 두 번째 시험이 그 자리를 지킨다.

/** 완료 시각 한 점. 어느 날인지는 상관없다 — NULL 이 아니라는 것만이 뜻이다. */
const COMPLETED_AT = new Date("2096-07-15T01:00:00.000Z");

test("완료된 줄과 완료 안 된 줄이 함께 있으면 완료 안 된 줄의 견적서번호가 나온다", async () => {
  const caseId = await createTestCase();
  await insertOrder({
    repairCaseId: caseId,
    quoteNumber: "완료-Q-001",
    quoteIssuedDate: "2096-07-01",
    orderIssuedDate: "2096-07-02",
    completedAt: COMPLETED_AT,
  });
  await insertOrder({
    repairCaseId: caseId,
    quoteNumber: "진행-Q-002",
    quoteIssuedDate: "2096-07-05",
    orderIssuedDate: "2096-07-06",
  });

  const info = (await listQuoteInfoForRepairCases([caseId])).get(caseId);
  assert.ok(info, "완료 안 된 줄이 있는데 결과에서 그 건이 통째로 빠졌다");
  assert.equal(info.quoteNumber, "진행-Q-002", "출하가 끝난 줄의 번호가 나왔다");
  // 세 값은 같은 줄에서 나와야 한다(RepairCaseQuoteInfo 의 전제).
  assert.equal(info.quoteIssuedDate, "2096-07-05");
  assert.equal(info.orderIssuedDate, "2096-07-06");
});

test("🔴 완료된 줄의 견적발행일이 더 늦어도 완료 안 된 줄이 이긴다", async () => {
  // 고르는 규칙은 "견적발행일이 가장 늦은 줄"이다. 완료 거르기가 그 비교보다
  // 뒤에 있으면 이 모양에서 완료된 줄이 이긴다 — 그래서 이 시험이 있다.
  const caseId = await createTestCase();
  await insertOrder({
    repairCaseId: caseId,
    quoteNumber: "완료-나중-Q-009",
    quoteIssuedDate: "2096-12-31",
    orderIssuedDate: "2096-12-31",
    completedAt: COMPLETED_AT,
  });
  await insertOrder({
    repairCaseId: caseId,
    quoteNumber: "진행-먼저-Q-003",
    quoteIssuedDate: "2096-01-02",
    orderIssuedDate: "2096-01-03",
  });

  const info = (await listQuoteInfoForRepairCases([caseId])).get(caseId);
  assert.ok(info, "완료 안 된 줄이 있는데 결과에서 그 건이 통째로 빠졌다");
  assert.equal(info.quoteNumber, "진행-먼저-Q-003", "발행일이 더 늦은 완료 줄이 이겼다");
  assert.equal(info.quoteIssuedDate, "2096-01-02");
  assert.equal(info.orderIssuedDate, "2096-01-03");
});

test("줄이 전부 완료면 그 수리 건은 결과에 없다 — 부르는 쪽이 공유폴더를 본다", async () => {
  // 결과에 없는 것이 맞는 동작이다. queries/customer-portal.ts 는 번호가 없는
  // 건에 한해 공유폴더에서 견적서 번호를 읽는다(2026-10-07, 커밋 8a3e7b5).
  const caseId = await createTestCase();
  await insertOrder({
    repairCaseId: caseId,
    quoteNumber: "완료-Q-004",
    quoteIssuedDate: "2096-07-01",
    orderIssuedDate: "2096-07-02",
    completedAt: COMPLETED_AT,
  });
  await insertOrder({
    repairCaseId: caseId,
    quoteNumber: "완료-Q-005",
    quoteIssuedDate: "2096-07-08",
    orderIssuedDate: "2096-07-09",
    completedAt: COMPLETED_AT,
  });

  const result = await listQuoteInfoForRepairCases([caseId]);
  assert.equal(result.has(caseId), false, "전부 출하가 끝났는데 번호가 나왔다");
});

test("대조 — 같은 줄에서 완료 표시만 빼면 그 번호가 다시 나온다", async () => {
  // 위 세 시험이 "조회가 이 건을 통째로 못 읽는" 다른 이유로도 초록색이 될 수
  // 있다. 같은 자료에서 completed_at 만 비워 번호가 돌아오는 것을 확인한다.
  const caseId = await createTestCase();
  const orderId = await insertOrder({
    repairCaseId: caseId,
    quoteNumber: "완료-Q-006",
    quoteIssuedDate: "2096-07-01",
    orderIssuedDate: "2096-07-02",
    completedAt: COMPLETED_AT,
  });
  assert.equal((await listQuoteInfoForRepairCases([caseId])).has(caseId), false);

  await db.update(domesticOrders).set({ completedAt: null }).where(eq(domesticOrders.id, orderId));

  const info = (await listQuoteInfoForRepairCases([caseId])).get(caseId);
  assert.ok(info, "완료 표시를 뺐는데도 그 건이 결과에 없다");
  assert.equal(info.quoteNumber, "완료-Q-006");
  assert.equal(info.quoteIssuedDate, "2096-07-01");
  assert.equal(info.orderIssuedDate, "2096-07-02");
});

// ── listRepairCaseIdsWithOrderIssuedDate — 끝난 건도 찾아진다 (2026-11-11) ──
//
// 수리 건 상세 「발주서」 탭의 통로가 쓰는 조회다. 묻는 것은 **발주가 나갔는가**
// 하나뿐이고, 나갔으면 통로가 공유폴더를 L/N + S/N 으로 뒤진다.
//
// 🔴 바로 위 묶음과 **일부러 반대**다. listQuoteInfoForRepairCases 는 완료된 줄을
// 빼는데(2026-10-07), 그것을 발주서 탭이 쓰면 **수리가 끝나는 순간 발주서가 영영 안
// 보인다** — 발주발행일이 적혀 있고 공유폴더에 PDF 가 있는데도 화면에는 「아직
// 발주발행일이 적혀 있지 않습니다」가 떴다(운영 실측 2026-11-11, 고객사와 무관).
// 과거 건을 찾아보는 것이 그 탭의 쓰임새라 정반대였다. 사용자 결정 2026-11-11:
// **완료된 건도 보여 준다.**
//
// 🔴 그래서 여기서 가장 비싼 단언은 **같은 자료에 두 조회를 나란히 물어 답이
// 갈리는가**다. 누가 통로를 옛 함수로 되돌리거나 새 함수에 completed_at 조건을
// 보태면 그 자리가 먼저 빨개진다.

test("🔴 완료된 줄만 있어도 발주발행일이 있으면 찾아진다 — 끝난 건의 발주서", async () => {
  const caseId = await createTestCase();
  await insertOrder({
    repairCaseId: caseId,
    quoteNumber: "끝난-Q-101",
    quoteIssuedDate: "2096-07-01",
    orderIssuedDate: "2096-07-02",
    completedAt: COMPLETED_AT,
  });

  const found = await listRepairCaseIdsWithOrderIssuedDate([caseId]);
  assert.equal(found.has(caseId), true, "수리가 끝난 건의 발주발행일을 못 봤다");

  // 🔴 대조 — **같은 자료**에서 옛 조회는 이 건을 못 찾는다. 이 줄이 없으면 위 단언이
  //    「두 조회가 사실 같다」는 상태에서도 초록이라 결함을 못 잡는다.
  assert.equal(
    (await listQuoteInfoForRepairCases([caseId])).has(caseId),
    false,
    "옛 조회가 완료된 줄을 더는 빼지 않는다 — 두 함수를 가른 까닭이 사라졌다"
  );
});

test("발주발행일이 하나도 없으면 안 찾아진다 — 발주가 아직 안 나간 건", async () => {
  // 🔴 이 건은 내자 줄이 **있다**. 줄이 없어서 못 찾은 것과 가르려면 줄이 있어야 한다.
  const caseId = await createTestCase();
  await insertOrder({
    repairCaseId: caseId,
    quoteNumber: "견적만-Q-102",
    quoteIssuedDate: "2096-07-03",
    orderIssuedDate: null,
  });
  // 완료된 줄에도 발행일이 없다 — 완료 여부와 무관하게 「없으면 없다」여야 한다.
  await insertOrder({
    repairCaseId: caseId,
    quoteNumber: "견적만-Q-103",
    quoteIssuedDate: "2096-07-04",
    orderIssuedDate: null,
    completedAt: COMPLETED_AT,
  });

  const found = await listRepairCaseIdsWithOrderIssuedDate([caseId]);
  assert.equal(found.has(caseId), false, "발주발행일이 없는데 찾아졌다");
});

test("완료 안 된 줄에 발주발행일이 있으면 찾아진다 — 2026-10-12 부터의 동작 그대로", async () => {
  const caseId = await createTestCase();
  await insertOrder({
    repairCaseId: caseId,
    quoteNumber: "진행-Q-104",
    quoteIssuedDate: "2096-07-05",
    orderIssuedDate: "2096-07-06",
  });

  const found = await listRepairCaseIdsWithOrderIssuedDate([caseId]);
  assert.equal(found.has(caseId), true, "진행 중인 건의 발주발행일을 못 봤다");
});

test("🔴 줄을 가리지 않는다 — 견적발행일로 지는 줄에만 발주발행일이 있어도 찾아진다", async () => {
  // 옛 조회는 견적발행일이 가장 늦은 줄을 고른 뒤 **그 줄의** 발주발행일을 본다.
  // 그 규칙을 이 함수에 베껴 오면 아래 모양에서 막힌다 — 이긴 줄(늦은 견적발행일)에는
  // 발주발행일이 없기 때문이다. 분할 발주가 실제로 이 모양이 된다.
  const caseId = await createTestCase();
  await insertOrder({
    repairCaseId: caseId,
    quoteNumber: "먼저-Q-105",
    quoteIssuedDate: "2096-01-02",
    orderIssuedDate: "2096-01-03",
  });
  await insertOrder({
    repairCaseId: caseId,
    quoteNumber: "나중-Q-106",
    quoteIssuedDate: "2096-12-31",
    orderIssuedDate: null,
  });

  // 전제 확인 — 옛 조회는 실제로 「이긴 줄」의 빈 발주발행일을 내고 있다.
  const info = (await listQuoteInfoForRepairCases([caseId])).get(caseId);
  assert.ok(info, "표본이 비었다 — 옛 조회가 이 건을 아예 못 읽는다");
  assert.equal(info.quoteNumber, "나중-Q-106");
  assert.equal(info.orderIssuedDate, null, "표본이 재려는 모양이 아니다");

  const found = await listRepairCaseIdsWithOrderIssuedDate([caseId]);
  assert.equal(found.has(caseId), true, "줄을 가려 멀쩡히 나간 발주서를 막았다");
});

test("지운 내자 줄의 발주발행일은 세지 않는다", async () => {
  // 화면에 없는 줄이 공유폴더를 여는 근거가 되면 안 된다 — 이 파일의 다른 묶음과
  // 같은 잣대다(지운 발주 줄의 날짜는 세지 않는다).
  const caseId = await createTestCase();
  await insertOrder({
    repairCaseId: caseId,
    quoteNumber: "지운-Q-107",
    quoteIssuedDate: "2096-07-07",
    orderIssuedDate: "2096-07-08",
    isDeleted: true,
  });

  const found = await listRepairCaseIdsWithOrderIssuedDate([caseId]);
  assert.equal(found.has(caseId), false, "지운 줄의 발주발행일이 세어졌다");
});

test("여러 건을 한 번에 묻는다 — 있는 건만 담겨 온다 · 빈 목록은 빈 답", async () => {
  // 통로는 한 건만 묻지만 모양이 「여럿 받아 Set」이다. 담기는 쪽과 안 담기는 쪽을
  // **같은 호출**에서 함께 재야 「전부 담는다」나 「전부 뺀다」가 걸린다.
  const withDate = await createTestCase();
  const withoutDate = await createTestCase();
  await insertOrder({
    repairCaseId: withDate,
    orderIssuedDate: "2096-07-09",
    completedAt: COMPLETED_AT,
  });
  await insertOrder({ repairCaseId: withoutDate, orderIssuedDate: null });

  const found = await listRepairCaseIdsWithOrderIssuedDate([withDate, withoutDate]);
  assert.equal(found.has(withDate), true);
  assert.equal(found.has(withoutDate), false);
  // 묻지 않은 건이 섞여 들어오지 않는다(이 스위트가 만든 다른 건들이 있다).
  assert.deepEqual([...found], [withDate]);

  assert.equal((await listRepairCaseIdsWithOrderIssuedDate([])).size, 0);
});
