import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import NewQuoteDialog, {
  closeEventMeansCancel,
  newQuoteKindFieldVisible,
  openAsModal,
  type ModalDialogLike,
  NEW_QUOTE_DEFAULT_KIND,
  NEW_QUOTE_DIALOG_TITLE_ID,
  NEW_QUOTE_EXCEL_LABEL,
  NEW_QUOTE_EXCEL_ONLY_NOTE,
  NEW_QUOTE_EXCEL_ONLY_NOTE_ID,
  NEW_QUOTE_EXCEL_PICK_NOTE,
  NewQuoteDialogView,
  NewQuoteExcelNotice,
  NewQuoteKindFieldset,
  type NewQuoteDialogViewProps,
  type NewQuoteExcelReadState,
} from "./NewQuoteDialog";
import { takeNewQuoteExcelHandoff } from "./new-quote-excel-handoff";
import {
  BOTH_QUOTE_SHEETS_QUESTION,
  MATCHER_ONLY_HEADLINE,
  SHEET_FILLED_NOTE,
  SHEET_PRESENT_NOTE,
  quoteExcelSuggestedKind,
} from "./new-quote-excel-sheets";
import type { QuoteExcelSheetInfo } from "./quote-excel-parse";
import { QUOTE_EXCEL_READING_TEXT } from "./quote-excel-autofill";
import {
  newQuoteHrefForRepairCase,
  parseNewQuoteLink,
  parseNewQuoteStart,
} from "@/lib/domain/quote-new-link";
import { QUOTE_KINDS, quoteKindLabels } from "@/lib/validation/quote-input";

/**
 * ============================================================================
 * [새 견적서] 팝업 — 무엇을 그리고, 무엇을 누르면 무엇이 불리는가 (견적서 ⑤)
 * ============================================================================
 * 이 시험 환경에는 브라우저가 없다(정적 렌더뿐). 그래서 둘로 본다:
 *  · 창 전체(NewQuoteDialog)를 정적으로 그려 **기본 선택 · 접근성 속성**을 본다 — 열었을 때의
 *    첫 화면이다.
 *  · 창의 그림(NewQuoteDialogView)은 훅이 없어 함수로 불러 **요소 나무**를 얻을 수 있다. 거기서
 *    단추 · 라디오 · 창 자신에 붙은 처리기를 찾아 직접 불러 본다 — 누르기 · Esc · 바깥 누름
 *    (이웃 시험 QuotePrintView.test.tsx 와 같은 방법).
 * 목록이 이 창을 제자리에서 여는지는 quote-list-screen-source.test.ts 가, 덧붙이는 규칙은
 * lib/domain/quote-new-link.test.ts 가 본다.
 * ============================================================================
 */

const CASE_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const INTAKE_NUMBER = "D260706";
const CASE_HREF = newQuoteHrefForRepairCase({ repairCaseId: CASE_ID, intakeNumber: INTAKE_NUMBER });

type AnyProps = { children?: ReactNode } & Record<string, unknown>;

function* walk(node: ReactNode): Generator<ReactElement<AnyProps>> {
  if (Array.isArray(node)) {
    for (const child of node as ReactNode[]) yield* walk(child);
    return;
  }
  if (!isValidElement(node)) return;
  const element = node as ReactElement<AnyProps>;
  yield element;
  /**
   * 🔴 종류 칸은 **훅 없는 조각 하나**로 떼어져 있다(자리가 둘이라 — NewQuoteDialog.tsx).
   * 그 자리에서 펼치지 않으면 라디오가 요소 나무에서 사라져, 「무엇을 누르면 무엇이
   * 불리는가」를 따라가 볼 수 없다. 🔴 **이 하나만** 펼친다 — FileDropZone 처럼 훅을 쓰는
   * 조각을 함수로 부르면 렌더러 밖이라 그 자리에서 던진다.
   */
  if (element.type === NewQuoteKindFieldset) {
    yield* walk(NewQuoteKindFieldset(element.props as unknown as Parameters<typeof NewQuoteKindFieldset>[0]));
    return;
  }
  yield* walk(element.props.children);
}

/** 요소 안의 글자를 이어 붙인다. */
function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return (node as ReactNode[]).map(textOf).join("");
  if (isValidElement(node)) return textOf((node.props as AnyProps).children);
  return "";
}

/** 처리기를 불러 본다 — 붙어 있지 않으면 시험이 실패한다. */
function fire(handler: unknown, ...args: unknown[]): void {
  assert.equal(typeof handler, "function", "처리기가 붙어 있어야 한다");
  (handler as (...a: unknown[]) => void)(...args);
}

function renderView(
  overrides: Partial<
    Pick<NewQuoteDialogViewProps, "baseHref" | "kind" | "excelOnly" | "excelFile" | "excel" | "handoff">
  > = {}
) {
  const calls = {
    cancel: 0,
    kinds: [] as string[],
    excelOnly: [] as boolean[],
    picked: [] as (File | undefined)[],
  };
  const dialog = NewQuoteDialogView({
    baseHref: "/quotes/new",
    kind: NEW_QUOTE_DEFAULT_KIND,
    excelOnly: false,
    excelFile: null,
    excel: null,
    handoff: null,
    onKindChange: (kind) => {
      calls.kinds.push(kind);
    },
    onExcelOnlyChange: (value) => {
      calls.excelOnly.push(value);
    },
    onPickExcel: (file) => {
      calls.picked.push(file);
    },
    onCancel: () => {
      calls.cancel += 1;
    },
    ...overrides,
  }) as ReactElement<AnyProps>;
  const elements = [...walk(dialog)];
  const radios = elements.filter((element) => element.type === "input" && element.props.type === "radio");
  const checkboxes = elements.filter((element) => element.type === "input" && element.props.type === "checkbox");
  const links = elements.filter((element) => typeof element.props.href === "string");
  const button = (name: string) => {
    const found = elements.filter((element) => element.type === "button" && textOf(element.props.children).trim() === name);
    assert.equal(found.length, 1, `[${name}] 단추가 하나가 아니다`);
    return found[0];
  };
  /** 엑셀 전용일 때만 있는 떨구는 자리(공통 조각 FileDropZone). 없으면 undefined. */
  const dropZone = elements.find((element) => element.props.name === "new-quote-excel");
  return { dialog, elements, radios, checkboxes, links, button, dropZone, calls };
}

/** 알아본 시트 하나 — 시험이 쓰는 것만 채운다. */
function sheetInfo(
  index: number,
  name: string,
  form: QuoteExcelSheetInfo["form"],
  filled = true
): QuoteExcelSheetInfo {
  return { index, name, form, recognizedBy: "header", filled };
}

const DOMESTIC_SHEET = sheetInfo(0, "내자견적서", "GENERATOR_DOMESTIC");
const OH_SHEET = sheetInfo(2, "OH견적서", "GENERATOR_OH");
/** 🔴 「OH작업」 이름표를 읽지 못해 갈래가 없는 매쳐 시트(2026-09-17). */
const MATCHER_SHEET = sheetInfo(1, "견적서", "MATCHER", false);
/** 그 이름표로 OH 로 갈린 매쳐 시트 — 탭 이름은 똑같이 「견적서」다. */
const MATCHER_OH_SHEET = sheetInfo(1, "견적서", "MATCHER_OH");

const readState = (sheets: QuoteExcelSheetInfo[]): NewQuoteExcelReadState => ({ status: "read", sheets });

/** 창의 그림을 글자로 — renderView 와 같은 기본값에 넘긴 것만 바꾼다. */
function renderViewHtml(overrides: Partial<NewQuoteDialogViewProps> = {}): string {
  return renderToStaticMarkup(
    <NewQuoteDialogView
      baseHref="/quotes/new"
      kind={NEW_QUOTE_DEFAULT_KIND}
      excelOnly={false}
      excelFile={null}
      excel={null}
      handoff={null}
      onKindChange={() => {}}
      onExcelOnlyChange={() => {}}
      onPickExcel={() => {}}
      onCancel={() => {}}
      {...overrides}
    />
  );
}

/** 창의 소스 — 공백을 한 칸으로 접은 것(아래 「창이 제자리에서 쓴다」 시험들이 본다). */
const dialogSource = () =>
  readFileSync(new URL("./NewQuoteDialog.tsx", import.meta.url), "utf8").replace(/\s+/g, " ");

/** 정적 렌더의 `<태그 …>` 들. 속성은 글자로 본다. */
const inputTags = (html: string) => html.match(/<input [^>]*>/g) ?? [];
const linkTags = (html: string) => html.match(/<a [^>]*>/g) ?? [];
/** 속성 값의 `&amp;` 를 되돌린다 — 주소를 되읽기 위해. */
const hrefOf = (tag: string) => (tag.match(/href="([^"]*)"/)?.[1] ?? "").replaceAll("&amp;", "&");
const queryOf = (href: string) => Object.fromEntries(new URL(href, "https://example.invalid").searchParams.entries());

describe("기본 선택 — 창을 열면 지금까지의 [새 견적서] 그대로(내자 · 엑셀 전용 아님)", () => {
  const html = renderToStaticMarkup(<NewQuoteDialog baseHref="/quotes/new" onCancel={() => {}} />);

  test("🔴 내자 견적서가 골라져 있고 OH · 케이블은 아니다", () => {
    const kindRadios = inputTags(html).filter((tag) => tag.includes('type="radio"'));
    // 셋이다 — 내자 · OH · 케이블(2026-09-16 케이블 ③에서 케이블이 늘었다).
    assert.equal(kindRadios.length, 3, html);
    const domestic = kindRadios.find((tag) => tag.includes('value="DOMESTIC"'));
    const overhaul = kindRadios.find((tag) => tag.includes('value="OVERHAUL"'));
    const cable = kindRadios.find((tag) => tag.includes('value="CABLE"'));
    assert.ok(domestic?.includes("checked"), `내자가 골라져 있지 않다: ${domestic}`);
    assert.ok(!overhaul?.includes("checked"), `OH 가 골라져 있다: ${overhaul}`);
    assert.ok(!cable?.includes("checked"), `케이블이 골라져 있다: ${cable}`);
    assert.equal(NEW_QUOTE_DEFAULT_KIND, "DOMESTIC");
  });

  test("🔴 엑셀 전용은 꺼져 있다", () => {
    const boxes = inputTags(html).filter((tag) => tag.includes('type="checkbox"'));
    assert.equal(boxes.length, 1, html);
    assert.ok(!boxes[0].includes("checked"), boxes[0]);
  });

  test("🔴 [만들기]는 고른 그대로(내자 · 엑셀 전용 아님)를 주소에 싣는다", () => {
    const links = linkTags(html);
    assert.equal(links.length, 1, "링크가 [만들기] 하나가 아니다");
    assert.equal(hrefOf(links[0]), "/quotes/new?kind=DOMESTIC");
    assert.deepEqual(parseNewQuoteStart(queryOf(hrefOf(links[0]))), { kind: "DOMESTIC", excelOnly: false });
    assert.ok(html.includes(">만들기</a>"), "[만들기] 글자가 링크에 없다");
  });

  test("🔴 수리 건 탭에서 열면 [만들기] 주소에 그 건의 인수번호 · 건 id 가 그대로 있다", () => {
    const caseHtml = renderToStaticMarkup(<NewQuoteDialog baseHref={CASE_HREF} onCancel={() => {}} />);
    const href = hrefOf(linkTags(caseHtml)[0] ?? "");
    assert.ok(href.startsWith(`${CASE_HREF}&`), href);
    assert.deepEqual(parseNewQuoteLink(queryOf(href)), { intakeNumber: INTAKE_NUMBER, repairCaseId: CASE_ID });
    assert.deepEqual(parseNewQuoteStart(queryOf(href)), { kind: "DOMESTIC", excelOnly: false });
  });

  test("두 선택지의 글자와 엑셀 전용 설명이 보인다 — 설명은 폼의 스위치와 뜻이 같다", () => {
    for (const kind of QUOTE_KINDS) {
      assert.ok(html.includes(quoteKindLabels[kind]), `${quoteKindLabels[kind]} 가 없다`);
    }
    assert.ok(html.includes("엑셀 전용 견적서"), html);
    assert.ok(html.includes(NEW_QUOTE_EXCEL_ONLY_NOTE), html);
    // 폼의 스위치 설명(QuoteAttachmentParts 의 ExcelOnlySwitch)과 같은 세 가지를 말한다.
    for (const phrase of ["손으로 만든 엑셀로 발행합니다", "작업비", "공급가액을 직접 적습니다"]) {
      assert.ok(NEW_QUOTE_EXCEL_ONLY_NOTE.includes(phrase), `설명에 '${phrase}' 가 없다`);
    }
  });
});

describe("두 선택지 — 고르면 창의 상태로 올라간다", () => {
  test("🔴 종류는 라디오 셋 — 같은 묶음, 차례는 내자 → OH → 케이블", () => {
    const { radios } = renderView();
    assert.deepEqual(
      radios.map((radio) => radio.props.value),
      [...QUOTE_KINDS]
    );
    assert.deepEqual([...QUOTE_KINDS], ["DOMESTIC", "OVERHAUL", "CABLE"]);
    assert.equal(new Set(radios.map((radio) => radio.props.name)).size, 1, "라디오가 한 묶음이 아니다");
  });

  test("🔴 고른 종류가 그대로 올라간다 — OH · 케이블 · 내자", () => {
    const { radios, calls } = renderView();
    fire(radios.find((radio) => radio.props.value === "OVERHAUL")?.props.onChange);
    fire(radios.find((radio) => radio.props.value === "CABLE")?.props.onChange);
    fire(radios.find((radio) => radio.props.value === "DOMESTIC")?.props.onChange);
    assert.deepEqual(calls.kinds, ["OVERHAUL", "CABLE", "DOMESTIC"]);
    assert.equal(calls.cancel, 0, "고르기가 창을 닫는다");
  });

  test("🔴 엑셀 전용 체크 상자는 누른 방향 그대로 올라간다", () => {
    const { checkboxes, calls } = renderView();
    assert.equal(checkboxes.length, 1);
    fire(checkboxes[0].props.onChange, { target: { checked: true } });
    fire(checkboxes[0].props.onChange, { target: { checked: false } });
    assert.deepEqual(calls.excelOnly, [true, false]);
  });

  /**
   * 🔴 2026-12-12 에 **엑셀을 넣은 뒤**로 바뀌었다 — 엑셀 전용인데 넣은 파일이 없으면 종류
   * 칸 자체가 없다(아래 「차례가 뒤집힌다」). 그래서 이 시험은 파일을 넣은 창에서 잰다.
   * 재는 것은 그대로다: 받은 값이 그대로 라디오에 그려지는가.
   */
  test("받은 값이 그대로 그려진다 — OH · 엑셀 전용", () => {
    const { radios, checkboxes } = renderView({
      kind: "OVERHAUL",
      excelOnly: true,
      excelFile: { name: "수기 견적.xlsx" },
      excel: readState([OH_SHEET]),
    });
    assert.deepEqual(
      radios.map((radio) => [radio.props.value, radio.props.checked]),
      [
        ["DOMESTIC", false],
        ["OVERHAUL", true],
        ["CABLE", false],
      ]
    );
    assert.equal(checkboxes[0].props.checked, true);
  });

  test("받은 값이 그대로 그려진다 — 케이블(2026-09-16 케이블 ③)", () => {
    const { radios, checkboxes } = renderView({ kind: "CABLE", excelOnly: false });
    assert.deepEqual(
      radios.map((radio) => [radio.props.value, radio.props.checked]),
      [
        ["DOMESTIC", false],
        ["OVERHAUL", false],
        ["CABLE", true],
      ]
    );
    assert.equal(checkboxes[0].props.checked, false);
  });
});

describe("[만들기] — newQuoteHref 에 두 값을 덧붙인 주소로 간다", () => {
  test("🔴 맨 `/quotes/new` — OH · 엑셀 전용", () => {
    const { links } = renderView({ kind: "OVERHAUL", excelOnly: true });
    assert.equal(links.length, 1);
    assert.equal(textOf(links[0].props.children), "만들기");
    assert.equal(links[0].props.href, "/quotes/new?kind=OVERHAUL&excelOnly=1");
  });

  test("🔴 수리 건 주소 — 인수번호 · 건 id 가 남고 두 값이 더해진다", () => {
    const { links } = renderView({ baseHref: CASE_HREF, kind: "OVERHAUL", excelOnly: true });
    const href = links[0].props.href as string;
    assert.deepEqual(parseNewQuoteLink(queryOf(href)), { intakeNumber: INTAKE_NUMBER, repairCaseId: CASE_ID });
    assert.deepEqual(parseNewQuoteStart(queryOf(href)), { kind: "OVERHAUL", excelOnly: true });
  });

  test("[만들기]는 창을 닫는 길(onCancel)을 부르지 않는다 — 고른 값을 실은 주소로 갈 뿐이다", () => {
    const { links, calls } = renderView();
    // 붙은 처리기는 인계 상자 하나뿐이다(아래 「인계 상자」) — 창을 닫지 않는다.
    fire(links[0].props.onClick);
    assert.equal(calls.cancel, 0);
    assert.equal(calls.kinds.length, 0);
  });
});

// ───────────────────────────── 엑셀 전용 — 팝업 안에서 엑셀을 올린다 (견적서 ⑤b)

describe("🔴 파일 칸은 엑셀 전용을 켤 때만 나온다", () => {
  test("꺼져 있으면 떨구는 자리도 고르기 단추도 없다", () => {
    const { dropZone } = renderView({ excelOnly: false });
    assert.equal(dropZone, undefined, "엑셀 전용이 아닌데 파일 자리가 있다");
    const html = renderToStaticMarkup(<NewQuoteDialog baseHref="/quotes/new" onCancel={() => {}} />);
    assert.ok(!html.includes('data-file-drop="new-quote-excel"'), html);
    assert.ok(!inputTags(html).some((tag) => tag.includes('type="file"')), html);
  });

  test("🔴 켜면 떨구는 자리 · 고르기 칸이 나타난다 — 하나만 받는다", () => {
    const { dropZone } = renderView({ excelOnly: true });
    assert.ok(dropZone, "엑셀 전용인데 파일 자리가 없다");
    assert.equal(dropZone.props.multiple, false, "여럿을 받는 자리로 그렸다");
    const html = renderToStaticMarkup(
      <NewQuoteDialogView
        baseHref="/quotes/new"
        kind="DOMESTIC"
        excelOnly
        excelFile={null}
        excel={null}
        handoff={null}
        onKindChange={() => {}}
        onExcelOnlyChange={() => {}}
        onPickExcel={() => {}}
        onCancel={() => {}}
      />
    );
    assert.ok(html.includes('data-file-drop="new-quote-excel"'), html);
    assert.ok(inputTags(html).some((tag) => tag.includes('type="file"')), "고르기 칸이 없다");
    assert.ok(html.includes(NEW_QUOTE_EXCEL_LABEL), html);
    assert.ok(html.includes(NEW_QUOTE_EXCEL_PICK_NOTE), html);
  });

  test("🔴 떨구기와 고르기가 같은 길을 탄다 — 둘 다 onPickExcel", () => {
    const { dropZone, elements, calls } = renderView({ excelOnly: true });
    const file = new File(["x"], "견적.xlsx");
    fire(dropZone?.props.onFiles, [file]);
    const picker = elements.find((element) => typeof element.props.onFile === "function");
    assert.ok(picker, "고르기 단추가 없다");
    fire(picker.props.onFile, file);
    assert.deepEqual(calls.picked, [file, file]);
  });

  test("파일을 고르면 이름이 보이고 [다른 파일로] 로 바뀐다", () => {
    const { elements } = renderView({ excelOnly: true, excelFile: { name: "수기 견적.xlsx" } });
    const texts = elements.map((element) => textOf(element.props.children));
    assert.ok(texts.some((text) => text.includes("수기 견적.xlsx")), "고른 파일 이름이 없다");
    const picker = elements.find((element) => typeof element.props.onFile === "function");
    assert.equal(picker?.props.label, "다른 파일로");
  });
});

describe("🔴 무엇이 들어 있는지 알린다 — 알아본 시트는 늘 다 싣는다", () => {
  const notice = (excel: NewQuoteExcelReadState, kind: NewQuoteDialogViewProps["kind"] = "DOMESTIC") =>
    renderToStaticMarkup(<NewQuoteExcelNotice excel={excel} kind={kind} />);

  test("🔴 둘 다 든 파일은 **둘 다** 알리고 어느 것으로 저장할지 묻는다 — 하나로 줄이지 않는다", () => {
    const html = notice(readState([DOMESTIC_SHEET, MATCHER_SHEET, OH_SHEET]));
    assert.ok(html.includes(BOTH_QUOTE_SHEETS_QUESTION), html);
    for (const sheet of [DOMESTIC_SHEET, MATCHER_SHEET, OH_SHEET]) {
      assert.ok(html.includes(sheet.name), `${sheet.name} 줄이 없다: ${html}`);
    }
  });

  test("🔴 `filled` 가 거짓인 시트도 목록에 있다 — 거르는 막이 아니다", () => {
    const empty = sheetInfo(3, "빈 OH견적서", "GENERATOR_OH", false);
    const html = notice(readState([DOMESTIC_SHEET, empty]));
    assert.ok(html.includes("빈 OH견적서"), html);
    // 「작성된 것으로 보임」은 filled 인 줄에만 붙는다.
    assert.equal(html.split(SHEET_FILLED_NOTE).length - 1, 1, html);
  });

  test("하나만 들어 있으면 그 종류를 말하고, 읽을 탭을 짚어 준다", () => {
    const html = notice(readState([DOMESTIC_SHEET]));
    assert.ok(html.includes("내자 견적서만 들어 있습니다"), html);
    assert.ok(html.includes("「내자견적서」 시트로 폼을 채웁니다"), html);
    assert.ok(!html.includes(BOTH_QUOTE_SHEETS_QUESTION), html);
  });

  test("🔴 매쳐 OH 파일 하나 — 탭 이름이 「견적서」여도 OH 로 말하고 그 탭을 짚는다", () => {
    const html = notice(readState([MATCHER_OH_SHEET]), "OVERHAUL");
    assert.ok(html.includes("OH 견적서만 들어 있습니다"), html);
    assert.ok(html.includes("바꿀 수 있습니다"), html);
    assert.ok(html.includes("「견적서」 시트로 폼을 채웁니다"), html);
  });

  test("갈래를 못 가른 매쳐 시트는 종류가 정해지지 않는다 — 있는 그대로 알리고 사람이 고른다", () => {
    const html = notice(readState([MATCHER_SHEET]));
    assert.ok(html.includes(MATCHER_ONLY_HEADLINE), html);
    assert.ok(html.includes("견적서"), html);
  });

  test("읽는 중 · 못 읽은 까닭 — 통로가 준 문장 그대로", () => {
    assert.ok(notice({ status: "reading" }).includes(QUOTE_EXCEL_READING_TEXT));
    const reason = "견적서 시트(내자견적서 · OH견적서 · 견적서)를 찾지 못했습니다.";
    const failed = notice({ status: "failed", reason });
    assert.ok(failed.includes(reason), failed);
    assert.ok(failed.includes('role="alert"'), failed);
  });

  test("고르기 전에는 아무 말도 하지 않는다", () => {
    assert.equal(renderToStaticMarkup(<NewQuoteExcelNotice excel={null} kind="DOMESTIC" />), "");
  });
});

/**
 * ============================================================================
 * 🔴 엑셀 전용이면 차례가 뒤집힌다 — 엑셀을 넣은 뒤에 종류를 고른다 (2026-12-12)
 * ============================================================================
 * 「엑셀 전용 견적서를 누르면 견적서 종류가 사라지고, 엑셀을 넣은 다음에 견적서 종류를
 * 선택하도록. 탭이 1개밖에 없으면 그 견적서 종류로 선택되어 있고(종류 변경 가능).」
 *
 * 재는 것 다섯: ① 켜면 사라진다 ② 넣으면 **파일 자리 뒤에** 나타난다 ③ 그 파일에 있는
 * 종류에만 곁말이 붙는다 ④ 없는 종류도 고를 수 있고 무슨 일이 생기는지 알린다
 * ⑤ 🔴 **엑셀 전용이 아닌 길은 그대로**다(맨 위 · 라디오 셋 · 파일 자리 없음).
 * ============================================================================
 */
describe("🔴 엑셀 전용이면 차례가 뒤집힌다 — 엑셀을 넣은 뒤에 종류를 고른다 (2026-12-12)", () => {
  const isKindFieldset = (element: ReactElement<AnyProps>) => element.type === "fieldset";
  const isDropZone = (element: ReactElement<AnyProps>) => element.props.name === "new-quote-excel";
  const isExcelOnlyBox = (element: ReactElement<AnyProps>) =>
    element.type === "input" && element.props.type === "checkbox";
  const isNotice = (element: ReactElement<AnyProps>) => element.type === NewQuoteExcelNotice;

  /** 그리는 차례에서 몇 번째인가 — walk 는 그린 순서대로 준다. 없으면 시험이 실패한다. */
  function orderOf(
    elements: ReactElement<AnyProps>[],
    found: (element: ReactElement<AnyProps>) => boolean,
    what: string
  ): number {
    const at = elements.findIndex(found);
    assert.notEqual(at, -1, `${what} 를 찾지 못했다`);
    return at;
  }

  /** 종류 라디오 라벨 하나의 글자 — 이름표에 곁말이 이어 붙는다. */
  function kindLabelText(elements: ReactElement<AnyProps>[], kind: (typeof QUOTE_KINDS)[number]): string {
    const found = elements.filter(
      (element) => element.type === "label" && textOf(element.props.children).startsWith(quoteKindLabels[kind])
    );
    assert.equal(found.length, 1, `${quoteKindLabels[kind]} 라벨이 하나가 아니다`);
    return textOf(found[0].props.children);
  }

  const bothSheets = () => ({
    excelOnly: true as const,
    excelFile: { name: "둘 다.xlsx" },
    excel: readState([DOMESTIC_SHEET, OH_SHEET]),
  });

  test("🔴 ① 켜면 종류 칸이 사라진다 — 넣은 파일이 없으면 라디오도 묶음도 없다", () => {
    const { radios, elements, dropZone } = renderView({ excelOnly: true });
    assert.equal(radios.length, 0, "엑셀을 넣기 전인데 종류 라디오가 있다");
    assert.equal(elements.filter(isKindFieldset).length, 0, "종류 묶음이 남아 있다");
    assert.ok(dropZone, "파일 자리는 그대로 있어야 한다");
    const html = renderViewHtml({ excelOnly: true });
    assert.ok(!html.includes(">견적서 종류</legend>"), html);
  });

  test("🔴 ② 엑셀을 넣으면 종류 칸이 **파일 자리 뒤에** 나타난다", () => {
    const { radios, elements } = renderView(bothSheets());
    assert.deepEqual(
      radios.map((radio) => radio.props.value),
      [...QUOTE_KINDS],
      "넣었는데 종류 라디오 셋이 아니다"
    );
    const fieldset = orderOf(elements, isKindFieldset, "종류 묶음");
    assert.ok(orderOf(elements, isExcelOnlyBox, "엑셀 전용 체크 상자") < fieldset, "종류 칸이 체크 상자보다 앞이다");
    assert.ok(orderOf(elements, isDropZone, "파일 자리") < fieldset, "종류 칸이 파일 자리보다 앞이다");
    // 🔴 파란 안내보다도 뒤다 — 그 안내가 「아래에서 바꿀 수 있습니다」라고 말한다.
    assert.ok(orderOf(elements, isNotice, "파란 안내") < fieldset, "종류 칸이 안내보다 앞이다");
  });

  test("🔴 ③ 그 파일에 있는 종류에만 곁말이 붙는다 — 판정은 읽개가 준 목록이다", () => {
    const { elements } = renderView(bothSheets());
    assert.equal(kindLabelText(elements, "DOMESTIC"), `${quoteKindLabels.DOMESTIC}${SHEET_PRESENT_NOTE}`);
    assert.equal(kindLabelText(elements, "OVERHAUL"), `${quoteKindLabels.OVERHAUL}${SHEET_PRESENT_NOTE}`);
    // 🔴 기타 견적서의 탭은 엑셀 양식에 없다 — 곁말도 없다.
    assert.equal(kindLabelText(elements, "CABLE"), quoteKindLabels.CABLE);
  });

  test("🔴 ③ 한 종류만 든 파일 · 갈래 없는 매쳐 — 붙는 곳이 정확히 그만큼이다", () => {
    const one = renderView({ excelOnly: true, excelFile: { name: "내자만.xlsx" }, excel: readState([DOMESTIC_SHEET]) });
    assert.equal(kindLabelText(one.elements, "DOMESTIC"), `${quoteKindLabels.DOMESTIC}${SHEET_PRESENT_NOTE}`);
    assert.equal(kindLabelText(one.elements, "OVERHAUL"), quoteKindLabels.OVERHAUL);
    assert.equal(kindLabelText(one.elements, "CABLE"), quoteKindLabels.CABLE);

    // 갈래를 못 가른 매쳐는 종류가 정해지지 않는다 — 어느 종류에도 「있음」이라 적지 않는다.
    const matcher = renderView({
      excelOnly: true,
      excelFile: { name: "매쳐.xlsx" },
      excel: readState([MATCHER_SHEET]),
    });
    assert.equal(matcher.radios.length, 3, "매쳐 파일인데 종류 칸이 없다");
    for (const kind of QUOTE_KINDS) assert.equal(kindLabelText(matcher.elements, kind), quoteKindLabels[kind]);
  });

  test("🔴 ④ 그 파일에 없는 종류도 고를 수 있고, 고르면 무슨 일이 생기는지 알린다", () => {
    const { radios, calls } = renderView({ ...bothSheets(), kind: "CABLE" });
    for (const radio of radios) assert.ok(!radio.props.disabled, `${radio.props.value} 라디오가 잠겼다`);
    fire(radios.find((radio) => radio.props.value === "CABLE")?.props.onChange);
    assert.deepEqual(calls.kinds, ["CABLE"]);
    // 🔴 그 종류의 탭이 없으면 활성 탭을 세우지 않으므로 PDF 는 엑셀에 적힌 탭으로 나간다
    //    (server/services/quote-issue.ts 의 withQuoteKindSheetActive, 2026-12-12).
    const html = renderToStaticMarkup(<NewQuoteExcelNotice excel={readState([DOMESTIC_SHEET, OH_SHEET])} kind="CABLE" />);
    assert.ok(html.includes("고르신 기타 견적서의 시트가 이 엑셀에 없습니다"), html);
    assert.ok(html.includes("저장 뒤 PDF 는 엑셀에 저장된 탭 그대로 나갑니다"), html);
  });

  test("🔴 ⑤ 엑셀 전용이 아니면 지금 그대로 — 종류가 맨 위, 파일 자리도 곁말도 없다", () => {
    const { radios, elements } = renderView();
    assert.deepEqual(
      radios.map((radio) => radio.props.value),
      [...QUOTE_KINDS]
    );
    const fieldset = orderOf(elements, isKindFieldset, "종류 묶음");
    assert.ok(fieldset < orderOf(elements, isExcelOnlyBox, "엑셀 전용 체크 상자"), "종류 칸이 맨 위가 아니다");
    assert.equal(elements.filter(isDropZone).length, 0, "엑셀 전용이 아닌데 파일 자리가 있다");
    for (const kind of QUOTE_KINDS) assert.equal(kindLabelText(elements, kind), quoteKindLabels[kind]);
    // 🔴 읽어 둔 시트가 남아 있어도 엑셀 전용을 끄면 곁말이 붙지 않는다.
    const off = renderView({ excelOnly: false, excel: readState([DOMESTIC_SHEET, OH_SHEET]) });
    for (const kind of QUOTE_KINDS) assert.equal(kindLabelText(off.elements, kind), quoteKindLabels[kind]);
  });

  test("🔴 읽는 중 · 못 읽은 파일에서도 종류를 고를 수 있다 — 기본값에 갇히지 않는다", () => {
    const states: NewQuoteExcelReadState[] = [
      { status: "reading" },
      { status: "failed", reason: "옛 엑셀 형식이라 칸을 채우지 못했습니다" },
      readState([]),
    ];
    for (const excel of states) {
      const { radios } = renderView({ excelOnly: true, excel });
      assert.equal(radios.length, 3, `${excel.status}: 종류 칸이 없다`);
      // 알아본 시트가 없으니 곁말은 하나도 없다 — 짐작해서 붙이지 않는다.
      const html = renderViewHtml({ excelOnly: true, excel });
      assert.ok(html.includes(">견적서 종류</legend>"), html);
      assert.ok(!html.includes(SHEET_PRESENT_NOTE), html);
    }
  });

  test("🔴 보이는 규칙 — 엑셀 전용이 아니면 늘, 엑셀 전용이면 넣은 뒤", () => {
    assert.equal(newQuoteKindFieldVisible(false, null), true);
    assert.equal(newQuoteKindFieldVisible(false, readState([DOMESTIC_SHEET])), true);
    assert.equal(newQuoteKindFieldVisible(true, null), false);
    assert.equal(newQuoteKindFieldVisible(true, { status: "reading" }), true);
    assert.equal(newQuoteKindFieldVisible(true, { status: "failed", reason: "x" }), true);
    assert.equal(newQuoteKindFieldVisible(true, readState([])), true);
    // 🔴 창이 **그 규칙을 제자리에서** 쓴다 — 자리는 둘이고 그림은 하나다.
    const source = dialogSource();
    assert.ok(
      source.includes("const kindField = newQuoteKindFieldVisible(excelOnly, excel) ? ( <NewQuoteKindFieldset"),
      "창이 보이는 규칙을 쓰지 않는다"
    );
    assert.ok(source.includes("{excelOnly ? null : kindField}"), "엑셀 전용일 때 위 자리를 비우지 않는다");
    assert.equal(source.split("<NewQuoteKindFieldset").length - 1, 1, "종류 칸을 그리는 곳이 하나가 아니다");
  });

  test("🔴 탭이 한 종류뿐이면 그 종류로 골라 둔다 — 읽고 나서 라디오를 맞춘다", () => {
    // 규칙 자체는 값으로 본다(new-quote-excel-sheets.test.ts). 여기서는 창이 읽기가 끝나는
    // 그 자리에서 그 규칙을 부르는지 본다 — 그려 보는 시험으로는 닿지 못하는 자리다.
    assert.equal(quoteExcelSuggestedKind([OH_SHEET]), "OVERHAUL");
    assert.equal(quoteExcelSuggestedKind([DOMESTIC_SHEET, OH_SHEET]), null);
    assert.ok(
      dialogSource().includes(
        "const suggested = quoteExcelSuggestedKind(result.sheets); if (suggested !== null) setKind(suggested);"
      ),
      "읽은 뒤 종류를 맞춰 주지 않는다"
    );
  });

  test("🔴 엑셀 전용을 끄면 파일과 읽은 결과만 놓는다 — 고른 종류는 날아가지 않는다", () => {
    assert.ok(
      dialogSource().includes(
        "function changeExcelOnly(next: boolean) { setExcelOnly(next); if (next) return; excelReader.cancel(); setExcelFile(null); setExcel(null); }"
      ),
      "껐다 켤 때 고른 종류까지 지운다"
    );
  });
});

describe("🔴 종류 라디오는 잠기지 않는다 — 맞춰 주기만 한다", () => {
  test("엑셀을 읽은 뒤에도 셋 다 고를 수 있다", () => {
    const { radios, calls } = renderView({
      excelOnly: true,
      kind: "OVERHAUL",
      excelFile: { name: "견적.xlsx" },
      excel: readState([OH_SHEET]),
    });
    for (const radio of radios) assert.ok(!radio.props.disabled, `${radio.props.value} 라디오가 잠겼다`);
    fire(radios.find((radio) => radio.props.value === "DOMESTIC")?.props.onChange);
    assert.deepEqual(calls.kinds, ["DOMESTIC"]);
  });

  test("🔴 매쳐 OH 로 맞춰 준 뒤에도 내자로 바꿀 수 있다", () => {
    const { radios, calls } = renderView({
      excelOnly: true,
      kind: "OVERHAUL",
      excelFile: { name: "매쳐 견적.xlsx" },
      excel: readState([MATCHER_OH_SHEET]),
    });
    for (const radio of radios) assert.ok(!radio.props.disabled, `${radio.props.value} 라디오가 잠겼다`);
    fire(radios.find((radio) => radio.props.value === "DOMESTIC")?.props.onChange);
    assert.deepEqual(calls.kinds, ["DOMESTIC"]);
  });
});

describe("🔴 인계 상자 — [만들기]가 파일과 고른 시트 차례를 건넨다", () => {
  test("🔴 엑셀을 골랐으면 파일과 시트 차례가 담긴다", () => {
    const file = new File(["x"], "둘 다.xlsx");
    const { links } = renderView({
      excelOnly: true,
      kind: "OVERHAUL",
      excelFile: file,
      excel: readState([DOMESTIC_SHEET, OH_SHEET]),
      handoff: { file, sheetIndex: OH_SHEET.index },
    });
    fire(links[0].props.onClick);
    const taken = takeNewQuoteExcelHandoff();
    assert.equal(taken?.file, file);
    assert.equal(taken?.sheetIndex, OH_SHEET.index, "고른 종류(OH)의 탭 차례가 아니다");
  });

  test("🔴 한 번 꺼내면 비워진다 — 그 주소를 다시 열어도 엉뚱한 파일이 붙지 않는다", () => {
    const file = new File(["x"], "한 번만.xlsx");
    const { links } = renderView({ excelOnly: true, excelFile: file, handoff: { file, sheetIndex: 0 } });
    fire(links[0].props.onClick);
    assert.ok(takeNewQuoteExcelHandoff() !== null, "담기지 않았다");
    assert.equal(takeNewQuoteExcelHandoff(), null, "두 번째에도 파일이 남아 있다");
  });

  test("🔴 빈 상자를 꺼내도 아무 일이 없다 — 새로고침 · 주소 직접 입력 · 뒤로가기의 보통 상태다", () => {
    assert.equal(takeNewQuoteExcelHandoff(), null);
    assert.equal(takeNewQuoteExcelHandoff(), null);
  });

  test("🔴 담을 것이 없으면 [만들기]가 상자를 **비우고** 간다 — 고르다 만 파일이 따라가지 않게", () => {
    const stale = new File(["x"], "앞서 고른 것.xlsx");
    const first = renderView({ excelOnly: true, excelFile: stale, handoff: { file: stale, sheetIndex: 1 } });
    fire(first.links[0].props.onClick);
    // 엑셀 전용을 껐다(또는 파일을 고르지 않았다) — 담을 것이 없다.
    const second = renderView({ excelOnly: false, handoff: null });
    fire(second.links[0].props.onClick);
    assert.equal(takeNewQuoteExcelHandoff(), null, "앞서 고른 파일이 상자에 남았다");
  });
});

describe("[취소] · Esc · 바깥 누름 = 취소", () => {
  test("🔴 [취소] 단추", () => {
    const { button, calls } = renderView();
    const cancel = button("취소");
    assert.equal(cancel.props.type, "button");
    fire(cancel.props.onClick);
    assert.equal(calls.cancel, 1);
    assert.deepEqual(calls.kinds, []);
  });

  test("🔴 Esc — 브라우저가 제멋대로 닫지 않게 막고 [취소]와 같은 길로 닫는다", () => {
    const { dialog, calls } = renderView();
    let prevented = false;
    fire(dialog.props.onCancel, {
      preventDefault: () => {
        prevented = true;
      },
    });
    assert.equal(prevented, true, "Esc 의 기본 동작을 막지 않는다");
    assert.equal(calls.cancel, 1);
  });

  test("브라우저가 cancel 없이 창을 닫아도(close) 같은 길을 탄다 — 부모가 열린 줄 알고 남지 않게", () => {
    const { dialog, calls } = renderView();
    // close 가 도착한 순간 창은 닫혀 있다.
    fire(dialog.props.onClose, { currentTarget: { open: false } });
    assert.equal(calls.cancel, 1);
  });

  test("🔴 바깥(배경) 누름은 취소, 창 안쪽 누름은 아니다", () => {
    const { dialog, calls } = renderView();
    const self = {};
    fire(dialog.props.onClick, { target: self, currentTarget: self });
    assert.equal(calls.cancel, 1, "배경을 눌러도 닫히지 않는다");
    fire(dialog.props.onClick, { target: {}, currentTarget: self });
    assert.equal(calls.cancel, 1, "창 안쪽을 눌렀는데 닫힌다");
  });

  test("안쪽 칸이 창을 꽉 채운다 — 창 자신이 받는 누름이 배경뿐이게(창에는 안쪽 여백이 없다)", () => {
    const { dialog } = renderView();
    const className = String(dialog.props.className);
    assert.ok(className.split(" ").includes("p-0"), className);
    const inner = dialog.props.children as ReactElement<AnyProps>;
    assert.ok(isValidElement(inner), "창의 자식이 칸 하나가 아니다");
    assert.ok(String(inner.props.className).split(" ").includes("p-4"), String(inner.props.className));
  });
});

/**
 * 브라우저의 `<dialog>` 를 흉내 낸 가짜 창. close() 는 곧바로 닫되 **close 이벤트는 나중 작업으로
 * 쌓는다** — 브라우저가 그렇게 한다. flush() 가 쌓인 이벤트를 창의 onClose 로 보낸다.
 */
function fakeDialog(onClose: unknown) {
  const queued: (() => void)[] = [];
  const dialog: ModalDialogLike & { showModalCalls: number } = {
    open: false,
    showModalCalls: 0,
    showModal() {
      if (dialog.open) throw new Error("이미 열린 창을 다시 showModal 했다");
      dialog.open = true;
      dialog.showModalCalls += 1;
    },
    close() {
      if (!dialog.open) return;
      dialog.open = false;
      queued.push(() => fire(onClose, { currentTarget: dialog }));
    },
  };
  const flush = () => {
    for (const run of queued.splice(0)) run();
  };
  return { dialog, flush };
}

describe("🔴 개발 모드 StrictMode — 창이 뜨자마자 사라지지 않는다 (2026-09-16 「[새 견적서]가 안 눌린다」)", () => {
  test("🔴 정리 뒤 다시 연 창에 늦게 도착한 close 는 취소가 아니다 — 창이 떠 있다", () => {
    const { dialog: view, calls } = renderView();
    const { dialog, flush } = fakeDialog(view.props.onClose);
    // StrictMode 의 effect: 실행 → 정리 → 다시 실행.
    const cleanupFirst = openAsModal(dialog);
    cleanupFirst();
    openAsModal(dialog);
    // 정리가 쌓아 둔 close 가 이제 도착한다.
    flush();
    assert.equal(calls.cancel, 0, "늦은 close 를 취소로 받아 창이 사라진다");
    assert.equal(dialog.open, true, "창이 닫혀 있다");
    assert.equal(dialog.showModalCalls, 2);
  });

  test("🔴 닫힌 상태의 close 는 취소다 — 브라우저가 cancel 없이 닫은 창(연달아 누른 Esc 등)", () => {
    const { dialog: view, calls } = renderView();
    const { dialog, flush } = fakeDialog(view.props.onClose);
    openAsModal(dialog);
    dialog.close();
    flush();
    assert.equal(calls.cancel, 1, "닫힌 창인데 부모가 열린 줄 안다");
  });

  test("StrictMode 로 연 뒤에도 사람이 닫으면 한 번 취소된다", () => {
    const { dialog: view, calls } = renderView();
    const { dialog, flush } = fakeDialog(view.props.onClose);
    openAsModal(dialog)();
    openAsModal(dialog);
    flush();
    dialog.close();
    flush();
    assert.equal(calls.cancel, 1);
  });

  test("판정은 「그 순간 열려 있는가」 하나다", () => {
    assert.equal(closeEventMeansCancel({ open: false }), true);
    assert.equal(closeEventMeansCancel({ open: true }), false);
  });

  test("🔴 창이 그 판정 · 여닫기를 제자리에서 쓴다 — close 를 곧바로 취소에 잇지 않는다", () => {
    const source = readFileSync(new URL("./NewQuoteDialog.tsx", import.meta.url), "utf8").replace(/\s+/g, " ");
    assert.ok(!source.includes("onClose={onCancel}"), "close 를 판정 없이 취소에 잇는다");
    assert.ok(source.includes("if (closeEventMeansCancel(event.currentTarget)) onCancel();"), "close 에 판정을 쓰지 않는다");
    assert.ok(source.includes("const closeOnUnmount = openAsModal(dialog);"), "effect 가 openAsModal 로 열지 않는다");
    assert.ok(source.includes("return closeOnUnmount; }, []);"), "effect 가 openAsModal 의 정리를 돌려주지 않는다");
    // 여닫기를 effect 에 따로 적지 않는다 — 시험한 그 함수가 쓰이는 것이다.
    assert.equal(source.split(".showModal()").length - 1, 1, "showModal 을 부르는 곳이 openAsModal 하나가 아니다");
  });
});

describe("접근성 · 폭", () => {
  const html = renderToStaticMarkup(<NewQuoteDialog baseHref="/quotes/new" onCancel={() => {}} />);

  test("🔴 모달 창이고 제목으로 이름이 붙는다", () => {
    const dialogTag = html.match(/<dialog [^>]*>/)?.[0] ?? "";
    assert.ok(dialogTag.includes('aria-modal="true"'), dialogTag);
    assert.ok(dialogTag.includes(`aria-labelledby="${NEW_QUOTE_DIALOG_TITLE_ID}"`), dialogTag);
    assert.ok(html.includes(`<h2 id="${NEW_QUOTE_DIALOG_TITLE_ID}"`), "제목의 id 가 없다");
    assert.ok(html.includes(">새 견적서</h2>"), html);
  });

  test("🔴 종류는 legend 가 붙은 묶음이고, 선택지마다 라벨이 입력을 감싼다", () => {
    assert.ok(html.includes("<fieldset>"), html);
    assert.ok(html.includes(">견적서 종류</legend>"), html);
    for (const kind of QUOTE_KINDS) {
      assert.match(html, new RegExp(`<label [^>]*><input type="radio" [^>]*value="${kind}"[^>]*/>${quoteKindLabels[kind]}</label>`));
    }
  });

  test("엑셀 전용 체크 상자는 설명 한 줄과 이어져 있다", () => {
    const box = inputTags(html).find((tag) => tag.includes('type="checkbox"')) ?? "";
    assert.ok(box.includes(`aria-describedby="${NEW_QUOTE_EXCEL_ONLY_NOTE_ID}"`), box);
    assert.ok(html.includes(`id="${NEW_QUOTE_EXCEL_ONLY_NOTE_ID}"`), "설명의 id 가 없다");
  });

  test("폭 400px — 창은 화면 폭을 넘지 않고, 단추 줄은 좁으면 접힌다", () => {
    const { dialog, elements } = (() => {
      const view = renderView();
      return { dialog: view.dialog, elements: [...walk(view.dialog)] };
    })();
    const dialogClass = String(dialog.props.className).split(" ");
    assert.ok(dialogClass.includes("w-full") && dialogClass.includes("max-w-md"), dialogClass.join(" "));
    assert.ok(!dialogClass.some((name) => name.startsWith("min-w-")), "창에 최소 폭이 있다");
    // 글자가 딱 「취소만들기」인 칸 — 창 · 안쪽 칸도 그 글자를 품지만 다른 글자가 더 있다.
    const buttonRow = elements.find((element) => textOf(element.props.children) === "취소만들기");
    assert.ok(buttonRow, "단추 줄을 찾지 못했다");
    assert.ok(String(buttonRow.props.className).split(" ").includes("flex-wrap"), String(buttonRow.props.className));
  });
});
