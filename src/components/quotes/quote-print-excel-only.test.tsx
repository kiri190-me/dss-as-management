import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import QuotePrintView, { ExcelOnlyQuotePreviewScreen, type QuotePrintData } from "./QuotePrintView";
import type { QuotePrintSignedPdf } from "./quote-attachment-files";

/**
 * ============================================================================
 * 미리보기 화면의 엑셀 전용 갈래 (2026-09-15 Q3)
 * ============================================================================
 * 엑셀 전용 견적서는 앱 양식을 그리지 않는다. 2026-09-16(견적서 ②b · 사용자 결정 2)부터는
 * 붙인 엑셀의 인쇄 모양이 먼저이고 결재 PDF 는 [결재 PDF 보기]로 바꿔 본다 — 엑셀 모양의
 * 상태별 그림은 quote-print-excel-preview-screen.test.tsx.
 * 🔴 2026-12-14 — 결재 PDF 가 **붙어 있는 장에서만** 그 이야기를 한다(아래 두 묶음이 양쪽을
 * 맞대어 본다). 그 칸은 새로 올릴 수 없게 됐다(거둔 칸).
 * 🔴 일반 견적서는 **한 글자도 달라지지 않아야 한다** — 맨 아래 묶음이 그것을 붙잡는다.
 * 🔴 [견적서 받기]는 2026-10-06 에 없앴다 — 돌아가기와 함께 QuotePrintView.test.tsx 가 본다.
 * ============================================================================
 */

type Props = Parameters<typeof QuotePrintView>[0];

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

const NORMAL: QuotePrintData = {
  // 장비 종류를 안 고른 장 = 제너레이터 양식. 이 파일이 보는 것은 엑셀 전용 갈래라 상관이 없다.
  laborEquipmentKind: null,
  quoteNumber: "Q-2026-0001",
  quoteDate: "2026-09-01",
  customerNameText: "주성 엔지니어링",
  subject: "MBK200-JS3 수리",
  validity: null,
  delivery: null,
  payment: null,
  modelNameText: "MBK200-JS3",
  serialNumberText: "1708075",
  lotNumberText: null,
  workCost: "300000",
  items: [{ partId: null, partNameText: "커넥터 SMA", isOverhaulPart: false, quantity: 2, unitPrice: "12000" }],
};

const EXCEL_ONLY: QuotePrintData = {
  ...NORMAL,
  items: [],
  workCost: "0",
  isExcelOnly: true,
  manualSupplyAmount: "1500000",
};

const SAVED_PDF: QuotePrintSignedPdf = { id: "att-pdf", originalFileName: "결재본.pdf" };

function render(overrides: Partial<Props> & { quote: QuotePrintData }): string {
  return renderToStaticMarkup(<QuotePrintView header={HEADER} quoteId="q-1" {...overrides} />);
}

describe("엑셀 전용 — 결재 PDF 가 있을 때", () => {
  const html = render({ quote: EXCEL_ONLY, signedPdf: SAVED_PDF, hasExcel: true });
  /**
   * 🔴 사용자 결정 2(2026-09-16) — **엑셀 모양이 먼저다.** 결재 PDF 칸은 [결재 PDF 보기]로 바꿔
   * 본 화면에 있다. 그 화면은 상태(보기)를 쥔 바깥 조각 대신 그림 조각을 바로 그려 본다.
   */
  const pdfView = renderToStaticMarkup(
    <ExcelOnlyQuotePreviewScreen
      quote={EXCEL_ONLY}
      quoteId="q-1"
      signedPdf={SAVED_PDF}
      hasExcel
      excel={{ kind: "loading" }}
      view="pdf"
      onViewChange={() => {}}
    />
  );

  test("🔴 앱 양식을 그리지 않는다 — 품목 없는 빈 견적서가 나가지 않게", () => {
    assert.ok(!html.includes("견 적 서"), "앱 양식의 제목이 그려졌다");
    assert.ok(!html.includes("부품 비용"), "앱 양식의 품목 표가 그려졌다");
    assert.ok(!html.includes("인쇄 · PDF로 저장"), "앱 양식 인쇄 단추가 있다");
    assert.ok(html.includes("엑셀 전용 견적서"), html);
  });

  /**
   * 🔴 **붙어 있는 장(운영 2장)은 2026-12-14 에 한 글자도 달라지지 않았다** — 요약표의 한
   * 줄도 글자 그대로 잰다. 그날 없앤 것은 **안 붙은 장**의 결재 PDF 이야기뿐이다.
   */
  test("🔴 결정 2 — 기본 화면은 엑셀 모양이고, 결재 PDF 칸 대신 [결재 PDF 보기] 단추가 있다", () => {
    assert.ok(html.includes(">결재 PDF 보기</button>"), html);
    assert.ok(!html.includes("download?view=full"), "기본 화면에 결재 PDF 칸이 먼저 떴다");
    assert.ok(html.includes("결재본.pdf — [결재 PDF 보기]로 볼 수 있습니다"), "요약표의 한 줄이 달라졌다");
  });

  test("🔴 결재 PDF 를 새 탭에서 페이지 안으로 연다(view=full) — 내려받기도 곁에([결재 PDF 보기] 화면)", () => {
    assert.ok(
      pdfView.includes('href="/api/attachments/att-pdf/download?view=full" target="_blank" rel="noopener noreferrer"'),
      pdfView
    );
    assert.ok(pdfView.includes("결재 PDF 보기 (새 탭)"), pdfView);
    assert.ok(pdfView.includes('href="/api/attachments/att-pdf/download"'), pdfView);
    assert.ok(pdfView.includes("결재본.pdf"), pdfView);
    // 끼워 보이지 않는 까닭을 적는다(frame-ancestors 'none').
    assert.ok(pdfView.includes("이 화면 안에 끼워 보일 수 없어 새 탭에서 엽니다"), pdfView);
    // 돌아오는 단추.
    assert.ok(pdfView.includes(">엑셀 모양 보기</button>"), pdfView);
    for (const page of [html, pdfView]) {
      assert.ok(!page.includes("<iframe") && !page.includes("<object") && !page.includes("<embed"), page);
    }
  });

  test("🔴 [견적서 받기]가 없다(2026-10-06) · 손으로 적은 공급가액은 그대로", () => {
    assert.ok(!html.includes("/xlsx"), "받기 주소가 되살아났다");
    assert.ok(!html.includes(">견적서 받기<"), "받기 링크가 되살아났다");
    assert.ok(html.includes("₩1,500,000 (V.A.T. 별도)"), html);
    assert.ok(html.includes("Q-2026-0001") && html.includes("주성 엔지니어링") && html.includes("MBK200-JS3 수리"), html);
    assert.ok(html.includes("2026년 9월 1일"), html);
  });

  test("🔴 보기 권한만 있어도 여는 화면이다 — 올리기 · 지우기 단추가 없다", () => {
    for (const page of [html, pdfView]) {
      for (const absent of ['type="file"', ">지우기<", ">파일 올리기<", ">바꾸기<"]) {
        assert.ok(!page.includes(absent), `미리보기에 '${absent}' 가 있다`);
      }
    }
  });

  test("엑셀이 붙어 있으면 엑셀 경고가 없다", () => {
    assert.ok(!html.includes("수기 견적서 엑셀도 아직 붙지 않았습니다"), html);
  });
});

/**
 * ── 🔴 2026-12-14 사용자 결정 — 안 붙은 장에서는 그 이야기를 한 줄도 하지 않는다 ─────────
 * 결재 견적서 PDF 는 **새로 올릴 수 없게 됐다**(domain/attachment-category.ts 의 거둔 칸).
 * 그 전에는 여기서 「결재 PDF 가 아직 없습니다 — 붙인 엑셀은 … 칸에서 받으세요」와 빈 결재
 * PDF 칸을 보였는데, 다시 붙일 길이 없으니 **사람이 할 수 있는 일을 가리키지 못하는 말**이다.
 * 없앤 것은 결재 PDF 쪽뿐이고, 엑셀 쪽(모양 · 실패 문장 · 인쇄)은 그대로다.
 */
describe("🔴 엑셀 전용 — 결재 PDF 가 안 붙은 장", () => {
  test("결재 PDF 이야기가 한 줄도 없다 — 요약표 줄도, 칸도, 단추도", () => {
    const html = render({ quote: EXCEL_ONLY, signedPdf: null, hasExcel: true });
    assert.ok(!html.includes("결재"), html);
    assert.ok(!html.includes("download?view=full"), html);
    assert.ok(!html.includes('aria-label="결재 견적서 PDF"'), html);
    // 🔵 엑셀 쪽은 그대로다 — 「읽는 중」까지 지워지면 빈 화면이 된다.
    assert.ok(html.includes("붙인 수기 견적서 엑셀을 읽는 중입니다…"), html);
    assert.ok(html.includes("엑셀 전용 견적서"), html);
  });

  /**
   * 🔴 **엑셀이 없다는 것은 그대로 알린다** — 사라진 것은 결재 PDF 칸이고, 그 칸 안에 있던
   * 「수기 견적서 엑셀도 아직 …」 대신 **엑셀 쪽의 실패 문장**(role=alert)이 같은 일을 더
   * 자세히 한다(가야 할 칸을 가리킨다). 모르면(안 주면) 아무 말도 하지 않는 것도 그대로다.
   */
  test("엑셀까지 없으면 눈에 띄게 알린다 — 모르면(안 주면) 알리지 않는다", () => {
    const missing = render({ quote: EXCEL_ONLY, signedPdf: null, hasExcel: false });
    assert.ok(missing.includes('role="alert"'), missing);
    assert.ok(
      missing.includes("수기 견적서 엑셀이 붙지 않아 엑셀 모양을 그릴 수 없습니다 — 견적서 수정 화면의 「수기 견적서 엑셀」 칸에 붙여 주세요"),
      missing
    );
    const unknown = render({ quote: EXCEL_ONLY, signedPdf: null });
    assert.ok(!unknown.includes('role="alert"'), unknown);
    assert.ok(!unknown.includes("붙지 않아"), unknown);
  });

  /**
   * 🔴 그 전에는 새 견적서가 **들고 있는** 결재 PDF 를 「[저장]하면 올라갑니다」라고 알렸다.
   * 이제 저장해도 올라가지 않으므로(통로가 400 으로 거절한다) 그 약속을 하지 않는다 —
   * 재료 쪽은 quote-attachment-files.test.ts 의 '결재 PDF 는 올라간 것만'.
   */
  test("🔴 「[저장]하면 올라갑니다」를 하지 않는다 — 고를 수 없게 된 길이다(2026-12-14)", () => {
    const html = render({ quote: EXCEL_ONLY, quoteId: null, onClose: () => {}, signedPdf: null });
    assert.ok(!html.includes("[저장]하면 올라갑니다"), html);
    assert.ok(!html.includes("결재"), html);
    // 🔵 저장 전 안내는 그대로 — 이 화면에 할 말이 하나도 없어지면 안 된다.
    assert.ok(html.includes("저장한 뒤 엑셀 모양으로 미리 볼 수 있습니다"), html);
    assert.ok(!html.includes("/xlsx"), html);
  });

  test("🔴 공급가액을 아직 적지 않았으면 「—」 — ₩0 으로 단정하지 않는다", () => {
    const html = render({ quote: { ...EXCEL_ONLY, manualSupplyAmount: null }, signedPdf: null });
    assert.ok(html.includes("— (아직 적지 않았습니다)"), html);
    assert.ok(!html.includes("₩0"), html);
  });
});

describe("엑셀 전용 — 돌아가는 자리", () => {
  test("겹쳐 뜬 미리보기(onClose)는 닫기 단추, 독립 페이지는 넘겨받은 주소", () => {
    const overlay = render({ quote: EXCEL_ONLY, onClose: () => {} });
    assert.ok(overlay.includes("← 편집으로 돌아가기"), overlay);
    assert.ok(!overlay.includes('href="/quotes/q-1"'), overlay);

    const page = render({ quote: EXCEL_ONLY, backHref: "/quotes/q-1?repairCaseId=abc" });
    assert.ok(page.includes('href="/quotes/q-1?repairCaseId=abc"'), page);
    assert.ok(page.includes("← 견적서로 돌아가기"), page);
  });
});

describe("🔴 일반 견적서는 지금 그대로", () => {
  test("엑셀 전용이 꺼져 있으면 결재 PDF · 엑셀 값을 받아도 앱 양식 한 장 그대로다", () => {
    const before = render({ quote: NORMAL });
    const after = render({
      quote: { ...NORMAL, isExcelOnly: false, manualSupplyAmount: null },
      signedPdf: SAVED_PDF,
      hasExcel: false,
    });
    assert.equal(after, before, "일반 견적서의 미리보기가 달라졌다");
    assert.ok(before.includes("견 적 서"));
  });

  test("금액은 quoteSupplyAmountOf 로 셈해도 부품 줄 합 + 작업비 그대로다", () => {
    // 2 × 12,000 + 300,000 = 324,000 — 공급가 · 금액 줄 모두.
    const html = render({ quote: NORMAL });
    assert.ok(html.includes("₩324,000"), html);
    assert.ok(html.includes("₩32,400"), "부가세가 달라졌다");
    assert.ok(html.includes("₩356,400"), "합계가 달라졌다");
  });
});
