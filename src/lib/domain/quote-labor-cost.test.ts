import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import { sumQuoteLaborCost, type BaseLaborHours, type SelectedRepairTask } from "./quote-labor-cost";
// 같은 파일에 둔다: 견적서가 얼마를 청구하는가를 정하는 규칙 둘(작업비 합계 ·
// 부품 단가 넣기)이라 함께 읽히는 편이 낫고, package.json 의 시험 목록을 건드리지
// 않아도 이 파일은 이미 등록돼 있다(두 세션이 같은 저장소를 쓰는 동안 그 줄을
// 건드리면 서로 섞인다).
// 🔴 2026-09-22 이 둘은 공용 묶음으로 옮겨 갔다(부품 고르개의 유일한 값 의존이라
// 함께 갔다). 시험은 여기 남는다 — 아래 까닭 그대로 파일을 더 만들 수 없고, 그쪽
// 묶음에는 시험 러너가 없다.
import { isPriceUnset, toPriceFieldValue } from "@dss/core/ui/inventory/part-price-field";
// 이것도 같은 파일에 둔다: 「통전작업 제외」가 **작업비**에 하는 일(위 차감)과
// **문서의 작업 내역**에 하는 일(③ 을 뺀다)이라 한 신호의 두 얼굴이다. 그리고
// 🔴 package.json 의 `test` 줄이 Windows 명령줄 한도(cmd.exe 8191자)에 닿아, 파일을
// 하나만 더 적어도 `npm test` 가 「명령줄이 너무 깁니다」로 아예 돌지 않는다
// (2026-09-11 확인 — 그 줄은 8113자였다).
import {
  isInvestigationScopeEmptied,
  isRepairSectionDropped,
  isWorkScopeSectionSuppressed,
} from "./quote-work-scope-suppression";
import { quoteTemplateKey } from "./quote-template-variant";
import { QUOTE_WORK_SCOPE_SECTIONS, type QuoteWorkScopeSection } from "@/lib/validation/quote-input";
import {
  NO_WORK_SCOPE_EXCLUSIONS,
  WORK_SCOPE_SECTIONS,
  dropExcludedWorkScopeLines,
  type WorkScopeExclusions,
  type WorkScopeLines,
} from "@/lib/xlsx/quote-sheet-layout";
import { ZipArchive } from "@/lib/xlsx/zip-reader";
import { resolveSheetPart } from "@/lib/xlsx/workbook-parts";
import { fillQuoteWorkbook, QUOTE_SHEET_NAME, type GeneratorQuoteInput } from "@/lib/xlsx/quote-template";
import { fillOhQuoteWorkbook, OH_QUOTE_SHEET_NAME } from "@/lib/xlsx/oh-quote-template";
import { fillMatcherQuoteWorkbook, MATCHER_QUOTE_SHEET_NAME } from "@/lib/xlsx/matcher-quote-template";

/**
 * ============================================================================
 * 작업비 = 기본 작업비 + Σ(공수시간 × 시간당 단가)
 * ============================================================================
 * 기본 작업비는 **(인수h + 출하h + 통전h + 서류h) × 시간당 단가**다(2026-09-16 ·
 * 2026-12-10 사용자 결정). 실제 값으로 못 박는다 — 제너레이터는
 * 인수 10h + 출하 3h + 통전 14h + 서류 8h = 350만원이고 `OH` 가 24시간이므로
 * O/H 한 건만 골랐을 때 **590만원**이 나와야 한다(2026-08-31 사용자 자료).
 * ============================================================================
 */

function task(patch: Partial<SelectedRepairTask> = {}): SelectedRepairTask {
  return { taskName: "OH", hours: 24, hourlyRate: "100000", ...patch };
}

/**
 * 🔴 **개발 DB 의 지금 값 그대로**(2026-12-10 의 갈라내기 적용 뒤). 하나라도 고치면
 * 「청구 금액이 그대로인가」를 증명할 근거가 사라진다.
 *
 * | 장비 | 시간당 단가 | 인수h | 출하h | 통전h | 서류h | 기본 작업비 |
 * |---|---|---|---|---|---|---|
 * | GENERATOR        | 100000 | 10 | 3 | 14   | 8    | 3,500,000 |
 * | MATCHER          | 100000 | 10 | 3 | 14   | 8    | 3,500,000 |
 * | TOTAL_CONTROLLER | 100000 | 10 | 3 | NULL | NULL | 1,300,000 |
 *
 * 🔴 **갈라내기 직전의 값은 「조사」 한 칸이었다**(제너레이터 13 · 매쳐 13 · T/C 22).
 * 제너레이터·매쳐는 13 = 10 + 3 이라 **한 푼도 안 바뀌고**, T/C 는 22 → 13 이라
 * 220만원 → 130만원이 된다 — **의도한 변화**다(2026-12-10 사용자 결정).
 *
 * 🔴 서류 8시간은 **추측이 아니라 실측**이다(2026-12-10 개발 DB). 오래된 주석 여덟
 * 곳이 「세 장비 모두 NULL」이라고 적고 있었는데 사실과 반대였다 — T/C 만 NULL 이다.
 */
const GENERATOR: BaseLaborHours = {
  hourlyRate: "100000",
  investigationHours: 10,
  outgoingInspectionHours: 3,
  powerTestHours: 14,
  documentHours: 8,
};
const MATCHER: BaseLaborHours = {
  hourlyRate: "100000",
  investigationHours: 10,
  outgoingInspectionHours: 3,
  powerTestHours: 14,
  documentHours: 8,
};
const TOTAL_CONTROLLER: BaseLaborHours = {
  hourlyRate: "100000",
  investigationHours: 10,
  outgoingInspectionHours: 3,
  powerTestHours: null,
  documentHours: null,
};

/** 넷 다 정하지 않은 장비 — 기본 작업비가 `null` 이다. */
const NOTHING_SET: BaseLaborHours = {
  hourlyRate: "100000",
  investigationHours: null,
  outgoingInspectionHours: null,
  powerTestHours: null,
  documentHours: null,
};

describe("🔴 기본 작업비 = 네 공수시간의 합 × 시간당 단가", () => {
  test("🔴 실제 값 — 인수 10 · 출하 3 으로 갈라도 제너레이터·매쳐는 ₩3,500,000 그대로다", () => {
    // 🔴 갈라내기가 **청구 금액을 바꾸지 않았다**는 증명이다. 13 = 10 + 3 이라
    // 네 몫의 합이 예전 세 몫의 합과 같은 35시간이다.
    assert.equal(sumQuoteLaborCost([], GENERATOR).baseCost, 3_500_000, "제너레이터 (10+3+14+8)×10만");
    assert.equal(sumQuoteLaborCost([], MATCHER).baseCost, 3_500_000, "매쳐 (10+3+14+8)×10만");
    // 몫 하나하나도 값으로 못 박는다 — 합만 보면 10/3 이 7/6 으로 바뀌어도 통과한다.
    const shares = sumQuoteLaborCost([], GENERATOR, {
      investigation: true,
      outgoingInspection: true,
      powerTest: true,
      document: true,
    });
    assert.equal(shares.investigationDeduction, 1_000_000, "인수 검사 10h");
    assert.equal(shares.outgoingInspectionDeduction, 300_000, "출하 검사 3h");
    assert.equal(shares.powerTestDeduction, 1_400_000, "통전 14h");
    assert.equal(shares.documentDeduction, 800_000, "서류 8h");
  });

  test("🔴 실제 값 — 토탈컨트롤러는 ₩2,200,000 → ₩1,300,000 으로 **줄어든다**", () => {
    // 🔴 **의도한 변화다**(2026-12-10 사용자 결정 — 조사 22h 를 인수 10 + 출하 3 으로
    // 못 박았다). 안 바뀌는 쪽(제너레이터·매쳐)만 재면 이 90만원은 영영 안 드러난다.
    assert.equal(sumQuoteLaborCost([], TOTAL_CONTROLLER).baseCost, 1_300_000, "T/C (10+3)×10만");
    // 갈라지기 전 값(22h = 220만원)과 **다르다**는 것도 값으로 적어 둔다.
    assert.notEqual(sumQuoteLaborCost([], TOTAL_CONTROLLER).baseCost, 2_200_000);
    assert.equal(
      sumQuoteLaborCost([], TOTAL_CONTROLLER).baseCost! - 2_200_000,
      -900_000,
      "작업비가 90만원 줄어든다"
    );
    // 통전·서류는 여전히 NULL 이라 더해지지 않았다 — 그 사실도 함께 못 박는다.
    const shares = sumQuoteLaborCost([], TOTAL_CONTROLLER, {
      powerTest: true,
      document: true,
    });
    assert.equal(shares.powerTestDeduction, null);
    assert.equal(shares.documentDeduction, null);
  });

  test("🔴 정하지 않은 몫(null)은 합계에 들어가지 않는다 — 0 으로 접지 않는다", () => {
    // T/C 는 통전·서류가 NULL 이다. 0 으로 접어도 금액은 같지만, 접는 순간 「정하지
    // 않았다」와 「0시간이다」가 한 값이 되어 화면이 그 둘을 가를 수 없다.
    assert.equal(
      sumQuoteLaborCost([], { ...GENERATOR, powerTestHours: null }).baseCost,
      2_100_000,
      "인수 10 + 출하 3 + 서류 8"
    );
    assert.equal(
      sumQuoteLaborCost([], { ...GENERATOR, investigationHours: null }).baseCost,
      2_500_000,
      "출하 3 + 통전 14 + 서류 8"
    );
    assert.equal(
      sumQuoteLaborCost([], { ...GENERATOR, outgoingInspectionHours: null }).baseCost,
      3_200_000,
      "인수 10 + 통전 14 + 서류 8"
    );
  });

  test("🔴 넷 다 정하지 않았으면 기본 작업비는 null 이다 — 0 이 아니다", () => {
    const result = sumQuoteLaborCost([task({ hours: 8 })], NOTHING_SET);
    assert.equal(result.baseCost, null, "더하지 않았다는 사실이 남아야 화면이 알린다");
    assert.equal(result.total, 800000);
  });

  test("장비 종류를 아직 안 골랐으면(null) 기본 작업비도 없다", () => {
    const result = sumQuoteLaborCost([task({ hours: 8 })], null);
    assert.equal(result.baseCost, null);
    assert.equal(result.total, 800000);
  });

  test("🔴 서류 0시간은 '정하지 않음'이 아니라 '더했는데 0원'이다", () => {
    // 🔴 넷 중 서류만 0 을 받는다(schema/repair-labor.ts 의 그 CHECK) — 「서류작업이
    // 없는 장비」는 사람이 확인해서 내린 답이고, 그 답이 있으면 기본 작업비는 null 이
    // 아니다.
    const zero = sumQuoteLaborCost([], { ...NOTHING_SET, documentHours: 0 });
    assert.equal(zero.baseCost, 0, "0 은 '더했는데 0원'이다");
    assert.equal(sumQuoteLaborCost([], NOTHING_SET).baseCost, null, "null 은 '아예 안 더했다'이다");
  });

  test("시간당 단가를 숫자로 읽을 수 없으면 어느 몫도 셀 수 없다 — 기본 작업비가 null", () => {
    for (const hourlyRate of ["abc", ""]) {
      const result = sumQuoteLaborCost([task({ hours: 8 })], { ...GENERATOR, hourlyRate });
      assert.equal(result.baseCost, null, `"${hourlyRate}" 로 기본 작업비를 셈했다`);
      assert.equal(result.total, 800000);
    }
  });
});

describe("고른 작업 — 기본 작업비에 더한다", () => {
  test("🔴 실제 값 — 제너레이터에서 OH 하나를 고르면 350만 + 240만 = 590만원 (갈라낸 뒤에도 그대로)", () => {
    const result = sumQuoteLaborCost([task()], GENERATOR);
    assert.equal(result.tasksTotal, 2400000);
    assert.equal(result.baseCost, 3500000);
    assert.equal(result.total, 5900000);
  });

  test("여러 작업은 각각 공수시간 × 단가로 더해진다", () => {
    const result = sumQuoteLaborCost(
      [
        task({ taskName: "OH", hours: 24 }),
        task({ taskName: "FAN 교환", hours: 2 }),
        task({ taskName: "MCU 기판 교환 작업", hours: 12 }),
      ],
      GENERATOR
    );
    assert.equal(result.tasksTotal, 3800000, "(24+2+12)시간 × 10만원");
    assert.equal(result.total, 7300000);
  });

  test("아무것도 안 고르면 기본 작업비만 남는다", () => {
    const result = sumQuoteLaborCost([], GENERATOR);
    assert.equal(result.tasksTotal, 0);
    assert.equal(result.total, 3500000);
  });

  test("줄마다의 시간당 단가를 그대로 쓴다 — 옛 견적서가 지금 단가로 다시 셈되지 않는다", () => {
    // 단가가 오르기 전에 저장된 줄과 오른 뒤의 줄이 한 견적서에 섞일 수 있다.
    const result = sumQuoteLaborCost(
      [task({ taskName: "옛 줄", hours: 10, hourlyRate: "80000" }), task({ taskName: "새 줄", hours: 10 })],
      null
    );
    assert.equal(result.tasksTotal, 1800000, "80만 + 100만");
  });

  test("숫자로 안 읽히는 값은 합계를 NaN 으로 만들지 않고, 무엇이 빠졌는지 알린다", () => {
    const result = sumQuoteLaborCost(
      [task({ taskName: "정상", hours: 2 }), task({ taskName: "망가진 단가", hourlyRate: "abc" })],
      GENERATOR
    );
    assert.equal(result.tasksTotal, 200000);
    assert.deepEqual(result.unknown, ["망가진 단가"], "조용히 빼면 사람은 합계가 맞는 줄 안다");
    assert.equal(Number.isFinite(result.total), true);
  });

  test("빈 목록에 기본 작업비도 없으면 0 이다", () => {
    assert.deepEqual(sumQuoteLaborCost([], null), {
      total: 0,
      tasksTotal: 0,
      baseCost: null,
      unknown: [],
    });
  });
});

/**
 * ============================================================================
 * 네 가지 제외 — 인수 검사 · 출하 검사 · 통전 · 서류
 * ============================================================================
 * 각 몫은 **자기 공수시간 × 시간당 단가**이고 서로를 보지 않는다. 실제 값
 * (제너레이터 인수 10h · 출하 3h · 통전 14h · 서류 8h · 10만원, 기본 350만원)으로:
 *   · 조사작업 제외만  → 인수 검사 몫 100만원을 뺀다 → 고른 작업 + 250만원
 *   · 출하 검사 제외만 → 출하 검사 몫  30만원을 뺀다 → 고른 작업 + 320만원
 *   · 인수 + 출하      → 130만원을 뺀다 → 고른 작업 + 220만원
 *                        (= 갈라지기 전 「조사 13h 제외」와 **같은 금액**)
 *   · 통전작업 제외만  → 통전 몫 140만원을 뺀다 → 고른 작업 + 210만원
 *   · 서류작업 제외만  → 서류 몫  80만원을 뺀다 → 고른 작업 + 270만원
 *   · T/C 의 통전·서류 → 시간이 NULL 이라 **뺄 금액을 몰라 못 뺀다**
 *
 * 🔴 이 묶음이 지키는 것은 금액 하나가 아니라 **"못 뺐으면 못 뺐다고 말한다"** 이다.
 * 조용히 0 을 빼면 합계는 350만원인데 사람은 뺀 줄 안다.
 * ============================================================================
 */
describe("네 가지 제외", () => {
  test("🔴 실제 값 — 조사작업 제외만: 350만 − 인수 검사 몫 100만 → 고른 작업 + 250만원", () => {
    assert.deepEqual(sumQuoteLaborCost([task()], GENERATOR, { investigation: true }), {
      total: 4_900_000,
      tasksTotal: 2_400_000,
      baseCost: 3_500_000,
      unknown: [],
      investigationDeduction: 1_000_000,
      investigationNotice: null,
    });
  });

  test("🔴 실제 값 — 출하 검사 제외만: 350만 − 출하 검사 몫 30만 → 고른 작업 + 320만원", () => {
    // 🔴 넷째 몫이 **제 키로** 돌아온다. 키가 없으면 화면이 "왜 금액이 그대로인지"를
    // 말할 자리를 잃는다(QuoteEditForm 의 outgoingInspectionNotice 안내).
    assert.deepEqual(sumQuoteLaborCost([task()], GENERATOR, { outgoingInspection: true }), {
      total: 5_600_000,
      tasksTotal: 2_400_000,
      baseCost: 3_500_000,
      unknown: [],
      outgoingInspectionDeduction: 300_000,
      outgoingInspectionNotice: null,
    });
  });

  test("🔴 **합 보존** — 인수 제외 + 출하 제외 = 갈라지기 전 「조사 13h 제외」와 같은 130만원", () => {
    // 🔴 이 조각이 지켜야 하는 한 가지다. 갈라내기 전에는 조사 한 칸(13h)을 통째로
    // 뺐고, 지금은 두 칸(10h + 3h)을 따로 뺀다 — **뺀 총액이 같아야** 이미 보낸
    // 견적서의 금액이 바뀌지 않는다.
    const split = sumQuoteLaborCost([task()], GENERATOR, {
      investigation: true,
      outgoingInspection: true,
    });
    assert.equal(
      (split.investigationDeduction ?? 0) + (split.outgoingInspectionDeduction ?? 0),
      1_300_000,
      "인수 100만 + 출하 30만 = 갈라지기 전 조사 13h 의 130만원"
    );
    // 합계로도 확인한다 — 갈라지기 전 모양(조사 13h 한 칸)으로 셈한 값과 **같다**.
    const beforeSplit = sumQuoteLaborCost(
      [task()],
      { ...GENERATOR, investigationHours: 13, outgoingInspectionHours: null },
      { investigation: true }
    );
    assert.equal(beforeSplit.baseCost, 3_500_000, "갈라지기 전에도 기본 작업비는 350만원이었다");
    assert.equal(split.total, beforeSplit.total, "🔴 청구 금액이 한 푼도 달라지면 안 된다");
    assert.equal(split.total, 4_600_000, "240만 + (350만 − 130만)");
  });

  test("🔴 실제 값 — 통전작업 제외만: 350만 − 통전 몫 140만 → 고른 작업 + 210만원", () => {
    assert.deepEqual(sumQuoteLaborCost([task()], GENERATOR, { powerTest: true }), {
      total: 4500000,
      tasksTotal: 2400000,
      baseCost: 3500000,
      unknown: [],
      powerTestDeduction: 1400000,
      powerTestNotice: null,
    });
  });

  test("🔴 서류작업 제외만 — 서류 8시간이면 80만원이 빠진다", () => {
    const result = sumQuoteLaborCost([], GENERATOR, { document: true });
    assert.equal(result.baseCost, 3_500_000, "(10+3+14+8)×10만");
    assert.equal(result.documentDeduction, 800_000);
    assert.equal(result.documentNotice, null, "그대로 뺐으면 할 말이 없다");
    assert.equal(result.total, 2_700_000);
  });

  test("🔴 조사 + 통전 — 두 몫을 빼면 출하·서류 몫 110만원만 남는다", () => {
    assert.deepEqual(sumQuoteLaborCost([task()], GENERATOR, { investigation: true, powerTest: true }), {
      total: 3_500_000,
      tasksTotal: 2_400_000,
      baseCost: 3_500_000,
      unknown: [],
      investigationDeduction: 1_000_000,
      investigationNotice: null,
      powerTestDeduction: 1_400_000,
      powerTestNotice: null,
    });
  });

  test("🔴 넷 다 — 기본 작업비가 남김없이 빠져 고른 작업만 남는다", () => {
    const result = sumQuoteLaborCost([task()], GENERATOR, {
      investigation: true,
      outgoingInspection: true,
      powerTest: true,
      document: true,
    });
    assert.equal(result.baseCost, 3_500_000);
    assert.equal(result.investigationDeduction, 1_000_000);
    assert.equal(result.outgoingInspectionDeduction, 300_000);
    assert.equal(result.powerTestDeduction, 1_400_000);
    assert.equal(result.documentDeduction, 800_000);
    assert.equal(result.total, 2_400_000, "고른 작업만");
  });

  test("🔴 네 몫의 합이 곧 기본 작업비다 — 따로따로 뺀 금액을 더하면 350만원", () => {
    const one = (exclusions: Parameters<typeof sumQuoteLaborCost>[2]) =>
      sumQuoteLaborCost([], GENERATOR, exclusions);
    const sum =
      (one({ investigation: true }).investigationDeduction ?? 0) +
      (one({ outgoingInspection: true }).outgoingInspectionDeduction ?? 0) +
      (one({ powerTest: true }).powerTestDeduction ?? 0) +
      (one({ document: true }).documentDeduction ?? 0);
    assert.equal(sum, 3_500_000);
  });

  test("고른 작업은 차감에 걸리지 않는다 — 뺀 몫은 기본 작업비에서만 나간다", () => {
    const result = sumQuoteLaborCost([task()], GENERATOR, { powerTest: true });
    assert.equal(result.tasksTotal, 2400000, "OH 24시간은 그대로 청구한다");
    assert.equal(result.total, 4500000, "(350만 − 140만) + 240만");
  });

  test("🔴 넷 다 켜고 작업을 하나도 안 고르면 0원 — 음수가 아니다", () => {
    const result = sumQuoteLaborCost([], GENERATOR, {
      investigation: true,
      outgoingInspection: true,
      powerTest: true,
      document: true,
    });
    assert.equal(result.total, 0);
  });

  test("체크를 켜지 않으면 시간이 있어도 빼지 않는다 — 사람의 결정이다", () => {
    const result = sumQuoteLaborCost([], GENERATOR, {
      investigation: false,
      outgoingInspection: false,
      powerTest: false,
    });
    assert.equal(result.total, 3500000);
    assert.equal(result.powerTestDeduction, undefined, "부탁하지 않았으니 키도 없다");
    assert.equal(result.investigationDeduction, undefined);
    assert.equal(result.outgoingInspectionDeduction, undefined);
  });

  describe("🔴 못 빼면 빼지 않고 까닭을 돌려준다", () => {
    test("🔴 서류 — T/C 는 서류 시간이 NULL 이라 이 경로가 실제로 쓰인다", () => {
      // 🔴 예전에는 제너레이터로 이 길을 봤다 — 「세 장비 모두 서류가 NULL」이라는
      // 전제였기 때문이다. 2026-12-10 실측에서 제너레이터·매쳐는 8시간이었다.
      const result = sumQuoteLaborCost([task({ hours: 2 })], TOTAL_CONTROLLER, { document: true });
      assert.equal(result.documentDeduction, null, "0 을 빼지 않는다");
      assert.equal(result.documentNotice, "NO_HOURS");
      assert.equal(result.total, 1_500_000, "합계는 뺀 적 없는 값 그대로다 — 130만 + 20만");
    });

    test("🔴 통전 — T/C 는 통전 공수시간을 정하지 않았다", () => {
      // 조용히 0 을 빼면 합계는 130만원 그대로인데 사람은 뺀 줄 안다.
      const result = sumQuoteLaborCost([], TOTAL_CONTROLLER, { powerTest: true });
      assert.equal(result.powerTestDeduction, null, "0 을 빼지 않는다");
      assert.equal(result.powerTestNotice, "NO_HOURS");
      assert.equal(result.total, 1_300_000, "합계는 뺀 적 없는 값 그대로다");
    });

    test("🔴 인수 검사 — 인수 검사 공수시간을 정하지 않은 장비", () => {
      const result = sumQuoteLaborCost([], { ...GENERATOR, investigationHours: null }, { investigation: true });
      assert.equal(result.investigationDeduction, null);
      assert.equal(result.investigationNotice, "NO_HOURS");
      assert.equal(result.total, 2_500_000, "출하 3 + 통전 14 + 서류 8 몫은 그대로 남는다");
    });

    test("🔴 출하 검사 — 출하 검사 공수시간을 정하지 않은 장비", () => {
      const result = sumQuoteLaborCost(
        [],
        { ...GENERATOR, outgoingInspectionHours: null },
        { outgoingInspection: true }
      );
      assert.equal(result.outgoingInspectionDeduction, null, "0 을 빼지 않는다");
      assert.equal(result.outgoingInspectionNotice, "NO_HOURS");
      assert.equal(result.total, 3_200_000, "인수 10 + 통전 14 + 서류 8 몫은 그대로 남는다");
    });

    test("🔴 한 갈래를 못 빼도 다른 갈래는 그대로 뺀다 — 서로를 보지 않는다", () => {
      const result = sumQuoteLaborCost([], { ...GENERATOR, documentHours: null }, {
        investigation: true,
        outgoingInspection: true,
        powerTest: true,
        document: true,
      });
      assert.equal(result.baseCost, 2_700_000, "서류를 뺀 세 몫의 합");
      assert.equal(result.investigationDeduction, 1_000_000, "인수 검사는 뺐다");
      assert.equal(result.outgoingInspectionDeduction, 300_000, "출하 검사도 뺐다");
      assert.equal(result.powerTestDeduction, 1_400_000, "통전도 뺐다");
      assert.equal(result.documentDeduction, null, "서류만 못 뺐다");
      assert.equal(result.documentNotice, "NO_HOURS");
      assert.equal(result.total, 0);
    });

    test("🔴 장비 종류를 안 골랐으면(base 가 null) 어느 몫도 셀 수 없다", () => {
      const result = sumQuoteLaborCost([task({ hours: 8 })], null, {
        investigation: true,
        outgoingInspection: true,
        powerTest: true,
        document: true,
      });
      assert.equal(result.baseCost, null, "null 을 0 으로 접지 않는다");
      for (const notice of [
        result.investigationNotice,
        result.outgoingInspectionNotice,
        result.powerTestNotice,
        result.documentNotice,
      ]) {
        assert.equal(notice, "NO_HOURS");
      }
      assert.equal(result.total, 800000, "고른 작업의 합만");
    });

    test("시간당 작업비를 숫자로 읽을 수 없으면 넷 다 못 뺀다", () => {
      for (const hourlyRate of ["abc", ""]) {
        const result = sumQuoteLaborCost([], { ...GENERATOR, hourlyRate }, {
          investigation: true,
          outgoingInspection: true,
          powerTest: true,
          document: true,
        });
        assert.equal(result.investigationDeduction, null, `"${hourlyRate}" 로 인수 검사 몫을 뺐다`);
        assert.equal(result.investigationNotice, "UNKNOWN_HOURLY_RATE");
        assert.equal(result.outgoingInspectionDeduction, null, `"${hourlyRate}" 로 출하 검사 몫을 뺐다`);
        assert.equal(result.outgoingInspectionNotice, "UNKNOWN_HOURLY_RATE");
        assert.equal(result.powerTestNotice, "UNKNOWN_HOURLY_RATE");
        assert.equal(result.documentNotice, "UNKNOWN_HOURLY_RATE");
        assert.equal(result.total, 0, "기본 작업비도 셀 수 없으니 더한 것이 없다");
      }
      // 🔴 시간부터 모르는 갈래는 **단가를 보기 전에** 답이 난다 — 두 까닭을 가르는
      // 자리라 따로 재 둔다(T/C 의 통전·서류가 그렇다).
      const tc = sumQuoteLaborCost([], { ...TOTAL_CONTROLLER, hourlyRate: "abc" }, {
        powerTest: true,
        document: true,
      });
      assert.equal(tc.powerTestNotice, "NO_HOURS");
      assert.equal(tc.documentNotice, "NO_HOURS");
    });
  });

  test("🔴 어떤 값이 와도 합계는 고른 작업의 합 이상, 고른 작업 + 기본 작업비 이하다 — 음수 없음", () => {
    const taskSets: SelectedRepairTask[][] = [[], [task()], [task({ hours: 2 }), task({ taskName: "FAN", hours: 1 })]];
    const flags = [true, false];
    for (const investigationHours of [10, 0, null]) {
      for (const outgoingInspectionHours of [3, 0, null]) {
        for (const powerTestHours of [14, 0, null]) {
          for (const documentHours of [8, 0, null]) {
            for (const hourlyRate of ["100000", "abc"]) {
              const base: BaseLaborHours = {
                hourlyRate,
                investigationHours,
                outgoingInspectionHours,
                powerTestHours,
                documentHours,
              };
              for (const investigation of flags) {
                for (const outgoingInspection of flags) {
                  for (const powerTest of flags) {
                    for (const documentOff of flags) {
                      for (const tasks of taskSets) {
                        const result = sumQuoteLaborCost(tasks, base, {
                          investigation,
                          outgoingInspection,
                          powerTest,
                          document: documentOff,
                        });
                        const label = `${JSON.stringify(base)} · 제외 ${investigation}/${outgoingInspection}/${powerTest}/${documentOff} · 작업 ${tasks.length}줄`;
                        assert.ok(result.total >= result.tasksTotal, label);
                        assert.ok(result.total <= result.tasksTotal + (result.baseCost ?? 0), label);
                        // 켰으니 키가 있다 — 없으면 화면이 까닭을 못 말한다.
                        if (investigation) assert.ok(result.investigationDeduction !== undefined, label);
                        if (outgoingInspection) {
                          assert.ok(result.outgoingInspectionDeduction !== undefined, label);
                        }
                        if (powerTest) assert.ok(result.powerTestDeduction !== undefined, label);
                        if (documentOff) assert.ok(result.documentDeduction !== undefined, label);
                        // 넷 다 켜고 넷 다 뺐으면 기본 작업비는 남김없이 빠진다.
                        if (
                          investigation &&
                          outgoingInspection &&
                          powerTest &&
                          documentOff &&
                          result.investigationDeduction != null &&
                          result.outgoingInspectionDeduction != null &&
                          result.powerTestDeduction != null &&
                          result.documentDeduction != null
                        ) {
                          assert.equal(result.total, result.tasksTotal, label);
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  });

  test("값을 읽지 못한 작업은 여전히 이름으로 알린다", () => {
    const result = sumQuoteLaborCost(
      [task({ taskName: "정상", hours: 2 }), task({ taskName: "망가진 단가", hourlyRate: "abc" })],
      GENERATOR,
      { investigation: true }
    );
    assert.equal(result.total, 200_000 + 2_500_000, "정상 2h + (350만 − 인수 검사 몫 100만)");
    assert.deepEqual(result.unknown, ["망가진 단가"]);
  });

  test("🔴 네 몫을 셈하는 곳은 한 곳이다 — 갈래마다 같은 셈을 따로 적지 않는다", () => {
    const source = readFileSync(new URL("./quote-labor-cost.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    const count = (text: string) => source.split(text).length - 1;
    assert.equal(count("function resolveShare("), 1);
    assert.equal(
      count("resolveShare("),
      5,
      "정의 하나 + 인수 검사 · 출하 검사 · 통전 · 서류 넷이 불러야 한다"
    );
  });

  test("🔴 조사 몫이 「나머지」이던 시절의 알림 종류는 값으로 남아 있지 않다", () => {
    // 남겨 두면 다음 사람이 「아직 기본 작업비에서 빼서 셈하는구나」로 읽는다. 왜
    // 사라졌는지는 머리말의 「사라진 예외들」이 말한다 — 거기 적힌 이름은 따옴표에
    // 담긴 **값**이 아니라 설명이므로 이 시험에 걸리지 않는다.
    const source = readFileSync(new URL("./quote-labor-cost.ts", import.meta.url), "utf8");
    for (const gone of ['"NO_BASE_COST"', '"CLAMPED_TO_ZERO"', '"NO_POWER_TEST_HOURS"', "resolvePowerTestShare"]) {
      assert.equal(source.split(gone).length - 1, 0, `${gone} 가 아직 남아 있다`);
    }
    assert.ok(source.includes("사라진 예외들"), "왜 사라졌는지를 적어 두지 않았다");
  });

  test("🔴 제외를 주지 않거나 꺼 두면 결과 객체가 통째로 예전 그대로다 — 키도 없다", () => {
    const cases: [SelectedRepairTask[], BaseLaborHours | null][] = [
      [[task()], GENERATOR],
      [[task()], TOTAL_CONTROLLER],
      [[task({ hours: 8 })], NOTHING_SET],
      [[], null],
    ];
    for (const [tasks, base] of cases) {
      const before = sumQuoteLaborCost(tasks, base);
      const label = `기본 ${JSON.stringify(base)}`;
      assert.deepEqual(sumQuoteLaborCost(tasks, base, undefined), before, label);
      const off = sumQuoteLaborCost(tasks, base, {
        investigation: false,
        outgoingInspection: false,
        powerTest: false,
        document: false,
      });
      assert.deepEqual(off, before, label);
      for (const key of [
        "investigationDeduction",
        "investigationNotice",
        "outgoingInspectionDeduction",
        "outgoingInspectionNotice",
        "powerTestDeduction",
        "powerTestNotice",
        "documentDeduction",
        "documentNotice",
      ]) {
        assert.ok(!(key in off), `꺼 두었는데 ${key} 키가 생겼다 — ${label}`);
      }
    }
    // 위 비교는 둘 다 함께 달라지면 못 잡는다 — 값으로도 못 박는다.
    assert.deepEqual(sumQuoteLaborCost([task()], GENERATOR), {
      total: 5900000,
      tasksTotal: 2400000,
      baseCost: 3500000,
      unknown: [],
    });
  });
});
/**
 * ============================================================================
 * 단가를 화면 칸에 넣기 — "정하지 않음"과 "0"을 가르는 자리
 * ============================================================================
 * 어느 단가를 따르는지는 **줄의 출처**가 정한다(2026-08-31 사용자 결정):
 * 출고에서 담은 줄은 부품 상세의 일반 단가, O/H 템플릿에서 불러온 줄은 템플릿의
 * O/H 단가. 남은 규칙이 이것이다 — **null 을 0 으로 접지 않는 것.**
 * ============================================================================
 */
describe("단가를 화면 칸에 넣기", () => {
  test("🔴 정하지 않은 단가(null)는 빈칸이다 — 0 으로 채우면 0원으로 청구된다", () => {
    assert.equal(toPriceFieldValue(null), "");
    assert.equal(isPriceUnset(null), true);
  });

  test("🔴 '0' 은 '무상'이라는 실제 값이라 0 으로 남는다 — 빈칸과 다르다", () => {
    assert.equal(toPriceFieldValue("0"), "0");
    assert.equal(isPriceUnset("0"), false, "0 은 정하지 않은 것이 아니다");
  });

  test("numeric 이 달고 오는 소수점을 지운다 — 사람이 적지도 않은 '.00' 을 보여 주지 않는다", () => {
    assert.equal(toPriceFieldValue("160000.00"), "160000");
    assert.equal(toPriceFieldValue("2000.00"), "2000");
  });

  test("실제로 값이 있는 소수는 남긴다", () => {
    assert.equal(toPriceFieldValue("1500.50"), "1500.5");
  });

  test("숫자로 안 읽히는 값은 NaN 을 칸에 박지 않고 빈칸으로 둔다", () => {
    assert.equal(toPriceFieldValue("abc"), "", "'NaN' 이 칸에 보이면 사람이 지우는 수밖에 없다");
  });
});

/**
 * ============================================================================
 * 작업 내역의 어느 묶음이 문서에서 빠지는가 — 화면 판정과 문서 판정이 같은 답인가
 * ============================================================================
 * 수정 화면은 이 함수로 「3) 통전작업」·「2) 수리 작업」 칸을 감춘다(QuoteEditForm).
 * 문서 쪽은 xlsx 생성기 셋이 각자 판정 줄을 적는다 — 🔴 2026-12-10 부터 **셋이 같은
 * 줄**이다(그전에는 매쳐만 `REPAIR:` 가 빠져 있었다).
 * 둘이 어긋나면 "화면에서는 사라졌는데 문서에는 찍혀 나가는" 칸이 생긴다 — 이
 * 시험이 그 자리를 붙잡는다. 두 겹으로 본다:
 *
 *   1. **늘 도는 것** — 생성기 셋의 판정 줄을 원본에서 읽어 모양을 못 박고, 그 모양
 *      그대로(`NO_WORK_SCOPE_EXCLUSIONS` + 그 줄) 셈한 답과 이 함수의 답을 견준다.
 *   2. **양식이 있을 때만 도는 것** — 실제 양식을 채워, 묶음마다 넣은 표지 글자가
 *      문서에 남는지로 판정을 거꾸로 읽는다(양식은 저장소에 두지 않는다 —
 *      xlsx/quote-template.test.ts 머리말).
 * ============================================================================
 */

const FLAGS = [true, false] as const;

type SuppressionFlags = {
  investigationExcluded: boolean;
  repairSectionDropped: boolean;
  powerTestExcluded: boolean;
};

/** 세 신호의 모든 조합(8가지). */
const COMBOS: readonly SuppressionFlags[] = FLAGS.flatMap((investigationExcluded) =>
  FLAGS.flatMap((repairSectionDropped) =>
    FLAGS.map((powerTestExcluded) => ({ investigationExcluded, repairSectionDropped, powerTestExcluded }))
  )
);

const comboLabel = (flags: SuppressionFlags) =>
  `조사 뺌 ${flags.investigationExcluded} · 수리 빠짐 ${flags.repairSectionDropped} · 통전 제외 ${flags.powerTestExcluded}`;

describe("작업 내역 감춤 — 판정", () => {
  test("🔴 신호마다 제 묶음 하나만 감춘다", () => {
    const cases = [
      ["investigationExcluded", "INVESTIGATION"],
      ["repairSectionDropped", "REPAIR"],
      ["powerTestExcluded", "POWER_TEST"],
    ] as const;
    for (const [flag, section] of cases) {
      const flags: SuppressionFlags = {
        investigationExcluded: false,
        repairSectionDropped: false,
        powerTestExcluded: false,
        [flag]: true,
      };
      for (const other of QUOTE_WORK_SCOPE_SECTIONS) {
        assert.equal(isWorkScopeSectionSuppressed(other, flags), other === section, `${flag} · ${other}`);
      }
    }
  });

  test("🔴 셋 다 꺼짐 → 아무것도 감추지 않는다", () => {
    for (const section of QUOTE_WORK_SCOPE_SECTIONS) {
      assert.equal(
        isWorkScopeSectionSuppressed(section, {
          investigationExcluded: false,
          powerTestExcluded: false,
          repairSectionDropped: false,
        }),
        false,
        section
      );
    }
  });
});

describe("「① 조사작업」을 빼는가 — 손대서 비웠을 때만", () => {
  test("🔴 손대서 비웠으면 뺀다 — 공백뿐인 줄은 없는 줄이다", () => {
    assert.equal(isInvestigationScopeEmptied({ touched: true, texts: [] }), true);
    assert.equal(isInvestigationScopeEmptied({ touched: true, texts: ["", "   "] }), true);
  });

  test("🔴 손대지 않은 빈 칸은 빼지 않는다 — 옛 견적서 · 장비 종류를 안 고른 새 견적서", () => {
    assert.equal(isInvestigationScopeEmptied({ touched: false, texts: [] }), false);
  });

  test("줄이 하나라도 있으면 빼지 않는다", () => {
    assert.equal(isInvestigationScopeEmptied({ touched: true, texts: ["외관검사"] }), false);
    assert.equal(isInvestigationScopeEmptied({ touched: true, texts: ["", "외관검사"] }), false);
  });
});

describe("「② 수리 작업」이 빠지는가 — 수리 작업을 하나도 안 골랐을 때", () => {
  test("🔴 0개면 빠지고, 하나라도 골랐으면 남는다", () => {
    assert.equal(isRepairSectionDropped({ chosenRepairTaskCount: 0 }), true);
    assert.equal(isRepairSectionDropped({ chosenRepairTaskCount: 1 }), false);
    assert.equal(isRepairSectionDropped({ chosenRepairTaskCount: 5 }), false);
  });

  /**
   * 🔴 **2026-12-10 에 뒤집힌 규칙**(사용자: 「수리작업을 선택한게 없다면 2) 수리작업 과
   * 그 아래 내용이 없도록 해줘」). 그 전까지 이 자리에는 「매쳐는 하나도 안 골라도 빠지지
   * 않는다 — 양식에 수리작업 기본 목록이 있다」는 시험이 있었다. 그 전제가 틀렸다 — 매쳐
   * 채우개는 빈 묶음을 양식 그대로 두지 않고 줄 수에 맞춰 줄여서, 머리글만 남은
   * `2) 수리작업` 이 나가고 있었다(domain/quote-work-scope-suppression.ts 의 그 까닭).
   *
   * 🔵 **조사작업·통전작업은 바뀌지 않았다** — 그 둘은 「제외」를 켜야만 빠지고, 빈 묶음은
   * 지금도 양식의 기본 목록이 나간다. 아래 「같은 줄에서 함께」 재는 시험들이 그것을 지킨다.
   */
  test("🔴 매쳐도 빠진다(2026-12-10) — 판정이 장비 종류로 갈리지 않는다", () => {
    // 🔵 먼저 무엇을 재는지 — 양식 고르기는 **장비 종류로 갈린다.** 여기가 참이라야
    //    아래 「갈리지 않는다」가 뜻을 갖는다(갈림이 아예 없으면 공짜로 통과한다).
    assert.equal(quoteTemplateKey("MATCHER", "DOMESTIC"), "MATCHER:DOMESTIC");
    assert.equal(quoteTemplateKey("GENERATOR", "DOMESTIC"), "GENERATOR:DOMESTIC");
    assert.equal(quoteTemplateKey(null, "DOMESTIC"), "GENERATOR:DOMESTIC");

    // 그런데 수리 빠짐 판정은 그 갈림을 보지 않는다 — 받는 값이 고른 작업 수 하나다.
    const source = readFlat("src/lib/domain/quote-work-scope-suppression.ts");
    const decision = source.slice(source.indexOf("export function isRepairSectionDropped"));
    assert.ok(decision.length > 0, "판정 함수를 원본에서 찾지 못했다");
    assert.ok(
      decision.includes("export function isRepairSectionDropped({ chosenRepairTaskCount, }: { chosenRepairTaskCount: number; }): boolean { return chosenRepairTaskCount === 0; }"),
      "판정이 고른 작업 수 하나로 정해지지 않는다"
    );
    assert.ok(!decision.includes("MATCHER"), "판정이 다시 장비 종류로 갈린다");
  });
});

// ── 문서 쪽 규칙과 같은 답 ─────────────────────────────────────────────

const repoUrl = new URL("../../../", import.meta.url);
/** CRLF 로 받아 둔 저장소에서도 같게 보이도록 줄바꿈을 맞추고 공백을 하나로 접는다. */
const readFlat = (relativePath: string) =>
  readFileSync(new URL(relativePath, repoUrl), "utf8").replace(/\s+/g, " ");

/**
 * 생성기 셋이 적어 둔 판정 줄 — 셋 다 없앨 수 있다.
 *
 * 🔴 **2026-12-10 부터 매쳐도 같은 줄이다.** 그전에는 매쳐만 `REPAIR:` 가 빠진 다른 줄을
 * 들고 있었고, 그 까닭(「양식에 기본 목록이 있어 빠질 일이 없다」)이 사실이 아니었다 —
 * 채우개가 빈 묶음을 줄 수대로 줄여 머리글만 남겼다. 셋을 한 글자로 묶어 두면 한쪽만
 * 고쳐지는 날 여기서 멈춘다.
 */
const XLSX_EXCLUSION_LITERAL =
  "const excluded: WorkScopeExclusions = { ...NO_WORK_SCOPE_EXCLUSIONS, INVESTIGATION: input.investigationExcluded === true, REPAIR: input.repairSectionDropped === true, POWER_TEST: input.powerTestExcluded === true, };";

/** 생성기마다 적혀 있어야 하는 판정 줄. 이 모양이어야 아래 셈이 그 생성기의 답이 된다. */
const EXCLUSION_LITERALS: readonly (readonly [string, string])[] = [
  ["src/lib/xlsx/quote-template.ts", XLSX_EXCLUSION_LITERAL],
  ["src/lib/xlsx/oh-quote-template.ts", XLSX_EXCLUSION_LITERAL],
  ["src/lib/xlsx/matcher-quote-template.ts", XLSX_EXCLUSION_LITERAL],
];

/** 제너레이터의 판정 줄을 그대로 옮긴 셈 — 생성기가 받는 세 값에 대해. */
function xlsxExclusions(flags: SuppressionFlags): WorkScopeExclusions {
  return {
    ...NO_WORK_SCOPE_EXCLUSIONS,
    INVESTIGATION: flags.investigationExcluded === true,
    REPAIR: flags.repairSectionDropped === true,
    POWER_TEST: flags.powerTestExcluded === true,
  };
}

describe("작업 내역 감춤 — xlsx 생성기 셋과 같은 답", () => {
  test("묶음 축이 같다 — 저장 쪽 키와 xlsx 쪽 키", () => {
    assert.deepEqual([...WORK_SCOPE_SECTIONS], [...QUOTE_WORK_SCOPE_SECTIONS]);
  });

  test("🔴 생성기 셋이 제 판정 줄을 쓴다 — 하나라도 달라지면 여기서 멈춘다", () => {
    for (const [path, literal] of EXCLUSION_LITERALS) {
      const source = readFlat(path);
      assert.ok(source.includes(literal), `${path} 의 판정 줄이 달라졌다`);
      // 판정 줄이 둘이면 어느 쪽이 쓰이는지 원본만으로 알 수 없다.
      assert.equal(
        source.split("const excluded: WorkScopeExclusions").length - 1,
        1,
        `${path} 에 판정 줄이 하나가 아니다`
      );
    }
  });

  test("기본값은 셋 다 꺼짐이다 — 신호를 주지 않으면 하나도 없애지 않는다", () => {
    for (const section of WORK_SCOPE_SECTIONS) {
      assert.equal(NO_WORK_SCOPE_EXCLUSIONS[section], false, section);
    }
  });

  test("🔴 세 신호의 모든 조합에서 묶음마다 화면 판정 = 문서 판정", () => {
    for (const flags of COMBOS) {
      const excluded = xlsxExclusions(flags);
      for (const section of QUOTE_WORK_SCOPE_SECTIONS) {
        assert.equal(
          isWorkScopeSectionSuppressed(section, flags),
          excluded[section],
          `${comboLabel(flags)} · ${section}`
        );
      }
    }
  });

  /**
   * 🔴 서류작업은 **문서에 항목이 없다**(사용자 결정 2026-09-16). 「조사작업 제외」는
   * 문서에서 「① 조사작업」을 통째로 빼지만 서류는 그런 일을 하지 않는다 — 금액만 빠진다.
   * 그래서 문서를 만드는 넷(xlsx 생성기 셋 · 미리보기)은 그 결정을 **글자로도 모른다.**
   * 어느 날 누군가 여기에 서류를 끼워 넣으면 있지도 않은 구역을 빼려다 번호가 어긋난다.
   */
  test("🔴 문서 쪽 넷은 서류작업 제외를 모른다 — 견적서에 서류작업 구역이 없다", () => {
    const documentSide = [
      "src/lib/xlsx/quote-template.ts",
      "src/lib/xlsx/oh-quote-template.ts",
      "src/lib/xlsx/matcher-quote-template.ts",
      "src/components/quotes/QuotePrintView.tsx",
    ];
    for (const path of documentSide) {
      const source = readFlat(path);
      assert.ok(!source.includes("documentExcluded"), `${path} 가 서류작업 제외를 본다`);
      assert.ok(!source.includes("document_excluded"), `${path} 가 서류작업 제외 칸을 본다`);
    }
    // 묶음 축 자체가 셋이다 — 서류가 낄 자리가 없다는 것을 값으로도 못 박는다.
    assert.deepEqual([...WORK_SCOPE_SECTIONS], ["INVESTIGATION", "REPAIR", "POWER_TEST"]);
  });

  test("문서에서 줄이 비워지는 묶음 = 화면에서 감추는 묶음", () => {
    // 생성기는 판정을 들고 dropExcludedWorkScopeLines 로 그 묶음의 줄을 비운다.
    // 셋 다 줄이 있는 입력을 넣어, 비워진 묶음이 곧 감추는 묶음인지 본다.
    const lines: WorkScopeLines = {
      INVESTIGATION: ["조사 하나"],
      REPAIR: ["수리 하나"],
      POWER_TEST: ["통전 하나"],
    };
    for (const flags of COMBOS) {
      const kept = dropExcludedWorkScopeLines(lines, xlsxExclusions(flags));
      for (const section of QUOTE_WORK_SCOPE_SECTIONS) {
        assert.equal(
          kept[section].length === 0,
          isWorkScopeSectionSuppressed(section, flags),
          `${comboLabel(flags)} · ${section}`
        );
      }
    }
  });
});

// ── 실제 양식으로 거꾸로 읽기 ──────────────────────────────────────────

/** 묶음마다 다른 표지. 문서에 남았는지를 시트 원본에서 글자로 찾는다. */
const MARKERS: Record<QuoteWorkScopeSection, string> = {
  INVESTIGATION: "SUPPRESSION-MARK-INVESTIGATION",
  REPAIR: "SUPPRESSION-MARK-REPAIR",
  POWER_TEST: "SUPPRESSION-MARK-POWER_TEST",
};

const MARKED_SCOPE: WorkScopeLines = {
  INVESTIGATION: [MARKERS.INVESTIGATION],
  REPAIR: [MARKERS.REPAIR],
  POWER_TEST: [MARKERS.POWER_TEST],
};

const GENERATOR_BASE: GeneratorQuoteInput = {
  quoteNumber: "DSS 2026-TEST",
  quoteDate: new Date(2026, 8, 11),
  customerName: "테스트 고객사",
  subject: "통전작업 제외 판정 시험",
  modelName: "TEST-MODEL",
  serialNumber: "TEST-SN",
  lotNumber: "TEST-LN",
  parts: [],
  workCost: 1_000_000,
};

/**
 * 🔴 **셋 다 신호 셋을 그대로 받는다.** 예전에는 매쳐만 「수리 작업 빠짐」을 받지 않아
 * 그 조합을 걸러서 돌렸는데(`takesRepairDrop: false`), 2026-12-10 에 매쳐도 받게 되면서
 * 거를 것이 없어졌다 — 셋 모두 여덟 조합을 전부 돈다.
 */
type TemplateCase = {
  name: string;
  envKey: string;
  sheetName: string;
  fill: (template: Buffer, flags: SuppressionFlags) => Buffer;
};

const TEMPLATE_CASES: readonly TemplateCase[] = [
  {
    name: "제너레이터 내자",
    envKey: "QUOTE_TEMPLATE_PATH",
    sheetName: QUOTE_SHEET_NAME,
    fill: (template, flags) => fillQuoteWorkbook(template, { ...GENERATOR_BASE, workScope: MARKED_SCOPE, ...flags }),
  },
  {
    name: "제너레이터 O/H",
    envKey: "OH_QUOTE_TEMPLATE_PATH",
    sheetName: OH_QUOTE_SHEET_NAME,
    fill: (template, flags) =>
      fillOhQuoteWorkbook(template, { ...GENERATOR_BASE, overhaulParts: [], workScope: MARKED_SCOPE, ...flags }),
  },
  {
    name: "매쳐 내자",
    envKey: "MATCHER_QUOTE_TEMPLATE_PATH",
    sheetName: MATCHER_QUOTE_SHEET_NAME,
    fill: (template, flags) =>
      fillMatcherQuoteWorkbook(template, { ...GENERATOR_BASE, workScope: MARKED_SCOPE, ...flags }),
  },
];

describe("작업 내역 감춤 — 실제 양식: 문서에 남은 묶음 = 화면에서 보이는 묶음", () => {
  for (const templateCase of TEMPLATE_CASES) {
    const path = process.env[templateCase.envKey];
    const skip = path ? false : `${templateCase.envKey} 가 설정되지 않았습니다`;

    test(`🔴 ${templateCase.name}: 신호의 모든 조합에서 묶음마다 같은 답`, { skip }, () => {
      const template = readFileSync(path as string);
      // 🔵 여덟 조합을 전부 돈다 — 거르는 양식이 없다(위 TemplateCase 머리말).
      assert.equal(COMBOS.length, 8, "조합 수가 달라졌다");
      for (const flags of COMBOS) {
        const archive = ZipArchive.fromBuffer(templateCase.fill(template, flags));
        const sheetXml = archive.readText(resolveSheetPart(archive, templateCase.sheetName));
        for (const section of QUOTE_WORK_SCOPE_SECTIONS) {
          assert.equal(
            sheetXml.includes(MARKERS[section]),
            !isWorkScopeSectionSuppressed(section, flags),
            `${templateCase.name} · ${comboLabel(flags)} · ${section}`
          );
        }
      }
    });
  }
});
