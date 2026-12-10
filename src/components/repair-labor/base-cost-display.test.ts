import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { describeBaseCost } from "./base-cost-display";
import { repairLaborScopeLabels } from "@/lib/validation/repair-task-input";

/**
 * ============================================================================
 * 기본 작업비 표시 — 네 몫의 합, 그리고 **비어 있는 몫**
 * ============================================================================
 * 사람이 적는 칸이 아니라 `인수 검사 몫 + 출하 검사 몫 + 통전 몫 + 서류 몫` 이다
 * (2026-09-16 · 2026-12-10). 여기서 못 박는 것은 다섯이다.
 *
 *  1. **개발 DB 의 값이 그대로 보인다** — 제너레이터·매쳐 3,500,000 · T/C 1,300,000.
 *     화면을 열었을 때 사람이 볼 숫자가 이것이다.
 *  2. **🔴 NULL 인 몫은 합계에 들어가지 않고, 그 사실을 말한다.** 조용히 0 으로 접으면
 *     사람은 합계가 네 몫을 다 담은 값인 줄 안다.
 *  3. **🔴 넷 다 NULL 이면 「아직 정하지 않았습니다」** 이고 `₩0` 이 아니다.
 *  4. **🔴 서류의 `0` 은 실제 값이다** — 「서류작업이 없는 장비」라서 합계에 0원으로
 *     들어가고, "정하지 않았다"고 말하지 않는다.
 *  5. **🔴 줄의 글자가 「조사」가 아니라 「인수 검사」다**(2026-12-10). 이름(`INVESTIGATION`)
 *     과 글자가 다르다는 사실이 화면에서 실제로 드러나는 자리가 여기다.
 *
 * 금액 자체는 여기서 새로 셈하지 않는다 — domain/quote-labor-cost.ts 가 낸 값을
 * 그대로 쓴다(base-cost-display.ts 머리말). 두 곳이 갈리면 이 화면과 견적서가 다른
 * 금액을 말하게 된다.
 * ============================================================================
 */

const RATE = "100000.00";

describe("개발 DB 의 값이 그대로 보인다", () => {
  test("제너레이터 · 매쳐 — 인수 10 · 출하 3 · 통전 14 · 서류 8 → ₩3,500,000", () => {
    const display = describeBaseCost({
      hourlyRate: RATE,
      investigationHours: 10,
      outgoingInspectionHours: 3,
      powerTestHours: 14,
      documentHours: 8,
    });
    assert.equal(display.amount, 3_500_000);
    assert.equal(display.amountText, "₩3,500,000");
    assert.deepEqual(display.shares.map((share) => share.text), [
      "인수 검사 10시간 → ₩1,000,000",
      "출하 검사 3시간 → ₩300,000",
      "통전 14시간 → ₩1,400,000",
      "서류 8시간 → ₩800,000",
    ]);
    // 네 몫이 다 정해져 있으므로 빠진 몫 안내가 없다.
    assert.equal(display.unsetNote, null);
  });

  test("Total Controller — 인수 10 · 출하 3 만 정해져 있다 → ₩1,300,000", () => {
    const display = describeBaseCost({
      hourlyRate: RATE,
      investigationHours: 10,
      outgoingInspectionHours: 3,
      powerTestHours: null,
      documentHours: null,
    });
    // 🔴 갈라내기 전에는 조사 22시간 = ₩2,200,000 이었다. 90만원이 줄어드는 것이
    // **의도한 변화**다(2026-12-10 사용자 결정).
    assert.equal(display.amount, 1_300_000);
    assert.equal(display.amountText, "₩1,300,000");
    assert.deepEqual(display.shares.map((share) => share.text), [
      "인수 검사 10시간 → ₩1,000,000",
      "출하 검사 3시간 → ₩300,000",
      "통전 — 공수시간을 정하지 않았습니다",
      "서류 — 공수시간을 정하지 않았습니다",
    ]);
    assert.equal(
      display.unsetNote,
      "통전 · 서류 몫은 아직 셀 수 없어 위 금액에 들어 있지 않습니다."
    );
  });
});

test("🔴 갈래 넷이 차례대로 선다 — 인수 검사 → 출하 검사 → 통전 → 서류", () => {
  const display = describeBaseCost({
    hourlyRate: RATE,
    investigationHours: 10,
    outgoingInspectionHours: 3,
    powerTestHours: 14,
    documentHours: 8,
  });
  // 🔴 **표본이 비어서 공짜로 통과하지 않게** 먼저 개수를 잰다.
  assert.equal(display.shares.length, 4, "갈래가 넷이 아니면 아래 차례 검사가 뜻을 잃는다");
  assert.deepEqual(
    display.shares.map((share) => share.scope),
    ["INVESTIGATION", "OUTGOING_INSPECTION", "POWER_TEST", "DOCUMENT"],
    "이 차례가 곧 화면의 탭 차례다"
  );
  // 🔴 줄의 글자는 이름이 아니라 **이름표**에서 온다 — 「INVESTIGATION 이니까 조사」로
  // 되돌아가면 여기서 멈춘다.
  assert.ok(display.shares[0].text.startsWith("인수 검사 "), display.shares[0].text);
  assert.ok(display.shares[1].text.startsWith("출하 검사 "), display.shares[1].text);
  assert.equal(repairLaborScopeLabels.INVESTIGATION, "인수 검사");
  assert.equal(repairLaborScopeLabels.OUTGOING_INSPECTION, "출하 검사");
});

test("🔴 넷 다 정하지 않았으면 「아직 정하지 않았습니다」 — ₩0 이 아니다", () => {
  const display = describeBaseCost({
    hourlyRate: RATE,
    investigationHours: null,
    outgoingInspectionHours: null,
    powerTestHours: null,
    documentHours: null,
  });
  // 🔴 "무상"과 "모른다"는 다른 말이다.
  assert.equal(display.amount, null);
  assert.equal(display.amountText, "아직 정하지 않았습니다");
  assert.equal(
    display.unsetNote,
    "인수 검사 · 출하 검사 · 통전 · 서류 몫은 아직 셀 수 없어 위 금액에 들어 있지 않습니다."
  );
});

test("🔴 서류의 0 은 실제 값이다 — 0원 몫으로 합계에 들어가고 안내가 붙지 않는다", () => {
  const display = describeBaseCost({
    hourlyRate: RATE,
    investigationHours: 10,
    outgoingInspectionHours: 3,
    powerTestHours: 14,
    documentHours: 0,
  });
  assert.equal(display.amount, 2_700_000, "0시간짜리 서류작업은 더해도 금액이 그대로다");
  assert.equal(display.amountText, "₩2,700,000");
  assert.equal(
    display.shares[3].text,
    "서류 0시간 → ₩0",
    "「서류작업이 없는 장비」는 '정하지 않았다'가 아니다"
  );
  assert.equal(display.unsetNote, null, "빠진 몫이 없으므로 안내가 없다");
});

test("🔴 출하 검사는 0 을 받지 않는다 — 비워 두는 것이 「정하지 않음」이다", () => {
  // 서류만 0 을 받는다(schema/repair-labor.ts 의 네 CHECK). 출하 검사를 안 하는 장은
  // 0시간이 아니라 견적서에서 「출하 검사 제외」로 뺀다. 화면은 빈 칸을 null 로 넘기고,
  // 그때 이 줄이 "정하지 않았습니다"가 되어야 한다.
  const display = describeBaseCost({
    hourlyRate: RATE,
    investigationHours: 10,
    outgoingInspectionHours: null,
    powerTestHours: 14,
    documentHours: 8,
  });
  assert.equal(display.amount, 3_200_000, "출하 몫만 빠진다");
  assert.equal(display.shares[1].text, "출하 검사 — 공수시간을 정하지 않았습니다");
  assert.equal(
    display.unsetNote,
    "출하 검사 몫은 아직 셀 수 없어 위 금액에 들어 있지 않습니다."
  );
});

test("시간당 작업비를 읽을 수 없으면 그 사실을 말한다 — 「정하지 않았다」와 다른 말이다", () => {
  for (const rate of ["", "   ", "모름"]) {
    const display = describeBaseCost({
      hourlyRate: rate,
      investigationHours: 10,
      outgoingInspectionHours: 3,
      powerTestHours: 14,
      documentHours: 0,
    });
    assert.equal(display.amount, null, `${JSON.stringify(rate)} 로 금액이 나오면 안 된다`);
    assert.equal(display.amountText, "아직 정하지 않았습니다");
    assert.deepEqual(display.shares.map((share) => share.text), [
      "인수 검사 10시간 → 시간당 작업비를 읽을 수 없습니다",
      "출하 검사 3시간 → 시간당 작업비를 읽을 수 없습니다",
      "통전 14시간 → 시간당 작업비를 읽을 수 없습니다",
      "서류 0시간 → 시간당 작업비를 읽을 수 없습니다",
    ]);
  }
});

test("단가가 오르면 네 몫이 함께 따라 오른다 — 금액을 저장해 두지 않는 까닭", () => {
  const display = describeBaseCost({
    hourlyRate: "120000",
    investigationHours: 10,
    outgoingInspectionHours: 3,
    powerTestHours: 14,
    documentHours: 8,
  });
  assert.equal(display.amount, 4_200_000);
  assert.equal(display.amountText, "₩4,200,000");
});
