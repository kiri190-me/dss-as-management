import { test } from "node:test";
import assert from "node:assert/strict";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import QuotePrintView, { type QuotePrintData } from "./QuotePrintView";

/**
 * ============================================================================
 * 미리보기의 「돌아가기」 — 갈리는 기준은 저장 여부가 아니라 **어떻게 열렸나**다
 * ============================================================================
 * 이 컴포넌트는 두 곳에서 쓰인다.
 *
 *   · QuoteEditForm 의 **겹쳐 뜬** 미리보기 — 폼은 그 자리에 그대로 있고 화면만
 *     바뀐다. 주소는 `/quotes/{id}`(또는 `/quotes/new`) 그대로다. `onClose` 를
 *     받는다.
 *   · `/quotes/{id}/print` **독립 페이지** — 목록에서 들어온다. `onClose` 가 없다.
 *
 * 🔴 예전에는 `quoteId` 로 갈랐다. 그래서 **저장된 견적서를 고치다가** 미리보기를
 * 열면 `/quotes/{id}` 로 가는 링크가 그려졌는데, 그때 주소가 이미 거기라서 눌러도
 * 아무 일이 없었다 — 미리보기가 계속 떠 있는, 죽은 단추. 새 견적서에서는
 * `quoteId` 가 null 이라 안 드러났다. 아래 첫 시험이 그 자리를 붙잡아 둔다.
 *
 * 「Excel 받기」는 **저장 여부로 갈리는 것이 맞다** — 파일을 만드는 라우트가 DB 의
 * 그 줄을 읽기 때문이다. 둘이 같은 기준으로 묶여 버리지 않게 그쪽도 함께 못 박는다.
 * ============================================================================
 */

type Props = Parameters<typeof QuotePrintView>[0];

/**
 * 양식에서 읽어 오는 값들. 시험에서는 전부 비워 둔다 — 여기서 보는 것은 도구모음이고,
 * 무엇보다 **계좌번호는 코드에 두지 않는다**(실제 값은 양식 파일에서 온다).
 */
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

const QUOTE: QuotePrintData = {
  // 장비 종류를 안 고른 장 = 제너레이터 양식(domain/quote-template-variant.ts) — 이 파일이
  // 못 박아 둔 종이가 그것이다. 매쳐 양식의 금액 칸은 이웃 quote-print-cost-groups.test.tsx 가 본다.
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
  items: [
    { partId: null, partNameText: "커넥터 SMA", isOverhaulPart: false, quantity: 2, unitPrice: "12000" },
  ],
};

type Opened = { quoteId: string | null; onClose?: () => void; backHref?: string };

function render(opened: Opened): string {
  return renderToStaticMarkup(
    <QuotePrintView
      quote={QUOTE}
      header={HEADER}
      quoteId={opened.quoteId}
      onClose={opened.onClose}
      backHref={opened.backHref}
    />
  );
}

/**
 * 눌렀을 때 무엇이 불리는지는 정적 렌더로 볼 수 없다(마크업에 onClick 이 안 남는다).
 * 이 컴포넌트는 상태가 없는 순수 함수라 그대로 불러 요소 나무를 걸을 수 있다.
 */
function* walk(node: ReactNode): Generator<ReactElement<{ children?: ReactNode }>> {
  if (Array.isArray(node)) {
    for (const child of node as ReactNode[]) yield* walk(child);
    return;
  }
  if (!isValidElement(node)) return;
  const element = node as ReactElement<{ children?: ReactNode }>;
  yield element;
  yield* walk(element.props.children);
}

/** 도구모음 왼쪽, 「←」로 시작하는 그 자리 하나. */
function backControl(opened: Opened): ReactElement<{ children?: ReactNode; onClick?: () => void }> {
  const tree = QuotePrintView({ quote: QUOTE, header: HEADER, ...opened });
  const found = [...walk(tree)].filter(
    (element) => typeof element.props.children === "string" && element.props.children.startsWith("←")
  );
  assert.equal(found.length, 1, "돌아가는 자리는 언제나 하나여야 한다");
  return found[0] as ReactElement<{ children?: ReactNode; onClick?: () => void }>;
}

function click(control: ReactElement<{ onClick?: () => void }>): void {
  assert.equal(typeof control.props.onClick, "function", "누를 것이 붙어 있어야 한다");
  control.props.onClick?.();
}

// ───────────────────────────── 겹쳐 뜬 미리보기(onClose 를 받았다)

test("🔴 저장된 견적서를 고치다 연 미리보기도 단추다 — 누르면 닫혀 폼으로 돌아간다", () => {
  // 이 버그의 핵심이다. 주소가 이미 `/quotes/q-1` 이라, 그리로 가는 링크를 그리면
  // 눌러도 주소가 안 바뀌고 미리보기가 그대로 떠 있다.
  let closed = 0;
  const control = backControl({ quoteId: "q-1", onClose: () => { closed += 1; } });

  assert.equal(control.type, "button", "저장됐다는 이유로 링크가 되면 안 된다");
  click(control);
  assert.equal(closed, 1, "누르면 미리보기가 닫혀야 한다");
});

test("🔴 겹쳐 뜬 미리보기에는 견적서 주소로 가는 링크가 아예 없다", () => {
  const html = render({ quoteId: "q-1", onClose: () => {} });

  assert.ok(html.includes("<button"), "돌아가는 자리가 단추로 그려져야 한다");
  assert.ok(
    !html.includes('href="/quotes/q-1"'),
    "지금 주소와 같은 자리로 가는 링크는 눌러도 화면이 안 바뀐다"
  );
});

test("아직 저장 전 미리보기도 같은 단추다(종전 그대로)", () => {
  let closed = 0;
  const control = backControl({ quoteId: null, onClose: () => { closed += 1; } });

  assert.equal(control.type, "button");
  click(control);
  assert.equal(closed, 1);
});

// ───────────────────────────── 독립 페이지(onClose 가 없다)

test("독립된 미리보기 페이지에서는 견적서 주소로 가는 링크다", () => {
  const html = render({ quoteId: "q-1" });
  assert.ok(html.includes('href="/quotes/q-1"'), "돌아갈 곳이 주소로만 있다");

  const control = backControl({ quoteId: "q-1" });
  assert.notEqual(control.type, "button", "닫을 폼이 없는 화면에서 단추는 죽은 단추다");
});

/**
 * 「견적서」 탭에서 연 인쇄 화면은 페이지가 **그 건을 실은 수정 화면 주소**를 넘긴다
 * (print/page.tsx → domain/quote-new-link.ts 의 returnHrefForQuotePrint). 맨
 * `/quotes/{id}` 로 가면 거기서 건 id 가 떨어져, 수정 화면의 [취소]가 `/quotes` 로 간다.
 */
const BACK_WITH_CASE = "/quotes/q-1?repairCaseId=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

test("🔴 독립 페이지: 넘겨받은 돌아가기 주소로 간다 — 수리 건 맥락이 끊기지 않게", () => {
  const html = render({ quoteId: "q-1", backHref: BACK_WITH_CASE });
  // 마크업은 & 를 이스케이프하지만 이 주소에는 & 가 없다 — 그대로 비교한다.
  assert.ok(html.includes(`href="${BACK_WITH_CASE}"`), "넘겨받은 주소가 쓰이지 않았다");
  assert.ok(!html.includes('href="/quotes/q-1"'), "맨 주소가 함께 그려지면 맥락이 끊긴다");

  const control = backControl({ quoteId: "q-1", backHref: BACK_WITH_CASE });
  assert.notEqual(control.type, "button");
});

test("🔴 겹쳐 뜬 미리보기는 돌아가기 주소를 받아도 여전히 닫기 단추다", () => {
  // onClose 갈래는 이번 일과 무관하다 — 주소를 받았다고 링크가 되면 죽은 단추가 된다.
  let closed = 0;
  const control = backControl({ quoteId: "q-1", onClose: () => { closed += 1; }, backHref: BACK_WITH_CASE });
  assert.equal(control.type, "button");
  click(control);
  assert.equal(closed, 1);

  const html = render({ quoteId: "q-1", onClose: () => {}, backHref: BACK_WITH_CASE });
  assert.ok(!html.includes(BACK_WITH_CASE), "겹쳐 뜬 미리보기에 주소 링크가 그려졌다");
});

// ───────────────────────────── 🔴 Excel 받기는 없앴다 (2026-10-06)

/**
 * 사용자 결정 — 「내려받기도 아예 없앤다」. 견적서 엑셀은 [저장]이 사내 공유폴더에 넣으므로
 * (server/actions/quotes.ts) 이 화면에서 받을 일이 없다. **저장 여부로 갈리던 갈래도 함께
 * 없앴다** — 가리킬 받기가 없으면 「저장한 뒤에 받을 수 있습니다」도 거짓말이 된다.
 *
 * 🔴 셋을 함께 보는 까닭: 주소만 지우고 글자를 남기거나, 글자만 지우고 주소를 남기면
 * 한쪽 시험만 통과한다.
 */
function assertNoExcelDownload(html: string) {
  assert.ok(!html.includes("/xlsx"), "받기 주소가 되살아났다");
  assert.ok(!html.includes("Excel 받기"), "[Excel 받기]가 되살아났다");
  assert.ok(!html.includes("Excel 은 저장한 뒤에"), "옛 곁말이 남았다");
}

test("🔴 돌아가기 주소를 받아도 받기는 없다", () => {
  assertNoExcelDownload(render({ quoteId: "q-1", backHref: BACK_WITH_CASE }));
});

test("🔴 저장 전에도 저장 뒤에도 받기가 없다 — 갈래 자체가 사라졌다", () => {
  assertNoExcelDownload(render({ quoteId: null, onClose: () => {} }));
  assertNoExcelDownload(render({ quoteId: "q-1", onClose: () => {} }));
  assertNoExcelDownload(render({ quoteId: "q-1" }));
});

test("🔴 [인쇄 · PDF로 저장]은 그대로다 — 미리보기는 없앤 기능이 아니다", () => {
  for (const html of [render({ quoteId: null, onClose: () => {} }), render({ quoteId: "q-1" })]) {
    assert.ok(html.includes(">인쇄 · PDF로 저장</button>"), html);
  }
});

// ───────────────────────────── 통전작업 제외 — ③ 을 그리지 않는다

/**
 * 미리보기와 실제로 나가는 xlsx 는 **같은 종이여야 한다.** 파일 쪽은 「③
 * 통전검사」 구역을 머리글까지 지우고(xlsx/quote-template.ts), 여기가 그리는
 * 것이 다르면 받아 본 쪽이 다른 문서로 읽는다.
 */
function renderSections(
  powerTestExcluded?: boolean,
  repairSectionDropped?: boolean,
  investigationExcluded?: boolean
): string {
  return renderToStaticMarkup(
    <QuotePrintView
      quote={{ ...QUOTE, powerTestExcluded, repairSectionDropped, investigationExcluded }}
      header={HEADER}
      quoteId="q-1"
      onClose={() => {}}
    />
  );
}

test("🔴 통전작업 제외: ③ 통전검사 묶음이 사라진다 — 파일이 그렇게 나간다", () => {
  const html = renderSections(true);
  assert.ok(!html.includes("통전검사"), "하지 않은 시험을 적어 보내면 안 된다");
  assert.ok(html.includes("서류작업"));
  // ①·② 는 그대로다.
  assert.ok(html.includes("①　인수 조사") && html.includes("②　수리 작업"));
});

/**
 * 🔴 지우기만 하고 번호를 두면 고객이 받는 종이에 `① ② ④` 로 번호가 하나
 * 건너뛴다. 양식(xlsx)도 같은 자리에서 번호를 당긴다 — 둘이 다르면 미리보기와
 * 받아 본 문서가 서로 다른 종이가 된다.
 */
test("🔴 통전작업 제외: 서류작업이 ③ 이 되고 ④ 는 종이 어디에도 없다", () => {
  const html = renderSections(true);
  assert.ok(html.includes("③　서류작업"), "서류작업의 번호가 안 당겨졌다");
  assert.ok(!html.includes("④"), "④ 가 남으면 번호가 건너뛴다");
});

test("🔴 옛 견적서 — 제외를 주지 않으면 ③ 이 그대로다", () => {
  for (const html of [renderSections(), renderSections(false)]) {
    assert.ok(html.includes("③　통전검사[출하검사]"), "예전과 한 줄도 달라지면 안 된다");
    // 🔴 제외하지 않았으면 서류작업은 ④ 그대로다.
    assert.ok(html.includes("④　서류작업"));
  }
  assert.equal(renderSections(), renderSections(false), "안 준 것과 꺼진 것은 같은 종이다");
});

// ─────────────── 수리 작업을 하나도 안 고른 제너레이터 — ② 를 그리지 않는다

/**
 * 양식의 「수리 작업」 묶음은 기본 줄이 0개라, 두면 줄 없는 머리글만 남는다
 * (2026-09-15 사용자). 🔴 가운데를 빼므로 통전검사의 번호도 ② 로 당겨져야 한다 —
 * 파일 쪽(renumberWorkScopeSectionMarks)이 그렇게 나간다.
 */
test("🔴 수리 작업 빠짐: ② 수리 작업이 사라지고 통전검사가 ②, 서류작업이 ③ 이 된다", () => {
  const html = renderSections(false, true);
  assert.ok(!html.includes("　수리 작업"), "줄 없는 머리글이 남았다");
  assert.ok(html.includes("①　인수 조사"));
  assert.ok(html.includes("②　통전검사[출하검사]"), "통전검사의 번호가 안 당겨졌다");
  assert.ok(html.includes("③　서류작업"));
  assert.ok(!html.includes("④"), "④ 가 남으면 번호가 건너뛴다");
});

test("🔴 수리 작업 빠짐 + 통전작업 제외: 인수 조사 다음이 곧 ② 서류작업이다", () => {
  const html = renderSections(true, true);
  assert.ok(html.includes("①　인수 조사") && html.includes("②　서류작업"));
  assert.ok(!html.includes("　수리 작업") && !html.includes("통전검사"));
});

test("🔴 옛 견적서 — 수리 빠짐을 주지 않으면 ② 수리 작업이 그대로다", () => {
  assert.ok(renderSections(false, false).includes("②　수리 작업"));
  assert.equal(renderSections(false), renderSections(false, false), "안 준 것과 꺼진 것은 같은 종이다");
});

// ─────────────── 조사 칸을 손대서 비운 장 — ① 인수 조사를 그리지 않는다

test("🔴 조사작업 뺌: ① 인수 조사가 사라지고 그 아래 번호가 전부 하나씩 당겨진다", () => {
  const html = renderSections(false, false, true);
  assert.ok(!html.includes("인수 조사"), "비운 조사 칸의 머리글이 남았다");
  assert.ok(html.includes("①　수리 작업"));
  assert.ok(html.includes("②　통전검사[출하검사]"));
  assert.ok(html.includes("③　서류작업"));
  assert.ok(!html.includes("④"));
});

test("🔴 셋 다 빠지면 ① 서류작업만 남는다", () => {
  const html = renderSections(true, true, true);
  assert.ok(html.includes("①　서류작업"));
  assert.ok(!html.includes("인수 조사") && !html.includes("　수리 작업") && !html.includes("통전검사"));
});

test("🔴 옛 견적서 — 조사작업 뺌을 주지 않으면 ① 인수 조사가 그대로다", () => {
  assert.ok(renderSections(false, false, false).includes("①　인수 조사"));
  assert.equal(renderSections(false, false), renderSections(false, false, false), "안 준 것과 꺼진 것은 같은 종이다");
});

// ─────────────── 🔴 매쳐 양식에는 「서류작업」 묶음이 아예 없다 (2026-10-31)

/**
 * ============================================================================
 * 서류작업은 **제너레이터 양식에만 있고**, 번호 모양도 양식마다 다르다
 * ============================================================================
 * 사용자(2026-10-31): 「매쳐 oh 엑셀에는 [④　서류작업]가 없는데 미리보기에는 있어.
 * 미리보기에서 없애줘.」 · 「다 고쳐」.
 *
 * 🔴 **양식 넷의 시트를 통째로 훑어 확인했다**(1~120행 D열): 「서류」가 든 줄이 제너레이터
 * 내자 52행 · 제너레이터 O/H 69행에 하나씩 있고 **매쳐 둘에는 0개**다. 파일을 만드는 쪽도
 * 같은 사실 위에 서 있다 — 매쳐 채우개만 번호를 당기는 `renumberPaperworkBlock` 을 부르지
 * 않는다(xlsx/matcher-quote-template.ts 의 `powerTestExcluded` 주석).
 *
 * 🔴 **번호 모양도 갈린다**: 제너레이터 `① ② ③ ④`, 매쳐 `1) 2) 3)`(실측). 파일 쪽도 같은
 * 두 벌을 들고 번호를 당긴다(quote-sheet-layout.ts 의 `renumberWorkScopeSectionMarks` 가
 * `marks` 를 받고, 매쳐 채우개가 `MATCHER_SECTION_MARKS` 를 건넨다).
 *
 * 🔴 **매쳐 내자도 O/H 와 똑같다.** 사용자가 짚은 것은 O/H 장이지만 두 양식은 같은
 * 판이라, O/H 에서만 고치면 매쳐 내자 미리보기에 제너레이터 모양이 그대로 남는다.
 *
 * ── 🔵 무엇을 재는가 ────────────────────────────────────────────────────────
 *   · 매쳐 종이에 「서류작업」이 **한 글자도 없는가** · 번호가 `1) 2) 3)` 인가.
 *   · 🔴 **번호가 자리에서 다시 뽑히는가** — 묶음이 하나 빠져도 남은 셋이 `1) 2) 3)` 이고
 *     넷째 번호가 종이 어디에도 없는가. 번호를 손으로 적어 두었다면 여기서 틀어진다.
 *   · 묶음을 빼는 기존 기능과 **함께** 도는가(통전작업 제외 · 셋 다 빠짐).
 *   · 🔴 제너레이터는 `④ 서류작업` 과 동그라미 번호 그대로인가.
 * ============================================================================
 */

/** 매쳐 양식에서 읽어 온 작업 내역 — 머리글이 제너레이터와 다르다(`조사작업`…). */
const MATCHER_SECTIONS = {
  INVESTIGATION: { label: "조사작업", items: ["외관 및 내부 검사"] },
  REPAIR: { label: "수리작업", items: ["고정 콘덴서 교환"] },
  POWER_TEST: { label: "통전작업", items: ["정격 출력 시험"] },
};

function renderMatcher(
  over: Partial<QuotePrintData> = {},
  laborEquipmentKind: QuotePrintData["laborEquipmentKind"] = "MATCHER"
): string {
  return renderToStaticMarkup(
    <QuotePrintView
      quote={{ ...QUOTE, kind: "OVERHAUL", laborEquipmentKind, ...over }}
      header={HEADER}
      workSections={MATCHER_SECTIONS}
      quoteId="q-1"
      onClose={() => {}}
    />
  );
}

test("🔴 매쳐 O/H: 「서류작업」이 종이 어디에도 없고 번호가 1) 2) 3) 이다", () => {
  const html = renderMatcher();

  // 🔵 먼저 「무엇을 재는지」 — 작업 내역 셋은 그려져 있다(표본이 빈 채로 통과하지 않도록).
  assert.ok(html.includes("1)　조사작업"), "작업 내역이 아예 안 그려졌다");
  assert.ok(html.includes("2)　수리작업") && html.includes("3)　통전작업"));

  assert.ok(!html.includes("서류작업"), "매쳐 종이에 없는 묶음이 화면에 남았다");
  assert.ok(!html.includes("④"), "묶음은 뺐는데 번호가 남았다");
  for (const mark of ["①", "②", "③"]) {
    assert.ok(!html.includes(mark), `${mark}: 매쳐 양식에 없는 번호 모양이 그려졌다`);
  }
});

test("🔴 매쳐 내자도 같다 — 두 양식은 같은 판이다", () => {
  const html = renderMatcher({ kind: "DOMESTIC" });
  assert.ok(html.includes("1)　조사작업") && html.includes("3)　통전작업"));
  assert.ok(!html.includes("서류작업"), "매쳐 내자 종이에도 그 묶음이 없다");
});

test("🔴 제너레이터는 ④ 서류작업과 동그라미 번호 그대로다 — 장비 종류가 매쳐일 때만 갈린다", () => {
  for (const kind of ["GENERATOR", "TOTAL_CONTROLLER", null] as const) {
    const html = renderMatcher({}, kind);
    assert.ok(html.includes("④　서류작업"), `${kind}: 제너레이터 양식의 묶음이 사라졌다`);
    assert.ok(html.includes("①　조사작업"), `${kind}: 동그라미 번호가 사라졌다`);
  }
});

/**
 * 🔴 **빼는 기능 둘이 겹칠 때** — 통전작업을 빼면 제너레이터는 서류작업이 ③ 으로 당겨지는데
 * (위 그 시험), 매쳐는 당길 것이 없어 `1) 2)` 로 끝나야 한다. 파일 쪽도 그렇다
 * (matcher-quote-template.ts 의 「번호를 당길 것이 없다」).
 */
test("🔴 매쳐 + 통전작업 제외: 1) 2) 로 끝난다 — 서류작업이 3) 으로 되살아나지 않는다", () => {
  const html = renderMatcher({ powerTestExcluded: true });
  assert.ok(html.includes("1)　조사작업") && html.includes("2)　수리작업"));
  assert.ok(!html.includes("통전작업"), "하지 않은 시험이 남았다");
  assert.ok(!html.includes("서류작업") && !html.includes("3)"), "뺀 자리에 없는 묶음이 들어왔다");
});

/**
 * ============================================================================
 * 🔴 매쳐도 수리작업을 뺀다 (2026-12-10)
 * ============================================================================
 * 사용자: 「수리작업을 선택한게 없다면 2) 수리작업 과 그 아래 내용이 없도록 해줘.
 * (만들어지는 **엑셀과 PDF 미리보기 모두**에)」 — 그 「모두」가 이 시험과 파일 쪽
 * 시험(xlsx/matcher-quote-template.test.ts)이 한 쌍인 까닭이다.
 *
 * 🔴 **가운데**를 빼므로 `3) 통전작업` 이 `2)` 로 당겨진다. 번호는 자리에서 뽑으므로
 * (buildWorkSections) 여기서 틀어지면 파일 쪽과 다른 종이가 된다.
 */
test("🔴 매쳐 + 수리작업 빠짐: 2) 수리작업이 사라지고 통전작업이 2) 가 된다", () => {
  const kept = renderMatcher();
  const html = renderMatcher({ repairSectionDropped: true });

  // 🔵 먼저 무엇을 재는지 — 빼기 전에는 세 묶음이 1) 2) 3) 으로 다 그려져 있다.
  assert.ok(kept.includes("2)　수리작업") && kept.includes("3)　통전작업"), "잴 대상이 애초에 없다");

  assert.ok(!html.includes("수리작업"), "머리글이 남았다");
  assert.ok(!html.includes("고정 콘덴서 교환"), "그 아래 줄이 남았다");

  // 🔴 조사·통전은 **그대로다** — 한쪽만 재면 셋 다 사라지는 결함도 그대로 통과한다.
  assert.ok(html.includes("1)　조사작업") && html.includes("외관 및 내부 검사"), "조사작업까지 사라졌다");
  assert.ok(html.includes("2)　통전작업"), "통전작업의 번호가 안 당겨졌다");
  assert.ok(html.includes("정격 출력 시험"), "통전작업의 줄이 사라졌다");

  assert.ok(!html.includes("3)"), "3) 이 남으면 번호가 건너뛴다");
  assert.ok(!html.includes("서류작업"), "이 양식에 없는 묶음이 들어왔다");
});

/**
 * 🔵 제너레이터는 셋 다 빠지면 **① 서류작업만** 남는다(위 그 시험). 매쳐는 남을 것이
 * 없어야 한다 — 「서류작업만 남은 매쳐 견적서」는 그 양식에 없는 종이다.
 */
test("🔴 매쳐 + 셋 다 빠짐: 작업 내역 묶음이 하나도 남지 않는다", () => {
  const html = renderMatcher({
    investigationExcluded: true,
    repairSectionDropped: true,
    powerTestExcluded: true,
  });
  for (const word of ["조사작업", "수리작업", "통전작업", "서류작업"]) {
    assert.ok(!html.includes(word), `${word} 가 남았다`);
  }
  // 🔵 금액 묶음은 그대로다 — 작업 내역만 사라진 것이지 종이가 통째로 빈 것이 아니다.
  assert.ok(html.includes("부품 비용") && html.includes("작업 비용"), "종이가 통째로 비었다");
});
