import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  toQuoteDomesticCarryover,
  type DomesticQuoteItemRow,
} from "./quote-domestic-carryover";

/**
 * O/H 견적서가 내자 견적서에서 물려받는 줄(2026-12-04 사용자 요청).
 *
 * 무엇을 가져오고 무엇을 두고 오는가만 잰다 — 어느 장을 고르는가는 질의가,
 * 담긴 줄이 `1) 부품 비용` 으로 가는가는 화면이 맡는다.
 */

const HEADER = { quoteId: "q-1", quoteNumber: "DSS 2026-078", quoteDate: "2026-11-20" };

function row(overrides: Partial<DomesticQuoteItemRow> = {}): DomesticQuoteItemRow {
  return {
    lineNo: 1,
    kind: "ITEM",
    partNameText: "FH-SEQ 기판",
    quantity: 2,
    unitPrice: "150000.00",
    inventoryPartNo: 4821,
    ...overrides,
  };
}

describe("물려받는 줄 — 품목 · 수량 · 금액이 적힌 그대로 온다", () => {
  test("ITEM 줄은 네 값을 그대로 들고 온다", () => {
    const carried = toQuoteDomesticCarryover(HEADER, [row()]);
    assert.deepEqual(carried.parts, [
      {
        sourceKey: "domestic:1",
        partNameText: "FH-SEQ 기판",
        quantity: 2,
        unitPrice: "150000.00",
        inventoryPartNo: 4821,
      },
    ]);
  });

  test("어느 장에서 왔는지가 함께 온다 — 사람이 그 장을 열어 볼 수 있어야 한다", () => {
    const carried = toQuoteDomesticCarryover(HEADER, [row()]);
    assert.equal(carried.quoteId, "q-1");
    assert.equal(carried.quoteNumber, "DSS 2026-078");
    assert.equal(carried.quoteDate, "2026-11-20");
  });

  test("🔴 금액을 다시 셈하지 않는다 — 0 원도 그대로 온다", () => {
    // 「0(무상)」과 「안 적음」은 다른 값이다. 0 을 빈칸으로 바꾸면 무상 부품이
    // 금액 미정으로 둔갑한다.
    const carried = toQuoteDomesticCarryover(HEADER, [row({ unitPrice: "0.00" })]);
    assert.equal(carried.parts[0].unitPrice, "0.00");
  });

  test("🔵 단가가 안 적힌 줄은 **가져온다** — 품목과 수량은 그대로 쓸모가 있다", () => {
    const carried = toQuoteDomesticCarryover(HEADER, [row({ unitPrice: null })]);
    assert.equal(carried.parts.length, 1);
    assert.equal(carried.parts[0].unitPrice, null);
  });

  test("손으로 적은 줄(재고 번호 없음)도 가져온다", () => {
    const carried = toQuoteDomesticCarryover(HEADER, [row({ inventoryPartNo: null })]);
    assert.equal(carried.parts[0].inventoryPartNo, null);
  });

  test("줄 차례는 받은 그대로다 — 다시 정렬하지 않는다(질의가 line_no 로 준다)", () => {
    const carried = toQuoteDomesticCarryover(HEADER, [
      row({ lineNo: 1, partNameText: "가" }),
      row({ lineNo: 2, partNameText: "나" }),
      row({ lineNo: 3, partNameText: "다" }),
    ]);
    assert.deepEqual(
      carried.parts.map((p) => p.partNameText),
      ["가", "나", "다"]
    );
  });
});

describe("🔴 두고 오는 줄", () => {
  test("설명 줄(NOTE)은 안 가져온다 — 그 장의 문맥에 붙은 글이고 수량·단가가 없다", () => {
    const carried = toQuoteDomesticCarryover(HEADER, [
      row({ lineNo: 1, kind: "NOTE", partNameText: "※ 부품은 고객 지급", quantity: null, unitPrice: null }),
      row({ lineNo: 2 }),
    ]);
    assert.deepEqual(
      carried.parts.map((p) => p.sourceKey),
      ["domestic:2"]
    );
  });

  test("품명이 빈 줄은 안 가져온다 — 담아도 저장이 거절된다", () => {
    const carried = toQuoteDomesticCarryover(HEADER, [row({ partNameText: "   " })]);
    assert.deepEqual(carried.parts, []);
  });

  test("수량이 없는 줄은 안 가져온다 — 셀 수가 없다", () => {
    const carried = toQuoteDomesticCarryover(HEADER, [row({ quantity: null })]);
    assert.deepEqual(carried.parts, []);
  });

  test("한 줄도 못 가져와도 **어느 장인지는 남긴다** — 「견적서가 없다」와 다른 말이다", () => {
    const carried = toQuoteDomesticCarryover(HEADER, [row({ kind: "NOTE", quantity: null })]);
    assert.deepEqual(carried.parts, []);
    assert.equal(carried.quoteNumber, "DSS 2026-078");
  });
});

describe("🔴 열쇠는 제 이름 공간을 쓴다", () => {
  test("출고(issued:) · O/H 템플릿(ohtpl:)과 안 겹친다", () => {
    // 겹치면 한쪽을 담았을 때 다른 쪽이 조용히 목록에서 사라진다 — 같은 부품이
    // 두 목록에 뜨는 것은 정상이고, 어느 값으로 청구할지는 사람이 고른다.
    const carried = toQuoteDomesticCarryover(HEADER, [row({ lineNo: 7 })]);
    assert.equal(carried.parts[0].sourceKey, "domestic:7");
    assert.ok(!carried.parts[0].sourceKey.startsWith("issued:"));
    assert.ok(!carried.parts[0].sourceKey.startsWith("ohtpl:"));
  });

  test("줄마다 다른 열쇠다 — 같은 부품이 두 줄이어도 따로 담긴다", () => {
    const carried = toQuoteDomesticCarryover(HEADER, [
      row({ lineNo: 1 }),
      row({ lineNo: 2 }),
    ]);
    assert.equal(new Set(carried.parts.map((p) => p.sourceKey)).size, 2);
  });
});
