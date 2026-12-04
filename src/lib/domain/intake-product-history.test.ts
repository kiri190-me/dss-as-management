import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  INTAKE_PRODUCT_HISTORY_VISIBLE_LIMIT,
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
 * 2026-12-04 사용자 요청. 🔴 「같은 장비인가」 자체는 여기서 안 재고
 * product-relation.test.ts 가 잰다 — 아래 마지막 묶음은 **이 파일이 그 규칙과
 * 어긋나지 않는지**만 본다.
 * ============================================================================
 */

const row = (
  intakeNumber: string,
  receivedAt: string,
  actualShipmentDate: string | null
): IntakeProductHistoryRow => ({ id: `id-${intakeNumber}`, intakeNumber, receivedAt, actualShipmentDate });

describe("언제 묻는가 — 품명과 S/N 이 둘 다 차야 묻는다", () => {
  test("둘 다 차 있으면 묻는다", () => {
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
    assert.equal(productHistoryQuestionFor({ modelName: " ", serialNumber: "210212", lotNumber: "" }), null);
  });

  test("🔵 L/N 은 비어도 묻는다 — 판정에 안 쓰이는 칸이라 기다릴 까닭이 없다", () => {
    const identity = productHistoryQuestionFor({
      modelName: "CMK150M IC2",
      serialNumber: "210212",
      lotNumber: "",
    });
    assert.deepEqual(identity, { modelName: "CMK150M IC2", serialNumber: "210212", lotNumber: null });
  });

  test("앞뒤 공백은 걷는다 — 칸에 공백만 친 것이 값이 되면 안 된다", () => {
    assert.deepEqual(
      productHistoryQuestionFor({ modelName: "  A ", serialNumber: " 1 ", lotNumber: "  " }),
      { modelName: "A", serialNumber: "1", lotNumber: null }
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

describe("🔴 기존 규칙과 어긋나지 않는다 — 묻는 값이 그 함수에 그대로 들어간다", () => {
  test("물어도 되는 값은 같은 장비를 SAME_PRODUCT 로 가른다", () => {
    const asked = productHistoryQuestionFor({
      modelName: "CMK150M IC2",
      serialNumber: "210212",
      lotNumber: "W02903",
    });
    assert.ok(asked);
    // L/N 이 달라도 같은 장비다 — product-relation.ts 가 L/N 을 안 보기 때문이다.
    assert.equal(
      classifyProductRelation(asked, { modelName: "cmk150m ic2", serialNumber: " 210212 ", lotNumber: "다름" }),
      "SAME_PRODUCT"
    );
  });

  test("S/N 이 다르면 같은 장비가 아니다", () => {
    const asked = productHistoryQuestionFor({
      modelName: "CMK150M IC2",
      serialNumber: "210212",
      lotNumber: "W02903",
    });
    assert.ok(asked);
    assert.notEqual(
      classifyProductRelation(asked, { modelName: "CMK150M IC2", serialNumber: "999999", lotNumber: "W02903" }),
      "SAME_PRODUCT"
    );
  });
});
