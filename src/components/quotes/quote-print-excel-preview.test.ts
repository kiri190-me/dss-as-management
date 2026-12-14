import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  QUOTE_EXCEL_PREVIEW_TEXT,
  QUOTE_EXCEL_PREVIEW_UNSAVED_URL,
  excelOnlyPreviewLayout,
  fetchQuoteExcelPreview,
  fetchQuoteExcelPreviewOfFile,
  quoteExcelPreviewFailureOf,
  quoteExcelPreviewRequestOf,
  quoteExcelPreviewStateOf,
  quoteExcelPreviewUnsavedUrl,
  quoteExcelPreviewUrl,
  readQuoteExcelPreviewBody,
  type QuoteExcelPreviewFetch,
  type QuoteExcelPreviewGrid,
  type QuoteExcelPreviewState,
  type QuoteExcelPreviewUploadFetch,
} from "./quote-print-excel-preview";
import type { QuotePrintSignedPdf } from "./quote-attachment-files";

/**
 * ============================================================================
 * 엑셀 전용 미리보기의 클라이언트 — 부르기 · 응답 풀기 · 무엇을 보일지 (견적서 ②b)
 * ============================================================================
 * 네트워크 없이 fetch 를 바꿔 끼워 돈다. 화면(그림)은 quote-print-excel-preview-screen.test.tsx 가 본다.
 * ============================================================================
 */

const PNG_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const GRID: QuoteExcelPreviewGrid = {
  firstRow: 1,
  lastRow: 1,
  firstColumn: 1,
  lastColumn: 1,
  columnWidthsPt: [60],
  widthPt: 60,
  heightPt: 20,
  rows: [
    {
      row: 1,
      heightPt: 20,
      cells: [
        {
          row: 1,
          column: 1,
          colSpan: 1,
          rowSpan: 1,
          text: "₩3,500,000 ",
          align: "right",
          verticalAlign: null,
          wrap: false,
          bold: false,
          fontSizePt: 11,
          borders: { top: null, right: null, bottom: null, left: null },
          fontColor: null,
          backgroundColor: null,
          valueKind: "number",
        },
      ],
    },
  ],
  pictures: [{ name: "image1.png", leftPt: 0, topPt: 0, widthPt: 10, heightPt: 10, src: PNG_DATA_URI }],
  page: {
    paperSize: 9,
    scale: 0.92,
    orientation: "portrait",
    margins: { left: 0.4, right: 0.4, top: 0.6, bottom: 0.6 },
    horizontallyCentered: true,
    verticallyCentered: false,
  },
};

type Call = { url: string; init: Parameters<QuoteExcelPreviewFetch>[1] };

function fakeFetch(respond: () => { ok: boolean; status: number; json(): Promise<unknown> }): {
  fetchImpl: QuoteExcelPreviewFetch;
  calls: Call[];
} {
  const calls: Call[] = [];
  return {
    calls,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return respond();
    },
  };
}

function jsonResponse(status: number, body: unknown) {
  return () => ({ ok: status >= 200 && status < 300, status, json: async () => body });
}

describe("부르기", () => {
  test("주소는 견적서 id 하나 — 인코딩한다", () => {
    assert.equal(quoteExcelPreviewUrl("q-1"), "/api/quotes/q-1/excel-preview");
    assert.equal(quoteExcelPreviewUrl("a/b?c"), "/api/quotes/a%2Fb%3Fc/excel-preview");
  });

  test("GET · JSON 을 달라고 · 끊는 신호를 넘긴다", async () => {
    const { fetchImpl, calls } = fakeFetch(jsonResponse(200, { grid: GRID, warnings: [] }));
    const controller = new AbortController();
    await fetchQuoteExcelPreview("q-1", fetchImpl, controller.signal);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "/api/quotes/q-1/excel-preview");
    assert.equal(calls[0].init.method, "GET");
    assert.equal(calls[0].init.headers.Accept, "application/json");
    assert.equal(calls[0].init.signal, controller.signal);
  });

  test("성공 — 격자와 경고", async () => {
    const { fetchImpl } = fakeFetch(jsonResponse(200, { grid: GRID, warnings: ["첫 시트를 그렸습니다", 3] }));
    const outcome = await fetchQuoteExcelPreview("q-1", fetchImpl);
    assert.equal(outcome.kind, "ready");
    if (outcome.kind !== "ready") return;
    assert.deepEqual(outcome.grid.rows, GRID.rows);
    assert.deepEqual(outcome.warnings, ["첫 시트를 그렸습니다"], "글자가 아닌 경고는 버린다");
    assert.equal(outcome.grid.pictures[0].src, PNG_DATA_URI);
  });
});

/**
 * ============================================================================
 * 🔴 저장 전 길 — 들고 있는 엑셀을 보내 그린다 (2026-12-13)
 * ============================================================================
 * 새 견적서는 아직 id 가 없어 서버에 붙은 파일이 없다. 폼이 들고 있는 **그 파일**을 저장 전
 * 통로(POST /api/quotes/preview-excel)로 보내 같은 모양의 응답을 받는다.
 * ============================================================================
 */
describe("저장 전 길 — 파일을 보내 부르기", () => {
  type UploadCall = { url: string; init: Parameters<QuoteExcelPreviewUploadFetch>[1] };

  function fakeUpload(respond: () => { ok: boolean; status: number; json(): Promise<unknown> }): {
    fetchImpl: QuoteExcelPreviewUploadFetch;
    calls: UploadCall[];
  } {
    const calls: UploadCall[] = [];
    return {
      calls,
      fetchImpl: async (url, init) => {
        calls.push({ url, init });
        return respond();
      },
    };
  }

  const FILE = new Blob(["가짜 엑셀 바이트"]);

  test("주소에 **그릴 종류**가 실린다 — 견적서 id 는 없다", () => {
    assert.equal(QUOTE_EXCEL_PREVIEW_UNSAVED_URL, "/api/quotes/preview-excel");
    assert.equal(quoteExcelPreviewUnsavedUrl("DOMESTIC"), "/api/quotes/preview-excel?kind=DOMESTIC");
    assert.equal(quoteExcelPreviewUnsavedUrl("OVERHAUL"), "/api/quotes/preview-excel?kind=OVERHAUL");
    assert.equal(quoteExcelPreviewUnsavedUrl("CABLE"), "/api/quotes/preview-excel?kind=CABLE");
  });

  test("🔴 POST · 본문은 그 파일 **그대로** · 끊는 신호를 넘긴다", async () => {
    const { fetchImpl, calls } = fakeUpload(jsonResponse(200, { grid: GRID, warnings: [] }));
    const controller = new AbortController();
    const outcome = await fetchQuoteExcelPreviewOfFile(FILE, "OVERHAUL", fetchImpl, controller.signal);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "/api/quotes/preview-excel?kind=OVERHAUL");
    assert.equal(calls[0].init.method, "POST");
    assert.equal(calls[0].init.body, FILE, "들고 있는 파일이 아닌 것을 보냈다");
    assert.equal(calls[0].init.signal, controller.signal);
    assert.equal(outcome.kind, "ready");
  });

  test("응답을 푸는 곳은 두 길이 같다 — 성공 · 실패 · 던지지 않음", async () => {
    const ready = await fetchQuoteExcelPreviewOfFile(
      FILE,
      "DOMESTIC",
      fakeUpload(jsonResponse(200, { grid: GRID, warnings: ["그림 1장은 빼고 그렸습니다.", 3] })).fetchImpl
    );
    assert.equal(ready.kind, "ready");
    if (ready.kind === "ready") assert.deepEqual(ready.warnings, ["그림 1장은 빼고 그렸습니다."]);

    const legacy = await fetchQuoteExcelPreviewOfFile(
      FILE,
      "DOMESTIC",
      fakeUpload(jsonResponse(415, { error: "서버 문장", code: "XLS_LEGACY" })).fetchImpl
    );
    assert.deepEqual(legacy, {
      kind: "failed",
      reason: "XLS_LEGACY",
      message: QUOTE_EXCEL_PREVIEW_TEXT.XLS_LEGACY,
    });

    // 통로가 종류를 거절했다(400) — 서버의 문장을 그대로 보인다.
    const badKind = await fetchQuoteExcelPreviewOfFile(
      FILE,
      "CABLE",
      fakeUpload(jsonResponse(400, { error: "견적서 종류를 확인할 수 없습니다.", code: "INVALID_KIND" })).fetchImpl
    );
    assert.deepEqual(badKind, {
      kind: "failed",
      reason: "OTHER",
      message: "견적서 종류를 확인할 수 없습니다.",
    });

    const offline = await fetchQuoteExcelPreviewOfFile(FILE, "DOMESTIC", async () => {
      throw new TypeError("Failed to fetch");
    });
    assert.deepEqual(offline, { kind: "failed", reason: "OTHER", message: QUOTE_EXCEL_PREVIEW_TEXT.NETWORK });

    const broken = await fetchQuoteExcelPreviewOfFile(
      FILE,
      "DOMESTIC",
      fakeUpload(jsonResponse(200, { grid: { rows: "x" } })).fetchImpl
    );
    assert.deepEqual(broken, { kind: "failed", reason: "OTHER", message: QUOTE_EXCEL_PREVIEW_TEXT.BROKEN_RESPONSE });
  });
});

describe("실패 — 사용자 결정의 셋과 그 밖", () => {
  test("🔴 415 — 옛 .xls: 사용자 결정 1 의 문장 그대로", async () => {
    const { fetchImpl } = fakeFetch(jsonResponse(415, { error: "서버 문장", code: "XLS_LEGACY" }));
    const outcome = await fetchQuoteExcelPreview("q-1", fetchImpl);
    assert.deepEqual(outcome, {
      kind: "failed",
      reason: "XLS_LEGACY",
      message:
        "옛 엑셀 형식(.xls)이라 미리보기를 그릴 수 없습니다 — xlsx 로 다시 저장해 올리거나 「수기 견적서 엑셀」 칸에서 받아 보세요",
    });
    // 몸통이 JSON 이 아니어도 415 면 같은 문장.
    const bare = quoteExcelPreviewFailureOf(415, null);
    assert.equal(bare.kind === "failed" && bare.reason, "XLS_LEGACY");
  });

  test("🔴 404 엑셀 없음 — 무엇을 하면 되는지까지", async () => {
    const { fetchImpl } = fakeFetch(jsonResponse(404, { error: "없음", code: "EXCEL_NOT_ATTACHED" }));
    const outcome = await fetchQuoteExcelPreview("q-1", fetchImpl);
    assert.deepEqual(outcome, {
      kind: "failed",
      reason: "EXCEL_NOT_ATTACHED",
      message: QUOTE_EXCEL_PREVIEW_TEXT.EXCEL_NOT_ATTACHED,
    });
    assert.ok(QUOTE_EXCEL_PREVIEW_TEXT.EXCEL_NOT_ATTACHED.includes("「수기 견적서 엑셀」 칸에 붙여 주세요"));
  });

  test("🔴 403 검사 막힘 — 서버의 판정 문장(검사 중 · 위험), 없으면 이 화면의 문장", () => {
    assert.deepEqual(quoteExcelPreviewFailureOf(403, { error: "악성코드 검사가 끝나지 않았습니다.", code: "SCAN_BLOCKED" }), {
      kind: "failed",
      reason: "SCAN_BLOCKED",
      message: "악성코드 검사가 끝나지 않았습니다.",
    });
    assert.deepEqual(quoteExcelPreviewFailureOf(403, { code: "SCAN_BLOCKED" }), {
      kind: "failed",
      reason: "SCAN_BLOCKED",
      message: QUOTE_EXCEL_PREVIEW_TEXT.SCAN_BLOCKED,
    });
  });

  test("그 밖 — 서버 문장, 없으면 HTTP 상태", () => {
    assert.deepEqual(quoteExcelPreviewFailureOf(404, { error: "해당 견적서를 찾을 수 없습니다.", code: "NOT_FOUND" }), {
      kind: "failed",
      reason: "OTHER",
      message: "해당 견적서를 찾을 수 없습니다.",
    });
    const gateway = quoteExcelPreviewFailureOf(502, null);
    assert.equal(gateway.kind === "failed" && gateway.reason, "OTHER");
    assert.ok(gateway.kind === "failed" && gateway.message.includes("HTTP 502"));
  });

  test("던지지 않는다 — 네트워크가 끊겨도 · JSON 이 아니어도 · 모양이 이상해도", async () => {
    const offline = await fetchQuoteExcelPreview("q-1", async () => {
      throw new TypeError("Failed to fetch");
    });
    assert.deepEqual(offline, { kind: "failed", reason: "OTHER", message: QUOTE_EXCEL_PREVIEW_TEXT.NETWORK });

    const html = await fetchQuoteExcelPreview("q-1", async () => ({
      ok: false,
      status: 500,
      json: async () => {
        throw new SyntaxError("Unexpected token <");
      },
    }));
    assert.equal(html.kind === "failed" && html.reason, "OTHER");

    const broken = await fetchQuoteExcelPreview("q-1", fakeFetch(jsonResponse(200, { grid: { rows: "x" } })).fetchImpl);
    assert.deepEqual(broken, { kind: "failed", reason: "OTHER", message: QUOTE_EXCEL_PREVIEW_TEXT.BROKEN_RESPONSE });
  });
});

describe("🔴 응답 풀기 — 그림 주소는 data URI 모양만", () => {
  test("png · jpeg · gif 의 base64 data URI 만 남기고, 그 밖의 주소는 뺀다", () => {
    const body = {
      grid: {
        ...GRID,
        pictures: [
          GRID.pictures[0],
          { ...GRID.pictures[0], src: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" },
          { ...GRID.pictures[0], src: "https://example.invalid/seal.png" },
          { ...GRID.pictures[0], src: "data:image/svg+xml;base64,PHN2Zz4=" },
          { ...GRID.pictures[0], src: "javascript:alert(1)" },
          { ...GRID.pictures[0], src: 'data:image/png;base64,AAAA" onerror="x' },
          { ...GRID.pictures[0] , src: undefined },
        ],
      },
      warnings: [],
    };
    const read = readQuoteExcelPreviewBody(body);
    assert.ok(read);
    assert.deepEqual(
      read.grid.pictures.map((picture) => picture.src),
      [PNG_DATA_URI, "data:image/gif;base64,R0lGODlhAQABAAAAACw="]
    );
  });

  test("그릴 수 없는 모양이면 null — 칸 목록 · 크기 · 인쇄 설정", () => {
    assert.equal(readQuoteExcelPreviewBody(null), null);
    assert.equal(readQuoteExcelPreviewBody({ grid: { ...GRID, rows: null } }), null);
    assert.equal(readQuoteExcelPreviewBody({ grid: { ...GRID, rows: [{ row: 1 }] } }), null);
    assert.equal(readQuoteExcelPreviewBody({ grid: { ...GRID, widthPt: "240" } }), null);
    assert.equal(readQuoteExcelPreviewBody({ grid: { ...GRID, page: null } }), null);
    assert.equal(readQuoteExcelPreviewBody({ grid: { ...GRID, pictures: undefined } }), null);
    assert.ok(readQuoteExcelPreviewBody({ grid: GRID }), "경고가 없어도 그린다");
  });
});

describe("상태 — 무엇을 어느 길로 부를지 · 무엇을 보일지", () => {
  const FILE = new Blob(["가짜 엑셀 바이트"]);

  test("저장된 장(id 있음)은 그 id 로 부른다 — 엑셀이 없다고 이미 알면 부르지 않는다", () => {
    assert.deepEqual(quoteExcelPreviewRequestOf({ quoteId: "q-1" }), { kind: "SAVED", quoteId: "q-1" });
    assert.deepEqual(quoteExcelPreviewRequestOf({ quoteId: "q-1", hasExcel: true }), { kind: "SAVED", quoteId: "q-1" });
    assert.equal(quoteExcelPreviewRequestOf({ quoteId: "q-1", hasExcel: false }), null);
    assert.deepEqual(quoteExcelPreviewStateOf({ quoteId: "q-1", hasExcel: false, outcome: null }), {
      kind: "failed",
      reason: "EXCEL_NOT_ATTACHED",
      message: QUOTE_EXCEL_PREVIEW_TEXT.EXCEL_NOT_ATTACHED,
    });
  });

  /**
   * 🔴 **여기가 2026-12-13 에 바뀐 자리다.** 그 전에는 「저장 전이면 **무조건** 부르지 않는다」
   * 였다 — 새 견적서에서 [미리보기 · PDF] 를 눌러도 「저장한 뒤 …」 한 줄뿐이었다. 이제 폼이
   * 들고 있는 엑셀이 있으면 저장 전 길로 부른다. 「저장한 뒤 …」는 **들고 있는 것이 없을 때**의
   * 말로 남는다.
   */
  test("🔴 저장 전 — 들고 있는 엑셀이 있으면 그 파일로 부른다(종류까지 싣는다)", () => {
    assert.deepEqual(quoteExcelPreviewRequestOf({ quoteId: null, pendingExcel: FILE, quoteKind: "OVERHAUL" }), {
      kind: "PENDING_FILE",
      file: FILE,
      quoteKind: "OVERHAUL",
    });
    assert.deepEqual(
      quoteExcelPreviewStateOf({ quoteId: null, pendingExcel: FILE, quoteKind: "OVERHAUL", outcome: null }),
      { kind: "loading" }
    );
    const ready = { kind: "ready" as const, grid: GRID, warnings: [] };
    assert.equal(
      quoteExcelPreviewStateOf({ quoteId: null, pendingExcel: FILE, quoteKind: "DOMESTIC", outcome: ready }),
      ready
    );
  });

  test("🔴 저장 전인데 들고 있는 엑셀이 없으면 — 부르지 않고 「저장한 뒤 …」", () => {
    assert.equal(quoteExcelPreviewRequestOf({ quoteId: null, hasExcel: true, quoteKind: "DOMESTIC" }), null);
    assert.equal(quoteExcelPreviewRequestOf({ quoteId: null, pendingExcel: null, quoteKind: "DOMESTIC" }), null);
    assert.deepEqual(quoteExcelPreviewStateOf({ quoteId: null, hasExcel: true, outcome: null }), { kind: "unsaved" });
    assert.equal(QUOTE_EXCEL_PREVIEW_TEXT.UNSAVED, "저장한 뒤 엑셀 모양으로 미리 볼 수 있습니다");
  });

  test("🔴 종류를 모르면 저장 전 길로 부르지 않는다 — 통로가 400 으로 거절할 요청을 보내지 않는다", () => {
    assert.equal(quoteExcelPreviewRequestOf({ quoteId: null, pendingExcel: FILE }), null);
    assert.deepEqual(quoteExcelPreviewStateOf({ quoteId: null, pendingExcel: FILE, outcome: null }), {
      kind: "unsaved",
    });
  });

  test("🔴 저장된 장에서는 들고 있는 파일을 보지 않는다 — 그것은 올리기에 실패한 파일이다", () => {
    assert.deepEqual(quoteExcelPreviewRequestOf({ quoteId: "q-1", pendingExcel: FILE, quoteKind: "DOMESTIC" }), {
      kind: "SAVED",
      quoteId: "q-1",
    });
    // 칸이 비어 있다고 아는 장이면 들고 있어도 부르지 않는다(지금까지와 같다).
    assert.equal(
      quoteExcelPreviewRequestOf({ quoteId: "q-1", hasExcel: false, pendingExcel: FILE, quoteKind: "DOMESTIC" }),
      null
    );
  });

  test("받기 전에는 읽는 중, 받으면 그 결과", () => {
    assert.deepEqual(quoteExcelPreviewStateOf({ quoteId: "q-1", hasExcel: true, outcome: null }), { kind: "loading" });
    const ready = { kind: "ready" as const, grid: GRID, warnings: [] };
    assert.equal(quoteExcelPreviewStateOf({ quoteId: "q-1", hasExcel: true, outcome: ready }), ready);
  });
});

describe("🔴 사용자 결정 2 — 엑셀 모양이 먼저, 결재 PDF 는 바꿔 본다", () => {
  const SAVED: QuotePrintSignedPdf = { id: "att-pdf", originalFileName: "결재본.pdf" };
  const READY: QuoteExcelPreviewState = { kind: "ready", grid: GRID, warnings: [] };
  const LOADING: QuoteExcelPreviewState = { kind: "loading" };
  const FAILURES: QuoteExcelPreviewState[] = [
    { kind: "failed", reason: "XLS_LEGACY", message: "x" },
    { kind: "failed", reason: "EXCEL_NOT_ATTACHED", message: "x" },
    { kind: "failed", reason: "SCAN_BLOCKED", message: "x" },
    { kind: "failed", reason: "OTHER", message: "x" },
    { kind: "unsaved" },
  ];

  test("결재 PDF 가 있으면 — 기본은 엑셀 모양 + [결재 PDF 보기], 바꾸면 결재 PDF 칸 + [엑셀 모양 보기]", () => {
    assert.deepEqual(excelOnlyPreviewLayout({ state: READY, view: "excel", signedPdf: SAVED }), {
      showExcel: true,
      showPdfPanel: false,
      toggle: "SHOW_PDF",
      canPrint: true,
    });
    assert.deepEqual(excelOnlyPreviewLayout({ state: READY, view: "pdf", signedPdf: SAVED }), {
      showExcel: false,
      showPdfPanel: true,
      toggle: "SHOW_EXCEL",
      canPrint: false,
    });
    // 읽는 중에도 같다 — 인쇄만 아직 없다.
    assert.deepEqual(excelOnlyPreviewLayout({ state: LOADING, view: "excel", signedPdf: SAVED }), {
      showExcel: true,
      showPdfPanel: false,
      toggle: "SHOW_PDF",
      canPrint: false,
    });
  });

  /**
   * 🔴 2026-12-14 — **결재 PDF 가 안 붙은 장에서는 그 이야기를 한 줄도 하지 않는다.** 그 전에는
   * 엑셀을 못 그릴 때 「볼 것이 하나라도 있게」 빈 결재 PDF 칸(「아직 없습니다」)을 함께 보였다.
   * 이제 그 칸은 새로 올릴 수 없으므로 붙어 있지 않으면 **거기에도 볼 것이 없다.**
   *
   * 🔵 상태 **전부**를 돌린다(읽는 중 · 그렸다 · 실패 넷 · 저장 전) — 한 상태만 재면 「엑셀을
   * 못 그릴 때만 칸이 남는」 옛 갈래가 살아 있어도 통과한다. 재는 것은 결재 PDF 쪽 셋이고,
   * **엑셀 쪽(showExcel)과 인쇄(canPrint)는 바뀌지 않았다**는 것도 같이 못 박는다.
   */
  test("🔴 결재 PDF 가 안 붙었으면 — 어떤 상태에서도 칸도 단추도 없다, 엑셀 쪽은 그대로", () => {
    const everyState: QuoteExcelPreviewState[] = [READY, LOADING, ...FAILURES];
    assert.equal(everyState.length, 7, "표본이 줄었다 — 상태를 하나 빠뜨렸다");
    for (const state of everyState) {
      for (const view of ["excel", "pdf"] as const) {
        assert.deepEqual(
          excelOnlyPreviewLayout({ state, view, signedPdf: null }),
          {
            showExcel: true,
            showPdfPanel: false,
            toggle: null,
            canPrint: state.kind === "ready",
          },
          `${state.kind} · ${view}`
        );
      }
    }
  });

  /**
   * 🔴 **없앤 것은 결재 PDF 쪽뿐이다**(2026-12-14). 붙은 장과 안 붙은 장을 같은 상태 · 같은
   * 보기로 나란히 세워, 다른 칸이 **결재 PDF 쪽 둘(showPdfPanel · toggle)뿐**임을 못 박는다.
   *
   * 🔵 이 잣대가 없으면 「안 붙은 장은 인쇄도 막자」 · 「격자도 숨기자」 같은 변경이 위 두
   * 시험(각각 한쪽만 본다)을 **둘 다 통과하면서** 들어온다. 엑셀을 못 그릴 때 보기(view)가
   * 「pdf」로 남아 있는 자리까지 포함해 돌린다 — 바꿔 볼 단추가 없어도 상태는 남을 수 있다.
   */
  test("🔴 안 붙은 장이 붙은 장과 다른 곳은 결재 PDF 쪽 둘뿐 — 엑셀 모양 · 인쇄는 똑같다", () => {
    for (const state of [READY, LOADING, ...FAILURES]) {
      for (const view of ["excel", "pdf"] as const) {
        const attached = excelOnlyPreviewLayout({ state, view, signedPdf: SAVED });
        const bare = excelOnlyPreviewLayout({ state, view, signedPdf: null });
        assert.equal(bare.canPrint, state.kind === "ready", `${state.kind} · ${view}: 인쇄가 달라졌다`);
        // 🔵 [결재 PDF 보기] 화면에 머물러 있던 장은 붙은 쪽이 엑셀을 감추는 자리다 — 거기서는
        //    안 붙은 쪽만 엑셀을 그린다. 그 한 자리를 빼면 엑셀 쪽은 늘 같다.
        const attachedHidesExcel = attached.showPdfPanel && !attached.showExcel;
        assert.equal(
          bare.showExcel,
          attachedHidesExcel ? true : attached.showExcel,
          `${state.kind} · ${view}: 엑셀 쪽이 달라졌다`
        );
        assert.equal(bare.showPdfPanel, false, `${state.kind} · ${view}`);
        assert.equal(bare.toggle, null, `${state.kind} · ${view}`);
      }
    }
  });

  /**
   * 🔴 **붙어 있는 장(운영 2장)은 그대로다** — 2026-12-14 에 바뀐 것은 안 붙은 장뿐이다.
   * 엑셀을 못 그려도 결재 PDF 칸은 그 자리에 선다(볼 것이 하나라도 있게).
   */
  test("🔴 붙어 있는데 엑셀을 못 그리면 — 실패 문장과 함께 결재 PDF 칸, 바꿔 볼 단추 · 인쇄 없음", () => {
    for (const state of FAILURES) {
      for (const view of ["excel", "pdf"] as const) {
        assert.deepEqual(
          excelOnlyPreviewLayout({ state, view, signedPdf: SAVED }),
          {
            showExcel: true,
            showPdfPanel: true,
            toggle: null,
            canPrint: false,
          },
          `${state.kind} · ${view}`
        );
      }
    }
  });
});
