import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import QuotePrintView, { ExcelOnlyQuotePreviewScreen, type QuotePrintData } from "./QuotePrintView";
import { type QuotePrintSignedPdf } from "./quote-attachment-files";
import {
  QUOTE_EXCEL_PREVIEW_TEXT,
  type ExcelOnlyPreviewView,
  type QuoteExcelPreviewGrid,
  type QuoteExcelPreviewState,
} from "./quote-print-excel-preview";

/**
 * ============================================================================
 * 엑셀 전용 견적서 미리보기 — 붙인 수기 엑셀의 인쇄 모양 (견적서 ②b)
 * ============================================================================
 * 읽는 중 · 성공(격자) · 실패 셋 · 저장 전 · 결재 PDF 와의 관계(사용자 결정 2)를 그림으로 본다.
 * 바깥 조각(ExcelOnlyQuotePreview)은 서버 렌더에서 효과가 돌지 않으므로 늘 「읽는 중」·「저장 전」·
 * 「엑셀 없음(이미 앎)」 셋 가운데 하나다. 받은 뒤의 모습은 그림 조각(ExcelOnlyQuotePreviewScreen)에
 * 상태를 넣어 그린다 — 훅이 없어 함수로 불러 요소 나무를 걸을 수도 있다(단추 누르기).
 * 🔴 앱 양식 갈래는 QuotePrintView.test.tsx · quote-print-excel-only.test.tsx 가 그대로 본다.
 * ============================================================================
 */

type Props = Parameters<typeof QuotePrintView>[0];
type ScreenProps = Parameters<typeof ExcelOnlyQuotePreviewScreen>[0];

const HEADER: Props["header"] = {
  companyName: null,
  ceoLine: null,
  address: null,
  tel: null,
  fax: null,
  email: null,
  homepage: null,
  defaultValidity: null,
  defaultDelivery: null,
  defaultPayment: null,
  bankAccount: null,
};

/** 🔴 지어낸 자료다(저장소가 공개다). */
const EXCEL_ONLY: QuotePrintData = {
  // 장비 종류를 안 고른 장 = 제너레이터 양식. 엑셀 전용 장은 앱 양식을 아예 그리지 않는다.
  laborEquipmentKind: null,
  quoteNumber: "Q-2026-0001",
  quoteDate: "2026-09-01",
  customerNameText: "가상 고객사",
  subject: "TST-500X 수리",
  validity: null,
  delivery: null,
  payment: null,
  modelNameText: null,
  serialNumberText: null,
  lotNumberText: null,
  workCost: "0",
  items: [],
  isExcelOnly: true,
  manualSupplyAmount: "3500000",
};

const SAVED_PDF: QuotePrintSignedPdf = { id: "att-pdf", originalFileName: "결재본.pdf" };

const PNG_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

type Cell = QuoteExcelPreviewGrid["rows"][number]["cells"][number];

function cell(row: number, column: number, overrides: Partial<Cell> = {}): Cell {
  return {
    row,
    column,
    colSpan: 1,
    rowSpan: 1,
    text: "",
    align: null,
    verticalAlign: null,
    wrap: false,
    bold: false,
    fontSizePt: null,
    borders: { top: null, right: null, bottom: null, left: null },
    fontColor: null,
    backgroundColor: null,
    valueKind: null,
    ...overrides,
  };
}

/** 사람이 만든 견적서 엑셀을 본뜬 격자 — A4 가로 · 가로 가운데 아님 · 색 · 그림 한 장. */
const GRID: QuoteExcelPreviewGrid = {
  firstRow: 1,
  lastRow: 2,
  firstColumn: 1,
  lastColumn: 3,
  columnWidthsPt: [60, 80, 100],
  widthPt: 240,
  heightPt: 40,
  rows: [
    {
      row: 1,
      heightPt: 20,
      cells: [
        cell(1, 1, {
          colSpan: 3,
          text: "견 적 서",
          bold: true,
          fontSizePt: 20,
          align: "center",
          fontColor: "#1F4E79",
          backgroundColor: "#FFFF00",
          borders: { top: null, right: null, bottom: "medium", left: null },
        }),
      ],
    },
    {
      row: 2,
      heightPt: 20,
      cells: [
        cell(2, 1, { text: " 단 가 " }),
        cell(2, 2, { text: "₩3,500,000 ", align: "right" }),
        cell(2, 3, { text: "2026년 9월 15일" }),
      ],
    },
  ],
  pictures: [{ name: "image1.png", leftPt: 10, topPt: 5, widthPt: 30, heightPt: 30, src: PNG_DATA_URI }],
  page: {
    paperSize: 9,
    scale: 0.92,
    orientation: "landscape",
    margins: { left: 0.4, right: 0.4, top: 0.6, bottom: 0.6 },
    horizontallyCentered: false,
    verticallyCentered: false,
  },
};

const READY: QuoteExcelPreviewState = { kind: "ready", grid: GRID, warnings: ["그림 1장은 빼고 그렸습니다."] };

function screenProps(overrides: Partial<ScreenProps> = {}): ScreenProps {
  return {
    quote: EXCEL_ONLY,
    quoteId: "q-1",
    signedPdf: SAVED_PDF,
    hasExcel: true,
    excel: READY,
    view: "excel",
    onViewChange: () => {},
    ...overrides,
  };
}

function renderScreen(overrides: Partial<ScreenProps> = {}): string {
  return renderToStaticMarkup(<ExcelOnlyQuotePreviewScreen {...screenProps(overrides)} />);
}

function renderView(overrides: Partial<Props> = {}): string {
  return renderToStaticMarkup(
    <QuotePrintView header={HEADER} quote={EXCEL_ONLY} quoteId="q-1" signedPdf={SAVED_PDF} hasExcel {...overrides} />
  );
}

function* walk(node: ReactNode): Generator<ReactElement<{ children?: ReactNode; onClick?: () => void }>> {
  if (Array.isArray(node)) {
    for (const child of node as ReactNode[]) yield* walk(child);
    return;
  }
  if (!isValidElement(node)) return;
  const element = node as ReactElement<{ children?: ReactNode; onClick?: () => void }>;
  yield element;
  yield* walk(element.props.children);
}

function buttonLabelled(tree: ReactNode, label: string) {
  return [...walk(tree)].filter((element) => element.type === "button" && element.props.children === label);
}

describe("읽는 중 — 바깥 조각이 처음 그리는 모습", () => {
  test("저장된 장 · 엑셀 있음 → 읽는 중(role=status), 격자 · 인쇄 단추는 아직 없다", () => {
    const html = renderView();
    assert.ok(html.includes('role="status"') && html.includes(QUOTE_EXCEL_PREVIEW_TEXT.LOADING), html);
    assert.ok(!html.includes("qxp-table"), html);
    assert.ok(!html.includes("인쇄 · PDF로 저장"), html);
    // 결재 PDF 가 있으니 바꿔 보는 단추는 있다(결정 2).
    assert.ok(html.includes(">결재 PDF 보기</button>"), html);
  });

  /**
   * 🔴 2026-12-14 — 그 전에는 이 자리에서 **새 견적서가 들고 있는 결재 PDF**(pending)를 넣고
   * 「골라 둔 결재 PDF(…)는 [저장]하면 올라갑니다」를 재었다. 결재 견적서 PDF 칸은 고를 수
   * 없게 됐으므로 그 상태 자체가 만들어지지 않는다 — 재는 것은 **엑셀 쪽이 그대로인가**와
   * 결재 PDF 이야기가 한 줄도 없는가 둘이다.
   */
  test("🔴 저장 전 새 견적서인데 **고른 엑셀이 없다** → 「저장한 뒤 엑셀 모양으로 미리 볼 수 있습니다」, 결재 PDF 이야기는 없다", () => {
    const html = renderView({ quoteId: null, onClose: () => {}, signedPdf: null });
    assert.ok(html.includes("저장한 뒤 엑셀 모양으로 미리 볼 수 있습니다"), html);
    assert.ok(!html.includes(QUOTE_EXCEL_PREVIEW_TEXT.LOADING), "그릴 파일이 없는데 부르러 갔다");
    assert.ok(!html.includes("결재"), "안 붙은 장인데 결재 PDF 이야기가 남았다");
  });

  /**
   * 🔴 2026-12-13 — 저장 전에도 그린다. 바깥 조각은 서버 렌더에서 효과가 돌지 않으므로
   * 「읽는 중」이 곧 «저장 전 길로 부르러 갔다»의 표다(저장된 장의 첫 시험과 같은 재는 법).
   */
  test("🔴 저장 전 새 견적서가 **엑셀을 들고 있으면** → 부르러 간다(읽는 중), 「저장한 뒤 …」가 아니다", () => {
    const html = renderView({
      quoteId: null,
      onClose: () => {},
      quote: { ...EXCEL_ONLY, kind: "OVERHAUL" },
      pendingExcel: new Blob(["가짜 엑셀 바이트"]),
      signedPdf: null,
    });
    assert.ok(html.includes('role="status"') && html.includes(QUOTE_EXCEL_PREVIEW_TEXT.LOADING), html);
    assert.ok(!html.includes("저장한 뒤 엑셀 모양으로 미리 볼 수 있습니다"), "저장 전 길로 가지 않았다");
  });

  test("🔴 들고 있어도 **종류를 모르면** 부르지 않는다 — 통로가 거절할 요청을 보내지 않는다", () => {
    const html = renderView({
      quoteId: null,
      onClose: () => {},
      pendingExcel: new Blob(["가짜 엑셀 바이트"]),
      signedPdf: null,
    });
    assert.ok(html.includes("저장한 뒤 엑셀 모양으로 미리 볼 수 있습니다"), html);
    assert.ok(!html.includes(QUOTE_EXCEL_PREVIEW_TEXT.LOADING), html);
  });


  test("엑셀이 없다고 이미 알면 부르지 않고 「엑셀 없음」 — 결재 PDF 가 **붙어 있으면** 그 칸과 함께", () => {
    const html = renderView({ hasExcel: false });
    assert.ok(html.includes(QUOTE_EXCEL_PREVIEW_TEXT.EXCEL_NOT_ATTACHED), html);
    assert.ok(html.includes('data-excel-preview-failure="EXCEL_NOT_ATTACHED"'), html);
    assert.ok(html.includes("download?view=full"), "볼 것이 하나라도 있게 결재 PDF 칸을 보인다");

    // 🔴 2026-12-14 — 안 붙은 장은 칸 없이 **실패 문장만**. 「왜 안 보이는지」는 그대로 보인다.
    const noPdf = renderView({ hasExcel: false, signedPdf: null });
    assert.ok(noPdf.includes(QUOTE_EXCEL_PREVIEW_TEXT.EXCEL_NOT_ATTACHED), noPdf);
    assert.ok(noPdf.includes('data-excel-preview-failure="EXCEL_NOT_ATTACHED"'), noPdf);
    assert.ok(!noPdf.includes("결재"), "안 붙은 장인데 결재 PDF 이야기가 남았다");
  });
});

describe("성공 — 붙인 엑셀의 인쇄 모양", () => {
  const html = renderScreen();

  test("🔴 격자를 공용 그리기로 그린다 — 칸 글자 · 병합 · 글자 색 · 배경 · 그림(data URI)", () => {
    assert.ok(html.includes('class="qxp-sheet"') && html.includes('class="qxp-table"'), html);
    assert.ok(html.includes('colSpan="3"'), html);
    assert.ok(html.includes("견 적 서") && html.includes("₩3,500,000 ") && html.includes("2026년 9월 15일"), html);
    assert.ok(html.includes("color:#1F4E79") && html.includes("background-color:#FFFF00"), html);
    assert.ok(html.includes(`class="qxp-picture" src="${PNG_DATA_URI}"`), html);
    // 앞뒤 공백을 지우지 않는다 — 회계 서식이 비워 둔 자리다.
    assert.ok(html.includes("> 단 가 <"), html);
    assert.ok(!html.includes("부품 비용"), "앱 양식이 섞였다");
  });

  test("🔴 [인쇄 · PDF로 저장] — 용지 · 방향 · 여백은 엑셀의 인쇄 설정(A4 가로)", () => {
    assert.ok(html.includes(">인쇄 · PDF로 저장</button>"), html);
    assert.ok(html.includes("@page { size: 297.00mm 210.00mm; margin: 15.24mm 10.16mm 15.24mm 10.16mm; }"), html);
    // 가로 가운데가 아닌 엑셀 — 왼쪽에 붙인다.
    assert.ok(html.includes("margin: 0;"), html);
    // 칸 배경이 인쇄에서도 나오게.
    assert.ok(html.includes("print-color-adjust: exact"), html);
    // 격자 말고는 인쇄에 나가지 않는다.
    assert.ok(html.includes("print:hidden"), html);
  });

  test("경고는 화면에만 — 목록으로", () => {
    assert.ok(html.includes('role="note"') && html.includes("그림 1장은 빼고 그렸습니다."), html);
  });

  /**
   * 🔴 2026-12-13 쓰는 분의 말 — 「저장했을 때 **만들어질** PDF 의 예상치를 보여 주는 것 뿐」.
   * 저장 전에도 그리게 되면서 이 화면은 **아직 없는 파일**을 그릴 수 있다. 그 사실과, 어느
   * 탭을 그렸는지와, **아무것도 올리지 않는다**는 것을 안내 한 단락에서 말한다.
   */
  test("🔴 「예상치」라고 말한다 — 종류의 탭 · 저장하면 그 탭이 PDF · 올리는 것 없음", () => {
    assert.ok(html.includes("저장했을 때 만들어질 "), html);
    assert.ok(html.includes("PDF 의 예상치"), html);
    assert.ok(html.includes("견적서 종류에 맞는 탭"), html);
    // 🔵 그 탭이 없을 때 까닭이 실리는 곳은 **아래의 경고 목록**이다(role=note) — 그 자리를 짚는다.
    assert.ok(html.includes("없으면 아래에 그 까닭을 적습니다"), html);
    assert.ok(html.indexOf("아래에 그 까닭을 적습니다") < html.indexOf('role="note"'), "경고 목록이 안내보다 위에 있다");
    assert.ok(html.includes("[저장]을 누르면 그 탭이 그대로 PDF 가 되어 공유폴더에 들어갑니다"), html);
    assert.ok(html.includes("이 화면은 아무것도 올리거나 저장하지 않습니다"), html);
    // 🔴 「붙인」이라 적지 않는다 — 저장 전에는 아직 붙기 전의 파일을 그린다.
    assert.ok(html.includes('aria-label="수기 견적서 엑셀의 인쇄 모양"'), html);
    assert.ok(!html.includes("붙인 수기 견적서 엑셀을 "), html);
  });

  test("결재 PDF 칸은 아직 안 보이고 [결재 PDF 보기] 단추 · 파일 이름 한 줄", () => {
    assert.ok(!html.includes("download?view=full"), html);
    assert.ok(html.includes(">결재 PDF 보기</button>"), html);
    assert.ok(html.includes("결재본.pdf — [결재 PDF 보기]로 볼 수 있습니다"), html);
  });

  test("엑셀의 배율로 한 장에 안 들어가면 줄였다고 알린다", () => {
    const tall = renderScreen({
      excel: { kind: "ready", grid: { ...GRID, heightPt: 2000, page: { ...GRID.page, scale: 1 } }, warnings: [] },
    });
    assert.ok(tall.includes("종이 한 장에 들어가도록 엑셀의 배율(100%)보다 줄여"), tall);
    assert.ok(!html.includes("종이 한 장에 들어가도록"), "배율 그대로면 알리지 않는다");
    const centered = renderScreen({
      excel: { kind: "ready", grid: { ...GRID, page: { ...GRID.page, horizontallyCentered: true } }, warnings: [] },
    });
    assert.ok(centered.includes("margin: 0 auto;\n  /* 칸마다의"), "가로 가운데 엑셀은 가운데");
  });

  /**
   * 🔴 2026-12-14 — 그 전에는 여기서 「결재 PDF 가 아직 없습니다 — …」 한 줄을 재었다. 그
   * 칸은 새로 올릴 수 없게 됐으므로 그 줄은 **사람이 할 수 있는 일을 가리키지 못한다.**
   * 🔵 격자 · [인쇄 · PDF로 저장]이 그대로라는 것을 같이 재서, 「엑셀 쪽까지 지웠다」가
   * 조용히 통과하지 않게 한다.
   */
  test("🔴 결재 PDF 가 안 붙었으면 — 그 이야기가 한 줄도 없다, 엑셀 모양과 인쇄는 그대로", () => {
    const none = renderScreen({ signedPdf: null });
    assert.ok(!none.includes("결재"), none);
    assert.ok(none.includes(">인쇄 · PDF로 저장</button>"), none);
    assert.ok(none.includes('class="qxp-table"') && none.includes("견 적 서"), none);
  });
});

describe("🔴 실패 셋 — 실패 문장과 함께 결재 PDF 를 보인다", () => {
  const cases: { name: string; excel: QuoteExcelPreviewState; expected: string }[] = [
    {
      name: "415 옛 .xls",
      excel: { kind: "failed", reason: "XLS_LEGACY", message: QUOTE_EXCEL_PREVIEW_TEXT.XLS_LEGACY },
      expected:
        "옛 엑셀 형식(.xls)이라 미리보기를 그릴 수 없습니다 — xlsx 로 다시 저장해 올리거나 「수기 견적서 엑셀」 칸에서 받아 보세요",
    },
    {
      name: "404 엑셀 없음",
      excel: { kind: "failed", reason: "EXCEL_NOT_ATTACHED", message: QUOTE_EXCEL_PREVIEW_TEXT.EXCEL_NOT_ATTACHED },
      expected: QUOTE_EXCEL_PREVIEW_TEXT.EXCEL_NOT_ATTACHED,
    },
    {
      name: "403 검사 막힘",
      excel: { kind: "failed", reason: "SCAN_BLOCKED", message: "악성코드 검사가 끝나지 않았습니다." },
      expected: "악성코드 검사가 끝나지 않았습니다.",
    },
  ];

  for (const { name, excel, expected } of cases) {
    test(`${name} — 문장(role=alert) + 결재 PDF 칸, 바꿔 볼 단추 · 인쇄 없음`, () => {
      for (const view of ["excel", "pdf"] as const) {
        const html = renderScreen({ excel, view });
        assert.ok(html.includes('role="alert"') && html.includes(expected), html);
        assert.ok(html.includes('href="/api/attachments/att-pdf/download?view=full"'), html);
        assert.ok(!html.includes(">결재 PDF 보기</button>") && !html.includes(">엑셀 모양 보기</button>"), html);
        assert.ok(!html.includes("인쇄 · PDF로 저장"), html);
        assert.ok(!html.includes("qxp-table"), html);
      }
    });
  }

  /**
   * 🔴 2026-12-14 — 실패 셋 **전부**를 다시 돌린다. 「볼 것이 하나라도 있게」 보이던 빈 결재
   * PDF 칸은 사라지고, 사람이 고치러 갈 수 있는 **실패 문장만** 남는다. 하나만 재면 .xls 는
   * 고쳤는데 엑셀 없음은 안 고친 날에도 통과한다.
   */
  test("🔴 결재 PDF 도 없으면 — 실패 문장만 남고 결재 PDF 칸은 서지 않는다", () => {
    for (const { name, excel, expected } of cases) {
      const html = renderScreen({ excel, signedPdf: null });
      assert.ok(html.includes('role="alert"') && html.includes(expected), `${name}: ${html}`);
      assert.ok(!html.includes("결재"), `${name}: 안 붙은 장인데 결재 PDF 이야기가 남았다`);
      assert.ok(!html.includes("인쇄 · PDF로 저장"), `${name}: ${html}`);
    }
  });
});

describe("🔴 결정 2 — [결재 PDF 보기] ↔ [엑셀 모양 보기]", () => {
  test("[결재 PDF 보기] 화면 — 결재 PDF 칸 + 돌아오는 단추, 격자 · 인쇄 없음", () => {
    const html = renderScreen({ view: "pdf" });
    assert.ok(html.includes('href="/api/attachments/att-pdf/download?view=full"'), html);
    assert.ok(html.includes(">엑셀 모양 보기</button>"), html);
    assert.ok(!html.includes("qxp-table") && !html.includes("인쇄 · PDF로 저장"), html);
  });

  test("단추를 누르면 보기가 바뀐다 — 엑셀 → 결재 PDF → 엑셀", () => {
    const seen: ExcelOnlyPreviewView[] = [];
    const onViewChange = (view: ExcelOnlyPreviewView) => seen.push(view);

    const excelTree = ExcelOnlyQuotePreviewScreen(screenProps({ onViewChange }));
    const toPdf = buttonLabelled(excelTree, "결재 PDF 보기");
    assert.equal(toPdf.length, 1);
    toPdf[0].props.onClick?.();

    const pdfTree = ExcelOnlyQuotePreviewScreen(screenProps({ view: "pdf", onViewChange }));
    const toExcel = buttonLabelled(pdfTree, "엑셀 모양 보기");
    assert.equal(toExcel.length, 1);
    toExcel[0].props.onClick?.();

    assert.deepEqual(seen, ["pdf", "excel"]);
  });

  test("🔴 받는 길이 하나도 없다(2026-10-06) — 발행 단추도 받기 링크도", () => {
    const html = renderScreen();
    assert.ok(!html.includes("/api/quotes/q-1/xlsx"), "받기 링크가 되살아났다");
    assert.ok(!html.includes("견적서 받기"), "받기 글자가 되살아났다");
    assert.ok(!html.includes("data-quote-issue"), "발행 단추가 남았다");
  });
});
