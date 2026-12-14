import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";

import QuoteListScreen from "@dss/core/ui/quotes/QuoteListScreen";
import {
  filterQuoteListRows,
  type QuoteListSearchableRow,
} from "@dss/core/ui/quotes/quote-list-search";
import type { QuoteListItem } from "@dss/core/ui/quotes/quote-list-rows";
import { buildQuoteSummaryLine } from "@/lib/domain/quote-list";

/**
 * ============================================================================
 * 견적서 목록의 **검색 칸이 무엇을 찾아 주는가** — 2026-12-14 개선요청
 * ============================================================================
 * 「인수번호로도 검색할 수 있도록 해주세요.」
 *
 * 🔴 **이 자리에 시험이 없었다.** 검색은 2026-09 부터 돌고 있었지만 재는 곳이
 * 하나도 없어서, 거르는 줄 한 줄을 고치면 아무 말 없이 지나갔다. 그래서 이 시험은
 * 새로 생긴 인수번호만 보지 않는다 — **지금까지 찾아지던 일곱도 함께 못 박는다.**
 * 다음 사람이 그 줄을 고칠 때 무엇을 깨뜨렸는지 여기서 드러나야 한다.
 *
 * ── 재는 것 넷 ──────────────────────────────────────────────────────────
 *  ① 거르는 규칙 자체(@dss/core/ui/quotes/quote-list-search 의
 *     filterQuoteListRows) — 여덟 칸이 **각각** 그 줄 하나만 집어내는가.
 *  ② 🔴 **인수번호가 요약 줄에 들어 있지 않다** — 들어 있으면 ①의 인수번호 시험이
 *     옛 코드로도 통과한다(공짜 통과). 지어낸 전제가 아니라 A/S 가 실제로 쓰는
 *     buildQuoteSummaryLine 으로 줄을 만들어 **재서** 확인한다.
 *  ③ 화면의 안내 문구(placeholder)가 ①에서 잰 여덟을 **빠짐없이, 그리고 그것만**
 *     적고 있는가. 적히지 않은 칸은 아무도 쓸 줄 모르고(개선요청이 올라온 까닭이
 *     그것이다), 적혔는데 안 걸리는 칸은 고장으로 읽힌다.
 *  ④ 🔴 화면이 그 규칙을 **실제로 부르는가.** ①~③ 이 다 통과해도 화면이 제자리에서
 *     옛 두 줄짜리 필터로 되돌아가면 사람에게는 아무것도 달라지지 않는다.
 *
 * ── 🔴 고치는 파일은 이 저장소가 아니다 ────────────────────────────────
 * 견적서 목록은 2026-10-07 부터 **공용 묶음 한 벌**이다(vendor/dss-core — 별도
 * 저장소, PO/내자 사이트가 같은 화면을 그린다). 이 시험은 그 묶음을 **읽기만
 * 한다.** 시험이 이쪽에 있는 까닭은 그 묶음에 시험 틀이 아예 없기 때문이다
 * (vendor/dss-core/package.json 에 `test` 스크립트가 없다) — 이웃
 * quote-list-approved-check.test.tsx · quote-list-screen-source.test.ts 와 같은 자리,
 * 같은 까닭이다.
 * ============================================================================
 */

const noopRouter = {
  refresh: () => {},
  push: () => {},
  replace: () => {},
  back: () => {},
  forward: () => {},
  prefetch: () => {},
} as unknown as AppRouterInstance;

/**
 * 🔴 **요약 줄을 손으로 적지 않는다.** A/S 서버가 목록을 만들 때 쓰는 바로 그 함수로
 * 짓는다(domain/quote-list.ts) — 손으로 적으면 「인수번호가 요약 줄에 없다」는 아래
 * 확인이 서버의 사실이 아니라 **시험이 적어 둔 글자**를 재게 된다.
 *
 * 🔴 고객사·모델명은 **전부 가짜**다. 실제 고객사 이름을 시험에 박지 않는다.
 */
function row(parts: {
  id: string;
  quoteNumber: string;
  customerName: string;
  modelName: string;
  lotNumber: string;
  serialNumber: string;
  faultDescription: string;
  subject: string;
  intakeNumber: string | null;
}): QuoteListItem {
  return {
    id: parts.id,
    kind: "DOMESTIC",
    version: 1,
    quoteNumber: parts.quoteNumber,
    quoteDate: "2026-12-14",
    customerName: parts.customerName,
    modelName: parts.modelName,
    lotNumber: parts.lotNumber,
    serialNumber: parts.serialNumber,
    faultDescription: parts.faultDescription,
    subject: parts.subject,
    repairCaseId: null,
    intakeNumber: parts.intakeNumber,
    summaryLine: buildQuoteSummaryLine(parts),
    supplyAmount: 1_300_000,
    itemCount: 2,
    isExcelOnly: false,
    hasSignedPdf: false,
    hasExcel: false,
  };
}

/** 인수번호가 붙어 있는 장. */
const LINKED = row({
  id: "11111111-1111-4111-8111-111111111111",
  quoteNumber: "DSS 2026-077",
  customerName: "가나전자",
  modelName: "CFK300FH-IC2",
  lotNumber: "WU8042",
  serialNumber: "1612027",
  faultDescription: "Bias Fwd Drop 발생",
  subject: "RF 제너레이터 수리",
  intakeNumber: "D261203",
});

/** 🔴 접수 건에 붙지 않은 장 — 인수번호가 `null` 이다. 여기서 터지면 안 된다. */
const UNLINKED = row({
  id: "22222222-2222-4222-8222-222222222222",
  quoteNumber: "DSS 2026-112",
  customerName: "나다정밀",
  modelName: "RFG-5000",
  lotNumber: "WU9001",
  serialNumber: "1703344",
  faultDescription: "출력 불안정",
  subject: "케이블 제작",
  intakeNumber: null,
});

/** 인수번호가 또 하나 — 한 줄만 집어내는지 보려면 비슷한 번호가 둘 있어야 한다. */
const OTHER = row({
  id: "33333333-3333-4333-8333-333333333333",
  quoteNumber: "DSS 2026-150",
  customerName: "다라기전",
  modelName: "MFG-2000",
  lotNumber: "WU7777",
  serialNumber: "1800001",
  faultDescription: "아크 발생",
  subject: "O/H 정비",
  intakeNumber: "D260908",
});

const ROWS = [LINKED, UNLINKED, OTHER];

/**
 * 🔴 **화면의 안내 문구에 적힌 낱말 ↔ 그 칸으로 실제로 치는 글자 ↔ 걸려야 하는 줄.**
 * 셋을 한 줄에 묶어 둔다 — 문구와 동작이 따로 놀면 어느 쪽이 틀렸는지 알 수 없다.
 */
const SEARCHABLE: ReadonlyArray<{ label: string; needle: string; expect: QuoteListItem }> = [
  { label: "견적서번호", needle: "DSS 2026-077", expect: LINKED },
  { label: "고객사", needle: "나다정밀", expect: UNLINKED },
  { label: "모델명", needle: "MFG-2000", expect: OTHER },
  // ⚠️ L/N 이 S/N 보다 앞이다 — 값의 모양으로 짐작하면 틀린다(domain/quote-list.ts).
  { label: "L/N", needle: "WU9001", expect: UNLINKED },
  { label: "S/N", needle: "1612027", expect: LINKED },
  { label: "신고증상", needle: "아크 발생", expect: OTHER },
  { label: "품명", needle: "케이블 제작", expect: UNLINKED },
  { label: "인수번호", needle: "D261203", expect: LINKED },
];

function ids(rows: readonly QuoteListSearchableRow[]): string[] {
  return (rows as readonly QuoteListItem[]).map((item) => item.id);
}

describe("🔵 표본이 비어서 공짜로 통과하지 않게 — 먼저 무엇을 재는지 못 박는다", () => {
  test("표본은 세 줄이고, 검색어가 비면 셋이 그대로 돌아온다", () => {
    assert.equal(ROWS.length, 3);
    assert.deepEqual(ids(filterQuoteListRows(ROWS, "")), ids(ROWS));
    assert.deepEqual(ids(filterQuoteListRows(ROWS, "   ")), ids(ROWS), "공백만 친 검색이 목록을 지웠다");
  });

  test("🔴 인수번호는 요약 줄에도 품명에도 **들어 있지 않다** — 인수번호 시험이 공짜로 통과하지 않게", () => {
    for (const item of ROWS) {
      if (item.intakeNumber === null) continue;
      assert.equal(
        item.summaryLine.includes(item.intakeNumber),
        false,
        `요약 줄에 인수번호가 섞였다 — 이 시험은 더 이상 '인수번호로 찾는다'를 재지 못한다: ${item.summaryLine}`
      );
      assert.equal(item.subject.includes(item.intakeNumber), false, "품명에 인수번호가 섞였다");
    }
    // 인수번호가 하나도 없는 표본이면 위 반복문이 통째로 비어 돈다.
    assert.equal(ROWS.filter((item) => item.intakeNumber !== null).length, 2);
  });

  test("표본의 여덟 글자가 저마다 한 줄에만 있다 — 겹치면 아래 결과가 뜻을 잃는다", () => {
    for (const { label, needle, expect } of SEARCHABLE) {
      const owners = ROWS.filter(
        (item) =>
          item.summaryLine.includes(needle) ||
          item.subject.includes(needle) ||
          (item.intakeNumber?.includes(needle) ?? false)
      );
      assert.deepEqual(ids(owners), [expect.id], `${label}: '${needle}' 가 들어 있는 줄이 하나가 아니다`);
    }
  });
});

describe("🔴 검색은 여덟 칸을 훑는다 — 인수번호는 2026-12-14 에 는 것이다", () => {
  for (const { label, needle, expect } of SEARCHABLE) {
    test(`${label}(으)로 치면 그 줄 하나만 남는다 — '${needle}'`, () => {
      assert.deepEqual(ids(filterQuoteListRows(ROWS, needle)), [expect.id]);
    });
  }

  test("🔴 인수번호 **일부**로도 걸린다 — 사람은 앞 네 자리만 기억한다", () => {
    // D + YY + MM 까지만 친 경우. 같은 달의 장만 나와야 한다.
    assert.deepEqual(ids(filterQuoteListRows(ROWS, "D2612")), [LINKED.id]);
    assert.deepEqual(ids(filterQuoteListRows(ROWS, "D2609")), [OTHER.id]);
  });

  test("🔴 인수번호의 대소문자를 가리지 않는다 — 소문자 d 로 쳐도 걸린다", () => {
    assert.deepEqual(ids(filterQuoteListRows(ROWS, "d261203")), [LINKED.id]);
    assert.deepEqual(ids(filterQuoteListRows(ROWS, "D261203")), [LINKED.id]);
  });

  test("앞뒤 공백은 떼고 본다 — 붙여넣기한 번호가 안 걸리면 고장으로 읽힌다", () => {
    assert.deepEqual(ids(filterQuoteListRows(ROWS, "  D261203 ")), [LINKED.id]);
  });

  test("🔴 인수번호가 없는 줄에서 터지지 않는다 — 다른 칸으로는 그대로 찾아진다", () => {
    assert.equal(UNLINKED.intakeNumber, null, "표본이 바뀌었다 — null 인 줄을 재지 못한다");
    assert.deepEqual(ids(filterQuoteListRows(ROWS, "D26")), [LINKED.id, OTHER.id]);
    assert.deepEqual(ids(filterQuoteListRows(ROWS, "나다정밀")), [UNLINKED.id]);
  });

  test("아무 데도 없는 글자는 한 줄도 남기지 않는다", () => {
    assert.deepEqual(ids(filterQuoteListRows(ROWS, "D999999")), []);
    assert.deepEqual(ids(filterQuoteListRows(ROWS, "없는고객사")), []);
  });

  test("줄 순서를 다시 세우지 않는다 — 서버가 정한 차례 그대로다", () => {
    assert.deepEqual(ids(filterQuoteListRows(ROWS, "DSS 2026-")), ids(ROWS));
  });
});

/**
 * ============================================================================
 * 화면 쪽 — 🔴 **안내 문구가 훑는 칸을 그대로 적는가**
 * ============================================================================
 * 쓰는 분이 「인수번호로도 검색되게 해 달라」고 적어 올린 것은, 그 칸이 목록에
 * 보이는데도 안내 문구에 없었기 때문이다. 기능을 넣고 문구를 빠뜨리면 같은 일이
 * 다음 칸에서 되풀이된다.
 * ============================================================================
 */
describe("검색 칸의 안내 문구", () => {
  const html = renderToStaticMarkup(
    <AppRouterContext.Provider value={noopRouter}>
      <QuoteListScreen
        rows={ROWS}
        trashRows={[]}
        canEdit={false}
        canDelete={false}
        trashActions={{
          deleteQuote: async () => ({ ok: true as const }),
          restoreQuote: async () => ({ ok: true as const }),
          permanentlyDeleteQuote: async () => ({ ok: true as const }),
        }}
      />
    </AppRouterContext.Provider>
  );

  /** 그려진 안내 문구를 **HTML 에서 뽑아 온다** — 원본 글자를 베껴 맞춰 보지 않는다. */
  const placeholder = (() => {
    const all = [...html.matchAll(/placeholder="([^"]*)"/g)].map((match) => match[1]);
    const hits = all.filter((text) => text.includes("견적서번호"));
    assert.equal(hits.length, 1, `검색 칸의 안내 문구를 하나로 집어내지 못했다: ${JSON.stringify(all)}`);
    return hits[0];
  })();

  test("화면이 실제로 그려졌다 — 빈 HTML 을 재고 통과하지 않게", () => {
    for (const item of ROWS) {
      assert.ok(html.includes(item.summaryLine), `목록 줄이 그려지지 않았다: ${item.summaryLine}`);
    }
    assert.ok(html.includes("D261203"), "인수번호 칸이 그려지지 않았다");
  });

  test("🔴 훑는 여덟을 빠짐없이 적는다 — 적히지 않은 칸은 아무도 쓸 줄 모른다", () => {
    for (const { label } of SEARCHABLE) {
      assert.ok(placeholder.includes(label), `안내 문구에 '${label}' 이(가) 없다: ${placeholder}`);
    }
  });

  test("🔴 적힌 것이 여덟뿐이다 — 안 걸리는 칸을 적어 두면 고장으로 읽힌다", () => {
    const written = placeholder.split("·").map((piece) => piece.trim());
    assert.deepEqual(
      written,
      SEARCHABLE.map((entry) => entry.label),
      "안내 문구에 적힌 칸과 실제로 훑는 칸이 어긋났다"
    );
  });
});

/**
 * ============================================================================
 * 배선 — 🔴 **화면이 그 규칙을 부르는가**
 * ============================================================================
 * 위 시험이 다 통과해도 화면이 제자리에서 옛 두 줄짜리 필터로 되돌아가면 사람에게는
 * 아무것도 달라지지 않는다. 정적 렌더로는 검색 칸에 글자를 칠 수 없으므로
 * (이 저장소에는 DOM 시험 틀이 없다) 이웃 시험과 같은 방식으로 **원본을 읽어 본다.**
 * 🔴 읽기만 한다 — 서브모듈(vendor/dss-core)의 파일이다.
 * ============================================================================
 */
describe("검색 규칙이 화면에 걸려 있다", () => {
  const repoUrl = new URL("../../../", import.meta.url);
  const screenSource = readFileSync(
    new URL("vendor/dss-core/src/ui/quotes/QuoteListScreen.tsx", repoUrl),
    "utf8"
  ).replace(/\r\n/g, "\n");
  const flat = screenSource.replace(/\s+/g, " ");

  test("🔴 목록을 거르는 곳이 공용 규칙 하나다", () => {
    assert.ok(
      flat.includes('from "./quote-list-search"'),
      "화면이 검색 규칙을 들여오지 않는다"
    );
    assert.ok(
      flat.includes("const filtered = useMemo(() => filterQuoteListRows(rows, query), [rows, query]);"),
      "거르는 자리가 공용 규칙을 부르지 않는다"
    );
  });

  test("🔴 화면 안에서 다시 거르지 않는다 — 두 곳에서 거르면 한쪽만 고쳐지는 날이 온다", () => {
    for (const forbidden of ["row.summaryLine.toLowerCase()", "row.subject.toLowerCase()"]) {
      assert.equal(
        flat.includes(forbidden),
        false,
        `화면이 제 손으로 다시 거르기 시작했다: ${forbidden}`
      );
    }
  });
});
