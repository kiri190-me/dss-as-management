import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  INTAKE_PRODUCT_HISTORY_VISIBLE_LIMIT,
  isSameUnitForIntake,
  productHistoryKeyFor,
  productHistoryQuestionFor,
  shipmentDateText,
  summarizeIntakeProductHistory,
  type IntakeProductHistoryRow,
} from "./intake-product-history";
import { classifyProductRelation } from "./product-relation";

/**
 * ============================================================================
 * 접수 화면의 「이 장비의 과거 이력」 — 언제 묻고 어떻게 간추리는가
 * ============================================================================
 * 2026-12-04 사용자 요청. 접수 화면은 **품명 · S/N · L/N 셋이 다 같아야** 같은
 * 장비로 본다(같은 날 사용자 결정 「L/N까지 같아야 해」).
 *
 * 🔴 그 판정은 기존 classifyProductRelation(product-relation.test.ts 가 값으로
 * 잰다)을 **바탕에 두고 L/N 한 가지를 더 묻는 것**이다. 아래 마지막 묶음이
 * **더 좁다는 성질**을 못 박는다 — 접수의 답은 늘 상세 화면 답의 부분집합이라
 * 두 화면이 서로 어긋날 수 없다.
 * ============================================================================
 */

const row = (
  intakeNumber: string,
  receivedAt: string,
  actualShipmentDate: string | null
): IntakeProductHistoryRow => ({ id: `id-${intakeNumber}`, intakeNumber, receivedAt, actualShipmentDate });

describe("언제 묻는가 — 세 칸이 다 차야 묻는다", () => {
  test("셋 다 차 있으면 묻는다", () => {
    const identity = productHistoryQuestionFor({
      modelName: "CMK150M IC2",
      serialNumber: "210212",
      lotNumber: "W02903",
    });
    assert.deepEqual(identity, { modelName: "CMK150M IC2", serialNumber: "210212", lotNumber: "W02903" });
  });

  test("🔴 S/N 이 비면 안 묻는다 — 그 모델의 장비가 통째로 후보가 된다", () => {
    assert.equal(
      productHistoryQuestionFor({ modelName: "CMK150M IC2", serialNumber: "", lotNumber: "W02903" }),
      null
    );
    assert.equal(
      productHistoryQuestionFor({ modelName: "CMK150M IC2", serialNumber: "   ", lotNumber: "W02903" }),
      null
    );
  });

  test("품명이 비어도 안 묻는다", () => {
    assert.equal(
      productHistoryQuestionFor({ modelName: " ", serialNumber: "210212", lotNumber: "W02903" }),
      null
    );
  });

  test("🔴 L/N 이 비어도 안 묻는다 — 판정이 그 칸까지 본다(2026-12-04 사용자 결정)", () => {
    // 물어 버리면 「처음 들어오는 장비입니다」가 뜨는데, 그것은 **아직 안 친 것**이지
    // 없는 것이 아니다 — 이 구역에서 제일 위험한 거짓말이다.
    assert.equal(
      productHistoryQuestionFor({ modelName: "CMK150M IC2", serialNumber: "210212", lotNumber: "" }),
      null
    );
    assert.equal(
      productHistoryQuestionFor({ modelName: "CMK150M IC2", serialNumber: "210212", lotNumber: "  " }),
      null
    );
  });

  test("앞뒤 공백은 걷는다 — 칸에 공백만 친 것이 값이 되면 안 된다", () => {
    assert.deepEqual(
      productHistoryQuestionFor({ modelName: "  A ", serialNumber: " 1 ", lotNumber: " L " }),
      { modelName: "A", serialNumber: "1", lotNumber: "L" }
    );
  });
});

describe("열쇠 — 먼저 보낸 물음의 답이 나중에 와도 안 섞인다", () => {
  const keyOf = (modelName: string, serialNumber: string, lotNumber: string) =>
    productHistoryKeyFor({ modelName, serialNumber, lotNumber });

  test("못 묻는 칸은 열쇠가 null 이다", () => {
    assert.equal(keyOf("A", "", "L"), null);
  });

  test("공백만 다른 칸은 같은 열쇠다 — 400ms 쉬기가 다시 시작되지 않는다", () => {
    assert.equal(keyOf("A", "1", "L"), keyOf(" A ", " 1 ", " L "));
  });

  test("칸이 하나라도 다르면 다른 열쇠다", () => {
    assert.notEqual(keyOf("A", "1", "L"), keyOf("B", "1", "L"));
    assert.notEqual(keyOf("A", "1", "L"), keyOf("A", "2", "L"));
    assert.notEqual(keyOf("A", "1", "L"), keyOf("A", "1", "M"));
  });

  test("🔴 칸 경계가 밀려도 같은 열쇠가 되지 않는다 (「AB」+「C」 ≠ 「A」+「BC」)", () => {
    assert.notEqual(keyOf("AB", "C", "L"), keyOf("A", "BC", "L"));
  });
});

describe("간추리기 — 최근 것부터, 넘치면 수로만 알린다", () => {
  test("접수일 내림차순이다 — 조회가 뒤섞어 줘도 화면은 최근 것부터다", () => {
    const summary = summarizeIntakeProductHistory([
      row("D250101", "2025-01-01", "2025-02-01"),
      row("D260901", "2026-09-01", "2026-09-20"),
      row("D251212", "2025-12-12", "2026-01-05"),
    ]);
    assert.deepEqual(
      summary.visible.map((r) => r.intakeNumber),
      ["D260901", "D251212", "D250101"]
    );
  });

  test("제목에 전체 건수가 들어간다", () => {
    assert.equal(summarizeIntakeProductHistory([row("D1", "2026-01-01", null)]).title, "이 장비의 과거 이력 (1건)");
  });

  test("기본 한도가 넘으면 자르고 수로 알린다", () => {
    const many = Array.from({ length: 8 }, (_, i) =>
      row(`D${i}`, `2026-01-0${(i % 9) + 1}`, "2026-02-01")
    );
    const summary = summarizeIntakeProductHistory(many);
    assert.equal(summary.visible.length, INTAKE_PRODUCT_HISTORY_VISIBLE_LIMIT);
    assert.equal(summary.total, 8);
    assert.equal(summary.moreNote, "오래된 3건은 접었습니다");
  });

  test("한도 안이면 덧말이 없다", () => {
    assert.equal(summarizeIntakeProductHistory([row("D1", "2026-01-01", "2026-02-01")]).moreNote, null);
  });

  test("🔴 아직 출하 안 된 건을 센다 — 또 접수되는 것은 그 자리에서 알아야 한다", () => {
    const summary = summarizeIntakeProductHistory([
      row("D1", "2026-01-01", null),
      row("D2", "2025-01-01", "2025-02-01"),
      row("D3", "2024-01-01", null),
    ]);
    assert.equal(summary.openNote, "아직 출하 안 된 건 2");
  });

  test("다 나갔으면 그 덧말이 없다", () => {
    assert.equal(summarizeIntakeProductHistory([row("D1", "2026-01-01", "2026-02-01")]).openNote, null);
  });

  test("받은 배열을 건드리지 않는다 — 부르는 쪽의 목록이 뒤집히면 안 된다", () => {
    const rows = [row("D1", "2025-01-01", null), row("D2", "2026-01-01", null)];
    summarizeIntakeProductHistory(rows);
    assert.deepEqual(
      rows.map((r) => r.intakeNumber),
      ["D1", "D2"]
    );
  });
});

describe("출하일 글자 — 「모름」과 「아직 안 나감」은 다르다", () => {
  test("날짜가 있으면 그대로", () => {
    assert.equal(shipmentDateText("2026-02-01"), "2026-02-01");
  });

  test("🔴 비었으면 빈칸이 아니라 말로 적는다", () => {
    assert.equal(shipmentDateText(null), "아직 안 됨");
  });

  test("🔵 「출하」를 제 안에 또 적지 않는다 — 화면이 앞에 붙인다", () => {
    assert.doesNotMatch(shipmentDateText(null), /출하/);
  });
});

describe("🔴🔴 같은 장비 — 품명 · S/N · L/N 셋이 다 같아야 한다 (2026-12-04 사용자 결정)", () => {
  const asked = { modelName: "CMK150M IC2", serialNumber: "210212", lotNumber: "W02903" };

  test("셋이 다 같으면 같은 장비다", () => {
    assert.equal(isSameUnitForIntake(asked, { ...asked }), true);
  });

  test("대소문자와 앞뒤 공백은 무시한다 — 세 칸 다", () => {
    assert.equal(
      isSameUnitForIntake(asked, { modelName: " cmk150m ic2 ", serialNumber: " 210212 ", lotNumber: " w02903 " }),
      true
    );
  });

  test("🔴 L/N 만 달라도 같은 장비가 아니다 — 이것이 이번에 바뀐 조건이다", () => {
    const other = { ...asked, lotNumber: "WZ6243" };
    assert.equal(isSameUnitForIntake(asked, other), false);
    // 🔵 기존 규칙은 그것을 **같은 장비로 본다** — 접수 화면만 더 좁은 것이 맞다.
    assert.equal(classifyProductRelation(asked, other), "SAME_PRODUCT");
  });

  test("🔴 상대의 L/N 이 비어 있으면 같은 장비가 아니다 — 「모름」을 「같음」으로 올리지 않는다", () => {
    assert.equal(isSameUnitForIntake(asked, { ...asked, lotNumber: null }), false);
    assert.equal(isSameUnitForIntake(asked, { ...asked, lotNumber: "  " }), false);
  });

  test("S/N 이 다르면 같은 장비가 아니다", () => {
    assert.equal(isSameUnitForIntake(asked, { ...asked, serialNumber: "999999" }), false);
  });

  test("품명이 다르면 같은 장비가 아니다", () => {
    assert.equal(isSameUnitForIntake(asked, { ...asked, modelName: "CMK150M-IC2" }), false);
  });

  test("🔴🔴 **상세 화면의 답을 넘지 않는다** — 참이면 기존 규칙도 반드시 SAME_PRODUCT 다", () => {
    // 이 성질이 깨지면 접수 화면과 상세 화면이 **서로 어긋난 답**을 내게 된다.
    const candidates = [
      { modelName: "CMK150M IC2", serialNumber: "210212", lotNumber: "W02903" },
      { modelName: "cmk150m ic2", serialNumber: "210212", lotNumber: "w02903" },
      { modelName: "CMK150M IC2", serialNumber: "210212", lotNumber: "다름" },
      { modelName: "CMK150M IC2", serialNumber: "210212", lotNumber: null },
      { modelName: "CMK150M IC2", serialNumber: "999999", lotNumber: "W02903" },
      { modelName: "다른모델", serialNumber: "210212", lotNumber: "W02903" },
    ];
    for (const candidate of candidates) {
      if (isSameUnitForIntake(asked, candidate)) {
        assert.equal(
          classifyProductRelation(asked, candidate),
          "SAME_PRODUCT",
          `접수는 같은 장비라는데 기존 규칙은 아니라고 한다: ${JSON.stringify(candidate)}`
        );
      }
    }
  });
});
