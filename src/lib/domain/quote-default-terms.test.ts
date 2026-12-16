import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { QUOTE_DEFAULT_DELIVERY_TERM, resolveQuoteDeliveryTerm } from "./quote-default-terms";

test("사람이 적은 납기 문구는 그대로 쓴다", () => {
  assert.equal(resolveQuoteDeliveryTerm("발주일로부터 2주 이내"), "발주일로부터 2주 이내");
  assert.equal(resolveQuoteDeliveryTerm("  앞뒤 공백만 걷는다  "), "앞뒤 공백만 걷는다");
});

test("🔴 비어 있으면 기본 문구가 들어간다 — 양식 글자가 남는 것이 아니다", () => {
  assert.equal(resolveQuoteDeliveryTerm(""), QUOTE_DEFAULT_DELIVERY_TERM);
  assert.equal(resolveQuoteDeliveryTerm("   "), QUOTE_DEFAULT_DELIVERY_TERM);
  assert.equal(resolveQuoteDeliveryTerm(undefined), QUOTE_DEFAULT_DELIVERY_TERM);
  assert.equal(resolveQuoteDeliveryTerm(null), QUOTE_DEFAULT_DELIVERY_TERM);
});

test("🔴 칸을 안 넘긴 것과 비운 것이 같은 뜻이다", () => {
  // 전에는 undefined 만 「양식 글자를 남긴다」였고 "" 는 **칸을 비워** 버렸다.
  // 화면에서 지운 사람이 바란 것은 「기본으로 되돌린다」이지 「빈 칸으로 내보낸다」가 아니다.
  assert.equal(resolveQuoteDeliveryTerm(undefined), resolveQuoteDeliveryTerm(""));
});

test("기본 문구는 사용자가 정한 그 글자다 (2026-12-16)", () => {
  assert.equal(QUOTE_DEFAULT_DELIVERY_TERM, "발주일로부터 4주 이내");
});

/**
 * 🔴 **네 양식이 전부 이 상수를 쓰는지 소스에서 센다.**
 *
 * 하나라도 빠지면 **그 양식만 옛 글자가 나간다** — 오류가 안 나고, 그 갈래의
 * 견적서를 실제로 만들어 열어 보기 전에는 아무 데도 안 드러난다. 2026-12-16 에
 * 고치기 전이 정확히 그 상태였다(양식마다 다른 글자가 조용히 나가고 있었다).
 */
test("🔴 납기를 쓰는 네 자리가 전부 공용 함수를 쓴다", () => {
  const sites = [
    ["제너레이터 내자", "src/lib/xlsx/quote-template.ts", "QUOTE_CELLS.delivery"],
    ["제너레이터 O/H", "src/lib/xlsx/oh-quote-template.ts", "OH_QUOTE_CELLS.delivery"],
    ["매쳐 내자·O/H", "src/lib/xlsx/matcher-quote-template.ts", "MATCHER_QUOTE_CELLS.delivery"],
  ] as const;

  for (const [label, path, cell] of sites) {
    const source = readFileSync(path, "utf8");
    assert.match(
      source,
      new RegExp(`setInlineString\\(xml, ${cell.replace(/\./g, "\\.")}, resolveQuoteDeliveryTerm\\(input\\.delivery\\)\\)`),
      `${label}: 납기 칸을 공용 함수로 써 넣어야 한다`
    );
    // 🔴 옛 꼴이 남아 있으면 안 된다 — 고리 안에 두면 비었을 때 안 쓴다.
    assert.doesNotMatch(
      source,
      new RegExp(`\\[input\\.delivery, ${cell.replace(/\./g, "\\.")}\\]`),
      `${label}: 「값을 준 것만 바꾼다」 고리에 납기가 남아 있으면 비었을 때 기본 문구가 안 들어간다`
    );
  }

  // 미리보기도 같은 함수를 써야 한다 — 양식에서 읽으면 문서와 갈린다.
  const printView = readFileSync("src/components/quotes/QuotePrintView.tsx", "utf8");
  assert.match(
    printView,
    /resolveQuoteDeliveryTerm\(quote\.delivery\)/,
    "미리보기가 양식 글자를 읽으면 실제 문서와 다른 납기를 보여 준다"
  );
});
