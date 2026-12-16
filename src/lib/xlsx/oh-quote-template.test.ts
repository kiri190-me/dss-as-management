import { QUOTE_DEFAULT_DELIVERY_TERM } from "@/lib/domain/quote-default-terms";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { ZipArchive } from "./zip-reader";
import { findCell } from "./sheet-patch";
import { createCellTextReader, resolveSheetTextCells } from "./sheet-text";
import { resolveSheetPart } from "./workbook-parts";
import { parseSheetRows } from "./sheet-rows";
import {
  findItemBlock,
  findSpacedLabelRow,
  findWorkScopeBlocks,
  LAYOUT_COLUMNS,
} from "./quote-sheet-layout";
import {
  fillOhQuoteWorkbook,
  OH_QUOTE_CELLS,
  OH_QUOTE_SHEET_NAME,
  OH_QUOTE_WORK_SCOPE_LABELS,
  type OhQuoteInput,
} from "./oh-quote-template";

/**
 * ============================================================================
 * O/H 견적서 채우개
 * ============================================================================
 * 이 양식에만 있는 것 둘을 집중해서 본다:
 *
 *  1. `2) OH 부품 비용` 칸 — 일반 부품 칸과 **따로** 늘고 준다.
 *  2. 만원 단위 내림 사슬 — 절사 줄이 합계 범위 안에 들어가면 **순환 참조**가
 *     된다. 그것을 막는 것이 이 파일에서 가장 중요한 시험이다.
 * ============================================================================
 */

const templatePath = process.env.OH_QUOTE_TEMPLATE_PATH;
const skip = templatePath ? false : "OH_QUOTE_TEMPLATE_PATH 가 설정되지 않았습니다";

const BASE: OhQuoteInput = {
  quoteNumber: "DSS 2026-079-1",
  quoteDate: new Date(2026, 7, 26),
  customerName: "INVENIA Co.,Ltd.",
  subject: "KYOSAN 30/60kW Source RFG 수리 件 + OH",
  modelName: "RFK300FH-AD1",
  serialNumber: "WT7350",
  lotNumber: "1601001",
  parts: [],
  overhaulParts: [],
  workCost: 1_000_000,
};

function parts(count: number, prefix: string) {
  return Array.from({ length: count }, (_, index) => ({
    name: `${prefix} ${index + 1}`,
    quantity: index + 1,
    unitPrice: (index + 1) * 10_000,
  }));
}

type Filled = {
  text: (ref: string) => string | undefined;
  formula: (ref: string) => string | undefined;
  sheetXml: string;
  workbookXml: string;
  archive: ZipArchive;
};

function fill(input: OhQuoteInput): Filled {
  const archive = ZipArchive.fromBuffer(
    fillOhQuoteWorkbook(readFileSync(templatePath as string), input)
  );
  const sheetXml = archive.readText(resolveSheetPart(archive, OH_QUOTE_SHEET_NAME));

  const refs: string[] = [];
  for (let row = 1; row <= 120; row += 1) {
    for (const column of ["B", "C", "D", "G", "H", "I"]) refs.push(`${column}${row}`);
  }
  const values = resolveSheetTextCells(archive, OH_QUOTE_SHEET_NAME, refs);

  const formulas = new Map<string, string>();
  for (const cell of sheetXml.matchAll(/<c\s+r="([A-Z]+\d+)"[^>]*?(\/>|>(?:(?!<c\s)[\s\S])*?<\/c>)/g)) {
    const found = /<f[^>]*>([\s\S]*?)<\/f>/.exec(cell[2]);
    if (found && found[1]) formulas.set(cell[1], found[1]);
  }

  return {
    text: (ref) => values.get(ref),
    formula: (ref) => formulas.get(ref),
    sheetXml,
    workbookXml: archive.readText("xl/workbook.xml"),
    archive,
  };
}

function assertSheetIsSound(filled: Filled): void {
  const mismatches: string[] = [];
  for (const row of filled.sheetXml.matchAll(/<row\s[^>]*?r="(\d+)"[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g)) {
    for (const cell of row[0].matchAll(/<c r="([A-Z]+)(\d+)"/g)) {
      if (cell[2] !== row[1]) mismatches.push(`${row[1]}행에 ${cell[1]}${cell[2]}`);
    }
  }
  assert.deepEqual(mismatches, [], "행 번호와 셀 주소가 어긋났다");

  const refs = [...filled.sheetXml.matchAll(/<c r="([A-Z]+\d+)"/g)].map((m) => m[1]);
  assert.equal(new Set(refs).size, refs.length, "같은 주소의 셀이 여러 개다");

  assert.ok(!filled.sheetXml.includes('t="shared"'), "공유 수식이 남았다");
  assert.ok(!filled.archive.has("xl/calcChain.xml"), "calcChain 이 남았다");
  assert.ok(/fullCalcOnLoad="1"/.test(filled.workbookXml), "fullCalcOnLoad 가 꺼져 있다");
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
 * `SUM(I26:I52)` 수식이 **실제로 더하게 될** 값. 범위 안 칸의 계산값을 모두 더한다.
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

/**
 * 「서류작업」 줄의 **묶음 번호**(B열). 🔴 번호는 줄임표의 C열이 아니라 B열이다.
 * 행을 박지 않고 글자로 찾는다 — 통전검사를 없애면 이 줄이 당겨 올라온다.
 */
function paperworkMark(filled: Filled): string | undefined {
  const rows = rowsWithText(filled, "D", "서류작업");
  assert.equal(rows.length, 1, "서류작업 줄이 하나가 아니다");
  return filled.text(`B${rows[0]}`);
}

function printAreaLastRow(workbookXml: string, sheetName: string): number | null {
  for (const found of workbookXml.matchAll(
    /<definedName[^>]*name="_xlnm\.Print_Area"[^>]*>([^<]*)<\/definedName>/g
  )) {
    if (!found[1].startsWith(`${sheetName}!`)) continue;
    return Number(/\$([A-Z]+)\$(\d+)\s*$/.exec(found[1])?.[2]);
  }
  return null;
}

// ── 실제 양식 ───────────────────────────────────────────────────────────

test("상단 정보가 들어간다", { skip }, () => {
  const filled = fill({ ...BASE, parts: parts(2, "부품"), overhaulParts: parts(2, "OH부품") });

  assert.equal(filled.text(OH_QUOTE_CELLS.quoteNumber), "DSS 2026-079-1");
  assert.equal(filled.text(OH_QUOTE_CELLS.customerName), "INVENIA Co.,Ltd.");
  assert.equal(filled.text(OH_QUOTE_CELLS.subject), "KYOSAN 30/60kW Source RFG 수리 件 + OH");
  assert.equal(
    filled.text(OH_QUOTE_CELLS.productInfo),
    "MODEL: RFK300FH-AD1, S/N:WT7350, L/N:1601001"
  );
});

test("발행일자에 TODAY() 나 외부 참조가 남지 않는다", { skip }, () => {
  const filled = fill({ ...BASE, parts: parts(1, "부품"), overhaulParts: [] });
  const raw = findCell(filled.sheetXml, OH_QUOTE_CELLS.quoteDate).raw;

  assert.ok(!raw.includes("TODAY"), "TODAY() 가 남았다");
  assert.ok(!raw.includes("["), "외부 통합문서 참조가 남았다");
  assert.equal(filled.text(OH_QUOTE_CELLS.quoteDate), "46260"); // 2026-08-26
});

test("부품 칸과 O/H 부품 칸이 따로 줄고, 아래가 그만큼 당겨진다", { skip }, () => {
  const filled = fill({ ...BASE, parts: parts(3, "부품"), overhaulParts: parts(2, "OH부품") });
  assertSheetIsSound(filled);

  // 부품 여덟 줄짜리 칸에 셋.
  assert.equal(filled.text("D27"), "부품 1");
  assert.equal(filled.text("D29"), "부품 3");
  assert.equal(filled.formula("I29"), "H29*G29");

  // O/H 부품 열두 줄짜리 칸에 둘. 머리글이 살아 있어야 한다.
  assert.equal(filled.text("D31"), "OH 부품 비용", "머리글이 부품 이름으로 덮어써졌다");
  assert.equal(filled.text("D32"), "OH부품 1");
  assert.equal(filled.text("D33"), "OH부품 2");
  assert.equal(filled.text("D34"), undefined, "세 번째 O/H 부품 줄이 남았다");

  // 작업비.
  assert.equal(filled.text("H35"), "1000000");
  assert.equal(filled.formula("I35"), "H35*G35");

  assert.equal(printAreaLastRow(filled.workbookXml, OH_QUOTE_SHEET_NAME), 59);
});

/**
 * 🔴 이 파일에서 가장 중요한 시험.
 *
 * 절사 줄(`I{공급가-1}`)은 내림 계산의 결과를 받아 적는 자리다. 합계 범위를
 * '공급가 바로 윗줄까지'로 잡으면 자기 자신을 더하게 되어 **순환 참조**가 되고,
 * Excel 은 그 파일을 열면서 경고를 띄우며 합계를 0 으로 만든다.
 */
test("만원 단위 내림 사슬 — 절사 줄이 합계 범위 밖이다", { skip }, () => {
  const filled = fill({ ...BASE, parts: parts(3, "부품"), overhaulParts: parts(2, "OH부품") });

  // 사슬이 옮겨진 자리에서 그대로 돈다.
  assert.equal(filled.formula("G63"), "SUM(I26:I52)");
  assert.equal(filled.formula("H63"), "G63/10000");
  assert.equal(filled.formula("H64"), "ROUNDDOWN(H63,0)*10000");
  assert.equal(filled.formula("I64"), "H64-G63");

  assert.equal(filled.formula("I56"), "I64", "절사 줄이 내림 결과를 받아야 한다");
  assert.equal(filled.formula("I57"), "H64", "공급가는 내린 값이다");
  assert.equal(filled.formula("I58"), "I57*0.1");
  assert.equal(filled.formula("I59"), "I57+I58");
  assert.equal(filled.formula(OH_QUOTE_CELLS.amount), "I57");

  // 🔴 합계 범위의 끝(52)이 절사 줄(56)보다 위여야 한다.
  const range = /SUM\(I\d+:I(\d+)\)/.exec(filled.formula("G63") ?? "");
  assert.ok(range, "합계 수식을 찾지 못했다");
  assert.ok(
    Number(range[1]) < 56,
    `합계 범위가 절사 줄까지 삼켰다 — 순환 참조가 된다 (끝: ${range[1]}행)`
  );
});

/**
 * ============================================================================
 * 🔴 내림 규칙은 **수식 그대로** 두고, 그 수식이 낼 값을 함께 적는다 (2026-12-12)
 * ============================================================================
 * 2026-12-12 까지 이 시험은 정반대를 못 박고 있었다 — 「캐시값이 남으면 안 된다」.
 * 그 규칙 때문에 앱이 만들어 준 O/H 견적서를 사람이 그대로 다시 올리면 공급가
 * 칸이 `<f>H62</f>` 뿐이라 읽개가 금액을 비워 두었다(사용자 신고).
 *
 * 🔴 **수식은 한 글자도 지우지 않는다**(바로 위 시험이 수식 글자를 그대로 못
 * 박고 있다). 여기서 보는 것은 **더해진 `<v>` 가 그 수식이 낼 값과 같은가**다.
 * 어긋나도 `fullCalcOnLoad` 가 Excel 에서 고치지만, 다시 올린 파일을 읽는 쪽은
 * Excel 을 거치지 않으므로 어긋난 값이 그대로 금액이 된다.
 * ============================================================================
 */
test("🔴 내림 사슬의 계산값 — 수식은 그대로, `<v>` 는 그 수식이 낼 값", { skip }, () => {
  // 🔴 **만원으로 안 떨어지는 금액**이어야 내림이 실제로 문다.
  //    부품 140,000 + O/H 부품 50,000 + 작업비 1,234,567 = 1,424,567
  const filled = fill({
    ...BASE,
    parts: parts(3, "부품"),
    overhaulParts: parts(2, "OH부품"),
    workCost: 1_234_567,
  });

  const raw = 140_000 + 50_000 + 1_234_567;
  const rounded = 1_420_000; // ROUNDDOWN(142.4567, 0) * 10000
  assert.notEqual(raw, rounded, "표본이 내림을 타지 않는다 — 시험이 공짜로 통과한다");

  // 수식은 그대로다(위 시험이 글자를 못 박는다). 여기서는 계산값만 본다.
  assert.equal(cachedNumber(filled, "G63"), raw, "날 합계");
  assert.equal(cachedNumber(filled, "H63"), raw / 10_000, "만원 단위로 나눈 값");
  assert.equal(cachedNumber(filled, "H64"), rounded, "내린 값");
  assert.equal(cachedNumber(filled, "I64"), rounded - raw, "내린 만큼(음수)");
  assert.equal(cachedNumber(filled, "I56"), rounded - raw, "절사 줄");

  assert.equal(cachedNumber(filled, "I57"), rounded, "공급가는 내린 값이다");
  assert.equal(cachedNumber(filled, "I58"), rounded * 0.1, "부가세");
  assert.equal(cachedNumber(filled, "I59"), rounded + rounded * 0.1, "합계");
  assert.equal(cachedNumber(filled, OH_QUOTE_CELLS.amount), rounded, "표 위의 요약 금액");

  // 🔴 공급가의 바탕인 `G63 = SUM(I26:I52)` 를 **실제로 더해** 견준다. 우리가 셈한
  //    값이 문서 안의 숫자와 어긋나면 여기서 걸린다(수식 글자만 보면 못 잡는다).
  assert.equal(sumOfRange(filled, "G63"), raw, "합계 범위를 실제로 더한 값과 다르다");
});

test("🔴 금액이 없는 장에는 계산값을 박지 않는다 — 「안 적었다」와 「0원」을 가른다", { skip }, () => {
  const empty = fill({ ...BASE, parts: [], overhaulParts: [], workCost: 0 });
  const supplyRef = `${LAYOUT_COLUMNS.amount}${supplyRowOf(empty)}`;

  const raw = findCell(empty.sheetXml, supplyRef).raw;
  assert.ok(raw.includes("<f>"), "공급가 수식이 없다");
  assert.ok(!raw.includes("<v>"), "금액이 없는 장에 계산값 0 이 박혔다");
  assert.equal(cachedNumber(empty, OH_QUOTE_CELLS.amount), null, "요약 칸에 0 이 박혔다");

  // 🔵 견줄 자리가 맞는지 — 금액이 있는 장에서는 같은 칸에 계산값이 든다.
  const priced = fill({ ...BASE, parts: [], overhaulParts: [], workCost: 1_000_000 });
  assert.equal(cachedNumber(priced, `${LAYOUT_COLUMNS.amount}${supplyRowOf(priced)}`), 1_000_000);
});

/**
 * 이 양식은 다른 통합문서를 참조하다가 링크가 끊긴 채로 저장돼, 스무 칸 남짓이
 * `#REF!` 였다. 줄을 실제 개수에 맞추면서 그 칸들이 전부 덮이거나 사라진다.
 */
test("🔴 #REF! 가 한 칸도 남지 않는다", { skip }, () => {
  const filled = fill({ ...BASE, parts: parts(3, "부품"), overhaulParts: parts(2, "OH부품") });
  assert.equal(
    (filled.sheetXml.match(/#REF!/g) ?? []).length,
    0,
    "#REF! 가 남았다 — 받아 본 쪽에 그대로 보인다"
  );
});

// ── 작업 내역 세 묶음 ───────────────────────────────────────────────────

/** 양식의 「③ 통전검사[출하검사]」 아래 일곱 줄. 실측값이다. */
const TEMPLATE_POWER_TEST = [
  "절연저항치・내압시험",
  "각 AMP기판의 전압・전류치 확인",
  "정격출력시험",
  "스크리닝시험",
  "오픈・쇼트시험",
  "출력의 직선성 확인",
  "에이징 시험 (정격연속출력:1시간)",
];

/**
 * 🔴 이 양식의 ② 는 `OH 및 수리 작업` 이고, 내자와 마찬가지로 **줄이 0개**다.
 * 그리고 여기서는 줄 수가 바뀌면 **합계 범위의 끝도 따라 움직여야 한다** —
 * ③ 의 마지막 항목이 그 끝이기 때문이다.
 */
test("작업 내역: 준 대로 채워지고, 0줄짜리 ② 에도 줄이 들어간다", { skip }, () => {
  const filled = fill({
    ...BASE,
    parts: parts(2, "부품"),
    overhaulParts: parts(2, "OH부품"),
    workScope: {
      INVESTIGATION: ["조사 하나", "조사 둘"],
      REPAIR: ["수리 하나", "수리 둘", "수리 셋"],
      POWER_TEST: ["통전 하나"],
    },
  });
  assertSheetIsSound(filled);

  assert.equal(filled.text("D37"), "인수 조사", "머리글이 항목으로 덮어써졌다");
  assert.equal(filled.text("D38"), "조사 하나");
  assert.equal(filled.text("D39"), "조사 둘");
  assert.equal(filled.text("D40"), undefined, "세 번째 조사 줄이 남았다");

  // ② 0줄 → 세 줄. 복제된 줄에 줄임표까지.
  assert.equal(filled.text("D41"), "OH 및 수리 작업", "머리글이 항목으로 덮어써졌다");
  assert.equal(filled.text("C42"), "-", "복제한 줄에 줄임표가 없다");
  assert.equal(filled.text("D42"), "수리 하나");
  assert.equal(filled.text("D43"), "수리 둘");
  assert.equal(filled.text("D44"), "수리 셋");

  assert.equal(filled.text("D46"), "통전검사[출하검사]");
  assert.equal(filled.text("D47"), "통전 하나");
  assert.equal(filled.text("D48"), undefined, "두 번째 통전 줄이 남았다");
  // ④ 서류작업은 손대지 않는다 — 없앤 묶음이 없으니 번호도 ④ 그대로다.
  assert.equal(filled.text("D49"), "서류작업");
  assert.equal(filled.text("B49"), "④");

  // 🔴 합계 범위의 끝이 **통전검사 묶음의 마지막 항목**(47)까지다.
  assert.equal(filled.formula("G58"), "SUM(I26:I47)");
  assert.equal(filled.formula("H58"), "G58/10000");
  assert.equal(filled.formula("H59"), "ROUNDDOWN(H58,0)*10000");
  assert.equal(filled.formula("I59"), "H59-G58");

  // 절사 줄(51)이 그 범위 밖이어야 순환 참조가 안 된다.
  assert.equal(filled.formula("I51"), "I59", "절사 줄이 내림 결과를 받아야 한다");
  assert.equal(filled.text("H52"), "공 급 가");
  assert.equal(filled.formula("I52"), "H59");
  const range = /SUM\(I\d+:I(\d+)\)/.exec(filled.formula("G58") ?? "");
  assert.ok(range, "합계 수식을 찾지 못했다");
  assert.ok(Number(range[1]) < 51, `합계 범위가 절사 줄까지 삼켰다 (끝: ${range[1]}행)`);

  // 🔴 인쇄 영역도 함께. 안 밀면 합계 세 줄이 인쇄에서 잘린다.
  assert.equal(printAreaLastRow(filled.workbookXml, OH_QUOTE_SHEET_NAME), 54);
});

/**
 * 🔴 지금까지 저장된 제너레이터 견적서는 작업 내역이 **전부 비어 있다.** 빈
 * 배열을 "0줄로 줄여라"로 읽으면 예전 견적서를 다시 내려받는 순간 표준 통전검사
 * 7줄이 사라진 문서가 나간다.
 */
test("🔴 빈 묶음은 양식 그대로 남는다 — 합계 범위의 끝도 양식의 줄 수로 잡는다", { skip }, () => {
  const empty = fill({
    ...BASE,
    parts: parts(3, "부품"),
    overhaulParts: parts(2, "OH부품"),
    workScope: { INVESTIGATION: [], REPAIR: [], POWER_TEST: [] },
  });
  assertSheetIsSound(empty);

  assert.equal(empty.text("D38"), "인수 조사");
  assert.equal(empty.text("D39"), "외관검사");
  assert.equal(empty.text("D41"), "내부확인(각 보드 별 상태 확인 및 기타)");

  // ② 는 양식대로 0줄. 억지로 빈 줄을 만들지 않는다.
  assert.equal(empty.text("D43"), "OH 및 수리 작업");
  assert.equal(empty.text("C44"), undefined, "빈 ② 에 줄이 생겼다");

  // ③ 표준 일곱 줄이 한 줄도 빠짐없이.
  assert.equal(empty.text("D45"), "통전검사[출하검사]");
  TEMPLATE_POWER_TEST.forEach((line, index) => {
    assert.equal(empty.text(`D${46 + index}`), line, `통전검사 ${index + 1}번째 줄이 사라졌다`);
  });

  // 합계 범위의 끝이 그 일곱 줄의 마지막(52)이다. 사슬 자체는 부품이 줄어든
  // 만큼만(-15) 올라가 63행에 있다.
  assert.equal(empty.formula("G63"), "SUM(I26:I52)");

  // 통째로 안 주는 것과 셋 다 빈 배열로 주는 것이 같은 뜻이다.
  const omitted = fill({ ...BASE, parts: parts(3, "부품"), overhaulParts: parts(2, "OH부품") });
  assert.equal(omitted.sheetXml, empty.sheetXml);
});

// ── 통전검사 제외 ───────────────────────────────────────────────────────

/** 양식에 적혀 있는 ③ 의 머리글. 뒤에 `[출하검사]` 가 붙어 있다. */
const POWER_TEST_HEADER = "통전검사[출하검사]";

/**
 * 🔴 이 양식에서는 통전검사를 없애는 것이 **합계 범위의 끝을 옮긴다.** 없앤 자리
 * 아래로 절사 줄이 올라오므로, 끝을 한 줄이라도 내려 잡으면 합계가 자기 자신을
 * 삼켜 순환 참조가 된다. 그 자리를 못 박아 두는 시험이다.
 */
test("🔴 통전검사 제외: 구역이 사라지고 합계 범위·사슬이 제자리에 온다", { skip }, () => {
  const filled = fill({
    ...BASE,
    parts: parts(2, "부품"),
    overhaulParts: parts(2, "OH부품"),
    workScope: {
      INVESTIGATION: ["조사 하나", "조사 둘"],
      REPAIR: ["수리 하나", "수리 둘", "수리 셋"],
      POWER_TEST: ["통전 하나"],
    },
    powerTestExcluded: true,
  });
  assertSheetIsSound(filled);

  // 1) 머리글이 문서 어느 줄에도 없다. 2) 항목 줄도 없다.
  assert.deepEqual(rowsWithText(filled, "D", POWER_TEST_HEADER), []);
  assert.deepEqual(rowsWithText(filled, "D", "통전 하나"), []);
  assert.deepEqual(rowsWithText(filled, "D", "에이징 시험 (정격연속출력:1시간)"), []);

  // 5) ①·② 는 그대로. 서류작업은 통전검사 두 줄만큼 올라오고 번호가 ③ 이 된다.
  assert.equal(filled.text("D37"), "인수 조사");
  assert.equal(filled.text("D38"), "조사 하나");
  assert.equal(filled.text("D41"), "OH 및 수리 작업");
  assert.equal(filled.text("C42"), "-", "복제한 줄에 줄임표가 없다");
  assert.equal(filled.text("D44"), "수리 셋");
  assert.equal(filled.text("D47"), "서류작업");
  assert.equal(filled.text("B47"), "③", "④ 로 남으면 번호가 ① ② ④ 로 건너뛴다");

  // 3) 🔴 공급가·부가세·합계. 제외 안 했을 때 52·53·54 이던 것이 두 줄 올라왔다.
  assert.equal(filled.text("H50"), "공 급 가");
  assert.equal(filled.formula("I50"), "H57", "공급가는 내린 값이다");
  assert.equal(filled.text("H51"), "부 가 세");
  assert.equal(filled.formula("I51"), "I50*0.1");
  assert.equal(filled.text("H52"), "합     계");
  assert.equal(filled.formula("I52"), "I50+I51");
  assert.equal(filled.formula(OH_QUOTE_CELLS.amount), "I50");

  // 만원 단위 내림 사슬도 같이 올라온다.
  assert.equal(filled.formula("G56"), "SUM(I26:I45)");
  assert.equal(filled.formula("H56"), "G56/10000");
  assert.equal(filled.formula("H57"), "ROUNDDOWN(H56,0)*10000");
  assert.equal(filled.formula("I57"), "H57-G56");
  assert.equal(filled.formula("I49"), "I57", "절사 줄이 내림 결과를 받아야 한다");

  // 🔴 합계 범위의 끝(45)이 절사 줄(49)보다 위여야 순환 참조가 안 된다.
  const range = /SUM\(I\d+:I(\d+)\)/.exec(filled.formula("G56") ?? "");
  assert.ok(range, "합계 수식을 찾지 못했다");
  assert.ok(
    Number(range[1]) < 49,
    `합계 범위가 절사 줄까지 삼켰다 — 순환 참조가 된다 (끝: ${range[1]}행)`
  );

  assert.equal(printAreaLastRow(filled.workbookXml, OH_QUOTE_SHEET_NAME), 52);
});

/**
 * 🔴 제너레이터에서 수리 작업을 하나도 고르지 않으면 「② OH 및 수리 작업」을
 * 머리글까지 지운다(2026-09-15 사용자). **가운데**를 지우므로 통전검사가 ②,
 * 서류작업이 ③ 이 되어야 하고, 합계 범위의 끝은 여전히 절사 줄보다 위여야 한다
 * (아니면 순환 참조 — 이 파일 머리말).
 */
test("🔴 수리 작업 없앰: 머리글이 사라지고 번호가 당겨지며 합계 범위가 공급가 위에서 끝난다", { skip }, () => {
  const filled = fill({
    ...BASE,
    parts: parts(2, "부품"),
    overhaulParts: parts(2, "OH부품"),
    repairSectionDropped: true,
  });
  assertSheetIsSound(filled);

  assert.deepEqual(rowsWithText(filled, "D", "OH 및 수리 작업"), [], "줄 없는 머리글이 남았다");

  const first = rowsWithText(filled, "B", "①");
  assert.equal(first.length, 1);
  assert.equal(filled.text(`D${first[0]}`), "인수 조사");

  const second = rowsWithText(filled, "B", "②");
  assert.equal(second.length, 1);
  assert.equal(filled.text(`D${second[0]}`), POWER_TEST_HEADER, "통전검사의 번호가 안 당겨졌다");

  assert.equal(paperworkMark(filled), "③");
  assert.deepEqual(rowsWithText(filled, "B", "④"), [], "④ 가 남았다 — 번호가 건너뛴다");

  // 🔴 내림 사슬의 합계 범위 끝이 절사 줄(공급가 바로 위)보다 위여야 한다.
  const supply = rowsWithText(filled, "H", "공 급 가");
  assert.equal(supply.length, 1);
  const sums: number[] = [];
  for (let row = 1; row <= 120; row += 1) {
    const found = /^SUM\(I\d+:I(\d+)\)$/.exec(filled.formula(`G${row}`) ?? "");
    if (found) sums.push(Number(found[1]));
  }
  assert.equal(sums.length, 1, "합계 수식을 찾지 못했다");
  assert.ok(sums[0] < supply[0] - 1, `합계 범위가 절사 줄까지 삼켰다 — 순환 참조가 된다 (끝: ${sums[0]}행)`);
});

/**
 * 🔴 **바뀌는 것은 ② 하나뿐이다.** 「빈 묶음은 양식의 기본 목록 그대로」는 ①·③ 에서
 * 그대로 살아 있어야 한다(위 「빈 묶음은 양식 그대로 남는다」와 같은 규칙).
 *
 * 🔵 **한 시험에서 함께 재는 까닭** — ② 가 사라졌는지만 보면 셋이 다 사라지는 결함도
 * 그대로 통과한다. 그런 문서는 작업 내역이 통째로 빈 채로 고객사에 나간다.
 */
test("🔴 수리 작업만 없앤다 — 빈 조사·통전은 양식의 기본 목록 그대로 나간다", { skip }, () => {
  const input: OhQuoteInput = { ...BASE, parts: parts(2, "부품"), overhaulParts: parts(2, "OH부품") };
  const plain = fill(input);
  const dropped = fill({ ...input, repairSectionDropped: true });
  assertSheetIsSound(dropped);

  // 🔵 먼저 무엇을 재는지 — 없애기 전에는 ② 머리글이 있고 ①·③ 에 양식의 기본 목록이 있다.
  assert.equal(rowsWithText(plain, "D", "OH 및 수리 작업").length, 1, "잴 대상이 애초에 없다");
  assert.equal(linesUnder(plain, "인수 조사").length, 3, "양식의 조사 기본 목록이 비었다");
  assert.deepEqual(linesUnder(plain, POWER_TEST_HEADER), TEMPLATE_POWER_TEST);

  assert.deepEqual(rowsWithText(dropped, "D", "OH 및 수리 작업"), [], "줄 없는 머리글이 남았다");

  // 🔴 ①·③ 은 번호만 당겨지고 줄은 한 줄도 달라지지 않는다.
  assert.deepEqual(linesUnder(dropped, "인수 조사"), linesUnder(plain, "인수 조사"));
  assert.deepEqual(linesUnder(dropped, POWER_TEST_HEADER), TEMPLATE_POWER_TEST);
});

test("🔴 수리 작업·통전검사 둘 다 없앰: 인수 조사 다음이 곧 ② 서류작업이다", { skip }, () => {
  const filled = fill({
    ...BASE,
    parts: parts(2, "부품"),
    overhaulParts: parts(2, "OH부품"),
    repairSectionDropped: true,
    powerTestExcluded: true,
  });
  assertSheetIsSound(filled);

  assert.deepEqual(rowsWithText(filled, "D", "OH 및 수리 작업"), []);
  assert.deepEqual(rowsWithText(filled, "D", POWER_TEST_HEADER), []);
  assert.equal(paperworkMark(filled), "②");
  assert.deepEqual([...rowsWithText(filled, "B", "③"), ...rowsWithText(filled, "B", "④")], []);
});

/**
 * 🔴 사람이 조사 칸을 손대서 비운 채 저장하면 「① 인수 조사」를 머리글까지 지운다
 * (2026-09-15). **맨 위**를 지우므로 그 아래 번호가 전부 하나씩 올라오고, 합계
 * 범위의 끝은 여전히 절사 줄보다 위여야 한다.
 */
test("🔴 조사작업 없앰: 머리글이 사라지고 번호가 전부 당겨지며 합계 범위가 공급가 위에서 끝난다", { skip }, () => {
  const filled = fill({
    ...BASE,
    parts: parts(2, "부품"),
    overhaulParts: parts(2, "OH부품"),
    investigationExcluded: true,
  });
  assertSheetIsSound(filled);

  assert.deepEqual(rowsWithText(filled, "D", "인수 조사"), [], "비운 조사 칸의 머리글이 남았다");

  const first = rowsWithText(filled, "B", "①");
  assert.equal(first.length, 1);
  assert.equal(filled.text(`D${first[0]}`), "OH 및 수리 작업");

  const second = rowsWithText(filled, "B", "②");
  assert.equal(second.length, 1);
  assert.equal(filled.text(`D${second[0]}`), POWER_TEST_HEADER);

  assert.equal(paperworkMark(filled), "③");
  assert.deepEqual(rowsWithText(filled, "B", "④"), []);

  const supply = rowsWithText(filled, "H", "공 급 가");
  assert.equal(supply.length, 1);
  const sums: number[] = [];
  for (let row = 1; row <= 120; row += 1) {
    const found = /^SUM\(I\d+:I(\d+)\)$/.exec(filled.formula(`G${row}`) ?? "");
    if (found) sums.push(Number(found[1]));
  }
  assert.equal(sums.length, 1, "합계 수식을 찾지 못했다");
  assert.ok(sums[0] < supply[0] - 1, `합계 범위가 절사 줄까지 삼켰다 — 순환 참조가 된다 (끝: ${sums[0]}행)`);
});

test("🔴 세 묶음을 모두 없애면 서류작업이 ① 이 된다", { skip }, () => {
  const filled = fill({
    ...BASE,
    parts: parts(2, "부품"),
    overhaulParts: parts(2, "OH부품"),
    investigationExcluded: true,
    repairSectionDropped: true,
    powerTestExcluded: true,
  });
  assertSheetIsSound(filled);
  for (const header of ["인수 조사", "OH 및 수리 작업", POWER_TEST_HEADER]) {
    assert.deepEqual(rowsWithText(filled, "D", header), [], header);
  }
  assert.equal(paperworkMark(filled), "①");
  for (const mark of ["②", "③", "④"]) assert.deepEqual(rowsWithText(filled, "B", mark), [], mark);
});

/**
 * 🔴 신호는 **기본이 꺼짐**이다. 주지 않은 것과 꺼서 준 것이 같은 시트여야 하고,
 * 둘 다 통전검사 구역을 그대로 내보내야 한다.
 */
test("🔴 제외하지 않으면 통전검사 구역이 그대로다 — 시트가 한 글자도 다르지 않다", { skip }, () => {
  const scope = {
    INVESTIGATION: ["조사 하나", "조사 둘"],
    REPAIR: ["수리 하나", "수리 둘", "수리 셋"],
    POWER_TEST: ["통전 하나"],
  };
  const omitted = fill({
    ...BASE,
    parts: parts(2, "부품"),
    overhaulParts: parts(2, "OH부품"),
    workScope: scope,
  });
  const off = fill({
    ...BASE,
    parts: parts(2, "부품"),
    overhaulParts: parts(2, "OH부품"),
    workScope: scope,
    powerTestExcluded: false,
  });

  assert.equal(off.sheetXml, omitted.sheetXml, "신호를 꺼서 주면 결과가 달라졌다");

  assert.equal(omitted.text("D46"), POWER_TEST_HEADER);
  assert.equal(omitted.text("D47"), "통전 하나");
  assert.equal(omitted.formula("G58"), "SUM(I26:I47)");
  assert.equal(omitted.text("H52"), "공 급 가");
  assert.equal(printAreaLastRow(omitted.workbookXml, OH_QUOTE_SHEET_NAME), 54);
});

// ── 서류작업의 번호 ────────────────────────────────────────────────────

/**
 * 🔴 ③ 을 지우면서 ④ 를 그대로 두면 고객사가 받는 견적서에 번호가 `① ② ④` 로
 * **하나 건너뛴다.** 번호가 든 칸은 줄임표(`-`)의 C열이 아니라 **B열**이다.
 */
test("🔴 통전검사 제외: 서류작업이 ③ 이 되고 ④ 는 시트 어디에도 없다", { skip }, () => {
  const filled = fill({
    ...BASE,
    parts: parts(2, "부품"),
    overhaulParts: parts(2, "OH부품"),
    powerTestExcluded: true,
  });
  assertSheetIsSound(filled);

  assert.equal(paperworkMark(filled), "③", "서류작업의 번호가 안 당겨졌다");
  assert.deepEqual(rowsWithText(filled, "B", "④"), [], "④ 가 남았다 — 번호가 건너뛴다");

  const marked = rowsWithText(filled, "B", "③");
  assert.equal(marked.length, 1);
  assert.equal(filled.text(`D${marked[0]}`), "서류작업");

  // ①·② 는 어느 경우에도 그대로다.
  const first = rowsWithText(filled, "B", "①");
  const second = rowsWithText(filled, "B", "②");
  assert.deepEqual([first.length, second.length], [1, 1]);
  assert.equal(filled.text(`D${first[0]}`), "인수 조사");
  assert.equal(filled.text(`D${second[0]}`), "OH 및 수리 작업");
});

/** 🔴 제외하지 않으면 그 칸을 건드리지 않는다 — 양식의 ④ 가 그대로 나간다. */
test("🔴 제외하지 않으면 서류작업은 ④ 그대로다", { skip }, () => {
  const base = { ...BASE, parts: parts(2, "부품"), overhaulParts: parts(2, "OH부품") };
  for (const filled of [fill(base), fill({ ...base, powerTestExcluded: false })]) {
    assert.equal(paperworkMark(filled), "④");

    const marked = rowsWithText(filled, "B", "③");
    assert.equal(marked.length, 1);
    assert.equal(filled.text(`D${marked[0]}`), POWER_TEST_HEADER);
  }
});

test("부품이 없어도 무너지지 않는다 — 작업비만 받는 O/H 견적", { skip }, () => {
  const filled = fill({ ...BASE, parts: [], overhaulParts: [] });
  assertSheetIsSound(filled);

  // 머리글은 남고 그 아래 줄만 사라진다.
  assert.equal(filled.text("D26"), "부품 비용");
  assert.equal(filled.text("C27"), undefined, "부품 줄이 남았다");

  // 부품 8줄·O/H 12줄이 통째로 사라져 스무 줄이 당겨 올라온다.
  assert.equal(filled.text("H52"), "공 급 가");
  assert.equal(filled.formula("I52"), "H59", "공급가는 내린 값을 받는다");
  assert.equal(filled.formula("G58"), "SUM(I26:I47)");
  assert.equal(printAreaLastRow(filled.workbookXml, OH_QUOTE_SHEET_NAME), 54);
});

test("O/H 부품이 늘어나면 아래가 밀린다", { skip }, () => {
  const filled = fill({ ...BASE, parts: parts(2, "부품"), overhaulParts: parts(15, "OH부품") });
  assertSheetIsSound(filled);

  // 부품 8→2 (-6), O/H 12→15 (+3) → 통틀어 -3.
  assert.equal(filled.text("D28"), "부품 2");
  assert.equal(filled.text("D30"), "OH 부품 비용");
  assert.equal(filled.text("D45"), "OH부품 15");
  assert.equal(filled.text("D46"), undefined);
  assert.equal(printAreaLastRow(filled.workbookXml, OH_QUOTE_SHEET_NAME), 71);
});

test("잘못된 입력은 파일을 만들기 전에 던진다", { skip }, () => {
  assert.throws(() => fill({ ...BASE, subject: "  " }), /품명이 비어 있습니다/);
});

/**
 * ============================================================================
 * 🔴 조건부 서식이 행과 함께 옮겨가는가
 * ============================================================================
 * 이 양식의 **절사 줄은 「0이면 흰 글씨」 조건부 서식으로 숨겨진다.** 셀 서식이
 * 아니라 `<sheetData>` **밖**에 따로 적힌 규칙이라, 줄 수를 맞추며 행을 밀어도
 * 저절로 따라가지 않는다. 2026-10-31 까지 실제로 따라가지 않았고, 그 결과
 * 절사가 0원인 견적서에 「0」 이 그대로 찍혀 나갔다.
 *
 * 🔴 아래 시험은 **부품 수를 여러 가지로** 쓴다. 양식과 같은 수(부품 8 · O/H 12)
 * 만 쓰면 밀림이 0이라 「안 밀린다」와 「밀렸는데 따라갔다」가 같은 답을 낸다 —
 * 고치기 전에도 통과한다.
 * ============================================================================
 */

type CfBlock = { sqref: string; body: string };

const CONDITIONAL_FORMATTING =
  /<conditionalFormatting[^>]*\ssqref="([^"]+)"[^>]*>([\s\S]*?)<\/conditionalFormatting>/g;

function conditionalFormattingBlocks(sheetXml: string): CfBlock[] {
  return [...sheetXml.matchAll(CONDITIONAL_FORMATTING)].map((found) => ({
    sqref: found[1],
    body: found[2],
  }));
}

function dataValidationSqrefs(sheetXml: string): string[] {
  return [...sheetXml.matchAll(/<dataValidation\b[^>]*\ssqref="([^"]+)"/g)].map((m) => m[1]);
}

/** 그 규칙이 「0이면 숨김」인가. 빨간 바탕(`containsBlanks`) 규칙과 가른다. */
function isHideWhenZero(block: CfBlock): boolean {
  return (
    /<cfRule[^>]*\btype="cellIs"/.test(block.body) &&
    /<cfRule[^>]*\boperator="equal"/.test(block.body) &&
    /<formula>0<\/formula>/.test(block.body)
  );
}

/**
 * 채워진 문서에서 **절사 줄**을 찾는다. 자리를 셈해서 맞추면 안 된다 — 코드와
 * 같은 셈을 시험에서 되풀이하면 둘이 함께 틀려도 통과한다. I열에서 수식이
 * `I{내림}` 꼴(다른 I칸 하나를 그대로 받아 적는 것)인 줄은 절사 줄 하나뿐이다.
 */
function writeOffRowOf(filled: Filled): number {
  const found: number[] = [];
  for (let row = 1; row <= 120; row += 1) {
    if (/^I\d+$/.test(filled.formula(`I${row}`) ?? "")) found.push(row);
  }
  assert.equal(found.length, 1, `절사 줄을 하나로 집지 못했다: ${JSON.stringify(found)}`);
  return found[0];
}

/**
 * 부품·O/H 부품 수를 바꿔 가며 잰다. 🔵 **밀림이 0인 칸을 하나 넣어 둔다** —
 * 그 칸만 통과하고 나머지가 깨지면 "따라가지 않는다" 이고, 그 칸까지 깨지면
 * "엉뚱하게 민다" 다. 둘을 가르지 못하면 고친 자리를 못 짚는다.
 */
const WRITE_OFF_CASES: { label: string; input: OhQuoteInput }[] = [
  { label: "부품 0 · O/H 0 (스무 줄 당겨진다)", input: { ...BASE } },
  {
    label: "부품 3 · O/H 2 (열다섯 줄 당겨진다)",
    input: { ...BASE, parts: parts(3, "부품"), overhaulParts: parts(2, "OH부품") },
  },
  {
    label: "부품 8 · O/H 12 (양식과 같은 수 — 밀림 0)",
    input: { ...BASE, parts: parts(8, "부품"), overhaulParts: parts(12, "OH부품") },
  },
  {
    label: "부품 14 · O/H 18 (열두 줄 밀린다)",
    input: { ...BASE, parts: parts(14, "부품"), overhaulParts: parts(18, "OH부품") },
  },
  {
    label: "통전검사 제외 — 작업 내역 쪽 밀림까지 섞인다",
    input: {
      ...BASE,
      parts: parts(4, "부품"),
      overhaulParts: parts(3, "OH부품"),
      workScope: {
        INVESTIGATION: ["조사 하나", "조사 둘"],
        REPAIR: ["수리 하나", "수리 둘", "수리 셋"],
        POWER_TEST: ["통전 하나"],
      },
      powerTestExcluded: true,
    },
  },
];

for (const item of WRITE_OFF_CASES) {
  test(`🔴 절사 줄의 「0이면 숨김」 조건부 서식이 함께 옮겨간다 — ${item.label}`, { skip }, () => {
    const filled = fill(item.input);
    assertSheetIsSound(filled);

    const blocks = conditionalFormattingBlocks(filled.sheetXml);
    // 🔵 먼저 **무엇을 재는지** 단언한다. 규칙이 하나도 없는 문서에 대고
    // "틀린 것이 없다"고 통과해 버리는 일이 없도록.
    assert.equal(blocks.length, 3, "조건부 서식 규칙 개수가 양식과 다르다");

    const hide = blocks.filter(isHideWhenZero);
    assert.equal(hide.length, 1, "「0이면 숨김」 규칙을 하나로 집지 못했다");

    const row = writeOffRowOf(filled);
    assert.equal(
      hide[0].sqref,
      `I${row}`,
      `숨김 규칙이 절사 줄(I${row})을 가리키지 않는다 — 0원일 때 「0」 이 찍힌다`
    );
  });
}

/**
 * 🔴 **과하게 민 것**을 잡는다. 위 시험만으로는 `fromRow` 를 0으로 잡아 시트의
 * 모든 sqref 를 밀어도 통과한다 — 절사 줄은 어차피 맞기 때문이다.
 *
 * 밀면 안 되는 것이 넷이다. 헤더 입력칸이 비었는지 보는 조건부 서식 둘,
 * K11 의 드롭다운(`dataValidation`), 그리고 `<sheetView>` 의 커서 자리. 앞의
 * 셋을 밀면 멀쩡한 입력 검증이 엉뚱한 빈 줄에 가서 붙는다.
 */
for (const item of WRITE_OFF_CASES) {
  test(`🔴 부품 칸 위의 규칙은 한 줄도 안 밀린다 — ${item.label}`, { skip }, () => {
    const filled = fill(item.input);

    const blanks = conditionalFormattingBlocks(filled.sheetXml).filter(
      (block) => !isHideWhenZero(block)
    );
    assert.deepEqual(
      blanks.map((block) => block.sqref),
      ["D10:D11 D13:D14", "K11"],
      "헤더 입력칸 검증 서식이 밀렸다"
    );
    assert.deepEqual(dataValidationSqrefs(filled.sheetXml), ["K11"], "드롭다운 범위가 밀렸다");
    /**
     * 🔴 **커서 자리를 글자로 박지 않는다**(2026-12-16에 고쳤다).
     *
     * 전에는 `G24` 를 박아 두었는데, 그 값은 **사람이 양식을 저장할 때 선택하고
     * 있던 칸**이다. 양식을 한 번 열어 고치기만 해도 바뀌고, 그러면 이 시험이
     * **우리 코드와 상관없이** 빨개진다 — 2026-12-15 에 직인 자리를 옮기며
     * 저장하자 넷 다 다른 칸(H14 · L12 · L9 · H11)이 되어 실제로 그 일이 났다.
     *
     * 🔵 재야 하는 것은 「우리가 **밀었는가**」다. 그러니 **원본 양식에서 읽어**
     * 맞댄다 — 사람이 어느 칸에 두었든 따라가고, 코드가 밀면 잡힌다.
     */
    const sourceSelection = /<selection[^>]*\ssqref="([^"]+)"/.exec(
      ZipArchive.fromBuffer(readFileSync(templatePath as string)).readText(
        resolveSheetPart(
          ZipArchive.fromBuffer(readFileSync(templatePath as string)),
          OH_QUOTE_SHEET_NAME
        )
      )
    )?.[1];
    assert.ok(sourceSelection, "원본 양식에서 커서 자리를 못 읽었다 — 이 시험의 잣대가 죽었다");
    assert.ok(
      new RegExp(`<selection[^>]*\\ssqref="${sourceSelection}"`).test(filled.sheetXml),
      `시트를 열었을 때의 커서 자리가 밀렸다 (원본 ${sourceSelection})`
    );
  });
}

/**
 * 🔴 **이 파일이 한 번에 `rowShift` 만큼 미는 근거**를 양식에 대고 다시 잰다.
 *
 * 구간마다 미는 양이 다르다(부품 → O/H 부품 → 조사 → 수리 → 통전검사). 그런데도
 * `oh-quote-template.ts` 가 `sqref` 를 **전체 rowShift 한 번**으로 미는 것은,
 * 양식을 전수로 세어 보니 밀려야 하는 sqref 가 **모든 구간보다 아래에 있는 절사
 * 줄 하나뿐**이기 때문이다.
 *
 * 양식에 구간 사이(부품 칸 ~ 작업 내역 끝)의 조건부 서식이 하나라도 생기면 그
 * 전제가 깨지고, 그때는 구간별로 나눠 밀어야 한다. 여기서 깨뜨려 알린다 —
 * 안 그러면 그 규칙만 조용히 엉뚱한 줄로 간다.
 */
test("🔴 양식의 sqref 는 부품 칸보다 위이거나 작업 내역보다 아래다", { skip }, () => {
  const archive = ZipArchive.fromBuffer(readFileSync(templatePath as string));
  const sheetXml = archive.readText(resolveSheetPart(archive, OH_QUOTE_SHEET_NAME));
  const read = createCellTextReader(sheetXml, archive.readTextOrNull("xl/sharedStrings.xml"));
  const rows = parseSheetRows(sheetXml);

  const partsBlock = findItemBlock(rows, read, "부품 비용");
  const scope = findWorkScopeBlocks(rows, read, OH_QUOTE_WORK_SCOPE_LABELS);
  const lastResizedRow = scope.POWER_TEST.firstRow + scope.POWER_TEST.count - 1;
  assert.ok(partsBlock.firstRow < lastResizedRow, "구간 자리를 읽지 못했다");

  const attributes = [...sheetXml.matchAll(/\ssqref="([^"]+)"/g)].map((found) => found[1]);
  // 🔵 표본이 비어 공짜로 통과하지 않게. 실측 2026-10-31 기준 **sqref 는 다섯**
  // 이다 — 커서 자리 · 헤더 검증 둘 · K11 드롭다운 · 절사 줄. 그중 하나
  // (`D10:D11 D13:D14`)는 공백으로 나뉜 **범위 둘**이라 쪼개면 여섯이 된다.
  assert.equal(attributes.length, 5, `양식의 sqref 개수가 달라졌다: ${JSON.stringify(attributes)}`);
  const ranges = attributes.flatMap((value) => value.split(/\s+/));
  assert.equal(ranges.length, 6, `양식의 sqref 범위 개수가 달라졌다: ${JSON.stringify(ranges)}`);

  const between: string[] = [];
  for (const range of ranges) {
    for (const cell of range.matchAll(/\$?[A-Z]+\$?(\d+)/g)) {
      const row = Number(cell[1]);
      if (row >= partsBlock.firstRow && row <= lastResizedRow) between.push(range);
    }
  }
  assert.deepEqual(
    between,
    [],
    "구간 사이에 sqref 가 생겼다 — 전체 rowShift 한 번으로는 못 민다"
  );
});

/**
 * 「0이면 숨김」 규칙이 **흰 글씨**를 가리키는지 양식에서 확인한다. 우리가 미는
 * 것은 `sqref` 뿐이고 `dxfs` 는 손대지 않지만, 양식에서 그 규칙이 빨간 바탕으로
 * 바뀌면 위 시험들은 **이름만 「숨김」인 채로** 계속 통과한다.
 */
test("🔴 절사 줄의 규칙은 흰 글씨(테마 0) 다 — 빨간 바탕이 아니다", { skip }, () => {
  const archive = ZipArchive.fromBuffer(readFileSync(templatePath as string));
  const sheetXml = archive.readText(resolveSheetPart(archive, OH_QUOTE_SHEET_NAME));

  const hide = conditionalFormattingBlocks(sheetXml).filter(isHideWhenZero);
  assert.equal(hide.length, 1, "「0이면 숨김」 규칙을 하나로 집지 못했다");

  const dxfId = /<cfRule[^>]*\bdxfId="(\d+)"/.exec(hide[0].body)?.[1];
  assert.ok(dxfId !== undefined, "규칙에 dxfId 가 없다");

  const dxfs = archive.readText("xl/styles.xml");
  const items = [...(/<dxfs[^>]*>([\s\S]*?)<\/dxfs>/.exec(dxfs)?.[1] ?? "").matchAll(
    /<dxf>([\s\S]*?)<\/dxf>/g
  )].map((m) => m[1]);
  assert.ok(items.length > Number(dxfId), "dxfs 에 그 번호가 없다");
  assert.match(items[Number(dxfId)], /<font><color theme="0"\/><\/font>/);
});

/**
 * 🔴 **납기는 비어 있어도 쓴다** (2026-12-16 사용자 결정 — 네 양식 모두).
 * 이 양식에 적혀 있던 것은 「발주일로부터 4주 이내」였다.
 */
test("🔴 납기를 비우면 기본 문구가 셀에 들어간다", { skip }, () => {
  const filled = fill({ ...BASE, delivery: undefined });
  assert.equal(filled.text(OH_QUOTE_CELLS.delivery), QUOTE_DEFAULT_DELIVERY_TERM);
});

test("O/H: 사람이 적은 납기는 그대로 들어간다", { skip }, () => {
  const filled = fill({ ...BASE, delivery: "협의 후 결정" });
  assert.equal(filled.text(OH_QUOTE_CELLS.delivery), "협의 후 결정");
});
