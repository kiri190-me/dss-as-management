import "../../../../scripts/load-env";

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, like } from "drizzle-orm";

import { db, pgClient } from "../connection";
import {
  customerPortalFormSettings,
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
import { setPortalFormTargetDateVisibility } from "../mutations/customer-portal-form-settings";
import { listPortalItemsForCustomer } from "./customer-portal";
import { listPortalFormSettings } from "./customer-portal-form-settings";
import { buildPortalExportRow, type PortalExportCell } from "@/lib/domain/customer-portal-export";
import { findPortalFormById, type CustomerPortalForm } from "@/lib/domain/customer-portal-forms";
import { PORTAL_TARGET_DATE_NOTE_STATUS_LABELS } from "@/lib/domain/customer-portal-target-date-note";
import type { ValidatedCreateRepairCaseInput } from "@/lib/validation/repair-case-input";

/**
 * ============================================================================
 * 「고객 안내 현황」 — **양식마다** 목표 완료일을 넣을지 뺄지 (2026-12-14)
 * ============================================================================
 * 쓰는 분: 「고객 안내 현황 창에서 **양식별로** 목표완료일을 넣을지 뺄지 **선택**할
 * 수 있었으면 좋겠어」.
 *
 * ── 🔴 왜 단위 시험으로는 못 재는가 ─────────────────────────────────────
 * 끄고 켜는 일이 지나는 길이 **네 토막**이고, 어느 한 마디가 끊겨도 오류가 한 줄도
 * 안 난다:
 *
 *   화면 스위치 → 액션 → mutation(upsert) → `customer_portal_form_settings`
 *      → 조회가 줄마다 싣는다(`showsInternalTargetDate`)
 *      → 판정 한 곳(portalTargetDateNoteLine) → 엑셀 비고 칸
 *
 * 가짜 객체로는 **가운데 두 마디**(진짜 표에 쓰고 · 진짜 줄에 실려 오는가)를 영영
 * 못 잰다. 끊기면 켬/끔이 그냥 **안 먹을** 뿐이고, 「안 적힌 건이 흔한」 칸이라
 * 사람 눈에는 그냥 빈 비고로 보인다.
 *
 * ── 여기서 못 박는 일곱 ─────────────────────────────────────────────────
 *  ① 🔴 **행이 없으면 켬**이다 — 설치 직후의 상태이고, 마이그레이션에서 행을 미리
 *     넣지 않았으므로 **운영의 첫날이 바로 이 상태**다. 그 줄의 엑셀 비고에
 *     목표 완료일이 실제로 적힌다.
 *  ② 🔴 **끄면 그 줄의 엑셀 비고에서 사라진다** — 사람이 친 글만 남는다.
 *  ③ 🔴 **DB 의 비고는 한 글자도 안 바뀐다** — 껐다 켰다 해도. 끄는 일이 저장된
 *     비고를 건드리면, 다시 켜도 돌아오지 않는다.
 *  ④ 🔴 **양식마다 따로 걸린다** — 한쪽을 꺼도 다른 양식의 줄은 그대로 나간다.
 *     🔵 이것이 쓰는 분 요청의 핵심이다. 전역 스위치로 만들면 요청을 못 지킨 것이다.
 *  ⑤ 🔴 **되돌릴 수 있다** — 다시 켜면 그대로 돌아온다(행을 지우지 않고 값만 뒤집는다).
 *  ⑥ 🔴 `listPortalFormSettings()` 가 **양식 셋 전부**를 낸다 — 행이 없는 양식도
 *     키가 선다. 빠지면 화면에서 그 양식의 스위치가 사라져 **다시 켤 손잡이를 잃는다.**
 *  ⑦ 🔴 등록부에 **없는 양식 id** 는 거절되고 **행이 안 생긴다** — 열쇠가 글자라
 *     막지 않으면 오타 하나로 아무도 읽지 않는 행이 쌓인다.
 *
 * ── 🔵 양식을 **둘** 쓴다 ───────────────────────────────────────────────
 * ④ 를 재려면 한쪽을 끈 상태에서 다른 쪽이 켜져 있는 것을 **같은 순간에** 봐야 한다.
 * 그래서 고객사 둘을 만들어 각각 `portal_form_id` 로 ICD · INVENIA 에 붙인다 —
 * 칸으로 붙이는 것은 이 저장소의 정식 방법이다(2026-10-17, C-2).
 *
 * ── 격리 규약 ────────────────────────────────────────────────────────────
 * 이 스위트만 쓰는 접수 월 "9211"(이웃들이 9207 · 9208 · 9210 · 9607 을 쓴다),
 * 고객사 접두사 "AS-TEST-PORTAL-SWITCH-", 제품 모델 접두사 "PORTAL-SWITCH-TEST-".
 * 인수번호의 연월은 receivedAt 에서 나오므로 TEST_YEAR_MONTH 와 TEST_RECEIVED_AT 은
 * 같은 달을 가리켜야 한다.
 *
 * 🔴 **설정 표의 행은 이 시험이 만든 양식의 것만 지운다.** 그 표는 양식 id 가 열쇠라
 * 접두사를 달 수 없다 — 운영에서 쓰는 바로 그 글자다. 그래서 뒷정리가 **ICD ·
 * INVENIA 두 줄만** 지우고, 지우고 나면 「행 없음 = 켬」이라는 처음 상태로 돌아간다.
 * ⚠️ 그래서 이 스위트를 돌리면 시험 DB 의 그 두 양식 설정이 **기본값으로 초기화된다.**
 * 시험 DB 에 사람이 손으로 끈 값이 있었다면 사라진다(시험 DB 라 괜찮다).
 *
 * 🔴 **고객 안내 상태만은 접두사를 못 붙인다** — 붙이는 판정이 그 글자 자체이기
 * 때문이다. 그래서 있으면 쓰고 없으면 만든다(ensureStatusOption) — 만든 것만 지운다.
 *
 * 🔴 디스크에는 아무것도 쓰지 않는다. 🔵 내자 줄이 없어 견적서 번호 조회가
 * 공유폴더를 뒤지는 관문에 닿지 않는다(이웃 시험들과 같다).
 * ============================================================================
 */

const TEST_CUSTOMER_NAME_PREFIX = "AS-TEST-PORTAL-SWITCH-";
const TEST_MODEL_PREFIX = "PORTAL-SWITCH-TEST-";
const TEST_YEAR_MONTH = "9211";
const TEST_RECEIVED_AT = "2092-11-05";

const TARGET_DATE = "2092-12-24";
const HUMAN_NOTE = "부품 입고 대기 중";

/** 🔴 네 상태 가운데 하나. **도메인에서 가져다 쓴다** — 여기 글자로 적지 않는다. */
const STATUS_WITH_TARGET_DATE = PORTAL_TARGET_DATE_NOTE_STATUS_LABELS[1];

/** 🔴 이 시험이 설정을 건드리는 양식 둘. 뒷정리도 이 둘만 지운다. */
const SWITCHED_FORM_ID = "ICD";
const UNTOUCHED_FORM_ID = "INVENIA";

let engineerId: string;
/** 끄고 켤 양식(ICD)에 붙은 고객사. */
let switchedCustomerId: string;
/** 손대지 않을 양식(INVENIA)에 붙은 고객사 — ④ 가 쓴다. */
let untouchedCustomerId: string;
let switchedCaseId: string;
let untouchedCaseId: string;

const createdCustomerIds: string[] = [];
const createdOptionIds: string[] = [];

function baseCreateRepairCaseInput(customerId: string): ValidatedCreateRepairCaseInput {
  const suffix = randomUUID().slice(0, 8);
  return {
    workflowType: "PAID_MATCHER",
    billingType: "PAID",
    customerId,
    endUserId: null,
    assignedEngineerId: engineerId,
    receivedAt: TEST_RECEIVED_AT,
    customerRequestedDueDate: null,
    internalTargetShipmentDate: TARGET_DATE,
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

async function createTestCustomer(formId: string): Promise<string> {
  const [customer] = await db
    .insert(customers)
    .values({
      name: `${TEST_CUSTOMER_NAME_PREFIX}${randomUUID().slice(0, 8)}`,
      // 🔴 **칸으로** 양식을 붙인다 — 이름이 아니다(2026-10-17, C-2 가 정한 길).
      portalFormId: formId,
    })
    .returning({ id: customers.id });
  createdCustomerIds.push(customer.id);
  return customer.id;
}

async function createTestRepairCase(customerId: string): Promise<string> {
  const created = await createRepairCase(baseCreateRepairCaseInput(customerId));
  assert.equal(created.ok, true, `setup repair case failed: ${JSON.stringify(created)}`);
  if (!created.ok) throw new Error("unreachable");
  return created.id;
}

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

/** 그 접수의 줄 하나. 못 찾으면 던진다 — 「없어서 통과」를 막는다. */
async function portalRowOf(customerId: string, repairCaseId: string) {
  const items = await listPortalItemsForCustomer(customerId);
  const found = items.find((item) => item.sourceId === repairCaseId);
  assert.ok(found, "고객 안내 현황 목록에서 그 접수를 못 찾았다");
  return found;
}

/** 그 양식의 **비고 칸** 하나. 열이 없어졌으면 소리 내어 실패한다. */
function noteCellOf(form: CustomerPortalForm, cells: PortalExportCell[]): PortalExportCell {
  const index = form.columns.findIndex((column) => column.kind === "NOTE");
  assert.notEqual(index, -1, `${form.id} 양식에 비고 열이 없다`);
  return cells[index];
}

/** 그 접수가 고객사 엑셀에서 **실제로 갖게 될 비고 칸**. */
async function noteCellFor(customerId: string, repairCaseId: string, formId: string) {
  const form = findPortalFormById(formId);
  assert.ok(form, `${formId} 양식이 없어졌다`);
  const row = await portalRowOf(customerId, repairCaseId);
  return { row, cell: noteCellOf(form, buildPortalExportRow(form, row, 1)) };
}

async function setSwitch(formId: string, showsInternalTargetDate: boolean) {
  const result = await setPortalFormTargetDateVisibility({
    formId,
    showsInternalTargetDate,
    actorUserId: engineerId,
  });
  assert.equal(result.ok, true, `설정 저장 실패: ${JSON.stringify(result)}`);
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

  // 🔴 **처음 상태를 「행 없음」으로 맞춘다.** 지난 판이 남긴 행이 있으면 ① 이
  //    「행이 없어도 켬」을 재는 것이 아니라 「행이 켬이라서 켬」을 재게 된다.
  await db
    .delete(customerPortalFormSettings)
    .where(inArray(customerPortalFormSettings.formId, [SWITCHED_FORM_ID, UNTOUCHED_FORM_ID]));

  switchedCustomerId = await createTestCustomer(SWITCHED_FORM_ID);
  untouchedCustomerId = await createTestCustomer(UNTOUCHED_FORM_ID);
  switchedCaseId = await createTestRepairCase(switchedCustomerId);
  untouchedCaseId = await createTestRepairCase(untouchedCustomerId);

  const optionId = await ensureStatusOption(STATUS_WITH_TARGET_DATE);
  const saved = await setCustomerStatuses({
    rows: [
      { repairCaseId: switchedCaseId, statusOptionId: optionId, note: HUMAN_NOTE, expectedVersion: null },
      { repairCaseId: untouchedCaseId, statusOptionId: optionId, note: HUMAN_NOTE, expectedVersion: null },
    ],
    actorUserId: engineerId,
  });
  assert.equal(saved.ok, true, `상태 저장 실패: ${JSON.stringify(saved)}`);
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
  if (createdOptionIds.length > 0) {
    await db.delete(customerStatusOptions).where(inArray(customerStatusOptions.id, createdOptionIds));
  }
  // 🔴 이 시험이 건드린 두 양식의 행만 지운다 — 지우면 「행 없음 = 켬」인 처음
  //    상태로 돌아간다(머리말의 격리 규약).
  await db
    .delete(customerPortalFormSettings)
    .where(inArray(customerPortalFormSettings.formId, [SWITCHED_FORM_ID, UNTOUCHED_FORM_ID]));
  await pgClient.end({ timeout: 5 });
});

describe("🔴 고객 안내 현황 — 양식마다 목표 완료일을 넣을지 뺀다 (2026-12-14)", () => {
  test("🔵 먼저 — 표본이 **붙을 조건**을 다 갖췄다(상태 · 날짜 · 사람이 친 비고)", async () => {
    for (const [customerId, caseId] of [
      [switchedCustomerId, switchedCaseId],
      [untouchedCustomerId, untouchedCaseId],
    ] as const) {
      const row = await portalRowOf(customerId, caseId);
      assert.equal(row.statusLabel, STATUS_WITH_TARGET_DATE, "표본의 상태가 넷 밖이다");
      assert.equal(row.internalTargetShipmentDate, TARGET_DATE, "표본에 날짜가 없다");
      assert.equal(row.statusNote, HUMAN_NOTE, "표본에 사람이 친 비고가 없다");
    }
  });

  test("🔴 ① 행이 **없으면** 켬 — 설치 직후의 상태에서 날짜가 실제로 나간다", async () => {
    // 🔵 짝 — 정말로 행이 없다. 있으면 이 시험은 「켬 행이 있어서」 통과한 것이다.
    const rows = await db
      .select({ formId: customerPortalFormSettings.formId })
      .from(customerPortalFormSettings)
      .where(eq(customerPortalFormSettings.formId, SWITCHED_FORM_ID));
    assert.deepEqual(rows, [], "설정 행이 남아 있다 — before 의 초기화가 안 먹었다");

    const { row, cell } = await noteCellFor(switchedCustomerId, switchedCaseId, SWITCHED_FORM_ID);
    assert.equal(row.showsInternalTargetDate, true, "행이 없는데 꺼진 것으로 실려 왔다");
    assert.deepEqual(cell, {
      kind: "text",
      text: `${HUMAN_NOTE}\n목표 완료일 : ${TARGET_DATE}`,
    });
  });

  test("🔴 ⑥ 설정 조회가 **양식 셋 전부**를 낸다 — 행이 없는 양식도 키가 선다", async () => {
    const settings = await listPortalFormSettings();
    assert.deepEqual(Object.keys(settings).sort(), ["ICD", "INVENIA", "JUSUNG"]);
    for (const formId of ["ICD", "INVENIA", "JUSUNG"] as const) {
      assert.equal(
        settings[formId].showsInternalTargetDate,
        true,
        `${formId} 가 행도 없이 꺼진 것으로 읽혔다`
      );
    }
  });

  test("🔴 ②③④ 한 양식을 끄면 — 그 줄에서만 사라지고, DB 비고는 그대로다", async () => {
    await setSwitch(SWITCHED_FORM_ID, false);

    // ② 끈 양식 — 사람이 친 글만 남는다.
    const off = await noteCellFor(switchedCustomerId, switchedCaseId, SWITCHED_FORM_ID);
    assert.equal(off.row.showsInternalTargetDate, false, "껐는데 켜진 채로 실려 왔다");
    assert.deepEqual(off.cell, { kind: "text", text: HUMAN_NOTE }, "껐는데 날짜가 나갔다");

    // ④ 🔴 **다른 양식은 그대로다** — 쓰는 분 요청의 핵심이다.
    const other = await noteCellFor(untouchedCustomerId, untouchedCaseId, UNTOUCHED_FORM_ID);
    assert.equal(other.row.showsInternalTargetDate, true, "남의 양식까지 꺼졌다 — 전역 스위치가 됐다");
    assert.deepEqual(
      other.cell,
      { kind: "text", text: `${HUMAN_NOTE}\n목표 완료일 : ${TARGET_DATE}` },
      "손대지 않은 양식의 줄에서 날짜가 사라졌다"
    );

    // ③ 🔴 저장된 비고는 한 글자도 안 바뀐다 — 끄는 일은 내보낼 때의 이야기다.
    const stored = await db
      .select({ note: repairCaseCustomerStatus.note })
      .from(repairCaseCustomerStatus)
      .where(inArray(repairCaseCustomerStatus.repairCaseId, [switchedCaseId, untouchedCaseId]));
    assert.deepEqual(
      stored.map((value) => value.note),
      [HUMAN_NOTE, HUMAN_NOTE],
      "끄는 일이 저장된 비고를 건드렸다 — 다시 켜도 돌아오지 않는다"
    );

    // 🔵 설정 조회도 같은 말을 한다(화면의 스위치가 읽는 값이다).
    const settings = await listPortalFormSettings();
    assert.equal(settings[SWITCHED_FORM_ID].showsInternalTargetDate, false);
    assert.equal(settings[UNTOUCHED_FORM_ID].showsInternalTargetDate, true);
  });

  test("🔴 ⑤ 다시 켜면 그대로 돌아온다 — 행은 하나뿐이다", async () => {
    await setSwitch(SWITCHED_FORM_ID, true);

    const back = await noteCellFor(switchedCustomerId, switchedCaseId, SWITCHED_FORM_ID);
    assert.equal(back.row.showsInternalTargetDate, true);
    assert.deepEqual(back.cell, {
      kind: "text",
      text: `${HUMAN_NOTE}\n목표 완료일 : ${TARGET_DATE}`,
    });

    // 🔴 upsert 가 행을 **덧쌓지 않는다.** 둘이 되면 어느 쪽이 이기는지가 읽는
    //    차례로 정해진다(유일 색인이 막지만, 막고 있는지를 여기서 센다).
    const rows = await db
      .select({ id: customerPortalFormSettings.id })
      .from(customerPortalFormSettings)
      .where(eq(customerPortalFormSettings.formId, SWITCHED_FORM_ID));
    assert.equal(rows.length, 1, `껐다 켰더니 설정 행이 ${rows.length}개가 됐다`);
  });

  test("🔴 ⑦ 등록부에 없는 양식 id 는 거절되고 **행이 안 생긴다**", async () => {
    const before = await db.select({ id: customerPortalFormSettings.id }).from(customerPortalFormSettings);
    for (const formId of ["ICD2", "icd", "", "  "]) {
      const result = await setPortalFormTargetDateVisibility({
        formId,
        showsInternalTargetDate: false,
        actorUserId: engineerId,
      });
      assert.equal(result.ok, false, `「${formId}」 가 통과했다`);
    }
    const after = await db.select({ id: customerPortalFormSettings.id }).from(customerPortalFormSettings);
    assert.equal(after.length, before.length, "거절했는데 행이 늘었다");
    // 🔵 짝 — 같은 통로로 **제대로 된 id** 는 통과한다(「언제나 거절」이 아니다).
    const ok = await setPortalFormTargetDateVisibility({
      formId: SWITCHED_FORM_ID,
      showsInternalTargetDate: true,
      actorUserId: engineerId,
    });
    assert.equal(ok.ok, true);
  });
});
