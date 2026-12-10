import "../../../../scripts/load-env";

import { after, afterEach, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { asc, eq, inArray, like } from "drizzle-orm";

import { db, pgClient } from "../connection";
import {
  auditLogs,
  notificationAcknowledgements,
  portalApprovalDelegations,
  quoteApprovals,
  quotes,
  shipmentApprovalRouteSteps,
  shipmentApprovalRoutes,
  users,
} from "../schema";
import { createQuote, updateQuote } from "../mutations/quotes";
import { decideQuoteApproval, requestQuoteApproval } from "../mutations/quote-approvals";
import { restoreQuote, softDeleteQuote } from "../mutations/quote-trash";
import { saveShipmentApprovalRoute } from "../mutations/shipment-approval-routes";
import { getCurrentShipmentApprovalRoute } from "./shipment-approval-routes";
import { listQuoteApprovalsPendingMyApproval } from "./quote-approvals-pending";
import {
  listMyGrantedApprovalOutcomes,
  listMyRejectedApprovalOutcomes,
  type ApprovalOutcome,
} from "./approval-outcome-notifications";
import { listMyNotifications } from "./notifications";
import {
  QUOTE_APPROVAL_AUTO_REJECT_REASON,
  QUOTE_APPROVAL_ROUTE_SCOPE,
} from "@/lib/domain/quote-approval-rules";
import type { NotificationItem, NotificationKind } from "@/lib/domain/notifications";
import type { Role } from "@/lib/domain/types";
import type { QuoteFields } from "@/lib/validation/quote-input";

/**
 * ============================================================================
 * 견적서 결재 알림 — 실제 DB (시험 DB)
 * ============================================================================
 * 종 알림 세 줄을 본다:
 *  · 「견적서 결재 대기」(queries/quote-approvals-pending.ts)
 *  · 「승인 완료」·「반려됨」의 견적서 갈래(queries/approval-outcome-notifications.ts)
 * 그리고 셋 다 레지스트리(listMyNotifications)에 실려 실제로 종에 나오는지까지.
 *
 * 결재 사슬은 **진짜 mutation 으로** 만든다(requestQuoteApproval · decideQuoteApproval)
 * — 「중간 단계 승인이면 다음 단계 행이 더 늦게 생긴다」는 사슬의 모양이 「최종 승인」
 * 판정의 전제라서, 손으로 흉내 낸 행이 아니라 사슬 잇는 코드가 만든 행으로 봐야 뜻이
 * 있다(approval-outcome-notifications.integration.test.ts 와 같은 규약).
 *
 * 이 파일이 못 박는 것:
 *  1. 🔴 **지정된 결재자에게만** 뜬다 — 다음 단계 승인자에게도, 제삼자에게도 없다.
 *  2. 🔴 최고관리자에게는 **비상구로** 뜬다 — 기존 결재 알림 둘과 같은 함수, 같은 답.
 *  3. 🔴 **처리된 건은 안 뜬다** — 승인하면 다음 단계로 넘어가고, 반려하면 사라진다.
 *  4. 🔴 **한 요청에 알림 하나** — 단계가 나아가도 한 장에 한 줄이다.
 *  5. 휴지통에 간 견적서의 결재는 뜨지 않는다(누르면 갈 화면이 없다).
 *  6. 🔴 결과 알림은 **마지막 단계 승인**에만(반려는 어느 단계에서든). 받는 사람은
 *     2026-11-12 부터 갈린다 — 승인 완료는 요청자 **또는 영업·관리자·최고관리자**,
 *     반려는 **요청자뿐**이다. 🔵 이 파일의 사람은 최고관리자 하나만 빼고 전부 영업이라
 *     그 넓히기가 여기서 그대로 드러난다.
 *  7. 🔴 결정자가 **보는 사람 본인**이면 그 사람에게는 알리지 않는다(최고관리자 비상구 ·
 *     마지막 단계를 결재한 사람). 넓어진 뒤에도 그대로다.
 *  8. 🔴 승인 뒤 견적서를 고쳐도(APPROVED_OUTDATED) 이미 난 승인 **사건**은 그대로다 —
 *     고칠 때마다 종에 줄이 서지 않는다.
 *
 * ── 격리·청소 규약 ──────────────────────────────────────────────────────
 * mutations/quote-approvals.integration.test.ts 를 그대로 본떴다. 이 파일이 만든
 * "quotenotify-test-" 계정과 "QN-TEST-{토큰}-" 견적서만 쓰고,
 * ⚠️ **판·단계는 afterEach 로 반드시 걷는다** — 시험 DB 에 판이 남으면 다른 시험
 * 파일이 갑자기 결재선을 타면서 깨진다. 사람 참조가 RESTRICT 라 삭제에는 순서가
 * 있다: 결재 행 → 견적서 → 단계 → 판 → 확인 기록 → 감사 기록 → 사람.
 * ============================================================================
 */

const RUN = randomUUID().slice(0, 8);
const TEST_EMAIL_PREFIX = "quotenotify-test-";
const TEST_QUOTE_NUMBER_PREFIX = `QN-TEST-${RUN}-`;
const TEST_QUOTE_DATE = "2096-04-10";

/** 견적서를 고칠 수 있는 역할(quotes WRITE 기본값)이다 — 요청을 올린다. */
let requesterId: string;
let stepAId: string;
let stepBId: string;
/** 자격은 있는데 결재선에는 없는 사람 — 지정 관문에 막혀야 한다. */
let outsiderId: string;
/** 판을 저장하는 사람 + 「언제나 처리할 수 있는」 비상구. */
let superAdminId: string;

const createdTestUserIds: string[] = [];
const createdQuoteIds: string[] = [];
/**
 * 🔴 **역할을 적어 둔다**(2026-11-12). 「승인 완료」 조회가 사용자 id 와 함께 **역할**을
 * 받게 됐다 — 영업·관리자·최고관리자는 남이 올린 결재의 결과도 본다
 * (queries/approval-outcome-notifications.ts). 시험이 아무 역할이나 넘기면 그 사람의
 * 진짜 자격과 어긋난 답을 재게 되므로, 만들 때의 역할 그대로 묻는다.
 * 🔵 이 파일의 기본 역할이 **영업**이라는 것이 그대로 뜻을 갖는다 — 견적서를 올리는
 *    사람이 곧 넓어진 역할이다.
 */
const createdUserRoles = new Map<string, Role>();

async function createTestUser(
  name: string,
  overrides: Partial<typeof users.$inferInsert> = {}
): Promise<string> {
  const [row] = await db
    .insert(users)
    .values({
      email: `${TEST_EMAIL_PREFIX}${randomUUID().slice(0, 8)}@example.test`,
      name,
      role: "SALES",
      approvalStatus: "APPROVED",
      isActive: true,
      isDeveloper: false,
      ...overrides,
    })
    .returning({ id: users.id });
  createdTestUserIds.push(row.id);
  createdUserRoles.set(row.id, (overrides.role as Role | undefined) ?? "SALES");
  return row.id;
}

/** 그 사람의 역할. 모르는 사람을 물으면 조용히 엉뚱한 답을 내지 않게 멈춘다. */
function roleOf(userId: string): Role {
  const role = createdUserRoles.get(userId);
  assert.ok(role, `이 파일이 만들지 않은 사람이다: ${userId}`);
  return role;
}

/** 이 사람이 지금 보는 **이 실행의** 승인 완료. 역할은 그 사람의 진짜 역할로 묻는다. */
async function grantedOfThisRun(userId: string): Promise<QuoteOutcome[]> {
  return ofThisRun(await listMyGrantedApprovalOutcomes(userId, roleOf(userId)));
}

/** 필수 칸만 채운 한 장. 견적서는 수리 건·고객사가 없어도 만들 수 있다. */
function quoteFields(overrides: Partial<QuoteFields> = {}): QuoteFields {
  return {
    quoteNumber: `${TEST_QUOTE_NUMBER_PREFIX}${randomUUID().slice(0, 8)}`,
    kind: "DOMESTIC",
    quoteDate: TEST_QUOTE_DATE,
    repairCaseId: null,
    intakeNumberText: null,
    customerId: null,
    customerNameText: "알림시험 공급처",
    // 「새 고객사로 등록」을 누르지 않은 장(2026-11-06) — 고객사를 만들지 않는다.
    newCustomerName: null,
    modelNameText: null,
    lotNumberText: null,
    serialNumberText: null,
    faultDescriptionText: null,
    subject: "알림 시험 견적",
    validity: null,
    delivery: null,
    payment: null,
    remarks: null,
    workCost: "0",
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
    ...overrides,
  };
}

type TestQuote = { id: string; quoteNumber: string; version: number; fields: QuoteFields };

async function createTestQuote(actorUserId: string = requesterId): Promise<TestQuote> {
  const fields = quoteFields();
  const created = await createQuote({ fields, actorUserId });
  assert.equal(created.ok, true, `setup quote create failed: ${JSON.stringify(created)}`);
  if (!created.ok) throw new Error("unreachable");
  createdQuoteIds.push(created.id);
  return { id: created.id, quoteNumber: fields.quoteNumber, version: created.version, fields };
}

/**
 * 그 장을 한 번 고쳐 판 번호를 올린다.
 *
 * 🔴 **2026-10-31 부터 이 길은 결재까지 건드린다** — 올라가 있던 결재(대기 중 ·
 * 승인됨)가 **자동으로 반려된다**(mutations/quote-approval-auto-reject.ts).
 * 「판 번호만 올리고 결재는 그대로 두는」 길이 필요하면 아래
 * bumpQuoteVersionWithoutTouchingApproval 을 쓴다.
 *
 * `actorUserId` 를 받는 것은 **자동 반려의 반려자가 누구인가**가 결과 알림에
 * 그대로 걸리기 때문이다 — 결과 조회는 결정자가 요청자 본인이면 알리지 않는다.
 */
async function bumpQuoteVersion(
  quote: TestQuote,
  actorUserId: string = requesterId
): Promise<number> {
  const fields = { ...quote.fields, subject: `고침 ${randomUUID().slice(0, 4)}` };
  const updated = await updateQuote({
    id: quote.id,
    expectedVersion: quote.version,
    fields,
    actorUserId,
  });
  assert.equal(updated.ok, true, `setup quote update failed: ${JSON.stringify(updated)}`);
  if (!updated.ok) throw new Error("unreachable");
  quote.fields = fields;
  quote.version = updated.version;
  return updated.version;
}

/**
 * 🔴 **결재를 건드리지 않고** 판 번호만 올린다 — 휴지통에 넣었다 되살린다.
 *
 * 2026-10-31 전에는 「견적서를 한 번 고친다」가 그 일을 했지만, 이제 고치기는
 * 결재를 자동으로 반려한다. 그런데 **「승인은 살아 있는데 판 번호가 다르다」**
 * (APPROVED_OUTDATED)는 여전히 일어날 수 있는 상태이고, 그때 결과 알림이 어떻게
 * 되는지를 재야 한다 — 휴지통 두 길이 결재를 보지 않고 version 을 +1 하므로
 * (mutations/quote-trash.ts) 이 왕복이 그 상태를 만드는 길이다.
 */
async function bumpQuoteVersionWithoutTouchingApproval(quote: TestQuote): Promise<number> {
  const deleted = await softDeleteQuote({
    quoteId: quote.id,
    expectedVersion: quote.version,
    actorUserId: requesterId,
    reason: "판 번호만 올리기 위한 왕복",
  });
  assert.equal(deleted.ok, true, `setup soft delete failed: ${JSON.stringify(deleted)}`);
  if (!deleted.ok) throw new Error("unreachable");
  const restored = await restoreQuote({
    quoteId: quote.id,
    expectedVersion: deleted.version,
    actorUserId: requesterId,
  });
  assert.equal(restored.ok, true, `setup restore failed: ${JSON.stringify(restored)}`);
  if (!restored.ok) throw new Error("unreachable");
  quote.version = restored.version;
  return restored.version;
}

async function saveQuoteRoute(approverUserIds: string[]): Promise<void> {
  const result = await saveShipmentApprovalRoute(
    approverUserIds,
    superAdminId,
    QUOTE_APPROVAL_ROUTE_SCOPE
  );
  assert.equal(result.ok, true, `setup route save failed: ${JSON.stringify(result)}`);
}

async function request(quote: TestQuote, actorUserId: string = requesterId): Promise<void> {
  const requested = await requestQuoteApproval({
    quoteId: quote.id,
    actorUserId,
    requestReason: "검토 부탁드립니다",
  });
  assert.equal(requested.ok, true, `요청이 막혔다: ${JSON.stringify(requested)}`);
}

async function decide(
  quote: TestQuote,
  actorUserId: string,
  decision: "APPROVED" | "REJECTED",
  decisionReason: string | null = null
): Promise<void> {
  const decided = await decideQuoteApproval({
    quoteId: quote.id,
    decision,
    actorUserId,
    decisionReason,
  });
  assert.equal(decided.ok, true, `결재가 막혔다: ${JSON.stringify(decided)}`);
}

/** 이 사람의 종 알림 중 그 종류만 — 시험 DB 에 남의 알림이 섞여 있어도 흔들리지 않게. */
async function bellItems(
  actorUserId: string,
  role: Role,
  kind: NotificationKind
): Promise<NotificationItem[]> {
  const items = await listMyNotifications(actorUserId, role);
  return items.filter((item) => item.kind === kind);
}

type QuoteOutcome = Extract<ApprovalOutcome, { source: "QUOTE" }>;

/**
 * 결과 목록에서 **이 파일이 만든 견적서의 것만** 골라 낸다. 시험 DB 는 파일마다
 * 공유되므로, 접수 건·불출의 결과가 섞여 있어도 흔들리지 않게 갈래와 발행번호로
 * 두 번 가린다.
 */
function ofThisRun(rows: readonly ApprovalOutcome[]): QuoteOutcome[] {
  return rows.flatMap((row) =>
    row.source === "QUOTE" && row.quoteNumber.startsWith(TEST_QUOTE_NUMBER_PREFIX) ? [row] : []
  );
}

async function removeFixtures(): Promise<void> {
  if (createdTestUserIds.length > 0) {
    // 결재 행이 먼저다 — 판을 RESTRICT 로 참조한다. 견적서가 완전 삭제되면
    // quote_id 가 NULL 로 풀리므로 **요청자**로도 한 번 더 고른다.
    await db
      .delete(quoteApprovals)
      .where(inArray(quoteApprovals.requestedByUserId, createdTestUserIds));
  }
  if (createdQuoteIds.length > 0) {
    await db.delete(quoteApprovals).where(inArray(quoteApprovals.quoteId, createdQuoteIds));
    await db.delete(quotes).where(inArray(quotes.id, createdQuoteIds));
    createdQuoteIds.length = 0;
  }
  if (createdTestUserIds.length > 0) {
    // 🔴 포털이 써 준 위임 줄도 사람을 RESTRICT 로 둘 가리킨다(2026-11-16). 남으면
    //    이 파일의 계정 삭제가 막힌다.
    await db
      .delete(portalApprovalDelegations)
      .where(inArray(portalApprovalDelegations.delegateUserId, createdTestUserIds));
    await db
      .delete(shipmentApprovalRouteSteps)
      .where(inArray(shipmentApprovalRouteSteps.approverUserId, createdTestUserIds));
    await db
      .delete(shipmentApprovalRoutes)
      .where(inArray(shipmentApprovalRoutes.createdByUserId, createdTestUserIds));
    await db
      .delete(notificationAcknowledgements)
      .where(inArray(notificationAcknowledgements.userId, createdTestUserIds));
    // audit_logs.actor_user_id → users (restrict): 행위자로만 고른다 —
    // target_record_id 로 고르는 모양은 test-cleanup-static-safety.test.ts 가 금지한다.
    await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, createdTestUserIds));
  }
}

/** 이전 실행이 중간에 끊겨 남은 이 파일의 계정과 그 흔적까지 걷는다. */
async function removeLeftovers(): Promise<void> {
  const leftovers = await db
    .select({ id: users.id })
    .from(users)
    .where(like(users.email, `${TEST_EMAIL_PREFIX}%`));
  const ids = leftovers.map((row) => row.id);
  if (ids.length === 0) return;

  await db.delete(quoteApprovals).where(inArray(quoteApprovals.requestedByUserId, ids));
  await db.delete(quotes).where(inArray(quotes.createdBy, ids));
  await db
    .delete(portalApprovalDelegations)
    .where(inArray(portalApprovalDelegations.delegateUserId, ids));
  await db
    .delete(shipmentApprovalRouteSteps)
    .where(inArray(shipmentApprovalRouteSteps.approverUserId, ids));
  await db.delete(shipmentApprovalRoutes).where(inArray(shipmentApprovalRoutes.createdByUserId, ids));
  await db.delete(notificationAcknowledgements).where(inArray(notificationAcknowledgements.userId, ids));
  await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, ids));
  await db.delete(users).where(inArray(users.id, ids));
}

before(async () => {
  await removeLeftovers();

  assert.equal(
    await getCurrentShipmentApprovalRoute(QUOTE_APPROVAL_ROUTE_SCOPE),
    null,
    "이 시험은 견적서 승인 절차가 하나도 없는 상태를 전제로 합니다"
  );

  requesterId = await createTestUser("견적알림시험 요청자");
  stepAId = await createTestUser("견적알림시험 1단계");
  stepBId = await createTestUser("견적알림시험 2단계");
  outsiderId = await createTestUser("견적알림시험 제삼자");
  superAdminId = await createTestUser("견적알림시험 최고관리자", { role: "SUPER_ADMIN" });
});

afterEach(async () => {
  await removeFixtures();
});

after(async () => {
  await removeFixtures();
  await db.delete(users).where(like(users.email, `${TEST_EMAIL_PREFIX}%`));
  await pgClient.end({ timeout: 5 });
});

describe("견적서 결재 대기 — 지금 내 차례인 것만", () => {
  test("🔴 지정된 1단계 승인자에게만 뜬다 — 다음 단계도, 제삼자도, 요청자도 못 본다", async () => {
    await saveQuoteRoute([stepAId, stepBId]);
    const quote = await createTestQuote();
    await request(quote);

    const mine = await listQuoteApprovalsPendingMyApproval(stepAId);
    assert.equal(mine.length, 1, "지정된 사람에게 안 뜬다 — 이 실패는 화면에 아무 표시도 남기지 않는다");
    assert.equal(mine[0].quoteId, quote.id);
    assert.equal(mine[0].quoteNumber, quote.quoteNumber);
    assert.equal(mine[0].routeStepOrder, 1);
    assert.equal(mine[0].requestedByUserId, requesterId);
    assert.equal(mine[0].requestedByName, "견적알림시험 요청자");

    assert.deepEqual(await listQuoteApprovalsPendingMyApproval(stepBId), [], "아직 2단계 차례가 아니다");
    assert.deepEqual(await listQuoteApprovalsPendingMyApproval(outsiderId), [], "제삼자에게 샜다");
    assert.deepEqual(await listQuoteApprovalsPendingMyApproval(requesterId), [], "요청자에게 샜다");
  });

  test("🔴 최고관리자에게는 비상구로 뜬다 — 기존 결재 알림 둘과 같은 판정이다", async () => {
    // 지정된 사람이 자리를 비워 영영 막히는 것을 막는 유일한 길이다
    // (auth/approval-assignment.ts). 여기서만 닫으면 견적서 결재만 풀 사람이 없어진다.
    await saveQuoteRoute([stepAId]);
    const quote = await createTestQuote();
    await request(quote);

    const asSuperAdmin = await listQuoteApprovalsPendingMyApproval(superAdminId);
    assert.equal(asSuperAdmin.length, 1);
    assert.equal(asSuperAdmin[0].quoteId, quote.id);
  });

  test("🔴 처리하면 사라진다 — 승인은 다음 단계로 넘어가고, 그때도 한 장에 한 줄이다", async () => {
    await saveQuoteRoute([stepAId, stepBId]);
    const quote = await createTestQuote();
    await request(quote);
    await decide(quote, stepAId, "APPROVED");

    assert.deepEqual(await listQuoteApprovalsPendingMyApproval(stepAId), [], "처리한 사람에게 남아 있다");

    const next = await listQuoteApprovalsPendingMyApproval(stepBId);
    assert.equal(next.length, 1, "다음 단계 승인자에게 넘어가지 않았다");
    assert.equal(next[0].routeStepOrder, 2);

    // 🔴 알림이 불어나지 않는다 — 결재 행은 둘이지만 열린 행은 하나뿐이다.
    const rows = await db
      .select({ status: quoteApprovals.status })
      .from(quoteApprovals)
      .where(eq(quoteApprovals.quoteId, quote.id))
      .orderBy(asc(quoteApprovals.requestedAt));
    assert.equal(rows.length, 2);
    assert.equal(rows.filter((row) => row.status === "REQUESTED").length, 1);
    assert.equal((await listQuoteApprovalsPendingMyApproval(superAdminId)).length, 1, "비상구에도 한 줄이다");
  });

  test("🔴 반려하면 아무에게도 남지 않는다 — 다시 받으려면 새 요청이다", async () => {
    await saveQuoteRoute([stepAId, stepBId]);
    const quote = await createTestQuote();
    await request(quote);
    await decide(quote, stepAId, "REJECTED", "단가 근거가 없습니다");

    for (const userId of [stepAId, stepBId, outsiderId, superAdminId, requesterId]) {
      assert.deepEqual(await listQuoteApprovalsPendingMyApproval(userId), [], `${userId} 에게 남았다`);
    }
  });

  test("휴지통에 간 견적서의 결재는 뜨지 않는다 — 눌러도 갈 화면이 없다", async () => {
    await saveQuoteRoute([stepAId]);
    const quote = await createTestQuote();
    await request(quote);
    assert.equal((await listQuoteApprovalsPendingMyApproval(stepAId)).length, 1);

    const deleted = await softDeleteQuote({
      quoteId: quote.id,
      expectedVersion: quote.version,
      actorUserId: requesterId,
      reason: null,
    });
    assert.equal(deleted.ok, true, `setup soft delete failed: ${JSON.stringify(deleted)}`);

    assert.deepEqual(await listQuoteApprovalsPendingMyApproval(stepAId), []);
    assert.deepEqual(await listQuoteApprovalsPendingMyApproval(superAdminId), []);
  });

  test("계정이 잠기거나 비활성이면 결재 알림을 받지 않는다 — 눌러도 막히는 건을 세우지 않는다", async () => {
    await saveQuoteRoute([stepAId]);
    const quote = await createTestQuote();
    await request(quote);

    await db.update(users).set({ isActive: false }).where(eq(users.id, stepAId));
    try {
      assert.deepEqual(await listQuoteApprovalsPendingMyApproval(stepAId), []);
    } finally {
      await db.update(users).set({ isActive: true }).where(eq(users.id, stepAId));
    }
    assert.equal((await listQuoteApprovalsPendingMyApproval(stepAId)).length, 1, "되돌리면 다시 보여야 한다");
  });

  test("🔴 승인함에 맡긴 위임이 대기 목록에 **닿는다** — 줄이 없으면 안 뜬다", async () => {
    // 🔴 2026-11-16. 승인함에서 맡긴 결재권이 A/S 의 **읽는 쪽**에서도 듣게 한 자리다.
    //    그 전에는 결재 mutation 만 받아 줘서, 맡은 사람은 **대신 눌러야 할 건이 있다는
    //    사실 자체를** 몰랐다(목록에도 종에도 안 떴다).
    //
    // 🔵 **방식이 그날 저녁에 뒤집혔다**(설계 B-12). 낮에는 부르는 쪽이 포털에 물어
    //    목록을 **인자로** 넘겼는데, 지금은 포털이 전파해 둔 줄을 조회가 **제 표에서**
    //    읽는다 — 그래서 여기서도 인자 대신 `portal_approval_delegations` 에 줄을
    //    세운다. 🔴 망은 어느 쪽에서도 타지 않는다.
    await saveQuoteRoute([stepAId]);
    const quote = await createTestQuote();
    await request(quote);

    // 🔵 **먼저 「안 뜬다」를 못 박는다** — 이 사람이 원래부터 보이는 사람이면 아래
    //    「뜬다」가 공짜로 통과한다. 제삼자이고 A/S 제 위임도 없다.
    assert.deepEqual(
      await listQuoteApprovalsPendingMyApproval(outsiderId),
      [],
      "위임 줄이 하나도 없는데 제삼자에게 보인다"
    );

    // 포털이 전파해 준 줄 — `id` 는 포털이 정해 보내는 값이라 표에 기본값이 없다.
    const now = Date.now();
    await db.insert(portalApprovalDelegations).values({
      id: randomUUID(),
      delegatorUserId: stepAId,
      delegateUserId: outsiderId,
      startsAt: new Date(now - 24 * 60 * 60 * 1000),
      endsAt: new Date(now + 24 * 60 * 60 * 1000),
      reason: "",
      revokedAt: null,
    });

    const 대신 = await listQuoteApprovalsPendingMyApproval(outsiderId);
    assert.equal(대신.length, 1, "🔴 승인함에 맡긴 위임이 대기 목록에 안 닿는다");
    assert.equal(대신[0].quoteId, quote.id);
    assert.equal(대신[0].routeStepOrder, 1);

    // 🔴 **줄 하나가 통행증이 되지 않는다** — 그 줄은 「stepA 를 대신한다」이지
    //    「누구나 통과」가 아니다. 거두면 그 자리에서 다시 안 보여야 한다.
    await db
      .update(portalApprovalDelegations)
      .set({ revokedAt: new Date() })
      .where(eq(portalApprovalDelegations.delegateUserId, outsiderId));
    assert.deepEqual(
      await listQuoteApprovalsPendingMyApproval(outsiderId),
      [],
      "🔴 거둔 위임인데 대기 목록에 그대로 남는다"
    );

    // 🔵 지정된 사람 본인은 그대로다 — 위임이 생겼다 거둬져도 자리를 잃지 않는다.
    assert.equal((await listQuoteApprovalsPendingMyApproval(stepAId)).length, 1);
  });

  test("🔴 종에 실린다 — 레지스트리를 거쳐 한 줄로, 그 견적서 화면 주소로", async () => {
    await saveQuoteRoute([stepAId]);
    const quote = await createTestQuote();
    await request(quote);

    const items = await bellItems(stepAId, "SALES", "QUOTE_APPROVAL_PENDING");
    assert.equal(items.length, 1);
    assert.equal(items[0].id, `QUOTE_APPROVAL_PENDING:${quote.id}`);
    assert.equal(items[0].subject, quote.quoteNumber);
    assert.equal(items[0].detail, "결재선 1단계 · 요청자 견적알림시험 요청자");
    // 🔴 2026-10-31 부터 **[견적서 결재] 탭**으로 간다(사용자 요구 — 「알림을 누르면
    //    그 견적서의 [견적서 결재]탭이 뜨도록」). 할 일이 바로 그 탭에 있다.
    assert.equal(items[0].href, `/quotes/${quote.id}?tab=approval`);

    assert.deepEqual(await bellItems(outsiderId, "SALES", "QUOTE_APPROVAL_PENDING"), []);
  });
});

describe("결과 알림 — 올린 사람에게", () => {
  test("🔴 마지막 단계 승인만 「승인 완료」다 — 중간 단계는 아직 결과가 아니다", async () => {
    await saveQuoteRoute([stepAId, stepBId]);
    const quote = await createTestQuote();
    await request(quote);

    await decide(quote, stepAId, "APPROVED");
    assert.deepEqual(
      (await grantedOfThisRun(requesterId)),
      [],
      "중간 단계 승인이 결과로 샜다"
    );

    await decide(quote, stepBId, "APPROVED");
    const granted = (await grantedOfThisRun(requesterId));
    // 🔴 **한 줄이다.** 올린 사람이 영업이라(이 파일의 기본 역할) 2026-11-12 의 조건
    //    「요청자가 나 **또는** 내 역할이 영업·관리자·최고관리자」가 **양쪽 다 참**인
    //    경우인데, 둘을 더하는 것이 아니라 같은 행 하나를 고르는 것이므로 줄도 하나다.
    //    여기가 2가 되면 OR 이 합집합으로 돌고 있는 것이다.
    assert.equal(granted.length, 1, "마지막 단계 승인이 요청자에게 한 줄로 가지 않았다");
    assert.equal(granted[0].quoteId, quote.id);
    assert.equal(granted[0].quoteNumber, quote.quoteNumber);
    assert.equal(granted[0].decidedByName, "견적알림시험 2단계");

    // 🔴 **2026-11-12 — 여기가 뒤집혔다.** 전에는 「남에게는 가지 않는다」였다. 승인
    //    완료가 영업·관리자·최고관리자까지 넓어졌고, 이 파일의 사람은 최고관리자 하나만
    //    빼고 전부 **영업**이라 결재선 밖 사람도 이 결과를 본다.
    for (const userId of [stepAId, outsiderId, superAdminId]) {
      const theirs = await grantedOfThisRun(userId);
      assert.equal(
        theirs.length,
        1,
        `${userId}(${roleOf(userId)}) 가 남이 올린 승인 완료를 못 받는다`
      );
      assert.equal(theirs[0].quoteId, quote.id);
    }

    // 🔴 **딱 한 사람만 못 받는다 — 마지막 단계를 결재한 본인이다.** 자기가 한 일을
    //    자기 종으로 돌려받지 않는다는 조건이 넓어진 뒤에도 그대로 선다. 이 줄이 없으면
    //    위의 「다 받는다」가 「아무나 다 받는다」와 구별되지 않는다.
    assert.deepEqual(
      await grantedOfThisRun(stepBId),
      [],
      "마지막 단계를 결재한 본인에게 자기 결정이 알림으로 돌아왔다"
    );
  });

  test("반려는 어느 단계에서든 요청자에게 간다 — 사유와 함께", async () => {
    await saveQuoteRoute([stepAId, stepBId]);
    const quote = await createTestQuote();
    await request(quote);
    await decide(quote, stepAId, "REJECTED", "단가 근거가 없습니다");

    const rejected = ofThisRun(await listMyRejectedApprovalOutcomes(requesterId));
    assert.equal(rejected.length, 1);
    assert.equal(rejected[0].quoteId, quote.id);
    assert.equal(rejected[0].decisionReason, "단가 근거가 없습니다");
    assert.deepEqual((await grantedOfThisRun(requesterId)), [], "반려가 승인으로 샜다");
    assert.deepEqual(ofThisRun(await listMyRejectedApprovalOutcomes(stepAId)), [], "결재한 사람에게 샜다");
  });

  test("🔴 결정자가 본인이면 그 사람에게는 알리지 않는다 — 최고관리자가 비상구로 자기 요청을 결정한 경우", async () => {
    await saveQuoteRoute([stepAId]);
    const quote = await createTestQuote(superAdminId);
    await request(quote, superAdminId);
    await decide(quote, superAdminId, "APPROVED");

    assert.deepEqual((await grantedOfThisRun(superAdminId)), []);

    // 🔴 **2026-11-12 에 이 조건의 뜻이 한 겹 늘었다.** 그 조건이 보는 것은 **지금 종을
    //    여는 사람**이지 요청자 칸이 아니다 — 그래서 요청자와 결정자가 같은 이 건도
    //    **넓어진 다른 사람**(여기서는 영업)에게는 뜬다. 전에는 아무에게도 뜨지 않았다.
    //    조회의 조건을 `ne(결정자, 요청자)` 로 바꾸면 여기가 깨진다.
    const theirs = await grantedOfThisRun(requesterId);
    assert.equal(theirs.length, 1, "스스로 결정한 건이 넓어진 역할에게도 안 뜬다");
    assert.equal(theirs[0].quoteId, quote.id);
  });

  test("🔴 승인 뒤 **판 번호만** 올라가도 승인 사건은 그대로다 — 줄이 늘지도 사라지지도 않는다", async () => {
    // APPROVED_OUTDATED 는 **지금 상태**이고 그 장의 [견적서 결재] 탭이 말한다.
    // 결과 알림은 **일어난 사건**이라 뒤에 판 번호가 바뀌었다고 하나 더 생기지도,
    // 있던 것이 사라지지도 않는다.
    //
    // 🔵 2026-10-31 부터 「견적서를 고친다」는 결재를 자동으로 반려하므로(아래 시험)
    //    이 성질은 **결재를 건드리지 않고 판 번호만 올리는 길**로 잰다 — 휴지통 왕복.
    //    재는 것은 그때나 지금이나 같다: 「사건은 상태를 따라 움직이지 않는다」.
    await saveQuoteRoute([stepAId]);
    const quote = await createTestQuote();
    await request(quote);
    await decide(quote, stepAId, "APPROVED");
    assert.equal((await grantedOfThisRun(requesterId)).length, 1);

    await bumpQuoteVersionWithoutTouchingApproval(quote);
    // 🔵 무엇을 재는지 — 승인은 여전히 APPROVED 이고 판 번호만 어긋났다.
    const rows = await db
      .select({ status: quoteApprovals.status })
      .from(quoteApprovals)
      .where(eq(quoteApprovals.quoteId, quote.id))
      .orderBy(asc(quoteApprovals.requestedAt));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, "APPROVED");

    assert.equal(
      (await grantedOfThisRun(requesterId)).length,
      1,
      "판 번호가 올랐다고 결과 알림이 늘거나 사라졌다"
    );
    assert.deepEqual(ofThisRun(await listMyRejectedApprovalOutcomes(requesterId)), []);
    // 🔴 「다시 올려야 한다」가 결재 대기로 둔갑하지도 않는다 — 열린 요청이 없다.
    assert.deepEqual(await listQuoteApprovalsPendingMyApproval(stepAId), []);
  });

  test("🔴 승인 뒤 견적서를 **고치면** 승인 사건이 내려가고 반려가 대신 선다 (2026-10-31)", async () => {
    // 고치기는 그 승인을 **자동으로 반려**한다(사용자 요구 — 이미 승인된 건도 반려).
    // 그러면 「승인 완료」는 더 이상 참이 아니므로 종에서 내려가고, 올린 사람에게는
    // 「반려됨」이 대신 간다 — 다음에 할 일이 「고쳐서 다시 올리기」이기 때문이다.
    await saveQuoteRoute([stepAId]);
    const quote = await createTestQuote();
    await request(quote);
    await decide(quote, stepAId, "APPROVED");
    assert.equal((await grantedOfThisRun(requesterId)).length, 1);

    // 🔴 **올린 사람이 아닌 사람**이 고친다 — 결과 알림은 결정자가 요청자 본인이면
    //    알리지 않으므로(자기 행동을 자기 종으로 돌려받지 않게), 그 갈림까지 재려면
    //    고친 사람이 달라야 한다. 아래에서 반대 경우도 본다.
    await bumpQuoteVersion(quote, outsiderId);

    assert.deepEqual(
      (await grantedOfThisRun(requesterId)),
      [],
      "🔴 반려된 승인이 「승인 완료」로 종에 남았다"
    );
    const rejected = ofThisRun(await listMyRejectedApprovalOutcomes(requesterId));
    assert.equal(rejected.length, 1, "올린 사람에게 반려가 가지 않았다");
    assert.equal(rejected[0].quoteId, quote.id);
    assert.equal(
      rejected[0].decisionReason,
      QUOTE_APPROVAL_AUTO_REJECT_REASON,
      "🔴 사람이 적은 사유와 구별되는 글이어야 한다"
    );
    // 🔴 결재 대기로 둔갑하지 않는다 — 열린 요청은 하나도 없다.
    assert.deepEqual(await listQuoteApprovalsPendingMyApproval(stepAId), []);
  });

  test("🔴 고친 사람이 곧 올린 사람이면 **자기 종에는 뜨지 않는다**", async () => {
    await saveQuoteRoute([stepAId]);
    const quote = await createTestQuote();
    await request(quote);
    await decide(quote, stepAId, "APPROVED");

    await bumpQuoteVersion(quote, requesterId);

    assert.deepEqual((await grantedOfThisRun(requesterId)), []);
    assert.deepEqual(
      ofThisRun(await listMyRejectedApprovalOutcomes(requesterId)),
      [],
      "자기가 고쳐서 난 반려가 자기 종에 떴다"
    );
  });

  test("🔴 종에 실린다 — 「승인 완료」 줄이 요청자에게, 그 견적서의 [견적서 결재] 탭으로", async () => {
    await saveQuoteRoute([stepAId]);
    const quote = await createTestQuote();
    await request(quote);
    await decide(quote, stepAId, "APPROVED");

    const items = (await bellItems(requesterId, "SALES", "APPROVAL_GRANTED")).filter(
      (item) => item.subject === quote.quoteNumber
    );
    assert.equal(items.length, 1);
    assert.equal(items[0].detail, "견적서 승인 · 견적알림시험 1단계");
    // 🔴 2026-10-31 — 결과를 되짚는 이력이 그 탭에 있다(대기 알림과 같은 자리).
    assert.equal(items[0].href, `/quotes/${quote.id}?tab=approval`);
  });
});
