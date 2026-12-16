import { QUOTE_DEFAULT_DELIVERY_TERM } from "@/lib/domain/quote-default-terms";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { ZipArchive } from "./zip-reader";
import { findCell } from "./sheet-patch";
import { createCellTextReader, resolveSheetTextCells } from "./sheet-text";
import { blankRow, parseSheetRows, resizeRowBlock, writeSheetRows } from "./sheet-rows";
import { findSpacedLabelRow, LAYOUT_COLUMNS } from "./quote-sheet-layout";
import {
  fillMatcherQuoteWorkbook,
  MATCHER_QUOTE_CELLS,
  MATCHER_QUOTE_SHEET_NAME,
  type MatcherQuoteInput,
} from "./matcher-quote-template";

/**
 * ============================================================================
 * 매쳐 견적서 채우개
 * ============================================================================
 * 앞의 두 묶음은 **양식 없이도 도는 시험**이다. 실제 양식으로 처음 돌렸을 때
 * 터진 결함 두 개를 그 자리에 못 박아 둔다 — 둘 다 '행 배열은 멀쩡한데 XML 만
 * 망가지는' 종류라, 행 번호 배열만 견주는 시험으로는 잡히지 않았다.
 *
 * 뒤의 묶음은 실제 양식 파일이 있어야 돈다(`MATCHER_*_QUOTE_TEMPLATE_PATH`).
 * 없으면 건너뛴다 — 양식은 저장소에 두지 않는다(직인이 들어 있다).
 * ============================================================================
 */

/** 실제 양식의 한 줄을 그대로 본뜬 것. 빈 칸(자기 닫힘)이 섞여 있는 것이 핵심이다. */
const ITEM_ROW =
  '<row r="29" spans="1:9" s="13" customFormat="1" ht="15">' +
  '<c r="A29" s="80"/>' +
  '<c r="B29" s="105"/>' +
  '<c r="C29" s="78" t="s"><v>35</v></c>' +
  '<c r="D29" s="66" t="s"><v>76</v></c>' +
  '<c r="E29" s="83"/>' +
  '<c r="F29" s="106"/>' +
  '<c r="G29" s="80"><v>1</v></c>' +
  '<c r="H29" s="69"/>' +
  '<c r="I29" s="70"><f>H29*G29</f><v>0</v></c>' +
  "</row>";

const SHEET =
  '<?xml version="1.0"?><worksheet><dimension ref="A1:I31"/><sheetData>' +
  '<row r="28" spans="1:9" ht="15"><c r="A28" s="80"/><c r="D28" s="66" t="s"><v>75</v></c></row>' +
  ITEM_ROW +
  '<row r="30" spans="1:9" ht="4.5"><c r="A30" s="80"/></row>' +
  '<row r="31" spans="1:9" ht="15"><c r="D31" s="66" t="s"><v>51</v></c></row>' +
  "</sheetData></worksheet>";

/** 한 행 안에서 `<row r>` 과 모든 `<c r>` 의 숫자가 같아야 한다. 어긋나면 Excel 이 파일을 거부한다. */
function rowAddressMismatches(sheetXml: string): string[] {
  const problems: string[] = [];
  for (const row of sheetXml.matchAll(/<row\s[^>]*?r="(\d+)"[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g)) {
    for (const cell of row[0].matchAll(/<c r="([A-Z]+)(\d+)"/g)) {
      if (cell[2] !== row[1]) problems.push(`${row[1]}행에 ${cell[1]}${cell[2]}`);
    }
  }
  return problems;
}

function duplicateCellRefs(sheetXml: string): string[] {
  const seen = new Set<string>();
  const duplicates: string[] = [];
  for (const cell of sheetXml.matchAll(/<c r="([A-Z]+\d+)"/g)) {
    if (seen.has(cell[1])) duplicates.push(cell[1]);
    seen.add(cell[1]);
  }
  return duplicates;
}

// ── 되돌아옴 방지 1: 자기 닫힘 셀을 여는 태그로 읽어 뒤 칸을 먹었다 ──────

test("blankRow: 빈 칸(자기 닫힘)이 섞여 있어도 나머지 칸을 먹지 않는다", () => {
  const [row] = parseSheetRows(`<sheetData>${ITEM_ROW}</sheetData>`);
  const blanked = blankRow(row);

  const columns = [...blanked.xml.matchAll(/<c r="([A-Z]+)29"/g)].map((m) => m[1]);
  assert.deepEqual(columns, ["A", "B", "C", "D", "E", "F", "G", "H", "I"]);

  // 값은 사라지고 서식은 남는다.
  assert.ok(!blanked.xml.includes("<v>"), "값이 남았다");
  assert.ok(!blanked.xml.includes("<f>"), "수식이 남았다");
  assert.ok(blanked.xml.includes('s="70"'), "서식이 사라졌다");
  // 자기 닫힘 셀을 잘못 열어 `//>` 같은 것을 만들지 않는다.
  assert.ok(!blanked.xml.includes("//>"), "태그가 깨졌다");
});

// ── 되돌아옴 방지 2: 복제본의 메타 번호와 XML 의 r= 이 어긋났다 ──────────

test("resizeRowBlock: 늘린 줄의 XML 행 번호가 실제와 같다", () => {
  const rows = parseSheetRows(SHEET);
  const { rows: grown, delta } = resizeRowBlock(rows, {
    firstRow: 29,
    currentCount: 1,
    targetCount: 4,
  });
  assert.equal(delta, 3);

  // 배열의 번호만이 아니라 **XML 안의 번호**를 본다. 여기가 어긋난 채로 있었다.
  for (const row of grown) {
    const inXml = /<row\s[^>]*?r="(\d+)"/.exec(row.xml)?.[1];
    assert.equal(inXml, String(row.rowNumber), `${row.rowNumber}행의 XML 이 ${inXml} 을 가리킨다`);
  }

  const sheet = writeSheetRows(SHEET, grown);
  assert.deepEqual(rowAddressMismatches(sheet), []);
  assert.deepEqual(duplicateCellRefs(sheet), []);
  assert.deepEqual(
    grown.map((row) => row.rowNumber),
    [28, 29, 30, 31, 32, 33, 34]
  );
});

test("resizeRowBlock: 줄여도 주소가 어긋나거나 겹치지 않는다", () => {
  const rows = parseSheetRows(SHEET);
  const { rows: grown } = resizeRowBlock(rows, { firstRow: 29, currentCount: 1, targetCount: 3 });
  const { rows: shrunk, delta } = resizeRowBlock(grown, {
    firstRow: 29,
    currentCount: 3,
    targetCount: 1,
  });

  assert.equal(delta, -2);
  const sheet = writeSheetRows(SHEET, shrunk);
  assert.deepEqual(rowAddressMismatches(sheet), []);
  assert.deepEqual(duplicateCellRefs(sheet), []);
  assert.deepEqual(
    shrunk.map((row) => row.rowNumber),
    [28, 29, 30, 31]
  );
});

// ── 실제 양식 ───────────────────────────────────────────────────────────

const domesticPath = process.env.MATCHER_QUOTE_TEMPLATE_PATH;
const overhaulPath = process.env.MATCHER_OH_QUOTE_TEMPLATE_PATH;
const skipDomestic = domesticPath ? false : "MATCHER_QUOTE_TEMPLATE_PATH 가 설정되지 않았습니다";
const skipOverhaul = overhaulPath ? false : "MATCHER_OH_QUOTE_TEMPLATE_PATH 가 설정되지 않았습니다";

/** 양식에 적혀 있던 조사작업 여섯 줄. */
const INVESTIGATION_SIX = [
  "외관 및 내부 검사",
  "파라메타 체크",
  "내부 호스 누수 검사",
  "Match,Tune VVC 성능 검사",
  "유량 및 차압 검사",
  "알람기능 작동 여부 확인",
];

/** 통전작업 여섯 줄. 조사작업과 **다른 목록**이라야 두 묶음이 섞이지 않는 것이 보인다. */
const POWER_TEST_SIX = [
  "정격 출력 시험",
  "VDC 정격 확인 시험",
  "VPP 정격 확인 시험",
  "RPI확인 시험",
  "4방향 정합 동작 확인 시험",
  "에이징시험",
];

const BASE: MatcherQuoteInput = {
  quoteNumber: "DSS 2026-999",
  quoteDate: new Date(2026, 7, 31),
  customerName: "테스트 고객사",
  subject: "MBK300-JS3 Bias Fwd Drop 수리 件",
  parts: [],
  workCost: 3_500_000,
  workScope: { INVESTIGATION: INVESTIGATION_SIX, REPAIR: [], POWER_TEST: POWER_TEST_SIX },
};

type Filled = {
  text: (ref: string) => string | undefined;
  formula: (ref: string) => string | undefined;
  sheetXml: string;
  workbookXml: string;
  archive: ZipArchive;
};

function fill(path: string, input: MatcherQuoteInput): Filled {
  const archive = ZipArchive.fromBuffer(
    fillMatcherQuoteWorkbook(readFileSync(path), input)
  );

  const refs: string[] = [];
  for (let row = 1; row <= 120; row += 1) {
    for (const column of ["B", "C", "D", "G", "H", "I"]) refs.push(`${column}${row}`);
  }
  const values = resolveSheetTextCells(archive, MATCHER_QUOTE_SHEET_NAME, refs);
  const sheetXml = archive.readText("xl/worksheets/sheet1.xml");
  const formulas = new Map<string, string>();
  for (const cell of sheetXml.matchAll(/<c r="([A-Z]+\d+)"[^>]*><f>([^<]*)<\/f>/g)) {
    formulas.set(cell[1], cell[2]);
  }

  return {
    text: (ref) => values.get(ref),
    formula: (ref) => formulas.get(ref),
    sheetXml,
    workbookXml: archive.readText("xl/workbook.xml"),
    archive,
  };
}

/** 줄이 어디로 갔든, 문서가 깨지지 않았는지는 늘 같은 방식으로 본다. */
function assertSheetIsSound(filled: Filled): void {
  assert.deepEqual(rowAddressMismatches(filled.sheetXml), [], "행 번호와 셀 주소가 어긋났다");
  assert.deepEqual(duplicateCellRefs(filled.sheetXml), [], "같은 주소의 셀이 여러 개다");

  const numbers = [...filled.sheetXml.matchAll(/<row\s[^>]*?r="(\d+)"/g)].map((m) => Number(m[1]));
  const ascending = numbers.every((value, index) => index === 0 || value > numbers[index - 1]);
  assert.ok(ascending, "행 번호가 오름차순이 아니다");

  // 줄 수가 바뀌면 공유 수식의 `ref` 가 실제와 어긋난다. 남아 있으면 안 된다.
  assert.ok(!filled.sheetXml.includes('t="shared"'), "공유 수식이 남았다");

  // 낡은 계산 캐시가 화면에 먼저 보이면 안 된다.
  assert.ok(!filled.archive.has("xl/calcChain.xml"), "calcChain 이 남았다");
  assert.ok(/fullCalcOnLoad="1"/.test(filled.workbookXml), "fullCalcOnLoad 가 꺼져 있다");
}

/**
 * 그 글자가 적힌 줄을 전부 모은다. 「사라졌다」를 행 번호로 짚으면 한 칸 옮겨 갔을
 * 뿐인 경우를 놓친다 — 문서 어느 줄에도 없다는 것을 봐야 한다.
 */
function rowsWithText(filled: Filled, column: string, wanted: string): number[] {
  const found: number[] = [];
  for (let row = 1; row <= 120; row += 1) {
    if (filled.text(`${column}${row}`) === wanted) found.push(row);
  }
  return found;
}

/**
 * 그 머리글 **바로 아래로 C열이 줄임표(`-`)인 동안** 이어지는 D열 글자들 — 한 묶음의
 * 항목 줄이다(채우개가 자리를 찾는 규칙과 같다. quote-sheet-layout.ts 의 findItemBlock).
 * 행을 박지 않는 것이 핵심이다 — 묶음 하나를 없애면 그 아래가 통째로 당겨 올라온다.
 */
function linesUnder(filled: Filled, header: string): string[] {
  const rows = rowsWithText(filled, "D", header);
  assert.equal(rows.length, 1, `"${header}" 머리글이 하나가 아니다`);
  const lines: string[] = [];
  for (let row = rows[0] + 1; row <= 120; row += 1) {
    if (filled.text(`C${row}`) !== "-") break;
    lines.push(filled.text(`D${row}`) ?? "");
  }
  return lines;
}

/** 「공 급 가」 줄 — 채우개가 쓰는 그 규칙으로 찾는다(행을 박지 않는다). */
function supplyRowOf(filled: Filled): number {
  const read = createCellTextReader(
    filled.sheetXml,
    filled.archive.readTextOrNull("xl/sharedStrings.xml")
  );
  return findSpacedLabelRow(
    parseSheetRows(filled.sheetXml),
    read,
    LAYOUT_COLUMNS.unitPrice,
    "공급가"
  );
}

/** 그 칸에 저장된 계산값(`<v>`). 수식만 있고 값이 없으면 null. */
function cachedNumber(filled: Filled, ref: string): number | null {
  const raw = findCell(filled.sheetXml, ref).raw;
  const found = /<v>([^<]*)<\/v>/.exec(raw);
  return found === null ? null : Number(found[1]);
}

/**
 * `SUM(I28:I57)` 수식이 **실제로 더하게 될** 값. 범위 안 칸의 계산값을 모두 더한다.
 *
 * 🔴 수식 글자만 견주는 시험으로는 「우리가 적은 금액이 문서 안의 숫자와 맞는가」를
 * 못 잡는다. 범위가 한 줄 어긋나거나 치웠어야 할 칸이 남아 있으면 여기서 걸린다.
 *
 * 글자 칸(`t="s"` · `inlineStr` · `str`)과 오류 칸은 건너뛴다 — 그 `<v>` 는 금액이
 * 아니라 공유문자열 번호다. Excel 의 SUM 도 글자는 더하지 않는다.
 */
function sumOfRange(filled: Filled, ref: string): number {
  const formula = filled.formula(ref);
  const range = /^SUM\(([A-Z]+)(\d+):([A-Z]+)(\d+)\)$/.exec(formula ?? "");
  assert.ok(range, `${ref} 가 SUM 수식이 아니다: ${String(formula)}`);
  assert.equal(range[1], range[3], "열이 다른 범위는 이 시험이 못 센다");

  let sum = 0;
  let counted = 0;
  for (let row = Number(range[2]); row <= Number(range[4]); row += 1) {
    const cellRef = `${range[1]}${row}`;
    let raw: string;
    try {
      raw = findCell(filled.sheetXml, cellRef).raw;
    } catch {
      continue; // 그 칸이 없다 — 빈 칸과 같다.
    }
    if (/\st="(s|inlineStr|str|e)"/.test(raw)) continue;
    const value = cachedNumber(filled, cellRef);
    if (value === null) continue;
    sum += value;
    counted += 1;
  }
  // 🔵 범위가 통째로 비어 0 === 0 으로 공짜 통과하는 일이 없게.
  assert.ok(counted > 0, `${ref} 의 범위에 값이 든 칸이 하나도 없다`);
  return sum;
}

function printAreaLastRow(workbookXml: string): number {
  const found = /name="_xlnm\.Print_Area"[^>]*>[^<]*\$[A-Z]+\$(\d+)</.exec(workbookXml);
  assert.ok(found, "인쇄 영역을 찾지 못했다");
  return Number(found[1]);
}

test("매쳐 내자: 부품과 수리작업이 늘어나고 아래가 그만큼 밀린다", { skip: skipDomestic }, () => {
  const filled = fill(domesticPath as string, {
    ...BASE,
    parts: [
      { name: "출력측 고정 콘덴서", quantity: 1, unitPrice: 2_050_000 },
      { name: "VDC_VPP기판", quantity: 2, unitPrice: 300_000 },
      { name: "세 번째 부품", quantity: 1, unitPrice: 111_111 },
      { name: "네 번째 부품", quantity: 3, unitPrice: 22_222 },
      { name: "다섯 번째 부품", quantity: 1, unitPrice: 5_000 },
    ],
    workScope: { ...BASE.workScope, REPAIR: ["고정 콘덴서 교환", "VDC 개조작업", "추가 작업"] },
  });

  assertSheetIsSound(filled);

  // 머리 칸 — 제너레이터 양식과 한 줄씩 어긋난다.
  assert.equal(filled.text(MATCHER_QUOTE_CELLS.quoteNumber), "DSS 2026-999");
  assert.equal(filled.text(MATCHER_QUOTE_CELLS.customerName), "테스트 고객사");
  assert.equal(filled.text(MATCHER_QUOTE_CELLS.subject), "MBK300-JS3 Bias Fwd Drop 수리 件");

  // 부품 두 줄짜리 양식에 다섯 줄. 늘어난 줄도 서식과 줄임표(`-`)를 갖춘다.
  assert.equal(filled.text("D28"), "출력측 고정 콘덴서");
  assert.equal(filled.text("D32"), "다섯 번째 부품");
  assert.equal(filled.text("C32"), "-");
  assert.equal(filled.text("G32"), "1");
  assert.equal(filled.text("H32"), "5000");
  assert.equal(filled.formula("I32"), "H32*G32");
  // 여섯 번째 줄은 없다 — 늘린 만큼만.
  assert.equal(filled.text("D33"), undefined);

  // 세 묶음이 각자의 자리에.
  assert.equal(filled.text("D37"), "조사작업");
  assert.equal(filled.text("D38"), "외관 및 내부 검사");
  assert.equal(filled.text("D44"), "수리작업");
  assert.equal(filled.text("D47"), "추가 작업");
  assert.equal(filled.text("D48"), "통전작업");
  assert.equal(filled.text("D49"), "정격 출력 시험");
  assert.equal(filled.text("D54"), "에이징시험");

  // 합계 세 줄과 그 수식이 옮겨진 자리를 가리킨다.
  assert.equal(filled.text("H58"), "공 급 가");
  assert.equal(filled.formula("I58"), "SUM(I28:I57)");
  assert.equal(filled.formula("I59"), "I58*0.1");
  assert.equal(filled.formula("I60"), "SUM(I58:I59)");
  assert.equal(filled.formula(MATCHER_QUOTE_CELLS.amount), "I58");

  // 🔴 인쇄 영역도 함께 밀렸다. 안 밀면 합계가 인쇄에서 잘린다.
  assert.equal(printAreaLastRow(filled.workbookXml), 64);
});

/**
 * ============================================================================
 * 🔴 금액 칸의 계산값(`<v>`) — 수식은 그대로 두고 **더한다** (2026-12-12)
 * ============================================================================
 * 앱이 만들어 준 이 엑셀을 사람이 그대로 다시 올리면, 받는 쪽은 Excel 이 아니라
 * 우리 읽개다(handwritten-quote-reader.ts). 계산값이 없으면 공급가 칸을 빈 칸으로
 * 보고 「저장된 계산값이 없어 공급가액을 비워 두었습니다」로 끝난다.
 *
 * 🔴 **이 양식의 작업 비용 줄은 수량을 곱하지 않는다**(`=H{줄}`). 제너레이터 둘과
 * 다르므로 계산값도 단가 그대로여야 한다 — 그것까지 여기서 못 박는다.
 * ============================================================================
 */
test("🔴 매쳐 내자: 금액 칸은 수식 + 계산값 둘 다 — 그 값이 문서 안의 숫자와 맞는다", { skip: skipDomestic }, () => {
  const filled = fill(domesticPath as string, {
    ...BASE,
    parts: [
      { name: "출력측 고정 콘덴서", quantity: 1, unitPrice: 2_050_000 },
      { name: "VDC_VPP기판", quantity: 2, unitPrice: 300_000 },
      { name: "세 번째 부품", quantity: 1, unitPrice: 111_111 },
      { name: "네 번째 부품", quantity: 3, unitPrice: 22_222 },
      { name: "다섯 번째 부품", quantity: 1, unitPrice: 5_000 },
    ],
    workScope: { ...BASE.workScope, REPAIR: ["고정 콘덴서 교환", "VDC 개조작업", "추가 작업"] },
  });

  // 2,050,000 + 600,000 + 111,111 + 66,666 + 5,000 = 2,832,777
  const partsTotal = 2_832_777;
  const supply = partsTotal + 3_500_000;

  for (const ref of ["I58", "I59", "I60", MATCHER_QUOTE_CELLS.amount]) {
    const raw = findCell(filled.sheetXml, ref).raw;
    assert.ok(raw.includes("<f>"), `${ref} 의 수식이 사라졌다`);
    assert.ok(raw.includes("<v>"), `${ref} 에 계산값이 없다`);
  }

  assert.equal(cachedNumber(filled, "I58"), supply, "공급가");
  assert.equal(cachedNumber(filled, "I59"), supply * 0.1, "부가세");
  assert.equal(cachedNumber(filled, "I60"), supply + supply * 0.1, "합계");
  assert.equal(cachedNumber(filled, MATCHER_QUOTE_CELLS.amount), supply, "표 위의 요약 금액");

  // 줄마다의 금액 — 부품은 `단가 × 수량`, 작업 비용 줄은 **단가 그대로**.
  assert.equal(cachedNumber(filled, "I28"), 2_050_000, "첫 부품 줄");
  assert.equal(cachedNumber(filled, "I31"), 66_666, "네 번째 부품 줄(3 × 22,222)");
  assert.equal(filled.formula("I34"), "H34", "작업 비용 줄의 수식이 바뀌었다");
  assert.equal(cachedNumber(filled, "I34"), 3_500_000, "작업 비용 줄");

  // 🔴 공급가 수식의 범위를 **실제로 더해** 견준다 — 수식 글자만 보면 못 잡는다.
  assert.equal(sumOfRange(filled, "I58"), supply, "합계 범위를 실제로 더한 값과 다르다");
});

test("🔴 매쳐: 금액이 없는 장에는 계산값을 박지 않는다 — 「안 적었다」와 「0원」을 가른다", { skip: skipDomestic }, () => {
  const empty = fill(domesticPath as string, { ...BASE, parts: [], workCost: 0 });
  const supplyRef = `${LAYOUT_COLUMNS.amount}${supplyRowOf(empty)}`;

  const raw = findCell(empty.sheetXml, supplyRef).raw;
  assert.ok(raw.includes("<f>"), "공급가 수식이 없다");
  assert.ok(!raw.includes("<v>"), "금액이 없는 장에 계산값 0 이 박혔다");
  assert.equal(cachedNumber(empty, MATCHER_QUOTE_CELLS.amount), null, "요약 칸에 0 이 박혔다");

  // 🔵 견줄 자리가 맞는지 — 금액이 있는 장에서는 같은 칸에 계산값이 든다.
  const priced = fill(domesticPath as string, { ...BASE, parts: [], workCost: 3_500_000 });
  assert.equal(
    cachedNumber(priced, `${LAYOUT_COLUMNS.amount}${supplyRowOf(priced)}`),
    3_500_000
  );
});

test("매쳐 OH: 줄어들면 아래가 당겨 올라온다", { skip: skipOverhaul }, () => {
  const filled = fill(overhaulPath as string, {
    ...BASE,
    subject: "MBK600M-IC1 수리 件 + OH",
    parts: [
      { name: "MATCH 바리콘", quantity: 1, unitPrice: 1_200_000 },
      { name: "TUNE 바리콘", quantity: 1, unitPrice: 1_200_000 },
      { name: "스위칭 전원", quantity: 1, unitPrice: 250_000 },
    ],
    workScope: {
      INVESTIGATION: INVESTIGATION_SIX,
      REPAIR: ["바리콘 교환"],
      POWER_TEST: ["정격 출력 시험"],
    },
  });

  assertSheetIsSound(filled);

  // 부품 일곱 줄짜리 양식에 세 줄.
  assert.equal(filled.text("D30"), "스위칭 전원");
  assert.equal(filled.text("D31"), undefined);
  assert.equal(filled.text("D32"), "작업 비용");
  assert.equal(filled.text("H32"), "3500000");
  assert.equal(filled.formula("I32"), "H32");

  assert.equal(filled.text("D43"), "바리콘 교환");
  assert.equal(filled.text("D45"), "정격 출력 시험");
  assert.equal(filled.text("D46"), undefined);

  assert.equal(filled.text("H49"), "공 급 가");
  assert.equal(filled.formula("I49"), "SUM(I28:I48)");

  /**
   * 🔴 이 양식의 견본에는 통전작업 아래 여유 줄에 손으로 적은 조정액(-6,000)이
   * 남아 있었고, 그 줄은 합계 범위 안이다. 지우지 않으면 우리 자료에 없는 돈이
   * 고객사로 나가는 견적서에 섞인다.
   */
  for (let row = 46; row < 49; row += 1) {
    assert.equal(filled.text(`I${row}`), undefined, `${row}행에 남은 값이 있다`);
  }

  assert.equal(printAreaLastRow(filled.workbookXml), 55);
});

// ── 통전작업 제외 ───────────────────────────────────────────────────────

/**
 * 🔴 통전작업을 하지 않으면 작업비에서 그 몫을 뺀다. 그때 문서에 통전작업 구역이
 * 그대로 남으면 **하지 않은 시험을 했다고 적어 보내는** 셈이다.
 *
 * 머리글 한 줄이 함께 사라지므로 아래가 그만큼 더 당겨 올라온다. 그 한 줄을
 * 이동량에서 빠뜨리면 공급가·부가세·합계가 엉뚱한 칸에 박힌다.
 */
test("🔴 통전작업 제외: 머리글까지 사라지고 합계 세 줄이 제자리에 온다", { skip: skipDomestic }, () => {
  const filled = fill(domesticPath as string, {
    ...BASE,
    parts: [
      { name: "출력측 고정 콘덴서", quantity: 1, unitPrice: 2_050_000 },
      { name: "VDC_VPP기판", quantity: 2, unitPrice: 300_000 },
      { name: "세 번째 부품", quantity: 1, unitPrice: 111_111 },
      { name: "네 번째 부품", quantity: 3, unitPrice: 22_222 },
      { name: "다섯 번째 부품", quantity: 1, unitPrice: 5_000 },
    ],
    workScope: { ...BASE.workScope, REPAIR: ["고정 콘덴서 교환", "VDC 개조작업", "추가 작업"] },
    powerTestExcluded: true,
  });

  assertSheetIsSound(filled);

  // 1) 머리글이 문서 어느 줄에도 없다. 2) 항목 줄도 한 줄도 없다.
  assert.deepEqual(rowsWithText(filled, "D", "통전작업"), []);
  for (const line of POWER_TEST_SIX) {
    assert.deepEqual(rowsWithText(filled, "D", line), [], `${line} 이 남았다`);
  }

  // 5) 조사작업·수리작업은 제외와 무관하게 그대로다.
  assert.equal(filled.text("D37"), "조사작업");
  assert.equal(filled.text("D38"), "외관 및 내부 검사");
  assert.equal(filled.text("D43"), "알람기능 작동 여부 확인");
  assert.equal(filled.text("D44"), "수리작업");
  assert.equal(filled.text("D47"), "추가 작업");

  // 3) 🔴 공급가·부가세·합계. 제외 안 했을 때 58·59·60 이던 것이 일곱 줄
  //    (머리글 1 + 항목 6) 올라와 51·52·53 이다.
  assert.equal(filled.text("H51"), "공 급 가");
  assert.equal(filled.formula("I51"), "SUM(I28:I50)");
  assert.equal(filled.text("H52"), "부 가 세");
  assert.equal(filled.formula("I52"), "I51*0.1");
  assert.equal(filled.text("H53"), "합     계");
  assert.equal(filled.formula("I53"), "SUM(I51:I52)");
  assert.equal(filled.formula(MATCHER_QUOTE_CELLS.amount), "I51");

  // 밀려 올라온 여유 줄에 금액이 남아 있으면 합계 범위 안에 든다.
  for (let row = 48; row < 51; row += 1) {
    assert.equal(filled.text(`I${row}`), undefined, `${row}행에 남은 값이 있다`);
  }

  assert.equal(printAreaLastRow(filled.workbookXml), 57);
});

/**
 * 🔴 신호는 **기본이 꺼짐**이다. 주지 않은 것과 꺼서 준 것이 같은 시트여야 하고,
 * 둘 다 통전작업 구역을 그대로 내보내야 한다.
 */
test("🔴 제외하지 않으면 통전작업 구역이 그대로다 — 시트가 한 글자도 다르지 않다", { skip: skipDomestic }, () => {
  const input: MatcherQuoteInput = {
    ...BASE,
    parts: [{ name: "출력측 고정 콘덴서", quantity: 1, unitPrice: 2_050_000 }],
    workScope: { ...BASE.workScope, REPAIR: ["고정 콘덴서 교환"] },
  };
  const omitted = fill(domesticPath as string, input);
  const off = fill(domesticPath as string, { ...input, powerTestExcluded: false });

  assert.equal(off.sheetXml, omitted.sheetXml, "신호를 꺼서 주면 결과가 달라졌다");

  const header = rowsWithText(omitted, "D", "통전작업");
  assert.equal(header.length, 1, "통전작업 머리글이 사라졌다");
  POWER_TEST_SIX.forEach((line, index) => {
    assert.equal(omitted.text(`D${header[0] + 1 + index}`), line, `${line} 이 사라졌다`);
  });
});

/**
 * 🔴 **매쳐 양식에는 당길 번호가 없다.**
 *
 * 제너레이터 양식은 세 묶음 아래에 「④ 서류작업」이 하나 더 있어서, ③ 을 지우면
 * 그 ④ 를 ③ 으로 당겨야 번호가 `① ② ④` 로 건너뛰지 않는다
 * (xlsx/quote-sheet-layout.ts 의 `renumberPaperworkBlock`). 매쳐 양식 둘은
 * `1) 조사작업 · 2) 수리작업 · 3) 통전작업` 에서 끝나므로 맨 뒤인 3) 이 빠지면
 * `1) 2)` 로 그대로 이어진다.
 *
 * 이 시험이 지키는 것은 **없는 것을 지어내지 않았다**는 사실이다. 언젠가 이
 * 양식에 서류작업 줄이 들어오면 여기서 걸리고, 그때 번호를 함께 손봐야 한다.
 */
test("🔴 매쳐: 서류작업 묶음이 없어 당길 번호도 없다", { skip: skipDomestic }, () => {
  const input: MatcherQuoteInput = {
    ...BASE,
    parts: [{ name: "출력측 고정 콘덴서", quantity: 1, unitPrice: 2_050_000 }],
    workScope: { ...BASE.workScope, REPAIR: ["고정 콘덴서 교환"] },
  };

  const kept = fill(domesticPath as string, input);
  assert.deepEqual(rowsWithText(kept, "D", "서류작업"), [], "이 양식에 없던 묶음이다");
  assert.deepEqual(rowsWithText(kept, "B", "④"), [], "매쳐 양식은 ①②③④ 를 쓰지 않는다");
  // 양식 그대로면 세 묶음이 1) 2) 3) 이다.
  for (const [mark, label] of [
    ["1)", "조사작업"],
    ["2)", "수리작업"],
    ["3)", "통전작업"],
  ] as const) {
    const rows = rowsWithText(kept, "B", mark);
    assert.equal(rows.length, 1, `${mark} 이 하나가 아니다`);
    assert.equal(kept.text(`D${rows[0]}`), label);
  }

  // 통전작업을 없애면 맨 뒤가 빠진다 — 1) 2) 는 그대로고 3) 은 사라진다.
  const excluded = fill(domesticPath as string, { ...input, powerTestExcluded: true });
  assert.deepEqual(rowsWithText(excluded, "D", "서류작업"), [], "없던 묶음을 지어냈다");
  assert.deepEqual(rowsWithText(excluded, "B", "3)"), [], "통전작업과 함께 사라져야 한다");
  for (const [mark, label] of [
    ["1)", "조사작업"],
    ["2)", "수리작업"],
  ] as const) {
    const rows = rowsWithText(excluded, "B", mark);
    assert.equal(rows.length, 1, `${mark} 이 하나가 아니다`);
    assert.equal(excluded.text(`D${rows[0]}`), label);
  }
});

// ── 조사작업 없앰 — 맨 위를 지우므로 번호를 당긴다 ───────────────────────

/**
 * 🔴 조사 칸을 손대서 비운 장이면 「조사작업」 구역을 머리글까지 지운다(2026-09-15).
 * 통전작업과 달리 **맨 위**라, `2) 수리작업 · 3) 통전작업` 이 `1) · 2)` 로 당겨져야
 * 한다 — 두면 고객사가 받는 견적서가 `2) 3)` 으로 시작한다.
 */
test("🔴 조사작업 없앰: 머리글이 사라지고 수리작업이 1), 통전작업이 2) 가 된다", { skip: skipDomestic }, () => {
  const filled = fill(domesticPath as string, {
    ...BASE,
    parts: [{ name: "출력측 고정 콘덴서", quantity: 1, unitPrice: 2_050_000 }],
    workScope: { ...BASE.workScope, REPAIR: ["고정 콘덴서 교환"] },
    investigationExcluded: true,
  });
  assertSheetIsSound(filled);

  assert.deepEqual(rowsWithText(filled, "D", "조사작업"), [], "비운 조사 칸의 머리글이 남았다");
  for (const line of INVESTIGATION_SIX) {
    assert.deepEqual(rowsWithText(filled, "D", line), [], `${line} 이 남았다`);
  }
  for (const [mark, label] of [
    ["1)", "수리작업"],
    ["2)", "통전작업"],
  ] as const) {
    const rows = rowsWithText(filled, "B", mark);
    assert.equal(rows.length, 1, `${mark} 이 하나가 아니다`);
    assert.equal(filled.text(`D${rows[0]}`), label);
  }
  assert.deepEqual(rowsWithText(filled, "B", "3)"), [], "3) 이 남았다 — 번호가 건너뛴다");

  const supply = rowsWithText(filled, "H", "공 급 가");
  assert.equal(supply.length, 1);
  assert.match(filled.formula(`I${supply[0]}`) ?? "", new RegExp(`^SUM\\(I\\d+:I${supply[0] - 1}\\)$`));
});

test("🔴 조사작업·통전작업 둘 다 없앰: 수리작업 하나가 1) 로 남는다", { skip: skipDomestic }, () => {
  const filled = fill(domesticPath as string, {
    ...BASE,
    parts: [{ name: "출력측 고정 콘덴서", quantity: 1, unitPrice: 2_050_000 }],
    workScope: { ...BASE.workScope, REPAIR: ["고정 콘덴서 교환"] },
    investigationExcluded: true,
    powerTestExcluded: true,
  });
  assertSheetIsSound(filled);
  const first = rowsWithText(filled, "B", "1)");
  assert.equal(first.length, 1);
  assert.equal(filled.text(`D${first[0]}`), "수리작업");
  assert.deepEqual([...rowsWithText(filled, "B", "2)"), ...rowsWithText(filled, "B", "3)")], []);
});

test("🔴 조사작업 뺌을 꺼 두면 시트가 한 글자도 다르지 않다", { skip: skipDomestic }, () => {
  const input: MatcherQuoteInput = {
    ...BASE,
    parts: [{ name: "출력측 고정 콘덴서", quantity: 1, unitPrice: 2_050_000 }],
    workScope: { ...BASE.workScope, REPAIR: ["고정 콘덴서 교환"] },
  };
  const omitted = fill(domesticPath as string, input);
  const off = fill(domesticPath as string, { ...input, investigationExcluded: false });
  assert.equal(off.sheetXml, omitted.sheetXml, "신호를 꺼서 주면 결과가 달라졌다");
});

// ── 수리작업 없앰 — 고른 작업이 하나도 없는 장 (2026-12-10) ──────────────

/**
 * ============================================================================
 * 🔴 수리 작업을 하나도 안 고른 장은 「2) 수리작업」을 머리글까지 지운다 (2026-12-10)
 * ============================================================================
 * 사용자: 「수리작업을 선택한게 없다면 2) 수리작업 과 그 아래 내용이 없도록 해줘.
 * (만들어지는 엑셀과 PDF 미리보기 모두에)」
 *
 * 🔴 **예전에는 이 양식만 그 신호를 받지 않았다.** 적혀 있던 까닭은 「매쳐 양식에는
 * 수리작업 기본 목록(2~3줄)이 있어 비어도 머리글만 남는 일이 없다」였는데, **그 전제가
 * 사실이 아니었다** — 이 채우개는 제너레이터 둘과 달리 빈 묶음을 양식 그대로 두지 않고
 * 준 줄 수대로 줄인다(아래 「빈 묶음」 시험이 그 사실을 값으로 못 박는다). 그래서 고른
 * 작업이 없는 매쳐 견적서는 줄 없는 `2) 수리작업` 머리글만 달고 나가고 있었다.
 *
 * **가운데**를 지우므로 `3) 통전작업` 이 `2)` 로 당겨져야 한다(조사작업 없앰과 같은
 * 규칙 · MATCHER_SECTION_MARKS). 이 양식에는 서류작업이 없어 그 뒤로 당길 것은 없다.
 * ============================================================================
 */
test("🔴 수리작업 없앰: 머리글까지 사라지고 통전작업이 2) 가 된다", { skip: skipDomestic }, () => {
  const input: MatcherQuoteInput = {
    ...BASE,
    parts: [{ name: "출력측 고정 콘덴서", quantity: 1, unitPrice: 2_050_000 }],
    workScope: { ...BASE.workScope, REPAIR: ["고정 콘덴서 교환", "VDC 개조작업"] },
  };
  const kept = fill(domesticPath as string, input);
  const dropped = fill(domesticPath as string, { ...input, repairSectionDropped: true });
  assertSheetIsSound(dropped);

  // 🔵 먼저 무엇을 재는지 — 없애기 전에는 머리글과 그 아래 두 줄이 있다.
  assert.deepEqual(linesUnder(kept, "수리작업"), ["고정 콘덴서 교환", "VDC 개조작업"]);

  // 1) 머리글이 문서 어느 줄에도 없다. 2) 항목 줄도 한 줄도 없다.
  assert.deepEqual(rowsWithText(dropped, "D", "수리작업"), [], "머리글이 남았다");
  for (const line of ["고정 콘덴서 교환", "VDC 개조작업"]) {
    assert.deepEqual(rowsWithText(dropped, "D", line), [], `${line} 이 남았다`);
  }

  // 🔴 조사작업·통전작업은 **번호만** 당겨지고 줄은 한 줄도 달라지지 않는다.
  //    (한쪽만 재면 셋이 다 사라지는 결함도 그대로 통과한다.)
  assert.deepEqual(linesUnder(dropped, "조사작업"), INVESTIGATION_SIX);
  assert.deepEqual(linesUnder(dropped, "통전작업"), POWER_TEST_SIX);
  for (const [mark, label] of [
    ["1)", "조사작업"],
    ["2)", "통전작업"],
  ] as const) {
    const rows = rowsWithText(dropped, "B", mark);
    assert.equal(rows.length, 1, `${mark} 이 하나가 아니다`);
    assert.equal(dropped.text(`D${rows[0]}`), label);
  }
  assert.deepEqual(rowsWithText(dropped, "B", "3)"), [], "3) 이 남았다 — 번호가 건너뛴다");
  assert.deepEqual(rowsWithText(dropped, "D", "서류작업"), [], "이 양식에 없던 묶음을 지어냈다");

  // 🔴 머리글 한 줄을 이동량에서 빠뜨리면 여기가 깨진다 — 합계는 공급가 바로 윗줄에서 끝난다.
  const supply = rowsWithText(dropped, "H", "공 급 가");
  assert.equal(supply.length, 1);
  assert.match(dropped.formula(`I${supply[0]}`) ?? "", new RegExp(`^SUM\\(I\\d+:I${supply[0] - 1}\\)$`));
});

/**
 * 🔴 **이 채우개는 빈 묶음을 양식 그대로 두지 않는다**(2026-12-10 실측 — 제너레이터
 * 둘과 갈리는 점이다. 그쪽은 quote-sheet-layout.ts 의 「빈 묶음은 양식 그대로 둔다」로
 * 양식의 기본 목록을 남긴다).
 *
 * 그 사실이 곧 수리작업을 없애기로 한 까닭이라, **여기 값으로 못 박아 둔다** — 언젠가
 * 이 채우개가 제너레이터와 같아지면 이 시험이 먼저 걸리고, 그때 위 까닭을 다시 읽어야
 * 한다. 🔵 조사작업·통전작업은 **머리글이 남는다** — 바뀐 것은 수리작업 하나뿐이다.
 */
test("🔴 빈 묶음: 줄은 비워지고 머리글은 남는다 — 수리작업만 머리글까지 사라진다", { skip: skipDomestic }, () => {
  const input: MatcherQuoteInput = {
    ...BASE,
    parts: [{ name: "출력측 고정 콘덴서", quantity: 1, unitPrice: 2_050_000 }],
    workScope: { INVESTIGATION: [], REPAIR: [], POWER_TEST: [] },
  };
  const kept = fill(domesticPath as string, input);
  assertSheetIsSound(kept);

  // 🔵 먼저 무엇을 재는지 — 셋 다 머리글이 있고, 그 아래 양식의 기본 줄은 비워졌다.
  for (const header of ["조사작업", "수리작업", "통전작업"]) {
    assert.equal(rowsWithText(kept, "D", header).length, 1, `${header} 머리글이 없다`);
    assert.deepEqual(linesUnder(kept, header), [], `${header}: 빈 묶음에 줄이 남았다`);
  }

  const dropped = fill(domesticPath as string, { ...input, repairSectionDropped: true });
  assertSheetIsSound(dropped);
  assert.deepEqual(rowsWithText(dropped, "D", "수리작업"), [], "머리글만 남은 묶음이 그대로다");
  assert.equal(rowsWithText(dropped, "D", "조사작업").length, 1, "조사작업까지 사라졌다");
  assert.equal(rowsWithText(dropped, "D", "통전작업").length, 1, "통전작업까지 사라졌다");
});

test("🔴 수리 빠짐을 주지 않거나 꺼 두면 시트가 한 글자도 다르지 않다", { skip: skipDomestic }, () => {
  const input: MatcherQuoteInput = {
    ...BASE,
    parts: [{ name: "출력측 고정 콘덴서", quantity: 1, unitPrice: 2_050_000 }],
    workScope: { ...BASE.workScope, REPAIR: ["고정 콘덴서 교환"] },
  };
  const omitted = fill(domesticPath as string, input);
  const off = fill(domesticPath as string, { ...input, repairSectionDropped: false });
  assert.equal(off.sheetXml, omitted.sheetXml, "신호를 꺼서 주면 결과가 달라졌다");
  // 🔵 꺼 두면 그 구역이 그대로 나간다 — 「같다」만 재면 둘 다 사라져도 통과한다.
  assert.deepEqual(linesUnder(omitted, "수리작업"), ["고정 콘덴서 교환"]);
});

/**
 * 🔴 **매쳐 O/H 도 같은 판이다**(이 파일 머리말의 줄 수 표). 내자에서만 고치면 O/H
 * 견적서에는 머리글만 남은 `2) 수리작업` 이 그대로 나간다 — 그 양식의 수리작업 기본
 * 목록은 셋이다(바리콘 교환 · 고정 콘덴서 추가 · OH작업).
 */
test("🔴 매쳐 O/H: 수리작업 없앰도 같다 — 통전작업이 2) 가 된다", { skip: skipOverhaul }, () => {
  const input: MatcherQuoteInput = {
    ...BASE,
    parts: [{ name: "MATCH 바리콘", quantity: 1, unitPrice: 1_200_000 }],
    workScope: { ...BASE.workScope, REPAIR: ["바리콘 교환", "OH작업"] },
  };
  const kept = fill(overhaulPath as string, input);
  const dropped = fill(overhaulPath as string, { ...input, repairSectionDropped: true });
  assertSheetIsSound(dropped);

  assert.deepEqual(linesUnder(kept, "수리작업"), ["바리콘 교환", "OH작업"], "잴 대상이 애초에 없다");

  assert.deepEqual(rowsWithText(dropped, "D", "수리작업"), [], "머리글이 남았다");
  assert.deepEqual(rowsWithText(dropped, "D", "OH작업"), [], "양식에 인쇄돼 있던 줄이 남았다");
  assert.deepEqual(linesUnder(dropped, "조사작업"), INVESTIGATION_SIX);
  assert.deepEqual(linesUnder(dropped, "통전작업"), POWER_TEST_SIX);
  for (const [mark, label] of [
    ["1)", "조사작업"],
    ["2)", "통전작업"],
  ] as const) {
    const rows = rowsWithText(dropped, "B", mark);
    assert.equal(rows.length, 1, `${mark} 이 하나가 아니다`);
    assert.equal(dropped.text(`D${rows[0]}`), label);
  }
  assert.deepEqual(rowsWithText(dropped, "B", "3)"), [], "3) 이 남았다 — 번호가 건너뛴다");

  const supply = rowsWithText(dropped, "H", "공 급 가");
  assert.equal(supply.length, 1);
  assert.match(dropped.formula(`I${supply[0]}`) ?? "", new RegExp(`^SUM\\(I\\d+:I${supply[0] - 1}\\)$`));
});

test("매쳐: 값이 모자라면 빈 칸짜리 견적서를 만드는 대신 던진다", { skip: skipDomestic }, () => {
  assert.throws(
    () => fillMatcherQuoteWorkbook(readFileSync(domesticPath as string), { ...BASE, subject: "" }),
    /품명이 비어 있습니다/
  );
});

/**
 * 🔴 **납기는 비어 있어도 쓴다** (2026-12-16 사용자 결정 — 네 양식 모두).
 *
 * 이 두 양식에는 「발행일로 **부터** 4주 이내」가 적혀 있었다(「로 부터」가 띄어져
 * 있다). 양식 글자를 남기던 때는 그것이 그대로 나갔고, 화면의 안내 글은
 * 제너레이터 내자 것(「발주일로부터 3주 이내」)만 알아서 **거짓 안내**였다.
 */
test("🔴 매쳐 내자: 납기를 비우면 기본 문구가 셀에 들어간다", { skip: skipDomestic }, () => {
  const filled = fill(domesticPath as string, { ...BASE, delivery: undefined });
  assert.equal(filled.text(MATCHER_QUOTE_CELLS.delivery), QUOTE_DEFAULT_DELIVERY_TERM);
});

test("🔴 매쳐 O/H: 납기를 비우면 기본 문구가 셀에 들어간다", { skip: skipOverhaul }, () => {
  const filled = fill(overhaulPath as string, { ...BASE, delivery: undefined });
  assert.equal(filled.text(MATCHER_QUOTE_CELLS.delivery), QUOTE_DEFAULT_DELIVERY_TERM);
});

test("매쳐: 사람이 적은 납기는 그대로 들어간다", { skip: skipDomestic }, () => {
  const filled = fill(domesticPath as string, { ...BASE, delivery: "협의 후 결정" });
  assert.equal(filled.text(MATCHER_QUOTE_CELLS.delivery), "협의 후 결정");
});
