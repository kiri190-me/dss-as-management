import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  BOTH_QUOTE_SHEETS_QUESTION,
  MATCHER_ONLY_HEADLINE,
  MATCHER_SHEET_LABEL,
  NO_QUOTE_SHEET_HEADLINE,
  QUOTE_EXCEL_SHEET_FORM_KINDS,
  SHEET_FILLED_NOTE,
  SHEET_PRESENT_NOTE,
  quoteExcelChosenSheetLine,
  quoteExcelHasKind,
  quoteExcelSheetFormLabel,
  quoteExcelSheetIndexForKind,
  quoteExcelSheetKinds,
  quoteExcelSheetLine,
  quoteExcelSheetNameAt,
  quoteExcelSheetsHeadline,
  quoteExcelSuggestedKind,
} from "./new-quote-excel-sheets";
import type { QuoteExcelSheetInfo } from "./quote-excel-parse";
import { QUOTE_KINDS, quoteKindLabels } from "@/lib/validation/quote-input";

/**
 * ============================================================================
 * 「새 견적서」 팝업이 엑셀을 읽고 나서 하는 말 — 값으로 본다 (견적서 ⑤b)
 * ============================================================================
 * 순수 규칙이라 브라우저 없이 전부 돌린다. 화면이 이 규칙을 제자리에서 부르는지는
 * NewQuoteDialog.test.tsx 가, 읽기 통로의 응답을 읽는 법은 quote-excel-parse.test.ts 가 본다.
 *
 * 불변식 셋: (a) 알아본 시트는 늘 다 싣는다(`filled` 로 빼지 않는다) (b) 한 종류만 들어 있을
 * 때만 맞춰 준다 (c) 고른 종류의 시트만 읽는다 — 짝이 없으면 지정하지 않는다.
 * ============================================================================
 */

function sheet(
  index: number,
  name: string,
  form: QuoteExcelSheetInfo["form"],
  filled = true
): QuoteExcelSheetInfo {
  return { index, name, form, recognizedBy: "header", filled };
}

const DOMESTIC = sheet(0, "내자견적서", "GENERATOR_DOMESTIC");
const OH = sheet(2, "OH견적서", "GENERATOR_OH");
/** 🔴 갈래 없는 매쳐 — 읽개가 「OH작업」 이름표를 읽지 못한 시트다(2026-09-17). */
const MATCHER = sheet(1, "견적서", "MATCHER", false);
const MATCHER_DOMESTIC = sheet(1, "견적서", "MATCHER_DOMESTIC");
const MATCHER_OH = sheet(1, "견적서", "MATCHER_OH");

describe("양식 → 종류 · 이름표", () => {
  test("🔴 갈래 없는 매쳐만 종류가 정해지지 않는다 — 나머지 넷은 종류가 있다", () => {
    assert.deepEqual(QUOTE_EXCEL_SHEET_FORM_KINDS, {
      GENERATOR_DOMESTIC: "DOMESTIC",
      GENERATOR_OH: "OVERHAUL",
      MATCHER_DOMESTIC: "DOMESTIC",
      MATCHER_OH: "OVERHAUL",
      MATCHER: null,
    });
  });

  test("이름표는 종류 이름표 그대로다 — 화면 두 곳이 같은 말을 쓴다", () => {
    assert.equal(quoteExcelSheetFormLabel("GENERATOR_DOMESTIC"), quoteKindLabels.DOMESTIC);
    assert.equal(quoteExcelSheetFormLabel("GENERATOR_OH"), quoteKindLabels.OVERHAUL);
    assert.equal(quoteExcelSheetFormLabel("MATCHER_DOMESTIC"), quoteKindLabels.DOMESTIC);
    assert.equal(quoteExcelSheetFormLabel("MATCHER_OH"), quoteKindLabels.OVERHAUL);
    assert.equal(quoteExcelSheetFormLabel("MATCHER"), MATCHER_SHEET_LABEL);
  });

  test("시트 한 줄 — 탭 이름 · 양식 · 「작성된 것으로 보임」", () => {
    assert.equal(quoteExcelSheetLine(DOMESTIC), `내자견적서 — 내자 견적서 · ${SHEET_FILLED_NOTE}`);
    assert.equal(quoteExcelSheetLine(MATCHER), `견적서 — ${MATCHER_SHEET_LABEL}`);
    assert.equal(
      quoteExcelSheetLine(MATCHER_OH),
      `견적서 — ${quoteKindLabels.OVERHAUL} · ${SHEET_FILLED_NOTE}`
    );
  });
});

describe("🔴 매쳐 파일 하나 — 라디오를 맞춰 주되 잠그지 않는다", () => {
  test("매쳐 OH 만 든 파일 → OH 로 맞춘다 · 그 탭을 읽는다", () => {
    const sheets = [MATCHER_OH];
    assert.deepEqual(quoteExcelSheetKinds(sheets), ["OVERHAUL"]);
    assert.equal(quoteExcelSuggestedKind(sheets), "OVERHAUL");
    assert.equal(quoteExcelSheetIndexForKind(sheets, "OVERHAUL"), 1);
    const headline = quoteExcelSheetsHeadline(sheets);
    assert.ok(headline.startsWith("OH 견적서만 들어 있습니다"), headline);
    // 🔴 잠그지 않는다 — 바꿀 수 있다고 말한다.
    assert.ok(headline.includes("바꿀 수 있습니다"), headline);
  });

  test("매쳐 내자만 든 파일 → 내자로 맞춘다", () => {
    assert.equal(quoteExcelSuggestedKind([MATCHER_DOMESTIC]), "DOMESTIC");
    assert.equal(quoteExcelSheetIndexForKind([MATCHER_DOMESTIC], "DOMESTIC"), 1);
    assert.ok(quoteExcelSheetsHeadline([MATCHER_DOMESTIC]).startsWith("내자 견적서만 들어 있습니다"));
  });

  test("🔴 갈래를 못 가른 매쳐는 지금까지 그대로 — 맞춰 주지 않고 사람이 고른다", () => {
    assert.equal(quoteExcelSuggestedKind([MATCHER]), null);
    assert.equal(quoteExcelSheetsHeadline([MATCHER]), MATCHER_ONLY_HEADLINE);
  });
});

describe("🔴 (a) 무엇이 들어 있나 — 알아본 시트는 늘 다 싣는다", () => {
  test("🔴 둘 다 있으면 어느 것으로 저장할지 묻는다(사용자 문장 그대로)", () => {
    assert.equal(quoteExcelSheetsHeadline([DOMESTIC, MATCHER, OH]), BOTH_QUOTE_SHEETS_QUESTION);
    assert.deepEqual(quoteExcelSheetKinds([DOMESTIC, MATCHER, OH]), ["DOMESTIC", "OVERHAUL"]);
  });

  test("🔴 OH 가 비어 보여도(`filled` 거짓) 「둘 다 있다」는 그대로다 — 거르는 막이 아니다", () => {
    const emptyOh = sheet(1, "OH견적서", "GENERATOR_OH", false);
    assert.equal(quoteExcelSheetsHeadline([DOMESTIC, emptyOh]), BOTH_QUOTE_SHEETS_QUESTION);
    assert.deepEqual(quoteExcelSheetKinds([DOMESTIC, emptyOh]), ["DOMESTIC", "OVERHAUL"]);
  });

  test("한 종류만 있으면 그 종류를 말하고, 바꿀 수 있다고 알린다", () => {
    const only = quoteExcelSheetsHeadline([DOMESTIC]);
    assert.ok(only.startsWith("내자 견적서만 들어 있습니다"), only);
    assert.ok(only.includes("바꿀 수 있습니다"), only);
    assert.ok(quoteExcelSheetsHeadline([OH]).startsWith("OH 견적서만 들어 있습니다"));
  });

  test("매쳐뿐이면 종류가 정해지지 않는다고 말한다 · 하나도 못 알아보면 그 말을 한다", () => {
    assert.equal(quoteExcelSheetsHeadline([MATCHER]), MATCHER_ONLY_HEADLINE);
    assert.equal(quoteExcelSheetsHeadline([]), NO_QUOTE_SHEET_HEADLINE);
  });
});

describe("🔴 (b) 종류 라디오를 맞춰 줄까 — 한 종류뿐일 때만", () => {
  test("한 종류만 있으면 그 종류", () => {
    assert.equal(quoteExcelSuggestedKind([DOMESTIC]), "DOMESTIC");
    assert.equal(quoteExcelSuggestedKind([OH, MATCHER]), "OVERHAUL");
  });

  test("🔴 둘 다 있으면 맞춰 주지 않는다 — 사람이 고른다", () => {
    assert.equal(quoteExcelSuggestedKind([DOMESTIC, OH]), null);
  });

  test("🔴 매쳐뿐 · 아무것도 없음도 맞춰 주지 않는다", () => {
    assert.equal(quoteExcelSuggestedKind([MATCHER]), null);
    assert.equal(quoteExcelSuggestedKind([]), null);
  });
});

describe("🔴 (c) 고른 종류의 시트만 읽는다", () => {
  test("🔴 내자 → 내자 탭, OH → OH 탭", () => {
    const sheets = [DOMESTIC, MATCHER, OH];
    assert.equal(quoteExcelSheetIndexForKind(sheets, "DOMESTIC"), 0);
    assert.equal(quoteExcelSheetIndexForKind(sheets, "OVERHAUL"), 2);
  });

  test("🔴 짝지어지는 시트가 없으면 지정하지 않는다(null) — 조용히 딴 종류를 읽지 않는다", () => {
    assert.equal(quoteExcelSheetIndexForKind([DOMESTIC], "OVERHAUL"), null);
    assert.equal(quoteExcelSheetIndexForKind([MATCHER], "DOMESTIC"), null);
    assert.equal(quoteExcelSheetIndexForKind([DOMESTIC, OH], "CABLE"), null);
    assert.equal(quoteExcelSheetIndexForKind([], "DOMESTIC"), null);
  });

  /**
   * 🔴 2026-12-13 — 수정 화면이 「어느 탭으로 채웠는지」를 알릴 때, 고른 차례를 **사람에게
   * 보일 이름**으로 바꾸는 일을 부르는 쪽마다 손으로 적지 않는다(그 함수의 머리말).
   */
  test("🔴 차례 → 탭 이름 — 없는 차례 · null 이면 null(짐작해서 딴 탭의 이름을 적지 않는다)", () => {
    const sheets = [DOMESTIC, MATCHER, OH];
    assert.equal(quoteExcelSheetNameAt(sheets, 0), "내자견적서");
    assert.equal(quoteExcelSheetNameAt(sheets, 2), "OH견적서");
    // 🔵 **차례는 탭 순서지 목록의 자리가 아니다** — 1 은 매쳐이고, 3 은 그 파일에 없다.
    assert.equal(quoteExcelSheetNameAt(sheets, 1), "견적서");
    assert.equal(quoteExcelSheetNameAt(sheets, 3), null);
    assert.equal(quoteExcelSheetNameAt(sheets, null), null);
    assert.equal(quoteExcelSheetNameAt([], 0), null);
  });

  test("🔴 두 함수를 이으면 「그 종류의 탭 이름」이 된다 — 화면이 쓰는 그 짝", () => {
    const sheets = [DOMESTIC, MATCHER, OH];
    const nameFor = (kind: (typeof QUOTE_KINDS)[number]) =>
      quoteExcelSheetNameAt(sheets, quoteExcelSheetIndexForKind(sheets, kind));
    assert.equal(nameFor("DOMESTIC"), "내자견적서");
    assert.equal(nameFor("OVERHAUL"), "OH견적서");
    // 그 종류의 탭이 없으면 이름도 없다 — 화면은 그때 「이 엑셀에 없습니다」로 말한다.
    assert.equal(nameFor("CABLE"), null);
  });

  test("같은 양식이 두 탭이면 앞의 것 — 탭 차례 그대로다", () => {
    const first = sheet(1, "내자견적서", "GENERATOR_DOMESTIC");
    const second = sheet(4, "내자견적서(2)", "GENERATOR_DOMESTIC");
    assert.equal(quoteExcelSheetIndexForKind([first, second], "DOMESTIC"), 1);
  });

  test("어느 탭으로 채우는지 한 줄로 짚어 준다 · 짝이 없으면 그 사실을 말한다", () => {
    assert.equal(
      quoteExcelChosenSheetLine([DOMESTIC, OH], "OVERHAUL"),
      "[만들기]를 누르면 「OH견적서」 시트로 폼을 채웁니다. 저장 뒤 PDF 도 그 탭으로 나갑니다."
    );
    const none = quoteExcelChosenSheetLine([MATCHER], "OVERHAUL");
    assert.ok(none?.includes("엑셀이 알아본 시트로 채웁니다"), String(none));
    assert.equal(quoteExcelChosenSheetLine([], "DOMESTIC"), null);
  });

  /**
   * 🔴 2026-12-12 — 고른 종류는 **폼을 채울 탭이자 고객에게 나갈 장**이다. 꽂는 사본의
   * 활성 탭을 그 종류로 세우기 때문이다(server/services/quote-issue.ts 의
   * withQuoteKindSheetActive). 짝이 없으면 서버도 세우지 않으므로 PDF 는 엑셀에 적힌
   * 탭 그대로다 — 고르는 것을 막지 않는 대신 **그 사실을 적는다.**
   */
  test("🔴 PDF 가 어느 탭으로 나가는지도 같은 줄이 말한다 — 짝이 있을 때와 없을 때", () => {
    const chosen = quoteExcelChosenSheetLine([DOMESTIC, OH], "DOMESTIC");
    assert.ok(chosen?.includes("「내자견적서」 시트로 폼을 채웁니다"), String(chosen));
    assert.ok(chosen?.includes("저장 뒤 PDF 도 그 탭으로 나갑니다"), String(chosen));

    // 기타 견적서(CABLE)는 엑셀 양식에 탭이 없다 — 그래도 고를 수 있고, 그때를 말해 준다.
    const cable = quoteExcelChosenSheetLine([DOMESTIC, OH], "CABLE");
    assert.equal(
      cable,
      `고르신 ${quoteKindLabels.CABLE}의 시트가 이 엑셀에 없습니다 — 엑셀이 알아본 시트로 채웁니다. 저장 뒤 PDF 는 엑셀에 저장된 탭 그대로 나갑니다.`
    );
  });
});

/**
 * ============================================================================
 * 🔴 (d) 종류 곁에 적는 「이 파일에 있음」 (2026-12-12)
 * ============================================================================
 * 팝업이 엑셀을 넣은 뒤 종류를 고르게 바뀌면서, 종류마다 그 탭이 이 파일에 있는지를
 * 곁에 적는다. 🔴 **판정은 읽을 탭을 고르는 그 함수 하나**여야 한다 — 두 벌이 되면
 * 「있음」이라 적힌 종류를 골랐는데 읽을 탭이 없는 날이 온다.
 * ============================================================================
 */
describe("🔴 (d) 「이 파일에 있음」 — 읽을 탭을 고르는 그 규칙으로만 잰다", () => {
  test("🔴 어느 목록 · 어느 종류라도 「읽을 탭이 있다」와 같은 답이다", () => {
    const lists: QuoteExcelSheetInfo[][] = [[DOMESTIC, OH], [DOMESTIC], [OH, MATCHER], [MATCHER], [MATCHER_OH], []];
    let present = 0;
    for (const sheets of lists) {
      for (const kind of QUOTE_KINDS) {
        const has = quoteExcelHasKind(sheets, kind);
        assert.equal(has, quoteExcelSheetIndexForKind(sheets, kind) !== null, `${kind} / ${sheets.length}장`);
        if (has) present += 1;
      }
    }
    // 🔵 빈 표본으로 공짜 통과하지 않게 — 실제로 「있음」이 나온 자리를 센다.
    assert.equal(present, 5, "내자 2 · OH 3 이 아니다");
  });

  test("🔴 둘 다 든 파일 — 내자 · OH 는 있고 기타는 없다", () => {
    assert.equal(quoteExcelHasKind([DOMESTIC, OH], "DOMESTIC"), true);
    assert.equal(quoteExcelHasKind([DOMESTIC, OH], "OVERHAUL"), true);
    // 🔴 기타 견적서(CABLE)의 탭은 어떤 양식에도 없다 — 곁말이 붙을 일이 없다.
    assert.equal(quoteExcelHasKind([DOMESTIC, OH], "CABLE"), false);
  });

  test("🔴 갈래 없는 매쳐 · 빈 목록에는 하나도 붙지 않는다 — 짐작하지 않는다", () => {
    for (const kind of QUOTE_KINDS) {
      assert.equal(quoteExcelHasKind([MATCHER], kind), false, kind);
      assert.equal(quoteExcelHasKind([], kind), false, kind);
    }
  });

  test("곁말은 한마디다 — 화면이 이 글자를 그대로 쓴다", () => {
    assert.equal(SHEET_PRESENT_NOTE, "이 파일에 있음");
  });
});
