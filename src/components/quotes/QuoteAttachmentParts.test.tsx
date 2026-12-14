import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ExcelOnlyClearLinesDialog,
  ExcelOnlySwitch,
  QuoteAttachmentDeleteDialog,
  QuoteAttachmentSlotsView,
  QuoteFileBadges,
  QuoteLegacyXlsNotice,
  type PendingFileLike,
  type QuoteAttachmentSlotsMode,
} from "./QuoteAttachmentParts";
import type { QuoteAttachmentSlotCategory } from "@/lib/domain/attachment-category";
import {
  QUOTE_EXCEL_LEGACY_XLS_NOTICE,
  type QuoteAttachmentSlotFileView,
  type ResolvedQuoteSlots,
} from "./quote-attachment-files";

/**
 * ============================================================================
 * 견적서 파일 · 엑셀 전용 — 그리기 조각이 무엇을 그리는가
 * ============================================================================
 * QuoteEditForm · QuoteAttachmentsSection 은 서버 액션을 부르고 그 사슬 끝에
 * `server-only` 가 있어 이 시험 환경에서 그려 볼 수 없다. 그래서 조각을 따로 그려 보고,
 * 화면이 조각을 제자리에서 부르는지는 quote-attachment-screens.test.ts 가 원본을 읽어 본다.
 * ============================================================================
 */

const PDF_FILE: QuoteAttachmentSlotFileView = {
  id: "att-pdf",
  originalFileName: "DSS 2026-077 결재본.pdf",
  fileSize: 2048,
  uploadedAt: "2026-09-15T05:03:00.000Z",
  uploadedByName: "홍길동",
};

const EXCEL_FILE: QuoteAttachmentSlotFileView = {
  id: "att-xlsx",
  originalFileName: "DSS 2026-077 수기.xlsx",
  fileSize: 4096,
  uploadedAt: "2026-09-15T06:00:00.000Z",
  uploadedByName: null,
};

function renderSlots(props: {
  mode: QuoteAttachmentSlotsMode;
  slots?: Partial<ResolvedQuoteSlots>;
  pending?: Partial<Record<QuoteAttachmentSlotCategory, PendingFileLike>>;
  errors?: Partial<Record<QuoteAttachmentSlotCategory, string>>;
  busyCategory?: QuoteAttachmentSlotCategory | null;
  statusText?: string | null;
  notice?: string | null;
  slotDetails?: Partial<Record<QuoteAttachmentSlotCategory, React.ReactNode>>;
}): string {
  return renderToStaticMarkup(
    <QuoteAttachmentSlotsView
      mode={props.mode}
      slots={{ SIGNED_QUOTE_PDF: null, QUOTE_EXCEL: null, ...props.slots }}
      pending={props.pending ?? {}}
      errors={props.errors ?? {}}
      busyCategory={props.busyCategory ?? null}
      statusText={props.statusText ?? null}
      notice={props.notice ?? null}
      disabled={false}
      onPickFile={() => {}}
      onRetry={() => {}}
      onClearPending={() => {}}
      onRequestDelete={() => {}}
      slotDetails={props.slotDetails ?? {}}
    />
  );
}

function count(html: string, needle: string): number {
  return html.split(needle).length - 1;
}

describe("두 칸 — 저장된 견적서(수정 화면)", () => {
  const html = renderSlots({ mode: "saved", slots: { SIGNED_QUOTE_PDF: PDF_FILE, QUOTE_EXCEL: EXCEL_FILE } });

  test("칸 이름 둘과 지금 파일(이름 · 크기 · 올린 때 · 올린 사람)", () => {
    assert.ok(html.includes("결재 견적서 PDF") && html.includes("수기 견적서 엑셀"), html);
    assert.ok(html.includes("DSS 2026-077 결재본.pdf"), html);
    assert.ok(html.includes("2.0 KB · 2026-09-15 14:03 · 홍길동"), html);
    // 방금 올려 이름을 모르는 파일.
    assert.ok(html.includes("4.0 KB · 2026-09-15 15:00 · 방금 올림"), html);
  });

  test("🔴 [보기]는 PDF 칸에만 — 새 탭에서 view=full 로 연다", () => {
    assert.equal(count(html, ">보기<"), 1);
    assert.ok(
      html.includes('href="/api/attachments/att-pdf/download?view=full" target="_blank" rel="noopener noreferrer"'),
      html
    );
    assert.ok(!html.includes("att-xlsx/download?view=full"), "엑셀을 페이지 안으로 열려 한다");
  });

  /**
   * 🔴 2026-12-14 — **[바꾸기]는 엑셀 칸에만 남았다.** 결재 PDF 는 새로 올릴 수 없고, 바꾸기는
   * 곧 새로 올리기이기 때문이다(같은 칸에 새 파일을 올려 옛 파일을 휴지통으로 보낸다).
   * [내려받기] · [지우기]는 **두 칸 모두** 그대로여야 한다 — 그것이 없으면 운영에 붙어 있는
   * 결재 PDF 2장을 보지도 치우지도 못한다.
   */
  test("[내려받기] · [지우기]는 칸마다 하나씩, [바꾸기]는 엑셀 칸에만", () => {
    assert.equal(count(html, ">내려받기<"), 2);
    assert.ok(html.includes('href="/api/attachments/att-pdf/download"'), html);
    assert.ok(html.includes('href="/api/attachments/att-xlsx/download"'), html);
    assert.equal(count(html, ">바꾸기<"), 1, "거둔 칸에도 [바꾸기]가 있다");
    assert.ok(html.includes('aria-label="수기 견적서 엑셀 바꾸기"'), html);
    assert.ok(!html.includes('aria-label="결재 견적서 PDF 바꾸기"'), "결재 PDF 를 새로 올릴 수 있다");
    assert.equal(count(html, ">지우기<"), 2);
    assert.ok(html.includes('aria-label="결재 견적서 PDF 지우기"'), html);
    assert.equal(count(html, ">파일 올리기<"), 0, "파일이 있는 칸에 [파일 올리기]가 있다");
  });

  test("파일 고르기 칸은 그 칸이 받는 형식만 — 하나씩(multiple 아님) · 거둔 칸에는 아예 없다", () => {
    assert.ok(html.includes('accept=".xlsx,.xls,'), html);
    // 🔴 결재 PDF 칸에는 고르기 칸 자체가 서지 않는다 — accept 가 남아 있으면 단추도 남은 것이다.
    assert.ok(!html.includes('accept=".pdf,application/pdf"'), "결재 PDF 칸에 고르기 칸이 있다");
    assert.ok(!html.includes("multiple"), "칸마다 파일은 하나다");
  });

  /**
   * 🔵 **떨구기가 실제로 막혔는지는 여기서 못 잰다** — FileDropZone 의 `disabled` 는 손잡이로
   * 들어갈 뿐 그려진 글자에 남지 않는다. 그 자리는 원본을 읽는 이웃 시험이 본다
   * (quote-attachment-screens.test.ts). 여기서는 **사람이 읽는 글자**만 잰다.
   */
  test("거둔 칸은 받는 형식 대신 「새로 올릴 수 없는 칸입니다」를 적는다", () => {
    assert.ok(html.includes("새로 올릴 수 없는 칸입니다"), html);
    // 엑셀 칸은 지금 그대로 — 받는 형식과 상한을 적는다.
    assert.ok(html.includes("xlsx · xls · 20MB 까지"), html);
    assert.ok(!html.includes("pdf · 20MB 까지"), "거둔 칸이 아직 형식을 받는 것처럼 적는다");
  });

  test("🔴 [저장]과 따로 곧바로 반영된다고 적는다", () => {
    assert.ok(html.includes("[저장]을 누르지 않아도 바로 반영됩니다"), html);
    assert.ok(html.includes("옛 파일은 첨부 휴지통으로"), html);
  });

  test("폭 400px 에서도 넘치지 않는다 — 좁으면 한 줄에 한 칸, 긴 이름은 줄바꿈", () => {
    assert.ok(html.includes("grid gap-3 sm:grid-cols-2"), html);
    assert.ok(html.includes("break-all"), html);
    assert.ok(html.includes("min-w-0"), html);
  });
});

describe("빈 칸", () => {
  /**
   * 🔴 2026-12-14 — **빈 장에는 칸이 하나뿐이다.** 결재 견적서 PDF 는 붙어 있는 장에만 서므로
   * (quote-attachment-files.ts 의 quoteAttachmentSlotsToShow), 아무것도 붙지 않은 견적서에는
   * 「수기 견적서 엑셀」 칸만 선다 — 새로 올릴 길이 화면에 없다는 것이 이 시험의 알맹이다.
   */
  test("수정 화면의 빈 칸 — 엑셀 칸 하나와 [파일 올리기]뿐, 결재 PDF 칸은 서지 않는다", () => {
    const html = renderSlots({ mode: "saved" });
    assert.ok(html.includes("수기 견적서 엑셀"), html);
    assert.ok(!html.includes("결재 견적서 PDF"), "비어 있는데 결재 PDF 칸이 섰다");
    assert.equal(count(html, "아직 붙인 파일이 없습니다."), 1);
    assert.equal(count(html, ">파일 올리기<"), 1);
    for (const absent of [">보기<", ">내려받기<", ">지우기<", ">바꾸기<"]) {
      assert.ok(!html.includes(absent), `빈 칸에 '${absent}' 가 있다`);
    }
    // 머리말 오른쪽의 한 줄도 선 칸만 센다 — 없는 칸을 가리키면 사람이 그 칸을 찾는다.
    assert.ok(html.includes("수기 엑셀 1개"), html);
    assert.ok(!html.includes("결재 PDF 1개"), html);
  });

  test("수정 화면에서 못 올린 파일은 까닭과 함께 들고 [다시 올리기] · [빼기]", () => {
    const html = renderSlots({
      mode: "saved",
      pending: { QUOTE_EXCEL: { name: "수기.xlsx", size: 10 } },
      errors: { QUOTE_EXCEL: "네트워크 문제로 보내지 못했습니다" },
    });
    assert.ok(html.includes("올리지 못한 파일: 수기.xlsx — 네트워크 문제로 보내지 못했습니다"), html);
    assert.ok(html.includes(">다시 올리기<"), html);
    assert.ok(html.includes(">빼기<"), html);
  });

  test("사전 검사에 걸린 까닭은 칸 안에 보인다", () => {
    // 🔴 재는 칸을 2026-12-14 에 엑셀로 옮겼다 — 결재 PDF 칸은 비어 있으면 서지 않아서,
    //    그 칸의 까닭은 그릴 자리가 없다(그 칸에 고르기 단추도 없으므로 까닭도 안 생긴다).
    const html = renderSlots({
      mode: "saved",
      errors: { QUOTE_EXCEL: "견적.pdf: 수기 견적서는 엑셀(xlsx · xls)로만 올릴 수 있습니다" },
    });
    assert.ok(html.includes('role="alert"'), html);
    assert.ok(html.includes("수기 견적서는 엑셀(xlsx · xls)로만 올릴 수 있습니다"), html);
  });

  test("올리는 중인 칸", () => {
    const html = renderSlots({ mode: "saved", busyCategory: "QUOTE_EXCEL" });
    assert.equal(count(html, "올리는 중…"), 1);
  });
});

describe("새 견적서 — 들고 있다가 [저장] 뒤에 올린다", () => {
  test("🔴 들고 있다고 적는다 — 고른 파일은 [저장]하면 올라간다", () => {
    // 🔴 들고 있는 칸을 2026-12-14 에 엑셀로 옮겼다 — 새 견적서에서는 결재 PDF 를 고를
    //    수 없으므로(칸이 서지 않는다) 들고 있을 수도 없다. 아래 시험이 그것을 따로 잰다.
    const html = renderSlots({ mode: "pending", pending: { QUOTE_EXCEL: { name: "수기.xlsx", size: 2048 } } });
    assert.ok(html.includes("아직 저장 전이라 고른 파일을 들고만 있습니다"), html);
    assert.ok(html.includes("수기.xlsx"), html);
    assert.ok(html.includes("2.0 KB · [저장]하면 올라갑니다"), html);
    assert.ok(html.includes(">다른 파일로<") && html.includes(">빼기<"), html);
    // 아직 서버에 없는 파일이다 — 보기 · 내려받기 · 지우기가 있을 수 없다.
    for (const absent of [">보기<", ">내려받기<", ">지우기<"]) {
      assert.ok(!html.includes(absent), `대기 파일에 '${absent}' 가 있다`);
    }
    // 칸이 하나뿐이고 그 칸은 차 있다 — 빈 칸 안내도 [파일 올리기]도 없다.
    assert.ok(!html.includes("아직 고른 파일이 없습니다."), html);
    assert.equal(count(html, ">파일 올리기<"), 0);
  });

  /**
   * 🔴 **새 견적서에서는 결재 견적서 PDF 를 고를 길이 없다** (2026-12-14). 칸이 서지 않으므로
   * 고르기 단추도 떨구는 자리도 없고, 들고 있다가 [저장] 뒤에 올라가는 일도 없다.
   */
  test("🔴 새 견적서에는 결재 PDF 칸이 아예 없다 — 고를 길도 들고 있을 길도 없다", () => {
    const html = renderSlots({ mode: "pending" });
    assert.ok(!html.includes("결재 견적서 PDF"), "새 견적서에 결재 PDF 칸이 섰다");
    assert.ok(!html.includes('accept=".pdf,application/pdf"'), "결재 PDF 고르기 칸이 있다");
    assert.ok(html.includes("수기 견적서 엑셀"), html);
    assert.equal(count(html, ">파일 올리기<"), 1, "엑셀 칸의 [파일 올리기]는 그대로다");
  });
});

/**
 * ============================================================================
 * 🔴 결재 견적서 PDF — **붙어 있으면 보이고, 비어 있으면 칸 자체가 없다** (2026-12-14)
 * ============================================================================
 * 사용자: 「[결재 견적서 pdf] 칸을 없애줘. 수기 견적서 엑셀만 넣을 꺼야.」 그런데 운영에는
 * 그 분류로 올라간 파일이 **2장** 있었다. 그냥 빼면 그 2장은 디스크와 표에 남은 채 아무
 * 화면에도 뜨지 않는다 — 그래서 **지우는 길을 남긴 채** 새로 올리는 길만 닫았다.
 *
 * 🔵 **빈 표본으로 공짜로 통과하지 않게** 먼저 잰다: 같은 조각이 칸이 서는 장과 서지 않는
 * 장을 둘 다 그린다는 것(아래 첫 시험).
 * ============================================================================
 */
describe("결재 견적서 PDF — 붙어 있을 때만 선다 (2026-12-14)", () => {
  const attached = renderSlots({ mode: "saved", slots: { SIGNED_QUOTE_PDF: PDF_FILE, QUOTE_EXCEL: EXCEL_FILE } });
  const empty = renderSlots({ mode: "saved", slots: { QUOTE_EXCEL: EXCEL_FILE } });

  test("🔵 무엇을 재는가 — 같은 조각이 한쪽은 그리고 한쪽은 안 그린다", () => {
    assert.ok(attached.includes("결재 견적서 PDF"), attached);
    assert.ok(!empty.includes("결재 견적서 PDF"), empty);
    // 두 장 다 엑셀 칸은 그대로다 — 사라진 것이 「구역 전체」가 아니라 그 칸 하나임을 잰다.
    assert.ok(attached.includes("수기 견적서 엑셀") && empty.includes("수기 견적서 엑셀"));
  });

  test("붙어 있는 장 — [보기] · [내려받기] · [지우기]는 그대로, [바꾸기] · [파일 올리기]는 없다", () => {
    assert.ok(attached.includes("DSS 2026-077 결재본.pdf"), attached);
    assert.ok(attached.includes('href="/api/attachments/att-pdf/download?view=full"'), attached);
    assert.ok(attached.includes('href="/api/attachments/att-pdf/download"'), attached);
    assert.ok(attached.includes('aria-label="결재 견적서 PDF 지우기"'), attached);
    assert.ok(!attached.includes('aria-label="결재 견적서 PDF 바꾸기"'), attached);
    assert.ok(!attached.includes('aria-label="결재 견적서 PDF 파일 올리기"'), attached);
    // 차례는 그대로다 — 결재 PDF 칸이 엑셀 칸 앞에 선다.
    assert.ok(attached.indexOf("결재 견적서 PDF") < attached.indexOf("수기 견적서 엑셀"), attached);
    assert.ok(attached.includes("결재 PDF 1개 · 수기 엑셀 1개"), "머리말이 선 칸을 세지 않는다");
  });

  test("🔴 비어 있는 장 — 칸도 머리말의 수도 사라진다(새로 올릴 자리가 없다)", () => {
    assert.ok(!empty.includes('aria-label="결재 견적서 PDF 파일 올리기"'), empty);
    assert.ok(!empty.includes('accept=".pdf,application/pdf"'), empty);
    assert.ok(!empty.includes('data-file-drop="quote-attachment-SIGNED_QUOTE_PDF"'), "떨구는 자리가 남았다");
    assert.equal(empty.includes("결재 PDF 1개"), false, empty);
    assert.ok(empty.includes("수기 엑셀 1개"), empty);
  });
});

describe("엑셀 전용 안내 · 방금 한 일", () => {
  test("안내가 오면 구역 맨 위에 눈에 띄게, 없으면 그리지 않는다", () => {
    const notice = "수기 견적서 엑셀을 붙여 주세요 — 테스트";
    const withNotice = renderSlots({ mode: "saved", notice });
    assert.ok(withNotice.includes(notice), withNotice);
    /**
     * 🔴 2026-12-14 — 빈 장의 첫 칸은 「수기 견적서 엑셀」이다(결재 PDF 칸은 붙어 있을 때만).
     * 🔵 **칸 이름표로 잰다**(`>…<`) — 안내 문장 자체에 그 낱말이 들어 있어서, 글자만 찾으면
     * 안내가 저를 가리키고 이 시험은 늘 통과한다.
     */
    assert.ok(withNotice.indexOf(notice) < withNotice.indexOf(">수기 견적서 엑셀<"), "안내가 칸 아래에 있다");
    assert.ok(withNotice.includes("border-amber-300"), withNotice);
    assert.ok(!renderSlots({ mode: "saved" }).includes("수기 견적서 엑셀을 붙여 주세요"));
  });

  test("방금 한 일의 한 줄", () => {
    const html = renderSlots({ mode: "saved", statusText: "「결재 견적서 PDF」 파일을 올렸습니다." });
    assert.ok(html.includes('role="status"') && html.includes("파일을 올렸습니다."), html);
  });
});

describe("옛 .xls 알림 (2026-12-12) — 막지 않고 미리 알린다", () => {
  const LEGACY_XLS_FILE: QuoteAttachmentSlotFileView = {
    id: "att-xls",
    originalFileName: "DSS 2026-077 수기.xls",
    fileSize: 4096,
    uploadedAt: "2026-12-12T01:00:00.000Z",
    uploadedByName: "홍길동",
  };
  const legacyNotice = <QuoteLegacyXlsNotice text={QUOTE_EXCEL_LEGACY_XLS_NOTICE} />;

  test("🔴 **거절이 아니라 알림이다** — 노랑 · role=status, 빨간 거절 줄이 아니다", () => {
    const html = renderToStaticMarkup(legacyNotice);
    assert.ok(html.includes(QUOTE_EXCEL_LEGACY_XLS_NOTICE), html);
    assert.ok(html.includes('role="status"'), html);
    // 칸의 거절 줄은 빨강 · role="alert" 이다 — 이것이 그 벌을 입으면 사람이 파일을 지운다.
    assert.ok(!html.includes('role="alert"'), html);
    assert.ok(html.includes("border-amber-300") && html.includes("text-amber-900"), html);
    assert.ok(!/text-red-|border-red-/.test(html), html);
  });

  test("🔴 「수기 견적서 엑셀」 칸 안에 한 번만 선다 — 올리기 단추는 그대로다", () => {
    const html = renderSlots({
      mode: "saved",
      slots: { SIGNED_QUOTE_PDF: PDF_FILE, QUOTE_EXCEL: LEGACY_XLS_FILE },
      slotDetails: { QUOTE_EXCEL: legacyNotice },
    });
    assert.equal(count(html, QUOTE_EXCEL_LEGACY_XLS_NOTICE), 1, html);
    assert.ok(html.indexOf("수기 견적서 엑셀") < html.indexOf(QUOTE_EXCEL_LEGACY_XLS_NOTICE), "결재 PDF 칸 쪽에 섰다");
    /**
     * 🔴 **올라간 파일이다** — 이름 · [내려받기] · [바꾸기] · [지우기]가 그대로 있다.
     * 알림만 늘었지 칸이 잠기거나 비지 않았다는 것을 화면에서 잰다.
     */
    assert.ok(html.includes("DSS 2026-077 수기.xls"), html);
    assert.ok(html.includes(">내려받기<") && html.includes(">바꾸기<") && html.includes(">지우기<"), html);
    assert.ok(!html.includes('role="alert"'), html);
  });

  test("🔵 알림이 없으면 그 자리는 엑셀 읽기 알림 그대로다 — .xlsx 장은 안 달라진다", () => {
    const html = renderSlots({
      mode: "saved",
      slots: { QUOTE_EXCEL: EXCEL_FILE },
      slotDetails: { QUOTE_EXCEL: <p>엑셀에서 빈 칸 3개를 채웠습니다</p> },
    });
    assert.ok(html.includes("엑셀에서 빈 칸 3개를 채웠습니다"), html);
    assert.ok(!html.includes("PDF 변환과 금액 자동 읽기"), html);
  });
});

describe("지우기 확인 창", () => {
  test("🔴 첨부 휴지통으로 간다고 말하고, 무엇을 지우는지 보인다", () => {
    const html = renderToStaticMarkup(
      <QuoteAttachmentDeleteDialog
        category="SIGNED_QUOTE_PDF"
        file={PDF_FILE}
        isSubmitting={false}
        error={null}
        onConfirm={() => {}}
        onCancel={() => {}}
      />
    );
    assert.ok(html.includes("「결재 견적서 PDF」 파일을 지우시겠습니까?"), html);
    assert.ok(html.includes("첨부 휴지통으로 옮깁니다"), html);
    assert.ok(html.includes("DSS 2026-077 결재본.pdf"), html);
    assert.ok(html.includes(">취소<") && html.includes(">지우기<"), html);
    /**
     * 🔴 2026-12-14 — **거둔 칸은 돌아올 길이 없다고 적는다.** 그 전 문장(「칸은 비어 새
     * 파일을 올릴 수 있습니다」)은 결재 PDF 에서 거짓이 됐다 — 지우면 칸 자체가 사라진다.
     * 그 말을 그대로 뒀다면 사람은 「다시 올리면 되지」 하고 지운 뒤에야 알게 된다.
     */
    assert.ok(html.includes("지우면 칸 자체가 사라지고 다시 붙일 수 없습니다"), html);
    assert.ok(!html.includes("칸은 비어 새 파일을 올릴 수 있습니다"), html);
  });

  test("🔵 엑셀 칸은 지금 그대로 — 지운 뒤 다시 올릴 수 있다고 적는다", () => {
    const html = renderToStaticMarkup(
      <QuoteAttachmentDeleteDialog
        category="QUOTE_EXCEL"
        file={EXCEL_FILE}
        isSubmitting={false}
        error={null}
        onConfirm={() => {}}
        onCancel={() => {}}
      />
    );
    assert.ok(html.includes("칸은 비어 새 파일을 올릴 수 있습니다"), html);
    assert.ok(!html.includes("다시 붙일 수 없습니다"), html);
  });

  test("옮기는 중 · 실패 문장", () => {
    const html = renderToStaticMarkup(
      <QuoteAttachmentDeleteDialog
        category="QUOTE_EXCEL"
        file={EXCEL_FILE}
        isSubmitting={true}
        error="파일을 찾을 수 없습니다."
        onConfirm={() => {}}
        onCancel={() => {}}
      />
    );
    assert.ok(html.includes("옮기는 중..."), html);
    assert.ok(html.includes("파일을 찾을 수 없습니다."), html);
  });
});

describe("엑셀 전용 스위치 · 줄 비우기 확인", () => {
  test("스위치 — 체크 상태는 부르는 쪽의 값, 무엇이 달라지는지 적는다", () => {
    const on = renderToStaticMarkup(<ExcelOnlySwitch checked={true} disabled={false} onToggle={() => {}} />);
    const off = renderToStaticMarkup(<ExcelOnlySwitch checked={false} disabled={false} onToggle={() => {}} />);
    assert.ok(on.includes('checked=""'), on);
    assert.ok(!off.includes('checked=""'), off);
    assert.ok(on.includes("엑셀 전용 견적서"), on);
    assert.ok(on.includes("공급가액을 직접"), on);
    // 🔴 없어진 [견적서 받기]를 가리키지 않는다(2026-10-06) — 붙인 파일이 곧 그 견적서다.
    assert.ok(on.includes("「수기 견적서 엑셀」 칸에 붙인 파일이 곧 보낸 견적서입니다"), on);
    assert.ok(!on.includes("견적서 받기"), on);
  });

  test("🔴 줄 비우기 확인 — 줄이 있으면 저장이 거절된다고, 무엇을 비우는지, 끄면 돌아온다고", () => {
    const html = renderToStaticMarkup(
      <ExcelOnlyClearLinesDialog
        counts={{ items: 2, workScopeLines: 3, repairTasks: 0 }}
        onConfirm={() => {}}
        onCancel={() => {}}
      />
    );
    assert.ok(html.includes("저장이 거절됩니다"), html);
    assert.ok(html.includes("부품 2줄 · 작업 내역 3줄"), html);
    assert.ok(!html.includes("수리 작업 0건"), "없는 줄을 센다");
    assert.ok(html.includes("비운 줄이 그대로 돌아옵니다"), html);
    assert.ok(html.includes(">줄을 비우고 켜기<") && html.includes(">취소<"), html);
    // 「저장하면 지워집니다」가 아니다 — 서버는 조용히 지우지 않고 거절한다.
    assert.ok(!html.includes("저장하면 품목 · 작업 줄이 지워집니다"), html);
  });
});

describe("목록 표시", () => {
  test("엑셀 전용 · 엑셀 없음 — 경고는 호박색, 설명은 마우스를 올리면", () => {
    const html = renderToStaticMarkup(
      <QuoteFileBadges row={{ isExcelOnly: true, hasSignedPdf: false, hasExcel: false }} />
    );
    assert.ok(html.includes(">엑셀 전용<"), html);
    assert.ok(html.includes(">엑셀 없음<"), html);
    assert.ok(html.includes("border-amber-300"), html);
    assert.ok(html.includes('title="엑셀 전용인데 수기 견적서 엑셀이 붙지 않아'), html);
  });

  test("결재 PDF 있음", () => {
    const html = renderToStaticMarkup(
      <QuoteFileBadges row={{ isExcelOnly: false, hasSignedPdf: true, hasExcel: false }} />
    );
    assert.equal(html.includes(">결재 PDF<"), true, html);
    assert.equal(html.includes("엑셀"), false, html);
  });

  test("붙일 것이 없으면 아무것도 그리지 않는다 — 일반 견적서 줄은 지금 그대로", () => {
    assert.equal(
      renderToStaticMarkup(<QuoteFileBadges row={{ isExcelOnly: false, hasSignedPdf: false, hasExcel: true }} />),
      ""
    );
  });
});
