import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { buildQuoteReferenceFold } from "./quote-reference-fold";

/**
 * ============================================================================
 * 견적서의 참고 구역 셋을 어떻게 접는가 — 값으로 본다
 * ============================================================================
 * 2026-12-04 사용자 요청 「기본적으로 접혀 있고, 펼치는 형태로 만들어줘」.
 *
 * 🔴 이 시험이 지키는 것은 「접힌다」가 아니라 **접혀도 사실이 안 사라진다**는
 * 쪽이다. 세 구역은 청구 누락을 막으려고 있는 자리라(quote-reference-fold.ts
 * 머리말), 접기가 그 일을 깨면 기능이 아니라 사고다. 그래서 아래 묶음 넷 중
 * 셋이 **거짓말을 안 하는가**를 본다.
 * ============================================================================
 */

describe("기본은 접힘 — 담을 것이 있으면 수를 적는다", () => {
  test("담을 줄이 있으면 접힌 채로 뜨고 머리글에 수가 들어간다", () => {
    const fold = buildQuoteReferenceFold({
      title: "O/H 부품 템플릿",
      unit: "종",
      availability: { kind: "READY", total: 5, added: 0 },
    });

    assert.equal(fold.open, false);
    assert.equal(fold.openReason, null);
    assert.equal(fold.summary, "O/H 부품 템플릿 (5종)");
    assert.equal(fold.count, 5);
  });

  test("🔴 수를 빼지 않는다 — 접힌 구역이 빈 구역과 똑같이 생기면 사람이 청구를 빠뜨린다", () => {
    const some = buildQuoteReferenceFold({
      title: "이 접수 건에 출고된 부품",
      unit: "종",
      availability: { kind: "READY", total: 3, added: 0 },
    });
    const none = buildQuoteReferenceFold({
      title: "이 접수 건에 출고된 부품",
      unit: "종",
      availability: { kind: "READY", total: 0, added: 0 },
    });

    assert.notEqual(some.summary, none.summary);
  });

  test("낱자는 구역마다 다르다 — 재고는 「종」, 내자 견적서는 「줄」", () => {
    assert.match(
      buildQuoteReferenceFold({
        title: "이 접수 건에 출고된 부품",
        unit: "종",
        availability: { kind: "READY", total: 2, added: 0 },
      }).summary,
      /\(2종\)$/
    );
    assert.match(
      buildQuoteReferenceFold({
        title: "이 건의 내자 견적서에 적은 부품",
        unit: "줄",
        availability: { kind: "READY", total: 2, added: 0 },
      }).summary,
      /\(2줄\)$/
    );
  });
});

describe("담은 수 — 하나도 안 담았으면 적지 않는다", () => {
  const foldWith = (added: number) =>
    buildQuoteReferenceFold({
      title: "O/H 부품 템플릿",
      unit: "종",
      availability: { kind: "READY", total: 4, added },
    });

  test("0 이면 덧말이 없다 — 새 견적서는 늘 그 상태라 「담음 0」은 뜻이 없다", () => {
    assert.equal(foldWith(0).note, null);
  });

  test("일부만 담았으면 담은 수를 적는다", () => {
    assert.deepEqual(foldWith(2).note, { text: "담음 2", tone: "MUTED" });
  });

  test("다 담았으면 「전부 담음」 — 더 볼 것이 없다는 뜻이다", () => {
    assert.deepEqual(foldWith(4).note, { text: "전부 담음", tone: "MUTED" });
  });

  test("수가 뒤집혀 와도 머리글이 안 깨진다 (담은 수 > 담을 수 · 음수)", () => {
    assert.deepEqual(foldWith(9).note, { text: "전부 담음", tone: "MUTED" });
    assert.equal(foldWith(-3).note, null);

    const negative = buildQuoteReferenceFold({
      title: "O/H 부품 템플릿",
      unit: "종",
      availability: { kind: "READY", total: -2, added: -2 },
    });
    assert.equal(negative.count, 0);
    assert.deepEqual(negative.note, { text: "담을 것 없음", tone: "MUTED" });
  });
});

describe("🔴🔴 못 불러온 구역은 펼친 채로 연다 — 「모른다」를 「없다」로 그리지 않는다", () => {
  const unavailable = buildQuoteReferenceFold({
    title: "이 접수 건에 출고된 부품",
    unit: "종",
    availability: { kind: "UNAVAILABLE" },
  });

  test("펼쳐지고 까닭이 LOOKUP_FAILED 다", () => {
    assert.equal(unavailable.open, true);
    assert.equal(unavailable.openReason, "LOOKUP_FAILED");
  });

  test("눈에 띄는 덧말이 붙는다", () => {
    assert.deepEqual(unavailable.note, { text: "불러오지 못했습니다", tone: "ATTENTION" });
  });

  test("🔴 수를 (0종) 으로 적지 않는다 — 그 글자가 곧 「없다」다", () => {
    assert.equal(unavailable.summary, "이 접수 건에 출고된 부품");
    assert.doesNotMatch(unavailable.summary, /0/);
  });

  test("🔴 「담을 것 없음」과 **다르게** 생겨야 한다", () => {
    const empty = buildQuoteReferenceFold({
      title: "이 접수 건에 출고된 부품",
      unit: "종",
      availability: { kind: "READY", total: 0, added: 0 },
    });

    assert.notEqual(unavailable.open, empty.open);
    assert.notDeepEqual(unavailable.note, empty.note);
  });
});

describe("아직 안 불러왔다 — 접되 「없다」고는 안 한다", () => {
  const notLoaded = buildQuoteReferenceFold({
    title: "O/H 부품 템플릿",
    unit: "종",
    availability: { kind: "NOT_LOADED" },
  });

  test("접힌다 — 사람이 아직 할 일을 안 한 것이라 경고가 아니다", () => {
    assert.equal(notLoaded.open, false);
    assert.equal(notLoaded.openReason, null);
    assert.equal(notLoaded.note?.tone, "MUTED");
  });

  test("덧말이 할 일을 말한다", () => {
    assert.equal(notLoaded.note?.text, "인수번호를 불러오면 뜹니다");
  });

  test("🔴 「담을 것 없음」과 다른 말을 쓴다", () => {
    const empty = buildQuoteReferenceFold({
      title: "O/H 부품 템플릿",
      unit: "종",
      availability: { kind: "READY", total: 0, added: 0 },
    });

    assert.notEqual(notLoaded.note?.text, empty.note?.text);
  });
});
