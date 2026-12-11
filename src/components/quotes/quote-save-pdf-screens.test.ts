import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

/**
 * ============================================================================
 * [저장] 뒤 PDF 변환이 **제자리에서 불리는가** — 폼 원본을 글자로 읽는다 (2026-10-08)
 * ============================================================================
 * QuoteEditForm 은 서버 액션을 부르는 클라이언트 컴포넌트라 이 시험 환경에서 그려 볼 수 없다
 * (`server-only`). 이웃 시험(quote-attachment-screens.test.ts)과 **같은 방법**으로 원본을
 * 글자로 읽는다. 흐름의 값은 quote-save-pdf-convert.test.ts 가, 그려진 칸은
 * QuoteSavePdfNotice.test.tsx 가 **실제로 그려서** 본다.
 *
 * 여기서 못 박는 것:
 *  · 🔴 **저장을 막지 않는다** — 저장 액션이 돌아온 **뒤에** 부른다
 *  · 🔴 만들기는 **파일 올리기까지 끝난 뒤** · 고치기는 **그 가지 안에서**, 둘 다 팝업 **앞**
 *  · 🔴 사람이 읽을 것이 남으면 **넘어가지 않는다**(저장 팝업 두 개는 그대로)
 *  · 🔴 폼이 **주소를 제 손으로 만들지 않는다** — 흐름 하나에 맡긴다
 *  · 🔴 건너뛰는 판정도 폼이 다시 적지 않는다 — 흐름에 `{ kind, isExcelOnly }` 를 넘긴다
 *  · 🔴 **도는 중은 팝업이다**(2026-10-12) — 변환이 시작될 때만 뜨고, 끝나면 「완료되었습니다」로
 *    바뀌며, 실패하면 팝업을 닫고 이 화면에 남는다
 *  · 🔴 **「안 바뀜」도 엑셀 전용이면 변환을 다시 시도한다**(2026-12-11) — 그 밖에는 하지 않고,
 *    다시 시도하는 길은 **떠나지 않는다**(아래 전용 묶음 둘: 갈래 하나 · 머무는 길의 끝맺음)
 * ============================================================================
 */

const repoUrl = new URL("../../../", import.meta.url);
const read = (relativePath: string) => readFileSync(new URL(relativePath, repoUrl), "utf8").replace(/\r\n/g, "\n");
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

const raw = read("src/components/quotes/QuoteEditForm.tsx");
const form = flat(raw);
/** 주석을 뺀 코드 — 머리말이 까닭을 설명하느라 적은 낱말에 걸리지 않게. */
const code = flat(raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, ""));
/**
 * 🔴 **저장 몸통만** 자른다.
 *
 * 🔵 2026-10-31 에 그 뒤로 함수가 하나 더 생겼다 — 「승인요청이 반려되었습니다」
 * 팝업을 닫은 뒤 마무리를 잇는 `finishSaveAfterNotice`. 끝 표시를 `const disabled`
 * 로 두면 그 함수까지 한 덩이로 묶여, 아래 「변환을 부르는 자리는 둘뿐」이 **셋**으로
 * 읽힌다. 세 번째 자리는 아래 전용 묶음이 따로 잰다.
 *
 * 🔵 2026-11-19 에 **앞**도 갈라졌다. 폼 submit 을 받는 `handleSubmit` 은 이제 「결재가
 * 올라가 있으면 먼저 묻는」 문이 되었고(quote-approval-save-confirm.test.tsx), 저장
 * 몸통은 `saveQuote` 로 옮겨졌다 — 묻는 창의 [저장]이 폼 submit 으로 되돌아가면 창이
 * 또 뜨기 때문이다. 여기서 재는 것은 **저장 몸통의 차례**라 시작 표시도 그쪽으로 옮긴다.
 */
const submit = sliceBetween(form, "async function saveQuote(", "async function finishSaveAfterNotice(");

describe("🔴 저장이 끝난 뒤에 부른다 — 저장을 막지 않는다", () => {
  test("저장 액션 호출은 한 글자도 바뀌지 않았다", () => {
    assert.ok(
      submit.includes(
        "const result = savedQuote ? await updateQuoteAction({ id: savedQuote.id, expectedVersion: savedQuote.version, fields }) : await createQuoteAction({ fields });"
      ),
      "저장 액션 호출이 바뀌었다"
    );
  });

  test("🔴 변환은 저장 응답을 받은 **뒤**다 — 저장 호출을 감싸지 않는다", () => {
    const save = indexOrFail(submit, "const result = savedQuote ? await updateQuoteAction(");
    const ok = indexOrFail(submit, "if (!result.ok) {");
    for (const call of [
      "convertSavedQuoteToPdf(savedQuote.id)",
      "convertSavedQuoteToPdf(result.id)",
      // 🔵 2026-12-11 — 「안 바뀜」의 다시 시도(아래 전용 묶음). 이것도 저장 응답을 받은 뒤다.
      "convertSavedQuoteToPdf(savedQuote.id, { stayHere: true })",
    ]) {
      assert.ok(indexOrFail(submit, call) > save, `${call} 이 저장보다 앞이다`);
      assert.ok(indexOrFail(submit, call) > ok, `${call} 이 저장 결과 판정보다 앞이다`);
    }
    // 변환을 부르는 자리는 셋이다(만들기 · 고치기 · 🔵 2026-12-11 「안 바뀜」의 다시 시도).
    assert.equal(submit.split("await convertSavedQuoteToPdf(").length - 1, 3);
  });

  test("🔴 고치기 — 그 가지 안, 팝업 앞. 읽을 것이 남으면 넘어가지 않는다", () => {
    const branch = indexOrFail(submit, "if (savedQuote) {");
    const convert = indexOrFail(submit, "const afterPdf = await convertSavedQuoteToPdf(savedQuote.id);");
    const popup = indexOrFail(submit, 'showSavePopup({ message: "견적서를 저장했습니다."');
    assert.ok(branch < convert && convert < popup, "차례가 틀렸다");
    assert.ok(submit.includes('if (afterPdf === "STAY") return;'), submit.slice(convert, convert + 200));
  });

  test("🔴 만들기 — 파일 올리기까지 끝난 뒤, 팝업 앞", () => {
    const upload = indexOrFail(submit, "await attachments.uploadQueuedAfterCreate(result.id,");
    const failed = indexOrFail(submit, "if (upload.failures.length > 0) {");
    const convert = indexOrFail(submit, "const afterPdfOnCreate = await convertSavedQuoteToPdf(result.id);");
    const popup = indexOrFail(submit, 'showSavePopup({ message: "견적서를 등록했습니다."');
    assert.ok(upload < failed && failed < convert && convert < popup, "차례가 틀렸다");
    assert.ok(submit.includes('if (afterPdfOnCreate === "STAY") return;'), submit.slice(convert, convert + 200));
  });

  test("🔴 저장 팝업 두 개는 그대로다 — 넘기기 직전에 단추를 되살리지 않는다", () => {
    assert.equal(raw.match(/leaving = true;\s*showSavePopup\(/g)?.length, 2);
    assert.ok(
      form.includes(
        'showSavePopup({ message: "견적서를 저장했습니다.", redirectTo: returnHref ?? "/quotes", historyMode: leaveGuard.historyMode(), });'
      )
    );
    assert.ok(
      form.includes(
        'showSavePopup({ message: "견적서를 등록했습니다.", redirectTo: returnHref ?? "/quotes", historyMode: leaveGuard.historyMode(), });'
      )
    );
  });
});

/**
 * ============================================================================
 * 🔴 **세 번째 변환 자리** — 「승인요청이 반려되었습니다」를 닫은 뒤 (2026-10-31)
 * ============================================================================
 * 결재가 자동으로 반려된 저장은 그 사실을 **PDF 변환보다 먼저** 읽히고, 사람이
 * 팝업을 닫으면 지금까지의 마무리(변환 → 저장 팝업 → 넘어가기)를 그대로 잇는다.
 *
 * 🔴 **이 자리가 변환을 건너뛰면 안 된다** — 하필 내용이 바뀐 바로 그 장이라,
 * 건너뛰면 가장 새로 만들어야 할 PDF 만 옛 판으로 남는다.
 * ============================================================================
 */
describe("🔴 자동 반려 알림을 닫은 뒤에도 변환은 돈다", () => {
  const after = sliceBetween(form, "async function finishSaveAfterNotice(", "const disabled = isSubmitting || isConflict;");

  test("🔵 무엇을 재는지 — 그 함수가 원본에 있다", () => {
    assert.ok(after.length > 0);
  });

  test("🔴 변환을 부르고, 저장 팝업으로 끝맺는다", () => {
    assert.ok(after.includes("await convertSavedQuoteToPdf(quoteId)"), after);
    assert.ok(after.includes('showSavePopup({ message: "견적서를 저장했습니다."'), after);
  });

  test("🔴 변환 쪽에 읽을 것이 남으면 머물고 **단추를 되살린다** — 안 그러면 사람이 갇힌다", () => {
    assert.ok(after.includes('if (afterPdf === "STAY") { setIsSubmitting(false); return; }'), after);
  });

  test("🔴 두 갈래는 변환보다 **먼저** 갈린다 — 뒤에 두면 알림이 한 번도 안 보인다", () => {
    const unchanged = indexOrFail(submit, 'result.outcome === "UNCHANGED"');
    const rejected = indexOrFail(submit, 'result.outcome === "APPROVAL_AUTO_REJECTED"');
    const convert = indexOrFail(submit, "const afterPdf = await convertSavedQuoteToPdf(savedQuote.id);");
    assert.ok(unchanged < convert, "「안 바뀜」이 변환 뒤에 있다");
    assert.ok(rejected < convert, "「자동 반려」가 변환 뒤에 있다");
  });
});

/**
 * ============================================================================
 * 🔴 **뒤집은 규칙** — 「안 바뀜」도 **엑셀 전용이면** 변환을 다시 시도한다 (2026-12-11)
 * ============================================================================
 * 2026-10-31 부터 이 자리의 시험 이름은 「안 바뀜은 변환도 하지 않는다 — 한 글자도
 * 저장되지 않았다」였다. 🔴 **그 이름이 가리키던 설계가 바뀌었다**(사용자 요청):
 * 「무언가 오류로 인해서 한번에 변환되지 않는 경우도 있을 수 있으니까 저장을 누를 때마다
 * 저장 → 엑셀 → PDF 동작을 하도록 해줘.」
 *
 * 왜 그 길이 막혀 있었나 — 「바뀌었는가」를 재는 비교는 **붙인 엑셀을 한 글자도 보지
 * 않는다**(domain/quote-change-detection.ts). 그래서 엑셀만 새로 붙이고 [저장]을 누르면
 * 견적서 칸이 그대로라 이 갈래로 오고, 거기서 끝나 PDF 가 **영영** 만들어지지 않았다.
 * 서버 쪽은 이미 반대였다 — 저장 액션이 「안 바뀜」에서도 서류함에 그 장의 문서를 다시
 * 꽂는다(server/actions/quotes.ts). 그 태도를 화면 쪽 변환에도 맞춘 것이다.
 *
 * 🔴 **양쪽을 같은 세기로 잰다.** 엑셀 전용이면 **부른다**는 것만 재면, 울타리를 걷어
 * 일반 견적서까지 도는 날에도 시험이 초록으로 남는다 — 울타리가 그 한 줄에 있는지도 잰다.
 * 🔴 그리고 **떠나지 않는다**는 것은 그대로다(저장 팝업 없음 · 넘어가는 깃발 없음).
 * ============================================================================
 */
describe("🔴 「안 바뀜」 — 엑셀 전용만 변환을 다시 시도한다", () => {
  const branch = sliceBetween(submit, 'result.outcome === "UNCHANGED"', 'result.outcome === "APPROVAL_AUTO_REJECTED"');

  test("🔵 무엇을 재는지 — 그 갈래를 원본에서 찾았다", () => {
    assert.ok(branch.length > 0);
    assert.ok(branch.includes('setSaveNotice("UNCHANGED");'), branch);
  });

  test("🔴 엑셀 전용이면 **머무는 길**로 변환을 부른다", () => {
    assert.ok(
      branch.includes("if (isExcelOnly) await convertSavedQuoteToPdf(savedQuote.id, { stayHere: true });"),
      branch
    );
  });

  test("🔴 울타리가 **그 한 줄에** 있다 — 빼면 일반 견적서까지 변환한다", () => {
    // 이 갈래에서 변환을 부르는 자리는 하나뿐이고, 그 바로 앞이 엑셀 전용 울타리다.
    assert.equal(branch.split("await convertSavedQuoteToPdf(").length - 1, 1, branch);
    const at = indexOrFail(branch, "await convertSavedQuoteToPdf(");
    assert.ok(branch.slice(0, at).endsWith("if (isExcelOnly) "), branch.slice(0, at).slice(-120));
  });

  test("🔴 **저장을 한 번 더 부르지 않는다** — 감사 이력과 수정 시각이 거짓이 된다", () => {
    for (const action of ["updateQuoteAction(", "createQuoteAction("]) {
      assert.equal(branch.includes(action), false, branch);
    }
  });

  test("🔴 그래도 **떠나지 않는다** — 저장 팝업도, 넘어가는 깃발도 없다", () => {
    assert.equal(branch.includes("showSavePopup("), false, branch);
    assert.equal(branch.includes("leaving = true"), false, branch);
  });

  test("🔴 저장 결과를 알리는 말은 그대로다 — 「저장하지 않았습니다」가 참이다", () => {
    const texts = read("src/components/quotes/quote-save-texts.ts");
    assert.ok(texts.includes('UNCHANGED: "바뀐 내용이 없어 저장하지 않았습니다.",'), "저장 결과 문구가 바뀌었다");
    // 🔴 변환을 다시 했다고 「저장했습니다」로 바꾸지 않는다 — 한 글자도 쓰지 않은 것이 사실이다.
    assert.ok(branch.includes('setSaveNotice("UNCHANGED");'), branch);
  });
});

/**
 * ============================================================================
 * 🔴 **두 알림을 한 벌로 잇는다** (2026-12-11 사용자 지적)
 * ============================================================================
 * 쓰는 분의 화면에는 이 둘이 **나란히** 서 있었다:
 *   · 팝업   — 「바뀐 내용이 없어 저장하지 않았습니다.」
 *   · 노란 칸 — 「엑셀을 PDF 로 바꿔 같은 폴더에 넣었습니다.」
 * 둘 다 참인데 한 사람 눈에는 **한 사건**이라 모순으로 읽힌다(「이 알림이 뜨는데 pdf는
 * 만들어 지고 있어」). 🔴 그래서 **지우지 않고 잇는다** — 팝업이 저장 결과 줄 **뒤에**
 * 변환 결과 줄을 이어 적어, 무슨 일이 있었는지가 한 자리에서 끝난다.
 *
 * 🔴 **문장을 폼이 지어내지 않는다.** 이어 붙는 줄은 변환 흐름이 낸 그대로라
 * 성공이면 「…넣었습니다」, 실패면 그 실패 문장이 저절로 따라온다 — 지어내면
 * 「만들었습니다」가 실패한 장에도 붙는 날이 온다.
 * 🔴 **머무는 길에서만** 찬다 — 엑셀 전용이 아닌 장의 알림은 한 글자도 달라지지 않는다.
 * ============================================================================
 */
describe("🔴 「안 바뀜」 알림에 변환 결과를 이어 붙인다", () => {
  const helper = sliceBetween(form, "async function convertSavedQuoteToPdf(", "async function handleSubmit(");
  const branch = sliceBetween(submit, 'result.outcome === "UNCHANGED"', 'result.outcome === "APPROVAL_AUTO_REJECTED"');

  test("🔵 무엇을 재는지 — 이어 붙일 줄을 담는 자리가 폼에 있다", () => {
    assert.ok(
      form.includes("const [saveNoticeExtraLines, setSaveNoticeExtraLines] = useState<string[]>([]);"),
      "이어 붙일 줄을 담는 상태가 없다"
    );
  });

  test("🔴 팝업은 저장 결과 줄 **뒤에** 잇는다 — 「저장하지 않았습니다」가 여전히 첫 줄이다", () => {
    assert.ok(
      form.includes("lines={[QUOTE_SAVE_NOTICE_LINES[saveNotice], ...saveNoticeExtraLines]}"),
      "알림이 변환 결과를 잇지 않는다"
    );
  });

  test("🔴 **머무는 길에서만** 찬다 — 울타리가 그 한 줄에 있다", () => {
    assert.ok(helper.includes("if (stayHere) setSaveNoticeExtraLines(lines.map((line) => line.text));"), helper);
    // 채우는 자리는 하나뿐이고, 그 바로 앞이 머무는 길의 울타리다.
    assert.equal(helper.split("setSaveNoticeExtraLines(lines").length - 1, 1, helper);
    const at = indexOrFail(helper, "setSaveNoticeExtraLines(lines");
    assert.ok(helper.slice(0, at).endsWith("if (stayHere) "), helper.slice(0, at).slice(-120));
  });

  test("🔴 흐름이 낸 줄 그대로다 — 폼이 변환 결과 문장을 **글자로 들고 있지 않다**", () => {
    for (const sentence of [
      "엑셀을 PDF 로 바꿔 같은 폴더에 넣었습니다",
      "PDF 는 다시 만들었습니다",
      "전에 만든 PDF 가 그대로입니다",
      "PDF 가 아직 보이지 않습니다",
    ]) {
      // 🔵 주석을 걷은 코드로 센다 — 까닭을 적은 머리말에 그 문장이 보기로 들어 있다.
      assert.equal(code.includes(sentence), false, `폼이 변환 결과 문장을 지어낸다: ${sentence}`);
    }
  });

  test("🔴 저장을 시작할 때 **비운다** — 지난번 변환의 말이 이번 알림에 따라붙지 않게", () => {
    const clear = indexOrFail(submit, "setSaveNoticeExtraLines([]);");
    const save = indexOrFail(submit, "const result = savedQuote ? await updateQuoteAction(");
    assert.ok(clear < save, "비우는 자리가 저장 호출보다 뒤다 — 그 사이의 알림이 거짓이 된다");
  });

  test("🔴 흐름이 던진 길에서도 비운다 — 그 길에는 할 말이 없다", () => {
    const thrown = sliceBetween(helper, "} catch (pdfError) {", "} finally {");
    assert.ok(thrown.includes("setPdfNoticeLines([]);"), thrown);
    assert.ok(thrown.includes("setSaveNoticeExtraLines([]);"), thrown);
  });

  test("🔴 이어 붙는 줄이 차는 것은 변환을 부른 **뒤**다 — 알림이 그다음이다", () => {
    const convert = indexOrFail(branch, "await convertSavedQuoteToPdf(");
    const notice = indexOrFail(branch, 'setSaveNotice("UNCHANGED");');
    assert.ok(convert < notice, branch);
  });
});

describe("🔴 폼은 주소를 만들지 않는다 — 흐름 하나에 맡긴다", () => {
  const helper = sliceBetween(form, "async function convertSavedQuoteToPdf(", "async function handleSubmit(");

  test("흐름을 부르고, 건너뛰는 판정에 쓸 값만 넘긴다", () => {
    assert.ok(
      // 🔵 2026-12-11 에 이름이 하나 늘었다 — QUOTE_SAVE_PDF_SAVED_TEXT. 「머무는 길」에서
      //    첫 줄을 걷을 때 글자를 베껴 적지 않고 그 상수로 견주기 때문이다(아래 전용 시험).
      form.includes(
        'import { QUOTE_SAVE_PDF_DONE_POPUP_TEXT, QUOTE_SAVE_PDF_RUNNING_POPUP_TEXT, QUOTE_SAVE_PDF_SAVED_TEXT, runQuoteSavePdfConvert, } from "@/components/quotes/quote-save-pdf-convert";'
      ),
      "흐름을 가져오지 않는다"
    );
    assert.ok(helper.includes("await runQuoteSavePdfConvert({ quoteId, subject: { kind, isExcelOnly },"), helper);
  });

  test("🔴 도우미 주소 · iframe · 통로 주소가 폼에 없다", () => {
    for (const forbidden of ["dss-folder:", "xlsx2pdf", 'createElement("iframe")', "archive-folder/pdf"]) {
      assert.equal(code.includes(forbidden), false, `폼이 직접 한다: ${forbidden}`);
    }
  });

  test("🔴 넘어가도 되는 결과는 셋뿐이다 — 건너뜀 · 꺼짐 · 만들어짐", () => {
    assert.ok(
      helper.includes(
        'const canLeave = outcome.kind === "SKIPPED" || outcome.kind === "DISABLED" || outcome.kind === "CREATED";'
      ),
      helper
    );
  });

  test("🔴 흐름이 던져도 저장은 되돌아가지 않는다 — 삼키고 넘어간다", () => {
    assert.ok(helper.includes("} catch (pdfError) {"), helper);
    assert.ok(helper.includes('return "SAVED";'), "던지면 사람을 이 화면에 가둔다");
    // 🔴 오류 message 를 적지 않는다 — 폴더 이름 · 경로가 섞인다(저장 쪽과 같은 규율).
    assert.equal(/pdfError instanceof Error \? pdfError\.message/.test(helper), false, helper);
    assert.ok(helper.includes("name: pdfError instanceof Error ? pdfError.name : typeof pdfError,"), helper);
    assert.ok(helper.includes("setPdfConverting(false);"), "도는 중 표시가 안 풀린다");
    // 🔴 던져서 끝난 자리에 진행 팝업이 떠 있으면 사람이 갇힌다 — 걷고 나간다.
    assert.ok(helper.includes("if (converting) cancelSavePopupProgress();"), helper);
  });
});

/**
 * ============================================================================
 * 🔴 도는 중은 **팝업**이다 (2026-10-12 사용자 요구)
 * ============================================================================
 * 「[저장] → 팝업 "저장된 엑셀을 PDF 로 바꾸는 중입니다…"(안 닫힌다) → 끝나면 같은 팝업이
 * "완료되었습니다"로 바뀌고 → 0.5초 뒤 목록으로」. 팝업 쪽 규칙은 값으로
 * lib/domain/save-popup.test.ts 가, 띄우는 때는 quote-save-pdf-convert.test.ts 가 본다 —
 * 여기서 보는 것은 **폼이 그 둘을 어떻게 잇는가**다.
 * ============================================================================
 */
describe("🔴 도는 중은 팝업이다", () => {
  const helper = sliceBetween(form, "async function convertSavedQuoteToPdf(", "async function handleSubmit(");

  test("🔴 팝업은 **변환이 시작될 때만** 뜬다 — 흐름이 알려 주는 그 자리에서", () => {
    assert.ok(
      helper.includes(
        // 🔵 2026-11-01 에 칸이 하나 늘었다 — 「저장 안 된 내용을 두고 나가기」를 막느라
        //    쌓아 둔 히스토리 발판을 **걷고** 넘어가야 하기 때문이다(domain/save-popup.ts
        //    의 SavePopupHistoryMode). 띄우는 자리도 문구도 그대로다.
        'onConvertStart: () => { converting = true; showSavePopupProgress({ message: QUOTE_SAVE_PDF_RUNNING_POPUP_TEXT, redirectTo: returnHref ?? "/quotes", historyMode: leaveGuard.historyMode(), }); },'
      ),
      helper
    );
    // 🔴 띄우는 자리는 하나뿐이다 — 흐름을 부르기 전에 미리 띄우면 **변환이 돌지 않는 장**
    //    (앱 양식이 없는 종류 · 폴더에 원본이 없는 장)에서도 팝업이 떴다 진다.
    //    🔵 2026-12-11 — 엑셀 전용은 더 이상 그 보기가 아니다(붙인 엑셀이 원본이 된다).
    assert.equal(form.split("showSavePopupProgress(").length - 1, 1);
  });

  test("🔴 문구는 사용자가 적어 준 그대로다", () => {
    const texts = read("src/components/quotes/quote-save-pdf-convert.ts");
    assert.ok(
      texts.includes('export const QUOTE_SAVE_PDF_RUNNING_POPUP_TEXT = "저장된 엑셀을 PDF 로 바꾸는 중입니다…";'),
      "도는 중 문구가 바뀌었다"
    );
    assert.ok(
      texts.includes('export const QUOTE_SAVE_PDF_DONE_POPUP_TEXT = "완료되었습니다";'),
      "완료 문구가 바뀌었다"
    );
  });

  test("🔴 끝나면 「완료되었습니다」로 바꾸고, 저장 팝업을 **또 띄우지 않는다**", () => {
    assert.ok(helper.includes("finishSavePopupProgress(QUOTE_SAVE_PDF_DONE_POPUP_TEXT); return \"POPUP\";"), helper);
    // 두 가지(고치기 · 등록)가 다 같다 — 팝업이 넘기는 동안 단추만 잠가 둔다.
    assert.ok(submit.includes('if (afterPdf === "POPUP") { leaving = true; return; }'), submit);
    assert.ok(submit.includes('if (afterPdfOnCreate === "POPUP") { leaving = true; return; }'), submit);
  });

  test("🔴 실패하면 팝업을 닫고 이 화면에 남는다 — 노란 칸은 읽을 시간이 있다", () => {
    assert.ok(helper.includes('if (!canLeave) { cancelSavePopupProgress(); return "STAY"; }'), helper);
    // 🔴 실패에 완료 문구가 붙으면 안 된다 — 끝남은 넘어가도 되는 결과에서만 나간다.
    const fail = helper.indexOf("if (!canLeave) {");
    assert.ok(fail >= 0 && fail < helper.indexOf("finishSavePopupProgress("), helper);
  });

  // 🔵 2026-12-11 까지 이 이름은 「엑셀 전용 견적서의 길」이었다. 엑셀 전용 장도 이제 변환이
  //    돌므로(붙인 수기 엑셀이 폴더의 원본이 된다) 그 보기를 **변환이 시작되지 않은 장**으로
  //    바꾼다 — 재는 글자는 그대로다.
  test("🔴 팝업을 띄운 적이 없으면 지금까지 그대로다 — 변환이 시작되지 않은 장의 길", () => {
    assert.ok(helper.includes('if (!converting) return canLeave ? "SAVED" : "STAY";'), helper);
    // 저장 팝업 두 개는 그 길로만 간다(위 「저장 팝업 두 개는 그대로다」가 글자를 지킨다).
  });

  test("🔴 「도는 중」 칸은 더 이상 쓰지 않는다 — 줄은 끝난 뒤에만 찬다", () => {
    assert.equal(raw.includes("QUOTE_SAVE_PDF_RUNNING_TEXT"), false, "흐릿한 칸의 글이 폼에 남아 있다");
    assert.equal(/setPdfNoticeLines\(\[\{ text:/.test(form), false, form.slice(0, 0));
    // 결과 줄은 흐름이 낸 그대로 한 번만 담는다 — 폼이 문장을 지어내지 않는다.
    assert.ok(helper.includes("setPdfNoticeLines(lines);"), helper);
  });

  /**
   * ──────────────────────────────────────────────────────────────────────
   * 🔴 **머무는 길**(stayHere) — 「안 바뀜」의 다시 시도가 끝맺는 방식 (2026-12-11)
   * ──────────────────────────────────────────────────────────────────────
   * 그 길은 떠나지 않고 곧바로 「바뀐 내용이 없습니다」 알림을 띄운다. 그래서 둘이 다르다:
   * 진행 팝업을 **끝맺지 않고 걷고**, 결과 줄의 **첫 줄을 걷는다**.
   * ──────────────────────────────────────────────────────────────────────
   */
  test("🔴 머무는 길은 진행 팝업을 **끝맺지 않고 걷는다** — 끝맺으면 스스로 목록으로 넘긴다", () => {
    assert.ok(helper.includes('if (stayHere) { cancelSavePopupProgress(); return canLeave ? "SAVED" : "STAY"; }'), helper);
    // 🔴 「완료되었습니다」보다 **앞**에서 갈린다 — 뒤에 두면 이미 넘어가는 중이라 알림이 안 보인다.
    assert.ok(indexOrFail(helper, "if (stayHere) {") < indexOrFail(helper, "finishSavePopupProgress("), helper);
  });

  test("🔴 머무는 길은 「견적서는 저장되었습니다.」를 **걷는다** — 그 길에서는 거짓이다", () => {
    // 🔴 걷는 것은 **그 상수 하나**뿐이고, 지금까지의 길은 흐름이 낸 줄 그대로다.
    assert.ok(
      helper.includes(
        "const lines = stayHere ? outcome.lines.filter((line) => line.text !== QUOTE_SAVE_PDF_SAVED_TEXT) : outcome.lines;"
      ),
      helper
    );
    // 🔵 글자를 베껴 적지 않는다 — 문장이 바뀌는 날 한쪽만 고쳐지지 않게.
    assert.equal(raw.includes('"견적서는 저장되었습니다."'), false, "폼이 그 문장을 글자로 들고 있다");
  });
});

describe("알림 칸을 그린다", () => {
  test("흐름이 낸 줄을 그 조각에 넘긴다 — 곁에 [목록으로]", () => {
    // 🔵 2026-11-01 — 나가는 단추가 [취소]와 **같은 문**을 쓴다(묻고 나간다). 넘기는 줄과
    //    「도는 중」 표시는 그대로다.
    assert.ok(
      form.includes(
        "<QuoteSavePdfNotice lines={pdfNoticeLines} busy={pdfConverting} onLeave={leaveGuard.requestLeave} />"
      ),
      "알림 칸을 그리지 않는다"
    );
    // 한 번만 그린다.
    assert.equal(form.split("<QuoteSavePdfNotice ").length - 1, 1);
  });
});
