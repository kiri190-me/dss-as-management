import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";

import QuoteListScreen from "@dss/core/ui/quotes/QuoteListScreen";
import {
  DEFAULT_QUOTE_LIST_SORT,
  hasQuoteListUpdatedAt,
  nextQuoteListSort,
  sortQuoteListRows,
  type QuoteListSortState,
} from "@dss/core/ui/quotes/quote-list-sort";
import {
  formatQuoteListUpdatedAt,
  type QuoteListItem,
} from "@dss/core/ui/quotes/quote-list-rows";
import { formatQuoteAttachmentUploadedAt } from "./quote-attachment-files";
import { buildQuoteSummaryLine } from "@/lib/domain/quote-list";

/**
 * ============================================================================
 * 견적서 목록 — **수정시간**과 **날짜 둘로 줄 세우기** (2026-12-14 개선요청)
 * ============================================================================
 * 「지금은 발행일자만 관리되고 있는데, 수정시간(저장 기준)으로도 관리가 되도록
 * 해주고, 오름차순, 내림차순으로 정렬할 수 있도록 해주세요.」
 *
 * ── 재는 것 여섯 ────────────────────────────────────────────────────────
 *  ① 세우는 규칙 자체(@dss/core/ui/quotes/quote-list-sort 의 sortQuoteListRows) —
 *     날짜 둘 각각, 오름/내림 넷.
 *  ② 🔴 **처음 그리는 차례가 서버가 세워 준 그대로인가.** 기본값으로 세우는 일은
 *     아무것도 바꾸지 않아야 한다 — 같은 발행일자가 여러 장인 경우(재견적)까지.
 *     세운 뒤 통째로 뒤집는(reverse) 방식이면 바로 여기서 깨진다.
 *  ③ 머리글을 누를 때의 다음 차례(nextQuoteListSort) — 같은 칸 두 번은 뒤집힘,
 *     다른 칸은 오름차순부터.
 *  ④ 🔴 **수정시간이 없는 줄(PO/내자)이 섞여도 터지지 않는가**, 그리고 그 목록에는
 *     수정시간 줄도 손잡이도 그려지지 않는가.
 *  ⑤ 보이는 글자가 KST 인가(formatQuoteListUpdatedAt) — 그리고 🔴 **A/S 에 한 벌 더
 *     있는 같은 식**(quote-attachment-files.ts 의 formatQuoteAttachmentUploadedAt)과
 *     답이 같은가. 두 벌이 갈라지면 여기서 걸린다(quote-kind-labels.test.ts 와 같은
 *     규율).
 *  ⑥ 🔴 화면이 그 규칙을 **실제로 부르는가**, 그리고 서버 차례(ORDER BY)와 다른
 *     칸들의 머리글은 **한 글자도 안 건드렸는가.**
 *
 * ── 🔴 고치는 파일이 두 저장소다 ────────────────────────────────────────
 * 목록 화면과 세우는 규칙은 **공용 묶음**(vendor/dss-core — 별도 저장소, PO/내자
 * 사이트가 같은 화면을 그린다)에 있고, 값을 싣는 조회만 이 저장소에 있다. 시험이
 * 이쪽에 있는 까닭은 그 묶음에 시험 틀이 아예 없기 때문이다 — 이웃
 * quote-list-search.test.tsx · quote-list-screen-source.test.ts 와 같은 자리, 같은
 * 까닭이다. 🔴 서브모듈은 **읽기만** 한다.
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
 * 🔴 고객사·모델명은 **전부 가짜**다 — 실제 고객사 이름을 시험에 박지 않는다(공개
 * 저장소에 그대로 남는다). 요약 줄은 서버가 쓰는 그 함수로 짓는다.
 */
function row(parts: {
  id: string;
  quoteNumber: string;
  quoteDate: string;
  /** 없는 줄(PO/내자)을 만들려면 넘기지 않는다. */
  updatedAt?: string;
}): QuoteListItem {
  const names = {
    quoteNumber: parts.quoteNumber,
    customerName: "가나전자",
    modelName: "CFK300FH-IC2",
    lotNumber: "WU8042",
    serialNumber: "1612027",
    faultDescription: "Bias Fwd Drop 발생",
  };
  return {
    id: parts.id,
    kind: "DOMESTIC",
    version: 1,
    quoteDate: parts.quoteDate,
    subject: "RF 제너레이터 수리",
    repairCaseId: null,
    intakeNumber: null,
    summaryLine: buildQuoteSummaryLine(names),
    supplyAmount: 1_300_000,
    itemCount: 2,
    isExcelOnly: false,
    hasSignedPdf: false,
    hasExcel: false,
    ...names,
    ...(parts.updatedAt === undefined ? {} : { updatedAt: parts.updatedAt }),
  };
}

/**
 * 🔴 **서버가 내려 주는 차례 그대로**의 네 줄 — 발행일자 내림차순, 같은 날짜면 만든
 * 시각이 늦은 것이 위다(queries/quotes.ts 의 `ORDER BY`).
 *
 * `SAME_DAY_NEW` 와 `SAME_DAY_OLD` 는 **발행일자가 같다.** 그 둘이 여기 있는 까닭은
 * 하나다 — 「기본값으로 세워도 한 줄도 안 움직인다」를 재려면 값이 같은 줄이 있어야
 * 한다. 그것이 없으면 세운 뒤 통째로 뒤집는 방식도 그냥 통과한다.
 */
const SAME_DAY_NEW = row({
  id: "11111111-1111-4111-8111-111111111111",
  quoteNumber: "DSS 2026-077",
  quoteDate: "2026-12-14",
  updatedAt: "2026-12-14T01:00:00.000Z",
});
const SAME_DAY_OLD = row({
  id: "22222222-2222-4222-8222-222222222222",
  quoteNumber: "DSS 2026-076",
  quoteDate: "2026-12-14",
  updatedAt: "2026-12-10T05:00:00.000Z",
});
const MIDDLE = row({
  id: "33333333-3333-4333-8333-333333333333",
  quoteNumber: "DSS 2026-050",
  quoteDate: "2026-12-01",
  updatedAt: "2026-12-13T23:00:00.000Z",
});
/** 🔴 **가장 오래전에 낸 장인데 가장 최근에 고쳤다** — 두 차례가 서로 다르게 선다. */
const OLDEST_ISSUED_NEWEST_SAVED = row({
  id: "44444444-4444-4444-8444-444444444444",
  quoteNumber: "DSS 2026-010",
  quoteDate: "2026-11-20",
  updatedAt: "2026-12-14T15:30:00.000Z",
});
/** 🔴 수정시간을 싣지 않는 사이트(PO/내자)의 줄. 섞여도 터지면 안 된다. */
const WITHOUT_UPDATED_AT = row({
  id: "55555555-5555-4555-8555-555555555555",
  quoteNumber: "DSS 2026-099",
  quoteDate: "2026-12-05",
});

/** 서버 차례 그대로 — 화면이 처음 받는 모양이다. */
const ROWS = [SAME_DAY_NEW, SAME_DAY_OLD, MIDDLE, OLDEST_ISSUED_NEWEST_SAVED];

function ids(rows: readonly QuoteListItem[]): string[] {
  return rows.map((item) => item.id);
}

const sortedIds = (rows: readonly QuoteListItem[], sort: QuoteListSortState) =>
  ids(sortQuoteListRows(rows, sort));

describe("🔵 표본이 비어서 공짜로 통과하지 않게 — 먼저 무엇을 재는지 못 박는다", () => {
  test("네 줄이고, 넷 다 수정시간을 싣고 있다", () => {
    assert.equal(ROWS.length, 4);
    assert.equal(ROWS.filter((item) => item.updatedAt !== undefined).length, 4);
    assert.equal(WITHOUT_UPDATED_AT.updatedAt, undefined, "없는 줄의 표본이 값을 갖고 있다");
  });

  test("🔴 발행일자 차례와 수정시간 차례가 **서로 다르다** — 같으면 아래 시험이 뜻을 잃는다", () => {
    const byQuoteDate = sortedIds(ROWS, { column: "quoteDate", direction: "desc" });
    const byUpdatedAt = sortedIds(ROWS, { column: "updatedAt", direction: "desc" });
    assert.notDeepEqual(byQuoteDate, byUpdatedAt);
  });

  test("🔴 발행일자가 같은 줄이 둘 있다 — 「한 줄도 안 움직인다」를 잴 수 있게", () => {
    assert.equal(SAME_DAY_NEW.quoteDate, SAME_DAY_OLD.quoteDate);
    assert.notEqual(SAME_DAY_NEW.updatedAt, SAME_DAY_OLD.updatedAt);
    // 그 둘이 서버 차례에서 나란히 서 있고, 앞의 것이 더 최근에 만든 장이다.
    assert.deepEqual(ids(ROWS).slice(0, 2), [SAME_DAY_NEW.id, SAME_DAY_OLD.id]);
  });
});

describe("🔴 처음 그리는 차례는 서버가 세워 준 그대로다", () => {
  test("기본값은 발행일자 내림차순이다", () => {
    assert.deepEqual(DEFAULT_QUOTE_LIST_SORT, { column: "quoteDate", direction: "desc" });
  });

  test("🔴 기본값으로 세우면 **한 줄도 움직이지 않는다** — 같은 날짜끼리의 차례까지", () => {
    assert.deepEqual(sortedIds(ROWS, DEFAULT_QUOTE_LIST_SORT), ids(ROWS));
  });

  test("🔴 서버의 `ORDER BY` 가 그 기본값과 같은 뜻이다 — 둘이 갈라지면 첫 화면이 흔들린다", () => {
    const queries = readFileSync(
      new URL("../../lib/db/queries/quotes.ts", import.meta.url),
      "utf8"
    ).replace(/\r\n/g, "\n");
    assert.ok(
      queries.includes(".orderBy(desc(quotes.quoteDate), desc(quotes.createdAt));"),
      "조회의 차례가 바뀌었다 — 화면의 기본값(발행일자 내림차순)과 맞춰야 한다"
    );
  });

  test("받은 배열을 건드리지 않는다 — 검색을 지웠을 때 돌아갈 차례가 남아 있어야 한다", () => {
    const given = [...ROWS];
    sortQuoteListRows(given, { column: "updatedAt", direction: "asc" });
    assert.deepEqual(ids(given), ids(ROWS));
  });
});

describe("🔴 날짜 둘로 오름/내림", () => {
  test("발행일자 — 내림(최근이 위) · 오름(오래된 것이 위)", () => {
    assert.deepEqual(sortedIds(ROWS, { column: "quoteDate", direction: "desc" }), [
      SAME_DAY_NEW.id,
      SAME_DAY_OLD.id,
      MIDDLE.id,
      OLDEST_ISSUED_NEWEST_SAVED.id,
    ]);
    assert.deepEqual(sortedIds(ROWS, { column: "quoteDate", direction: "asc" }), [
      OLDEST_ISSUED_NEWEST_SAVED.id,
      MIDDLE.id,
      // 🔴 같은 날짜 둘은 받은 차례 그대로다 — 오름차순이라고 뒤집히지 않는다.
      SAME_DAY_NEW.id,
      SAME_DAY_OLD.id,
    ]);
  });

  test("🔴 수정시간 — 최근에 저장한 장이 위(내림) · 오래 손대지 않은 장이 위(오름)", () => {
    assert.deepEqual(sortedIds(ROWS, { column: "updatedAt", direction: "desc" }), [
      OLDEST_ISSUED_NEWEST_SAVED.id,
      SAME_DAY_NEW.id,
      MIDDLE.id,
      SAME_DAY_OLD.id,
    ]);
    assert.deepEqual(sortedIds(ROWS, { column: "updatedAt", direction: "asc" }), [
      SAME_DAY_OLD.id,
      MIDDLE.id,
      SAME_DAY_NEW.id,
      OLDEST_ISSUED_NEWEST_SAVED.id,
    ]);
  });

  test("🔴 하루 안의 시·분까지 가른다 — 날짜만 보면 안 된다", () => {
    // 같은 날 저장된 두 장(01:00Z · 15:30Z). 날짜(2026-12-14)만 보면 차례가 안 선다.
    const sameDaySaved = [SAME_DAY_NEW, OLDEST_ISSUED_NEWEST_SAVED];
    assert.equal(SAME_DAY_NEW.updatedAt?.slice(0, 10), OLDEST_ISSUED_NEWEST_SAVED.updatedAt?.slice(0, 10));
    assert.deepEqual(sortedIds(sameDaySaved, { column: "updatedAt", direction: "asc" }), [
      SAME_DAY_NEW.id,
      OLDEST_ISSUED_NEWEST_SAVED.id,
    ]);
  });
});

describe("🔴 수정시간이 없는 줄이 섞여도 터지지 않는다", () => {
  const MIXED = [...ROWS, WITHOUT_UPDATED_AT];

  test("한 줄도 사라지지 않는다 — 없는 줄은 오름차순에서 맨 앞, 내림차순에서 맨 뒤", () => {
    assert.deepEqual(sortedIds(MIXED, { column: "updatedAt", direction: "asc" }), [
      WITHOUT_UPDATED_AT.id,
      SAME_DAY_OLD.id,
      MIDDLE.id,
      SAME_DAY_NEW.id,
      OLDEST_ISSUED_NEWEST_SAVED.id,
    ]);
    assert.deepEqual(sortedIds(MIXED, { column: "updatedAt", direction: "desc" }), [
      OLDEST_ISSUED_NEWEST_SAVED.id,
      SAME_DAY_NEW.id,
      MIDDLE.id,
      SAME_DAY_OLD.id,
      WITHOUT_UPDATED_AT.id,
    ]);
  });

  test("한 줄도 값이 없는 목록(PO/내자)도 그대로 돌아온다", () => {
    const poRows = [WITHOUT_UPDATED_AT, { ...WITHOUT_UPDATED_AT, id: "66666666-6666-4666-8666-666666666666" }];
    assert.deepEqual(sortedIds(poRows, { column: "updatedAt", direction: "desc" }), ids(poRows));
  });

  test("🔴 손잡이를 그릴지 — 한 줄이라도 있으면 그리고, 하나도 없으면 안 그린다", () => {
    assert.equal(hasQuoteListUpdatedAt(ROWS), true);
    assert.equal(hasQuoteListUpdatedAt([WITHOUT_UPDATED_AT, SAME_DAY_NEW]), true, "섞여 있으면 그려야 한다");
    assert.equal(hasQuoteListUpdatedAt([WITHOUT_UPDATED_AT]), false);
    assert.equal(hasQuoteListUpdatedAt([]), false);
  });
});

describe("🔴 머리글을 누르면 — 같은 칸 두 번은 뒤집힘, 다른 칸은 내림차순부터", () => {
  test("같은 칸을 다시 누르면 오름↔내림이 뒤집힌다", () => {
    const once = nextQuoteListSort(DEFAULT_QUOTE_LIST_SORT, "quoteDate");
    assert.deepEqual(once, { column: "quoteDate", direction: "asc" });
    const twice = nextQuoteListSort(once, "quoteDate");
    assert.deepEqual(twice, { column: "quoteDate", direction: "desc" });
    // 두 번 누르면 처음 자리로 돌아온다 — 사람이 되돌릴 길이 있어야 한다.
    assert.deepEqual(twice, DEFAULT_QUOTE_LIST_SORT);
  });

  test("🔴 다른 칸을 누르면 **내림차순**부터 — 앞 칸의 방향을 물려받지 않는다", () => {
    // 2026-12-14 쓰는 분이 눌러 보고 정했다 — 두 칸 다 날짜라 최근 것부터 보는 것이
    // 기본이다. 오름차순부터면 보려던 것을 보려고 한 번 더 눌러야 한다.
    assert.deepEqual(nextQuoteListSort({ column: "quoteDate", direction: "desc" }, "updatedAt"), {
      column: "updatedAt",
      direction: "desc",
    });
    assert.deepEqual(nextQuoteListSort({ column: "updatedAt", direction: "desc" }, "quoteDate"), {
      column: "quoteDate",
      direction: "desc",
    });
    // 앞 칸이 오름이어도 물려받지 않는다 — 언제나 내림부터다.
    assert.deepEqual(nextQuoteListSort({ column: "quoteDate", direction: "asc" }, "updatedAt"), {
      column: "updatedAt",
      direction: "desc",
    });
  });

  test("🔴 어느 칸을 눌러도 처음 보이는 방향이 같다 — 처음 그리는 차례와도 같다", () => {
    for (const column of ["quoteDate", "updatedAt"] as const) {
      const first = nextQuoteListSort({ column: "quoteDate", direction: "asc" }, column);
      // quoteDate 는 같은 칸이라 뒤집혀 desc, updatedAt 은 다른 칸이라 desc — 둘 다 desc 다.
      assert.equal(first.direction, "desc", column);
    }
    assert.equal(DEFAULT_QUOTE_LIST_SORT.direction, "desc");
  });

  test("🔴 그 답이 실제로 줄을 움직인다 — 상태만 바뀌고 차례가 그대로면 뜻이 없다", () => {
    const flipped = nextQuoteListSort(DEFAULT_QUOTE_LIST_SORT, "quoteDate");
    assert.notDeepEqual(sortedIds(ROWS, flipped), sortedIds(ROWS, DEFAULT_QUOTE_LIST_SORT));
  });
});

describe("🔴 보이는 글자는 KST 다", () => {
  test("`YYYY-MM-DD HH:mm` 로 접는다 — UTC 에 아홉 시간을 더한 시각", () => {
    assert.equal(formatQuoteListUpdatedAt("2026-12-14T01:00:00.000Z"), "2026-12-14 10:00");
  });

  test("🔴 자정을 넘기면 **날짜가 넘어간다** — UTC 로 그리면 하루가 밀린다", () => {
    assert.equal(formatQuoteListUpdatedAt("2026-12-14T15:30:00.000Z"), "2026-12-15 00:30");
  });

  test("날짜로 읽히지 않는 글자는 그대로 돌려준다 — 「Invalid Date」를 목록에 앉히지 않는다", () => {
    assert.equal(formatQuoteListUpdatedAt("아무 글자"), "아무 글자");
  });

  test("🔴 A/S 에 한 벌 더 있는 같은 식과 답이 같다 — 두 벌이 갈라지면 여기서 걸린다", () => {
    for (const iso of [
      "2026-12-14T01:00:00.000Z",
      "2026-12-14T15:30:00.000Z",
      "2026-01-01T14:59:00.000Z",
      "아무 글자",
    ]) {
      assert.equal(
        formatQuoteListUpdatedAt(iso),
        formatQuoteAttachmentUploadedAt(iso),
        `목록의 수정시간과 첨부의 「올린 때」가 다른 글자를 만든다: ${iso}`
      );
    }
  });
});

/**
 * ============================================================================
 * 화면 쪽 — 🔴 **그려지는가**, 그리고 **다른 칸은 그대로인가**
 * ============================================================================
 * 카드는 정적 렌더로 그려지지 않는다(표가 먼저 나온다 — 이웃
 * quote-list-screen-source.test.ts 의 머리말). 그래서 표는 **그려서**, 카드는
 * **원본을 읽어** 본다. 🔴 읽기만 한다 — 서브모듈(vendor/dss-core)의 파일이다.
 * ============================================================================
 */
function render(rows: QuoteListItem[]): string {
  return renderToStaticMarkup(
    <AppRouterContext.Provider value={noopRouter}>
      <QuoteListScreen
        rows={rows}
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
}

/** 머리글 줄 하나만 — 몸통의 글자가 섞이면 「머리글에 있다」를 잴 수 없다. */
function theadOf(html: string): string {
  const start = html.indexOf("<thead");
  const end = html.indexOf("</thead>", start);
  assert.ok(start >= 0 && end > start, "표의 머리글을 찾지 못했다");
  return html.slice(start, end);
}

/** 머리글 안의 **누를 수 있는 것**만 — 정렬 손잡이가 몇 개이고 무엇인지 센다. */
function headerButtons(html: string): string[] {
  return [...theadOf(html).matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((match) =>
    match[1].replace(/<[^>]*>/g, "")
  );
}

describe("표 머리글 — 발행일자 위, 수정시간 아래", () => {
  const html = render(ROWS);

  test("화면이 실제로 그려졌다 — 빈 HTML 을 재고 통과하지 않게", () => {
    for (const item of ROWS) {
      assert.ok(html.includes(item.summaryLine), `목록 줄이 그려지지 않았다: ${item.summaryLine}`);
    }
  });

  test("🔴 누를 수 있는 머리글은 **둘뿐**이다 — 발행일자 · 수정시간", () => {
    const buttons = headerButtons(html);
    assert.equal(buttons.length, 2, `머리글의 손잡이가 둘이 아니다: ${JSON.stringify(buttons)}`);
    assert.ok(buttons[0].includes("발행일자"), buttons[0]);
    assert.ok(buttons[1].includes("수정시간"), buttons[1]);
  });

  test("🔴 다른 넷(견적서 · 품명 · 인수번호 · 공급가)은 누를 수 없는 글자 그대로다", () => {
    const thead = theadOf(html);
    for (const label of ["견적서", "품명", "인수번호", "공급가"]) {
      assert.ok(thead.includes(label), `머리글에서 '${label}' 가 사라졌다`);
      assert.equal(
        headerButtons(html).some((button) => button.includes(label)),
        false,
        `'${label}' 에 정렬 손잡이가 붙었다 — 쓰는 분이 날짜 둘만 쓰기로 했다`
      );
    }
  });

  test("🔴 처음에는 발행일자에 ▼(내림)만 붙는다", () => {
    const [issued, updated] = headerButtons(html);
    assert.ok(issued.includes("▼"), `발행일자에 내림 표시가 없다: ${issued}`);
    assert.equal(issued.includes("▲"), false, issued);
    assert.equal(updated.includes("▼") || updated.includes("▲"), false, `수정시간에 표시가 붙었다: ${updated}`);
  });
});

describe("표 몸통 — 발행일자 아래에 수정시간", () => {
  test("🔴 줄마다 KST 로 접힌 수정시간이 그려진다", () => {
    const html = render(ROWS);
    assert.ok(html.includes("2026-12-14 10:00"), "수정시간이 그려지지 않았다");
    // 🔴 자정을 넘긴 줄도 — UTC 로 그리면 2026-12-14 로 보인다.
    assert.ok(html.includes("2026-12-15 00:30"), "자정을 넘긴 수정시간이 하루 밀렸다");
    // 발행일자는 지금까지 그대로다.
    assert.ok(html.includes("2026. 12. 14."), "발행일자의 글자가 바뀌었다");
  });

  test("🔴 값을 싣지 않은 목록(PO/내자)에는 수정시간도 손잡이도 없다", () => {
    const html = render([WITHOUT_UPDATED_AT]);
    assert.ok(html.includes(WITHOUT_UPDATED_AT.summaryLine), "줄이 그려지지 않았다 — 없음을 재고 있다");
    assert.ok(html.includes("2026. 12. 05."), "발행일자가 그려지지 않았다");
    const buttons = headerButtons(html);
    assert.equal(buttons.length, 1, `손잡이가 하나가 아니다: ${JSON.stringify(buttons)}`);
    assert.ok(buttons[0].includes("발행일자"), buttons[0]);
    assert.equal(html.includes("수정시간"), false, "싣지 않은 목록에 수정시간이 그려졌다");
  });
});

describe("🔴 규칙이 화면에 걸려 있다 — 표와 카드 두 곳 모두", () => {
  const screenSource = readFileSync(
    new URL("../../../vendor/dss-core/src/ui/quotes/QuoteListScreen.tsx", import.meta.url),
    "utf8"
  ).replace(/\r\n/g, "\n");
  const flat = screenSource.replace(/\s+/g, " ");

  const sliceBetween = (source: string, startMarker: string, endMarker: string) => {
    const start = source.indexOf(startMarker);
    assert.ok(start >= 0, `원본에서 '${startMarker}' 를 찾지 못했다`);
    const end = source.indexOf(endMarker, start + startMarker.length);
    assert.ok(end > start, `원본에서 '${endMarker}' 를 찾지 못했다`);
    return source.slice(start, end).replace(/\s+/g, " ");
  };

  test("세우는 곳이 공용 규칙 하나다", () => {
    assert.ok(flat.includes('from "./quote-list-sort"'), "화면이 세우는 규칙을 들여오지 않는다");
    assert.ok(
      flat.includes("const sorted = useMemo(() => sortQuoteListRows(filtered, sort), [filtered, sort]);"),
      "세우는 자리가 공용 규칙을 부르지 않는다"
    );
    assert.ok(
      flat.includes("setSort((prev) => nextQuoteListSort(prev, column));"),
      "머리글을 누를 때 공용 규칙을 쓰지 않는다"
    );
  });

  test("🔴 표와 카드가 **같은 차례**를 받는다 — 창 폭에 따라 줄 순서가 달라지면 안 된다", () => {
    const list = sliceBetween(screenSource, "<ResponsiveList", "/>\n      )}");
    assert.ok(sliceBetween(list, "<QuoteTable", "/>").includes("rows={sorted}"), "표가 세운 줄을 안 받는다");
    assert.ok(sliceBetween(list, "<QuoteCardList", "/>").includes("rows={sorted}"), "카드가 세운 줄을 안 받는다");
    // 거르기만 한 줄이 어느 한쪽에 그대로 가면 두 모양의 차례가 갈린다.
    assert.equal(list.includes("rows={filtered}"), false, "한쪽이 세우기 전 줄을 받는다");
  });

  test("🔴 수정시간 **값**은 표와 카드 두 곳 모두에 그려진다 — 폰에서 사라지지 않게", () => {
    const table = sliceBetween(screenSource, "function QuoteTable(", "function QuoteCardList(");
    const cards = sliceBetween(screenSource, "function QuoteCardList(", "function SummaryLine(");
    for (const [name, source] of [["표", table], ["카드", cards]] as const) {
      assert.ok(source.includes("<UpdatedAtText row={row}"), `${name} 에 수정시간이 없다`);
    }
    assert.ok(cards.includes("<dt>수정시간</dt>"), "카드에 수정시간 이름표가 없다");
    // 🔴 글자를 만드는 곳은 **한 조각(UpdatedAtText)뿐**이다 — 표와 카드가 각자 만들면
    //    창 폭에 따라 같은 장의 시각이 다르게 보이는 날이 온다.
    assert.equal(
      flat.split("formatQuoteListUpdatedAt(").length - 1,
      1,
      "수정시간 글자를 만드는 곳이 하나가 아니다"
    );
  });

  test("🔴 손잡이는 표에만 — 카드에는 머리글 자리가 없다", () => {
    const cards = sliceBetween(screenSource, "function QuoteCardList(", "function SummaryLine(");
    assert.equal(cards.includes("onSortChange"), false, "카드에 정렬 손잡이가 생겼다");
  });
});
