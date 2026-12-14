import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

/**
 * ============================================================================
 * 견적서 첨부 Q3 — 화면이 조각 · 도우미를 제자리에서 부르는가
 * ============================================================================
 * QuoteEditForm · 견적서 목록 · QuoteAttachmentsSection 은 서버 액션을 부르는 클라이언트
 * 컴포넌트라 이 시험 환경에서 그려 볼 수 없다(`server-only`). 그래서 이웃 시험
 * (quote-list-screen-source.test.ts · quote-edit-work-scope-suppression.test.ts)과 같은 방법으로
 * 원본을 글자로 읽는다. 조각이 무엇을 그리는지는 QuoteAttachmentParts.test.tsx ·
 * quote-print-excel-only.test.tsx 가, 판정 값은 quote-attachment-files.test.ts 가 본다.
 * ============================================================================
 */

const repoUrl = new URL("../../../", import.meta.url);
const read = (relativePath: string) =>
  readFileSync(new URL(relativePath, repoUrl), "utf8").replace(/\r\n/g, "\n");
const flat = (source: string) => source.replace(/\s+/g, " ");
const sliceBetween = (source: string, startMarker: string, endMarker: string) => {
  const start = source.indexOf(startMarker);
  assert.ok(start >= 0, `원본에서 '${startMarker}' 를 찾지 못했다`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `원본에서 '${endMarker}' 를 찾지 못했다`);
  return source.slice(start, end);
};
const indexOrFail = (source: string, marker: string) => {
  const at = source.indexOf(marker);
  assert.ok(at >= 0, `원본에서 '${marker}' 를 찾지 못했다`);
  return at;
};
/** `root` 밑의 화면 원본 전부(시험 파일 제외). 「그 글자가 **여기 말고 또 있나**」를 재는 데 쓴다. */
const sourceFilesUnder = (root: string): string[] =>
  readdirSync(new URL(root, repoUrl), { recursive: true, encoding: "utf8" })
    .map((name) => `${root}/${name.replace(/\\/g, "/")}`)
    .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path));

const form = flat(read("src/components/quotes/QuoteEditForm.tsx"));
/**
 * 🔴 목록은 2026-10-07 부터 **공용 묶음의 한 벌**이다(설계서 G절 조각 4). 이 저장소의
 * 복사본은 지웠고, A/S 에만 있는 조각은 그 화면이 비워 둔 **슬롯**으로 들어간다
 * (QuoteListSlots.tsx). 그래서 둘을 함께 읽는다 — 슬롯을 **채우는 쪽**과 그것을 **표와
 * 카드 두 곳에 거는 쪽**이 갈렸다.
 */
const listScreen = read("vendor/dss-core/src/ui/quotes/QuoteListScreen.tsx");
const listSlots = read("src/components/quotes/QuoteListSlots.tsx");
const printPage = flat(read("src/app/(app)/quotes/[id]/print/page.tsx"));
const editPage = flat(read("src/app/(app)/quotes/[id]/page.tsx"));

describe("수정 화면 — 견적서 파일 두 칸", () => {
  test("🔴 상태는 폼이 부르는 훅에 있다 — 미리보기를 열어도 골라 둔 파일이 살아남게", () => {
    assert.ok(
      form.includes('import QuoteAttachmentsSection, { useQuoteAttachments } from "@/components/quotes/QuoteAttachmentsSection";')
    );
    assert.ok(
      form.includes(
        "const attachments = useQuoteAttachments({ quoteId: savedQuote?.id ?? null, serverSlots: attachmentSlots, onExcelPicked: (file) => handleExcelPicked(file), });"
      ),
      "훅을 폼에서 부르지 않는다"
    );
    // 훅은 미리보기로 갈아 그리는 자리(if (showPreview)) 보다 앞에서 불린다.
    assert.ok(indexOrFail(form, "useQuoteAttachments({") < indexOrFail(form, "if (showPreview) {"));
  });

  test("🔴 구역은 상단 정보 바로 아래 — 부품 구역보다 앞", () => {
    const render =
      "<QuoteAttachmentsSection controller={attachments} isExcelOnly={isExcelOnly} disabled={disabled} excelSlotDetails={excelAutofillPanel} />";
    const at = indexOrFail(form, render);
    assert.ok(indexOrFail(form, "{/* ── 상단 정보") < at, "상단 정보보다 앞에 있다");
    assert.ok(at < indexOrFail(form, "{/* ── O/H 템플릿 부품"), "부품 구역보다 뒤에 있다");
    assert.equal(form.split("<QuoteAttachmentsSection ").length - 1, 1, "구역을 두 번 그린다");
  });

  /**
   * ============================================================================
   * 🔴 **보통 견적서에는 그 구역이 없다** (2026-10-16 사용자 요청)
   * ============================================================================
   * 사용자가 한 말: 「견적서 창에서 [견적서 파일] 구역을 없애줘.」 🔴 **통째로 없애지는
   * 않았다** — 그 안의 「수기 견적서 엑셀」 칸은 **엑셀 전용 견적서에서 고객에게 나가는
   * 견적서 그 자체**라, 없애면 엑셀 전용 견적서를 만들 길이 함께 사라진다. 그래서 범위를
   * 되물어 **「보통 견적서에서만 감춘다」**로 정해졌다(사용자 결정).
   *
   * 🔴 **바꾼 것은 「그리느냐 마느냐」 하나다.** 훅 · 올리기 통로 · 첨부 분류 · 구역 자체는
   *    한 글자도 손대지 않았다 — 되돌리기가 한 줄이어야 한다.
   * ============================================================================
   */
  test("🔴 엑셀 전용일 때만 그린다 — 보통 견적서에서는 조건 하나로 사라진다", () => {
    const gated =
      "{isExcelOnly && ( <QuoteAttachmentsSection controller={attachments} isExcelOnly={isExcelOnly} disabled={disabled} excelSlotDetails={excelAutofillPanel} /> )}";
    assert.ok(form.includes(gated), "구역이 엑셀 전용 조건 안에 있지 않다");
    // 그리는 자리가 하나뿐이라 조건도 하나다 — 두 곳이면 한쪽만 감춰진다.
    assert.equal(form.split("<QuoteAttachmentsSection ").length - 1, 1, "구역을 두 번 그린다");
  });

  test("🔴 안 그리면 **화면에서 그 구역이 사라진다** — 이름표를 내는 길이 하나뿐이다", () => {
    /**
     * 폼은 서버 액션을 부르는 클라이언트 컴포넌트라 이 환경에서 그려 볼 수 없다(머리말).
     * 그래서 「안 그린다」가 곧 「`aria-label="견적서 파일"` 구역이 없다」가 되는 것을
     * **길이 하나뿐임**으로 못 박는다: 폼 → QuoteAttachmentsSection → QuoteAttachmentSlotsView.
     * 🔵 그 구역을 실제로 그려 보는 것은 QuoteAttachmentParts.test.tsx 가 한다.
     */
    const label = 'aria-label="견적서 파일"';
    const holders = sourceFilesUnder("src/components").filter((path) => read(path).includes(label));
    assert.deepEqual(holders, ["src/components/quotes/QuoteAttachmentParts.tsx"], "이름표를 내는 곳이 더 있다");
    const drawers = sourceFilesUnder("src/components").filter((path) =>
      read(path).includes("<QuoteAttachmentSlotsView")
    );
    assert.deepEqual(drawers, ["src/components/quotes/QuoteAttachmentsSection.tsx"], "그 구역을 그리는 곳이 더 있다");
    const users = [...sourceFilesUnder("src/components"), ...sourceFilesUnder("src/app")].filter((path) =>
      read(path).includes("<QuoteAttachmentsSection")
    );
    assert.deepEqual(users, ["src/components/quotes/QuoteEditForm.tsx"], "구역을 그리는 화면이 더 있다");
  });

  test("🔵 엑셀 전용을 켠 화면은 **그대로다** — 두 칸도 차례도 안 건드렸다", () => {
    // 넘기는 값 넷이 그대로다(위 「상단 정보 바로 아래」 시험이 같은 글자를 잰다).
    assert.ok(form.includes("<QuoteAttachmentsSection controller={attachments} isExcelOnly={isExcelOnly}"));
    // 🔴 두 칸과 그 차례는 **첨부 분류**가 쥔다(domain/attachment-category.ts) — 손대지 않았다.
    assert.ok(
      read("src/lib/domain/attachment-category.ts").includes(
        'export const QUOTE_ATTACHMENT_SLOT_CATEGORIES = ["SIGNED_QUOTE_PDF", "QUOTE_EXCEL"] as const'
      ),
      "첨부 칸 둘이 바뀌었다"
    );
    // 🔴 올리기 통로도 그대로다 — 바꾼 것은 그리느냐 마느냐 하나다.
    assert.ok(
      read("src/components/quotes/quote-attachment-upload.ts").includes(
        "quoteAttachmentUploadUrl(quoteId, category, file.name), { method: \"POST\", body: file }"
      ),
      "올리기 통로가 바뀌었다"
    );
  });

  test("수정 화면은 칸을 읽어 폼에 넘긴다 — 견적서를 읽은 뒤에", () => {
    assert.ok(editPage.includes("listQuoteAttachmentSlots(quote.id),"), "칸을 읽지 않는다");
    assert.ok(editPage.includes("attachmentSlots={attachmentSlots}"), "폼에 칸을 넘기지 않는다");
    assert.ok(indexOrFail(editPage, "if (!quote) notFound();") < indexOrFail(editPage, "listQuoteAttachmentSlots(quote.id)"));
  });
});

/**
 * ============================================================================
 * 🔴 결재 견적서 PDF — **새로 올릴 수 없다** (2026-12-14 사용자 결정)
 * ============================================================================
 * 「[결재 견적서 pdf] 칸을 없애줘. 수기 견적서 엑셀만 넣을 꺼야.」 운영에 그 분류의 파일이
 * 2장 있어서 **칸을 지우지 않고** 「붙어 있으면 보이고, 비어 있으면 칸이 안 뜬다」로 정했다.
 *
 * 여기서 재는 것은 **길이 몇 개인가**이다 — 화면이 칸을 고르는 곳 하나 · 떨구기 · 올리기
 * 통로. 그려진 결과는 QuoteAttachmentParts.test.tsx 가, 판정 값은
 * quote-attachment-files.test.ts · attachment-category.test.ts 가 본다.
 * ============================================================================
 */
describe("결재 견적서 PDF — 새로 올리는 길이 없다 (2026-12-14)", () => {
  const parts = read("src/components/quotes/QuoteAttachmentParts.tsx");
  const section = read("src/components/quotes/QuoteAttachmentsSection.tsx");
  const uploadRoute = read("src/app/api/quotes/[id]/attachments/route.ts");
  /** 통로는 **코드만** 본다 — 머리말이 까닭을 적느라 쓴 낱말에 걸리지 않게(이웃 시험과 같다). */
  const routeCode = uploadRoute.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  test("🔴 세울 칸을 고르는 곳은 한 곳 — 화면이 칸 목록을 그대로 그리지 않는다", () => {
    const flatParts = flat(parts);
    assert.ok(flatParts.includes("const shownSlots = quoteAttachmentSlotsToShow(slots);"), "칸을 고르지 않는다");
    assert.ok(flatParts.includes("{shownSlots.map((definition) => ("), "고른 칸을 그리지 않는다");
    assert.ok(!parts.includes("QUOTE_ATTACHMENT_SLOTS"), "있을 수 있는 칸을 그대로 그린다");
    // 머리말 오른쪽의 수도 같은 목록에서 나온다 — 두 벌이면 없는 칸을 가리키는 날이 온다.
    assert.ok(flatParts.includes("{quoteAttachmentSlotsCountText(shownSlots)}"), parts);
  });

  test("🔴 거둔 칸에는 떨구기도 막혀 있다 — 단추만 빼면 그 길로 새 파일이 들어온다", () => {
    assert.ok(flat(parts).includes("disabled={disabled || busy || !uploadable}"), "떨구는 자리가 열려 있다");
  });

  test("🔴 올리기 통로도 거절한다 — 본문을 한 바이트도 받기 전에", () => {
    const rejectAt = indexOrFail(routeCode, "if (isQuoteRetiredSlotCategory(rawCategory)) {");
    assert.ok(
      routeCode.includes('fail(400, "CATEGORY_UPLOAD_RETIRED", QUOTE_RETIRED_SLOT_UPLOAD_MESSAGE)'),
      "거절 문장이 화면과 다른 것이다"
    );
    // 20MB 를 다 받아 놓고 거절하지 않는다 — 본문을 잡는 줄보다 앞이어야 한다.
    assert.ok(rejectAt < indexOrFail(routeCode, "const body = request.body;"), "본문을 받은 뒤에 거절한다");
    assert.ok(rejectAt < indexOrFail(routeCode, "storage.writeTemp(body"), "파일을 다 받은 뒤에 거절한다");
  });

  test("🔴 지우는 길은 막지 않았다 — 운영에 붙어 있는 2장을 치워야 한다", () => {
    // 지우기는 서버 액션 하나이고, 어느 칸인지 가리지 않는다.
    assert.ok(
      flat(section).includes("await softDeleteAttachmentAction({ attachmentId: file.id, quoteId: quoteId ?? undefined });"),
      "지우기 액션을 부르지 않는다"
    );
    assert.ok(!section.includes("isQuoteRetiredSlotCategory"), "지우기 쪽에 칸을 가리는 조건이 생겼다");
    const action = read("src/lib/server/actions/attachments.ts");
    for (const marker of ["QUOTE_RETIRED", "isQuoteRetiredSlotCategory"]) {
      assert.equal(action.includes(marker), false, `첨부 지우기 액션에 ${marker} 가 섞였다`);
    }
  });
});

describe("새 견적서 — [저장] 뒤에 파일을 올린다", () => {
  const submit = sliceBetween(form, "async function handleSubmit(", "const disabled = isSubmitting || isConflict;");

  test("🔴 이 화면에서 만든 장도 다음 [저장]은 고치기다 — 두 장이 생기지 않게", () => {
    assert.ok(
      submit.includes(
        "const result = savedQuote ? await updateQuoteAction({ id: savedQuote.id, expectedVersion: savedQuote.version, fields }) : await createQuoteAction({ fields });"
      ),
      "저장된 장 판단이 savedQuote 가 아니다"
    );
    assert.ok(form.includes("const savedQuote = quote ? { id: quote.id, version: quote.version } : createdQuote;"));
  });

  test("🔴 만든 장을 기억한 뒤 올리고, 하나라도 못 올리면 목록으로 넘기지 않는다", () => {
    const remember = indexOrFail(submit, "setCreatedQuote({ id: result.id, version: result.version });");
    const upload = indexOrFail(submit, "await attachments.uploadQueuedAfterCreate(result.id,");
    const failed = indexOrFail(submit, "if (upload.failures.length > 0) {");
    const popup = indexOrFail(submit, 'showSavePopup({ message: "견적서를 등록했습니다."');
    assert.ok(remember < upload && upload < failed && failed < popup, "차례가 틀렸다");
    const failureBranch = sliceBetween(submit, "if (upload.failures.length > 0) {", "}");
    assert.ok(failureBranch.includes("createdWithAttachmentFailuresText(upload.total, upload.failures)"), failureBranch);
    assert.ok(failureBranch.includes("return;"), "실패해도 팝업으로 넘어간다");
    // 고치기 저장은 올리기를 거치지 않는다 — 파일은 칸에서 곧바로 반영된다.
    assert.ok(indexOrFail(submit, "if (savedQuote) {") < upload);
  });

  test("못 올렸을 때 안내 곁에 [목록으로] — 견적서는 이미 저장됐다", () => {
    const notice = sliceBetween(form, "{attachmentNotice && (", "</div> )}");
    assert.ok(notice.includes("{createdQuote && !isSubmitting && ("), notice);
    /**
     * 🔵 2026-11-01 에 **나가는 문이 하나로 모였다** — 그냥 미는 대신 「저장 안 된 고침이
     * 있으면 묻는」 문을 지난다(common/useUnsavedLeaveGuard.ts). 가는 곳은 그대로
     * `returnHref ?? "/quotes"` 다 — 주소는 그 훅에 넘겨 둔다.
     * 🔴 여기서 못 박던 것(저장은 끝났고 **이 단추로 목록에 간다**)은 그대로다.
     */
    assert.ok(notice.includes("onClick={leaveGuard.requestLeave}"), notice);
    assert.ok(
      form.includes('leaveHref: returnHref ?? "/quotes",'),
      "나갈 주소가 훅에 안 넘어간다"
    );
  });
});

describe("엑셀 전용 스위치", () => {
  test("스위치는 상단 정보 안에, 켜면 공급가액 칸(콤마 칸)", () => {
    const top = sliceBetween(form, "{/* ── 상단 정보", "<QuoteAttachmentsSection ");
    assert.ok(top.includes("<ExcelOnlySwitch checked={isExcelOnly} disabled={disabled} onToggle={(next) => toggleExcelOnly(next)} />"));
    assert.ok(top.includes('label="공급가액(부가세 별도)"'), top);
    assert.ok(top.includes("<AmountInput value={manualSupplyAmount} onValueChange={setManualSupplyAmount}"), top);
  });

  test("🔴 켜고 끄는 판정은 도메인 도우미 한 곳 — 줄이 있으면 묻고, 끄면 돌려놓는다", () => {
    assert.ok(form.includes("const plan = planExcelOnlyToggle<ExcelOnlyLines>({"), "판정을 도우미에 맡기지 않는다");
    assert.ok(form.includes("current: { items, scopeLines, scopeTouched, taskQuantities },"));
    assert.ok(form.includes("<ExcelOnlyClearLinesDialog counts={clearLinesAsk} onConfirm={() => toggleExcelOnly(true, true)}"));
    // 정의 하나 · 스위치 하나 · 확인 창 하나 — 그 밖에서 켜고 끄면 판정을 건너뛴다.
    assert.equal(form.split("toggleExcelOnly(").length - 1, 3, "정의 · 스위치 · 확인 말고 부르는 곳이 생겼다");
  });

  test("🔴 켜면 부품 · 작업 구역을 접는다 — 합계 앞에서 조건이 닫힌다", () => {
    const open = indexOrFail(form, "{isExcelOnly ? (");
    assert.ok(open < indexOrFail(form, "{/* ── O/H 템플릿 부품"), "접는 조건이 부품 구역보다 뒤다");
    const close = indexOrFail(form, "</section> </> )} {/* ── 합계 미리보기");
    assert.ok(close > indexOrFail(form, "{QUOTE_WORK_SCOPE_SECTIONS.map((section) => {"), "작업 내역이 조건 밖이다");
    assert.ok(close > indexOrFail(form, "<AmountInput value={workCost} onValueChange={setWorkCost}"), "작업비가 조건 밖이다");
  });

  test("🔴 엑셀 전용일 때 종류를 바꿔도 줄이 몰래 생기지 않는다", () => {
    // 종류 select 의 onChange 는 changeKind 하나를 부른다 — 엑셀 자동 채우기의 [엑셀 값으로 바꾸기]도
    // 같은 함수라(견적서 ①b) 차례는 그 함수 안에서 본다.
    const kindSelect = sliceBetween(form, 'label="견적서 종류"', "</select>");
    assert.ok(kindSelect.includes("onChange={(e) => changeKind(e.target.value as QuoteKind)}"), kindSelect);
    const changeKind = sliceBetween(form, "function changeKind(", "function editCustomerName(");
    const guard = indexOrFail(changeKind, "if (!isExcelOnly) {");
    assert.ok(guard < indexOrFail(changeKind, "applyOverhaulRule(next, laborKind);"));
    assert.ok(guard < indexOrFail(changeKind, "fillScopeFromTemplate(next, laborKind);"));
  });

  test("저장은 켜져 있을 때만 공급가액을 보낸다", () => {
    const collect = sliceBetween(form, "function collectFields(): QuoteComparableFields {", "async function handleSubmit(");
    assert.ok(collect.includes("isExcelOnly, manualSupplyAmount: isExcelOnly ? manualSupplyAmount : null,"), collect);
  });

  test("🔴 합계 미리보기는 서버와 같은 함수(quoteSupplyAmountOf) — 옛 셈법을 따로 부르지 않는다", () => {
    assert.ok(form.includes("quoteSupplyAmountOf({ isExcelOnly, manualSupplyAmount,"), "합계가 quoteSupplyAmountOf 가 아니다");
    assert.ok(!form.includes("sumQuoteSupplyAmount"), "편집 화면이 옛 셈법을 부른다");
    assert.ok(!read("src/components/quotes/QuotePrintView.tsx").includes("sumQuoteSupplyAmount"), "미리보기가 옛 셈법을 부른다");
    assert.ok(form.includes("{formatMaybeAmount(supplyAmount)}"), "금액을 모르면 「—」로 그리지 않는다");
  });

  test("겹쳐 뜬 미리보기에도 엑셀 전용 · 결재 PDF 를 넘긴다", () => {
    const preview = sliceBetween(form, "<QuotePrintView", "quoteNumber,");
    assert.ok(preview.includes("signedPdf={attachments.signedPdfForPreview}"), preview);
    assert.ok(preview.includes("hasExcel={attachments.excelAttachedOrQueued}"), preview);
    assert.ok(preview.includes("isExcelOnly, manualSupplyAmount: isExcelOnly ? orNull(manualSupplyAmount) : null,"), preview);
  });
});

describe("목록 — 표와 카드 두 곳 모두", () => {
  const table = flat(sliceBetween(listScreen, "function QuoteTable(", "function QuoteCardList("));
  const cards = flat(sliceBetween(listScreen, "function QuoteCardList(", "function SummaryLine("));

  test("🔴 표시 조각을 표와 카드 모두 같은 줄 값으로 부른다 — 창 폭에 따라 달라지지 않게", () => {
    // 🔴 조각을 **고르는 곳은 한 곳**(슬롯)이고, 화면이 그 한 자리를 두 곳에 건다.
    //    그래서 「한쪽만 바뀌는」 고장이 애초에 생기지 않는다 — 그래도 둘 다 잰다.
    assert.ok(
      flat(listSlots).includes("renderFileBadges={(row) => <QuoteFileBadges row={row} />}"),
      "목록이 표시 조각을 슬롯에 걸지 않는다"
    );
    assert.ok(table.includes("{renderFileBadges?.(row)}"), "표에 표시가 없다");
    assert.ok(cards.includes("{renderFileBadges?.(row)}"), "카드에 표시가 없다");
  });

  test("금액 옆 괄호도 두 곳 모두 같은 도우미", () => {
    assert.ok(table.includes("({quoteListAmountNote(row)})"), table);
    assert.ok(cards.includes("({quoteListAmountNote(row)} · 부가세 별도)"), cards);
    assert.ok(!listScreen.includes("{row.itemCount}품목"), "옛 품목 괄호가 남았다");
  });
});

describe("미리보기 화면 — 엑셀 전용 장만 칸을 읽는다", () => {
  test("🔴 일반 견적서는 조회가 늘지 않는다", () => {
    assert.ok(
      printPage.includes("quote.isExcelOnly ? listQuoteAttachmentSlots(quote.id) : Promise.resolve(null),"),
      "엑셀 전용이 아닌 장도 칸을 읽는다"
    );
    assert.ok(printPage.includes("signedPdf={excelOnly?.signedPdf ?? null}"), printPage);
    assert.ok(printPage.includes("hasExcel={excelOnly?.hasExcel}"), printPage);
  });
});

describe("시험할 수 있는 조각은 서버 사슬을 부르지 않는다", () => {
  test("🔴 서버 액션을 부르는 것은 QuoteAttachmentsSection 하나다", () => {
    for (const path of [
      "src/components/quotes/QuoteAttachmentParts.tsx",
      "src/components/quotes/quote-attachment-files.ts",
      "src/components/quotes/quote-attachment-upload.ts",
    ]) {
      const source = read(path);
      assert.ok(!source.includes("@/lib/server/"), `${path} 가 서버 액션을 부른다`);
      assert.ok(!source.includes('"server-only"'), `${path} 가 server-only 를 부른다`);
      // 서버 조회 파일에서는 타입만 가져온다(지워지는 import).
      assert.ok(!/import \{[^}]*\} from "@\/lib\/db\//.test(source), `${path} 가 DB 조회를 값으로 부른다`);
    }
    assert.ok(read("src/components/quotes/QuoteAttachmentsSection.tsx").includes("softDeleteAttachmentAction"));
  });
});
