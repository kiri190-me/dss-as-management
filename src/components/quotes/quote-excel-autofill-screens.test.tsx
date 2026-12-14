import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { QuoteAttachmentSlotsView, QuoteExcelAutofillNotice } from "./QuoteAttachmentParts";
import type { QuoteExcelFieldChange } from "./quote-excel-autofill";
import type { QuoteIssueNoticeLine } from "./quote-issue-messages";

/**
 * ============================================================================
 * 수기 견적서 엑셀로 칸 채우기 — 화면이 규칙을 제자리에서 부르는가 (견적서 ①b)
 * ============================================================================
 * QuoteEditForm · QuoteAttachmentsSection 은 서버 액션을 부르는 클라이언트 컴포넌트라 이 시험
 * 환경에서 그려 볼 수 없다(`server-only`). 그래서 이웃 시험(quote-attachment-screens.test.ts ·
 * quote-new-start.test.ts)과 같은 방법으로 원본을 글자로 읽는다. 알림 조각은 따로 그려 본다.
 * 계획 · 문장의 값은 quote-excel-autofill.test.ts, 읽기 클라이언트 · 「마지막 파일만」은
 * quote-excel-parse.test.ts 가 본다.
 *
 * 불변식 넷: (a) 읽기가 실패해도 붙이기는 그대로 (b) 사람이 적은 값을 말없이 덮지 않는다
 * (c) 종류 변경은 한 길 (d) 엑셀 전용이 아니면 아무 일도 없다.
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
const count = (source: string, needle: string) => source.split(needle).length - 1;

const form = flat(read("src/components/quotes/QuoteEditForm.tsx"));
const section = flat(read("src/components/quotes/QuoteAttachmentsSection.tsx"));

describe("훅 — 「수기 견적서 엑셀」을 고른 순간을 폼에 알린다", () => {
  const pick = sliceBetween(section, "function pickFile(", "function retry(");

  test("🔴 (a) 붙이기를 시작한 **뒤에** 알린다 — 새 견적서(들고 있기) · 수정 화면(곧바로 올리기) 모두", () => {
    const notify = indexOrFail(pick, 'if (category === "QUOTE_EXCEL") onExcelPicked?.(file);');
    assert.ok(indexOrFail(pick, "setPending((prev) => withPendingQuoteAttachment(prev, category, file));") < notify);
    assert.ok(indexOrFail(pick, "void uploadNow(quoteId, category, file);") < notify);
    // 돌아가는 곳은 형식 · 크기 거절 하나뿐이다 — 새 견적서 갈래가 알리기 전에 돌아가지 않는다.
    assert.equal(count(pick, "return;"), 1, pick);
    assert.ok(pick.indexOf("return;", indexOrFail(pick, "if (rejection !== null) {")) < notify, "거절된 파일도 읽는다");
  });

  test("🔴 결재 PDF 칸은 알리지 않는다 — 알리는 곳은 한 곳, 그 칸의 조건 안이다", () => {
    assert.equal(count(section, "onExcelPicked?.("), 1, "알리는 곳이 둘이다");
    for (const [start, end] of [
      ["async function uploadNow(", "function pickFile("],
      ["function retry(", "function clearPending("],
      ["async function uploadQueuedAfterCreate(", "function reloadAfterIssue("],
    ]) {
      const body = sliceBetween(section, start, end);
      assert.ok(!body.includes("onExcelPicked"), `${start} 가 읽기를 부른다([다시 올리기] · 저장 뒤 올리기는 다시 읽지 않는다)`);
    }
  });

  test("엑셀 읽기 알림은 「수기 견적서 엑셀」 칸에만 붙는다", () => {
    /**
     * 🔴 2026-12-12 부터 그 자리에 **갈래가 하나 생겼다** — 옛 `.xls` 면 읽기 알림 대신 옛
     * `.xls` 알림을 세운다(quote-attachment-files.test.ts 의 「옛 .xls 알림」 · 아래 시험).
     * 재는 것은 그대로다: `slotDetails` 의 열쇠가 **QUOTE_EXCEL 하나뿐**이라는 것 — 어느
     * 갈래로 가든 결재 PDF 칸에는 아무것도 붙지 않는다.
     */
    assert.ok(
      section.includes(
        "slotDetails={{ QUOTE_EXCEL: controller.legacyXlsNotice !== null ? ( <QuoteLegacyXlsNotice text={controller.legacyXlsNotice} /> ) : ( excelSlotDetails ), }}"
      ),
      section
    );
  });

  test("🔴 옛 .xls 면 읽기 알림을 **대신한다** — 같은 말이 두 번 서지 않게", () => {
    /**
     * `.xls` 일 때 읽기 알림이 내는 줄은 「옛 엑셀 형식이라 칸을 채우지 못했습니다 — …」
     * 하나뿐이다(quote-excel-autofill.ts 의 XLS_LEGACY 갈래). 그것과 옛 `.xls` 알림을
     * 나란히 세우면 한 사람 눈에 **두 가지 문제**로 보인다 — 그래서 둘 중 하나만 선다.
     */
    // 끝 표시는 그 조각 **다음**에 오는 JSX 다 — `/>` 로 자르면 알림 조각 자체에서 끊긴다.
    const slot = sliceBetween(section, "slotDetails={{", "{controller.deleteTarget");
    assert.ok(slot.includes("? ( <QuoteLegacyXlsNotice"), slot);
    assert.ok(slot.includes(": ( excelSlotDetails )"), slot);
    // 🔵 「대신」이지 「나란히」가 아니다 — 둘을 같은 조각(fragment)에 담지 않았다.
    assert.ok(!/<>|React\.Fragment/.test(slot), slot);
  });
});

describe("🔴 (d) 폼 — 엑셀 전용 장만 읽는다", () => {
  test("훅에 알림을 걸고, 엑셀 전용이 아니면 곧바로 돌아간다", () => {
    assert.ok(form.includes("onExcelPicked: (file) => handleExcelPicked(file),"));
    const handler = sliceBetween(form, "function handleExcelPicked(file: File) {", "async function readPickedExcel(");
    assert.ok(indexOrFail(handler, "if (!isExcelOnly) return;") < indexOrFail(handler, "void readPickedExcel(file);"), handler);
    assert.equal(count(form, "readPickedExcel("), 2, "정의 · 부르는 곳 하나 말고 읽는 곳이 생겼다");
    /**
     * 🔴 **2026-12-13 부터 읽개를 부르는 곳이 둘이다** — ① 첫 읽기(그 파일에 어떤 시트가
     * 들었는지는 읽어 봐야 안다) ② 그 장의 **종류에 맞는 탭**으로 맞춰 읽는 한 번
     * (readQuoteKindSheet). 🔵 세는 수를 늘린 만큼 **그 둘 밖에서는 못 부르게** 함께 못 박는다 —
     * 읽는 입구가 또 생기면 거기만 탭을 안 맞추는 날이 온다.
     */
    assert.equal(count(form, "excelReader.read("), 2);
    const reading = sliceBetween(form, "async function readPickedExcel(file: File) {", "function applyExcelValue(");
    assert.equal(count(reading, "excelReader.read("), 2, "읽개를 그 두 함수 밖에서 부른다");
  });

  test("끄면 읽던 결과를 버리고 알림을 걷는다 · 알림과 다른 칸 목록은 엑셀 전용일 때만", () => {
    const toggle = sliceBetween(form, "function toggleExcelOnly(", "function handleExcelPicked(");
    assert.ok(toggle.includes("if (!plan.isExcelOnly) { excelReader.cancel(); setExcelAutofill(null); }"), toggle);
    assert.ok(form.includes("const excelAutofillPanel = isExcelOnly && excelAutofill !== null ? ("), "엑셀 전용이 아니어도 알림을 그린다");
    assert.ok(
      form.includes(
        'const excelConflicts = isExcelOnly && excelAutofill?.status === "read" ? planQuoteExcelAutofill(excelFormValues, excelAutofill.fields, { isExcelOnly }).conflicts : [];'
      ),
      "다른 칸 목록을 지금 값으로 뽑지 않는다"
    );
    assert.ok(
      form.includes(
        "<QuoteAttachmentsSection controller={attachments} isExcelOnly={isExcelOnly} disabled={disabled} excelSlotDetails={excelAutofillPanel} />"
      )
    );
  });
});

describe("🔴 (b) 두 번 고르면 마지막 결과만 · 결과가 온 순간에는 빈 칸만 채운다", () => {
  const readFn = sliceBetween(form, "async function readPickedExcel(file: File) {", "function applyExcelValue(");

  test("늦게 온 옛 결과(null)는 칸을 건드리기 전에 버린다", () => {
    assert.ok(form.includes("const [excelReader] = useState(() => createLatestQuoteExcelReader());"));
    // 🔴 2026-12-13 — 읽기가 **두 번**이라 버리는 자리도 둘이다. 첫 읽기가 null 이면 둘째를
    //    시작하지도 않고, 둘째가 null 이면 칸을 건드리기 전에 버린다.
    const firstRead = indexOrFail(readFn, "const first = await excelReader.read(file, { sheetIndex });");
    const dropFirst = indexOrFail(readFn, "if (first === null) return;");
    const discard = indexOrFail(readFn, "if (result === null) return;");
    assert.ok(firstRead < dropFirst, readFn);
    assert.ok(dropFirst < indexOrFail(readFn, "await readQuoteKindSheet(file, first)"), readFn);
    assert.ok(indexOrFail(readFn, "await readQuoteKindSheet(file, first)") < discard, readFn);
    assert.ok(discard < indexOrFail(readFn, "applyExcelValue(change)"));
    assert.ok(discard < indexOrFail(readFn, 'setExcelAutofill({ status: "failed"'));
    assert.ok(discard < indexOrFail(readFn, 'setExcelAutofill({ status: "read"'));
  });

  test("채우는 것은 계획의 fills · overwrites 뿐 — 고른 때가 아니라 마지막으로 그린 폼 값과 견준다", () => {
    assert.ok(
      readFn.includes("const plan = planQuoteExcelAutofill(latestExcelFormValues.current, result.fields, { isExcelOnly });"),
      readFn
    );
    assert.ok(readFn.includes("for (const change of plan.fills) applyExcelValue(change);"), readFn);
    assert.ok(!readFn.includes("plan.conflicts.forEach") && !readFn.includes("of plan.conflicts)"), "다른 칸을 말없이 덮는다");
    assert.ok(form.includes("useEffect(() => { latestExcelFormValues.current = excelFormValues; });"));
    // 지금 값에는 채울 칸이 모두 있다 — 이름은 폼 상태 그대로.
    const values = sliceBetween(form, "const excelFormValues: QuoteExcelFormValues = quoteExcelPlanFormValues(", ");");
    for (const name of [
      "kind",
      "quoteNumber",
      "quoteDate",
      "customerNameText",
      "subject",
      "modelNameText",
      "lotNumberText",
      "serialNumberText",
      "validity",
      "delivery",
      "payment",
      "manualSupplyAmount",
    ]) {
      assert.ok(values.includes(` ${name},`), `${name} 가 없다`);
    }
    assert.ok(!values.includes("faultDescriptionText"), "신고증상을 채운다");
  });

  /**
   * 🔴 엑셀 전용 장의 공급가액은 적혀 있어도 엑셀 값으로 바꾼다(2026-12-11 사용자 요청).
   * 무엇이 바뀔지는 quote-excel-autofill.test.ts 가 값으로 재고, 여기서는 폼이 그 결과를
   * **빈 칸 채우기와 같은 길로 넣고 · 사람에게 알리는가**를 본다.
   */
  test("🔴 바꿀 칸(overwrites)도 같은 applyExcelValue 를 타고, 바꿨다는 사실이 알림에 실린다", () => {
    assert.ok(readFn.includes("for (const change of plan.overwrites) applyExcelValue(change);"), readFn);
    assert.ok(readFn.includes("overwritten: plan.overwrites.map((change) => change.field),"), readFn);
    // 읽은 칸 수에도 들어간다 — 빠지면 공급가액만 바뀐 장이 「읽은 값이 없다」로 보인다.
    assert.ok(
      readFn.includes("readCount: plan.fills.length + plan.overwrites.length + plan.conflicts.length + plan.unchanged.length,"),
      readFn
    );
    const lines = sliceBetween(form, "const excelAutofillLines =", "const excelAutofillPanel =");
    assert.ok(lines.includes("overwritten: excelAutofill.overwritten,"), lines);
  });
});

/**
 * ============================================================================
 * [새 견적서] 팝업이 건네준 엑셀 — 상자를 꺼내 **사람이 고른 것과 같은 길**에 태운다 (견적서 ⑤b)
 * ============================================================================
 * 상자와 그 규칙은 new-quote-excel-handoff.ts · new-quote-excel-sheets.ts 에 있고 값으로
 * 시험한다(new-quote-excel-sheets.test.ts · NewQuoteDialog.test.tsx). 여기서는 폼이 그것을
 * 제자리에서 부르는가만 원본으로 본다.
 * ============================================================================
 */
describe("🔴 (e) 인계 상자 — 비어도 망가지지 않고, 꺼낸 파일은 엑셀 칸의 그 길로 간다", () => {
  const effect = sliceBetween(form, "const didTakeExcelHandoff = useRef(false);", "function addUsedParts(");

  test("🔴 상자가 비어 있으면 곧바로 돌아간다 — 그때 폼은 지금까지와 똑같다", () => {
    const take = indexOrFail(effect, "const handoff = takeNewQuoteExcelHandoff();");
    assert.ok(take < indexOrFail(effect, "if (handoff === null) return;"), effect);
    assert.ok(
      indexOrFail(effect, "if (handoff === null) return;") < indexOrFail(effect, 'attachments.pickFile("QUOTE_EXCEL", handoff.file);'),
      "상자가 비었는데 칸을 건드린다"
    );
    // 새 견적서에서만 꺼낸다 — 고치기 화면은 상자를 건드리지 않는다.
    assert.ok(indexOrFail(effect, "if (quote !== null) return;") < take, effect);
  });

  test("🔴 꺼낸 파일은 사람이 칸에 고른 것과 **같은 길**(pickFile)을 탄다 — 붙이기도 읽기도 그 한 길이다", () => {
    assert.equal(count(form, "takeNewQuoteExcelHandoff()"), 1, "상자를 꺼내는 곳이 둘이다");
    assert.equal(count(form, 'attachments.pickFile("QUOTE_EXCEL"'), 1);
    // 폼이 읽기를 따로 부르지 않는다 — pickFile 이 훅을 지나 handleExcelPicked 를 부른다.
    assert.equal(count(form, "readPickedExcel("), 2, "상자 때문에 읽는 곳이 하나 늘었다");
  });

  test("🔴 팝업이 고른 시트 차례는 **첫 읽기 한 번**만 쓰고 비운다", () => {
    const readFn = sliceBetween(form, "async function readPickedExcel(file: File) {", "function applyExcelValue(");
    assert.ok(
      indexOrFail(readFn, "const sheetIndex = handoffSheetIndex.current; handoffSheetIndex.current = undefined;") <
        indexOrFail(readFn, "const first = await excelReader.read(file, { sheetIndex });"),
      readFn
    );
    assert.equal(count(form, "handoffSheetIndex.current ="), 2, "시트 차례를 쓰는 곳이 담기 · 비우기 둘이 아니다");
    assert.ok(effect.includes("handoffSheetIndex.current = handoff.sheetIndex ?? undefined;"), effect);
  });
});

/**
 * ============================================================================
 * 🔴 (f) 읽는 탭과 PDF 탭이 같아야 한다 — 수정 화면도 그 종류의 탭을 읽는다 (2026-12-13)
 * ============================================================================
 * [새 견적서] 팝업으로 들어온 첫 읽기는 팝업이 골라 둔 탭을 싣고 오지만(위 (e)), **저장된
 * 견적서를 열어 칸에 직접 붙이는 길**에는 그 값이 없어 통로가 혼자 골랐다 — 대개 그 파일의
 * 활성 탭이다. 그런데 꽂는 사본은 **종류에 맞는 탭**을 활성으로 세워 들어가고(server/
 * services/quote-issue.ts 의 withQuoteKindSheetActive) 도우미는 활성 탭만 PDF 로 낸다.
 * 🔴 그래서 **폼에 보이는 금액과 고객이 받는 금액이 갈렸다.**
 *
 * 무엇을 고르는지는 new-quote-excel-sheets.test.ts 가, 알림 문장은 quote-excel-autofill.test.ts
 * 가 값으로 잰다. 여기서는 폼이 **그 한 규칙을 제자리에서 부르는가**를 원본으로 본다.
 * ============================================================================
 */
describe("🔴 (f) 수정 화면도 그 장의 종류에 맞는 탭을 읽는다", () => {
  const readFn = sliceBetween(form, "async function readPickedExcel(file: File) {", "function applyExcelValue(");
  const kindRead = sliceBetween(form, "async function readQuoteKindSheet(", "function applyExcelValue(");

  test("🔴 탭을 고르는 자는 **그 함수 하나**다 — 폼이 시트 → 종류 표를 따로 적지 않는다", () => {
    assert.ok(
      kindRead.includes("const index = quoteExcelSheetIndexForKind(first.sheets, latestExcelFormValues.current.kind);"),
      kindRead
    );
    // 🔴 표를 베끼면 양식이 느는 날 한쪽만 고쳐지고, 그때 틀린 장이 고객에게 나간다.
    assert.equal(count(form, "QUOTE_EXCEL_SHEET_FORM_KINDS"), 0, "폼이 시트 → 종류 표를 따로 본다");
    // 부르는 곳은 둘 — 읽을 탭 고르기 하나, 알림에 적을 탭 이름 뽑기 하나.
    assert.equal(count(form, "quoteExcelSheetIndexForKind("), 2, "탭을 고르는 곳이 또 생겼다");
  });

  test("🔴 고를 탭이 없거나 이미 그 탭이면 **다시 읽지 않는다** — 팝업 길의 요청 수가 그대로다", () => {
    assert.ok(kindRead.includes("if (index === null || index === first.sheetIndex) return first;"), kindRead);
    assert.ok(kindRead.includes("return excelReader.read(file, { sheetIndex: index });"), kindRead);
  });

  test("🔴 다시 읽기가 실패하면 그 실패를 보인다 — 첫 읽기의 값으로 물러나지 않는다", () => {
    assert.ok(
      readFn.includes("fields: result.fields, sheets: result.sheets, sheetIndex: result.sheetIndex,"),
      readFn
    );
    // 🔴 `first` 의 값은 **시트 목록과 차례를 보는 데만** 쓴다 — 칸에 넣는 값은 늘 `result` 다.
    assert.ok(!readFn.includes("first.fields"), "틀린 탭의 값이 칸에 들어갈 수 있다");
    assert.ok(!readFn.includes("first.warnings"), "틀린 탭의 경고를 보인다");
  });

  test("🔴 알림이 **어느 탭으로 채웠는지** 말한다 — 두 이름을 그릴 때마다 지금 종류로 뽑는다", () => {
    const notice = sliceBetween(form, "const excelReadSheet =", "const excelAutofillPanel =");
    assert.ok(notice.includes("quoteExcelSheetNameAt(excelAutofill.sheets, excelAutofill.sheetIndex)"), notice);
    assert.ok(notice.includes("quoteExcelSheetIndexForKind(excelAutofill.sheets, kind)"), notice);
    // 🔴 **지금 그리는 종류**를 넘긴다 — 읽을 때의 종류를 넣어 두면 종류를 바꿔도 줄이 안 바뀐다.
    assert.ok(notice.includes("return { readName, kindName, kind };"), notice);
    assert.ok(notice.includes("sheet: excelReadSheet,"), notice);
    // 읽은 탭의 이름을 모르면 아무 말도 하지 않는다(탭 이름을 지어내지 않는다).
    assert.ok(notice.includes("if (readName === null) return null;"), notice);
  });
});

describe("🔴 (c) 종류 변경은 한 길 — select 와 [엑셀 값으로 바꾸기]가 changeKind 를 부른다", () => {
  test("select 의 onChange 는 changeKind 하나, 종류를 바꾸는 곳은 changeKind 안 하나", () => {
    const kindSelect = sliceBetween(form, 'label="견적서 종류"', "</select>");
    assert.ok(kindSelect.includes("onChange={(e) => changeKind(e.target.value as QuoteKind)}"), kindSelect);
    const changeKind = sliceBetween(form, "function changeKind(", "function editCustomerName(");
    const guard = indexOrFail(changeKind, "if (!isExcelOnly) {");
    assert.ok(indexOrFail(changeKind, "setKind(next);") < guard);
    assert.ok(guard < indexOrFail(changeKind, "applyOverhaulRule(next, laborKind);"));
    assert.ok(guard < indexOrFail(changeKind, "fillScopeFromTemplate(next, laborKind);"));
    assert.equal(count(form, "setKind("), 1, "종류를 changeKind 밖에서 바꾼다");
    assert.equal(count(form, "changeKind("), 3, "정의 · select · 엑셀 값 넣기 말고 부르는 곳이 생겼다");
  });

  test("엑셀 값 넣기의 종류 칸은 changeKind, 공급처는 칸에 치는 것과 같은 editCustomerName", () => {
    const apply = sliceBetween(form, "function applyExcelValue(", "function collectFields(): QuoteComparableFields {");
    assert.ok(apply.includes("if (next) changeKind(next);"), apply);
    assert.ok(apply.includes("customerNameText: editCustomerName,"), apply);
    assert.ok(apply.includes("manualSupplyAmount: setManualSupplyAmount,"), apply);
    const customerInput = sliceBetween(form, 'label="공급처"', "</Field>");
    assert.ok(customerInput.includes("onChange={(e) => editCustomerName(e.target.value)}"), customerInput);
    const edit = sliceBetween(form, "function editCustomerName(", "function toggleCustomerCreateNew(");
    /* 🔴 **2026-11-06 에 이 함수의 속이 바뀌었다** — 전에는 글자를 고치면 무조건 연결을
       끊었고(`setCustomerNameText(value); setCustomerId(null);`), 이제는 고르개의 규칙이
       다시 재어 **정확히 맞으면 붙고 아니면 풀린다**(components/quotes/quote-customer-pick.ts).
       여기서 재는 것은 지금까지와 같다: 엑셀 값 넣기가 **칸에 치는 그 길 하나**를 탄다는 것.
       무엇이 붙고 무엇이 안 붙는가는 quote-customer-pick.test.ts 가 값으로 잰다. */
    assert.ok(edit.includes("applyCustomerPick(quoteCustomerNameEditPatch(value, customerOptions));"), edit);
  });

  test("다른 칸 목록의 단추도 같은 applyExcelValue 를 부른다", () => {
    const panel = sliceBetween(form, "const excelAutofillPanel =", ") : null;");
    assert.ok(panel.includes("onReplace={(change) => applyExcelValue(change)}"), panel);
    assert.ok(panel.includes("onReplaceAll={() => excelConflicts.forEach((change) => applyExcelValue(change))}"), panel);
    assert.ok(panel.includes("disabled={disabled}"), panel);
  });
});

describe("🔴 발행일자의 「손댐」 — 새 견적서에서 손대지 않은 기본값만 빈 칸처럼 (2026-09-16 사용자 결정)", () => {
  test("계획에 넘기는 폼 값은 저장 전 · 손대지 않음일 때만 날짜를 비운다", () => {
    assert.ok(
      form.includes("{ isNewQuote: savedQuote === null, touched: quoteDateTouched }"),
      "새 견적서 · 손댐 판정이 계획에 들어가지 않는다"
    );
    assert.ok(form.includes("const [quoteDateTouched, setQuoteDateTouched] = useState(false);"));
  });

  test("날짜를 바꾸는 길은 editQuoteDate 하나 — 칸에 친 것 · 엑셀 값 넣기 모두 손댐을 켠다", () => {
    const edit = sliceBetween(form, "function editQuoteDate(", "function taskNamesOf(");
    assert.ok(edit.includes("setQuoteDate(value); setQuoteDateTouched(true);"), edit);
    assert.equal(count(form, "setQuoteDate("), 1, "editQuoteDate 밖에서 날짜를 바꾼다");
    assert.equal(count(form, "setQuoteDateTouched("), 1, "손댐 표시를 끄거나 따로 켜는 곳이 생겼다");
    const dateInput = sliceBetween(form, 'label="발행일자"', "</Field>");
    assert.ok(dateInput.includes("onChange={(e) => editQuoteDate(e.target.value)}"), dateInput);
    const apply = sliceBetween(form, "function applyExcelValue(", "function collectFields(): QuoteComparableFields {");
    assert.ok(apply.includes("quoteDate: editQuoteDate,"), apply);
  });
});

// ───────────────────────────── 알림 조각 — 그려 본다

const CUSTOMER: QuoteExcelFieldChange = {
  field: "customerNameText",
  label: "공급처",
  excelValue: "가나 테크",
  formDisplay: "다라 전자",
  excelDisplay: "가나 테크",
};
const KIND: QuoteExcelFieldChange = {
  field: "kind",
  label: "견적서 종류",
  excelValue: "DOMESTIC",
  formDisplay: "OH 견적서",
  excelDisplay: "내자 견적서",
};
const LINES: QuoteIssueNoticeLine[] = [
  { text: "엑셀에서 빈 칸 2개를 채웠습니다: 발행번호 · 공급가액", tone: "normal" },
  { text: "경고 한 줄", tone: "warning" },
];

function renderNotice(props: {
  reading?: boolean;
  lines?: QuoteIssueNoticeLine[];
  conflicts?: QuoteExcelFieldChange[];
  disabled?: boolean;
}): string {
  return renderToStaticMarkup(
    <QuoteExcelAutofillNotice
      reading={props.reading ?? false}
      lines={props.lines ?? []}
      conflicts={props.conflicts ?? []}
      disabled={props.disabled ?? false}
      onReplace={() => {}}
      onReplaceAll={() => {}}
      onDismiss={() => {}}
    />
  );
}

describe("알림 조각", () => {
  test("읽는 중 — 「엑셀을 읽는 중…」 한 줄뿐, 목록 · 닫기 없음", () => {
    const html = renderNotice({ reading: true, lines: LINES, conflicts: [CUSTOMER] });
    assert.ok(html.includes("엑셀을 읽는 중…"), html);
    assert.ok(!html.includes("엑셀 값으로 바꾸기"), html);
    assert.ok(!html.includes("닫기"), html);
    assert.ok(!html.includes("경고 한 줄"), html);
  });

  test("결과 줄 · 다른 칸 목록 — 칸마다 [엑셀 값으로 바꾸기], 둘 이상이면 [모두 …]", () => {
    const html = renderNotice({ lines: LINES, conflicts: [KIND, CUSTOMER] });
    assert.ok(html.includes("엑셀에서 빈 칸 2개를 채웠습니다: 발행번호 · 공급가액"), html);
    assert.ok(html.includes("경고 한 줄"), html);
    assert.ok(html.includes("엑셀과 다른 칸 — 폼에 적힌 값을 덮지 않았습니다"), html);
    assert.ok(html.includes("견적서 종류(폼: OH 견적서 / 엑셀: 내자 견적서)"), html);
    assert.ok(html.includes("공급처(폼: 다라 전자 / 엑셀: 가나 테크)"), html);
    assert.ok(html.includes('aria-label="공급처 엑셀 값으로 바꾸기"'), html);
    assert.ok(html.includes('aria-label="견적서 종류 엑셀 값으로 바꾸기"'), html);
    assert.ok(html.includes("모두 엑셀 값으로 바꾸기 (2칸)"), html);
    assert.ok(html.includes("닫기"), html);
  });

  test("다른 칸이 하나면 [모두 …] 는 없다 · 없으면 목록도 없다", () => {
    const one = renderNotice({ lines: LINES, conflicts: [CUSTOMER] });
    assert.equal(count(one, ">엑셀 값으로 바꾸기<"), 1, one);
    assert.ok(!one.includes("모두 엑셀 값으로 바꾸기"), one);
    const none = renderNotice({ lines: LINES });
    assert.ok(!none.includes("엑셀과 다른 칸"), none);
    assert.ok(!none.includes("엑셀 값으로 바꾸기"), none);
  });

  test("저장 중 · 충돌이면 바꾸기 단추를 잠근다", () => {
    const html = renderNotice({ lines: LINES, conflicts: [KIND, CUSTOMER], disabled: true });
    const buttons = html.match(/<button[^>]*>[^<]*바꾸기[^<]*<\/button>/g) ?? [];
    assert.equal(buttons.length, 3, html);
    for (const button of buttons) assert.ok(button.includes('disabled=""'), button);
  });

  test("「수기 견적서 엑셀」 칸 안에만 그린다 — 결재 PDF 칸에는 없다", () => {
    const html = renderToStaticMarkup(
      <QuoteAttachmentSlotsView
        mode="pending"
        slots={{ SIGNED_QUOTE_PDF: null, QUOTE_EXCEL: null }}
        pending={{}}
        errors={{}}
        busyCategory={null}
        statusText={null}
        notice={null}
        disabled={false}
        onPickFile={() => {}}
        onRetry={() => {}}
        onClearPending={() => {}}
        onRequestDelete={() => {}}
        slotDetails={{ QUOTE_EXCEL: <p>엑셀 칸 곁의 알림</p> }}
      />
    );
    assert.equal(count(html, "엑셀 칸 곁의 알림"), 1, html);
    assert.ok(indexOrFail(html, "수기 견적서 엑셀") < indexOrFail(html, "엑셀 칸 곁의 알림"), html);
    /**
     * 🔴 2026-12-14 — 결재 PDF 칸은 **붙어 있는 장에만** 선다(새 견적서에는 아예 없다).
     * 재던 것은 「알림이 엑셀 칸에만 붙는다」이고, 그 뜻은 칸이 사라진 지금 더 세게 잴 수
     * 있다 — 결재 PDF 칸 자체가 이 화면에 없다.
     */
    assert.ok(!html.includes("결재 견적서 PDF"), html);
  });

  test("안 주면 지금 그대로 — 칸에 아무것도 붙지 않는다", () => {
    const html = renderToStaticMarkup(
      <QuoteAttachmentSlotsView
        mode="pending"
        slots={{ SIGNED_QUOTE_PDF: null, QUOTE_EXCEL: null }}
        pending={{}}
        errors={{}}
        busyCategory={null}
        statusText={null}
        notice={null}
        disabled={false}
        onPickFile={() => {}}
        onRetry={() => {}}
        onClearPending={() => {}}
        onRequestDelete={() => {}}
      />
    );
    assert.ok(!html.includes("엑셀에서 칸 채우기"), html);
  });
});
