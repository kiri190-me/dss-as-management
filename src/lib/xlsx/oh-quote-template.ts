import { squareStampAnchors } from "./stamp-anchor";
import { resolveQuoteDeliveryTerm } from "@/lib/domain/quote-default-terms";
import { ZipArchive } from "./zip-reader";
import { writeZip, type ZipEntryInput } from "./zip-writer";
import { readCellInner, setDate, setInlineString, setNumber } from "./sheet-patch";
import { createCellTextReader } from "./sheet-text";
import {
  parseSheetRows,
  resizeRowBlock,
  shiftSqrefRows,
  syncDimension,
  writeSheetRows,
} from "./sheet-rows";
import {
  assertAscending,
  clearCellIfPresent,
  dropExcludedWorkScopeLines,
  EMPTY_WORK_SCOPE_LINES,
  fillWorkScopeRows,
  findItemBlock,
  findLabelRow,
  findSpacedLabelRow,
  findWorkScopeBlocks,
  dropErrorValueCaches,
  LAYOUT_COLUMNS as COLUMNS,
  NO_WORK_SCOPE_EXCLUSIONS,
  renumberPaperworkBlock,
  renumberWorkScopeSectionMarks,
  resizeWorkScopeBlocks,
  setAmountFormula,
  workScopeRowCount,
  type WorkScopeExclusions,
  type WorkScopeLabels,
} from "./quote-sheet-layout";
import {
  CALC_CHAIN_PART,
  CONTENT_TYPES_PART,
  enableFullCalcOnLoad,
  removeCalcChainOverride,
  removeCalcChainRelationship,
  resolveSheetPart,
  SHARED_STRINGS_PART,
  shiftPrintArea,
  WORKBOOK_PART,
  WORKBOOK_RELS_PART,
} from "./workbook-parts";
import {
  fillPartRows,
  quoteAmountsOf,
  totalPartsCost,
  validateQuoteInput,
  type GeneratorQuoteInput,
} from "./quote-template";

/**
 * ============================================================================
 * O/H 견적서 — 내자와 **다른 파일, 다른 자리**
 * ============================================================================
 * 이 양식에만 있는 것이 둘이다: `2) OH 부품 비용` 칸과, 공급가를 **만원 단위로
 * 내리는 계산 사슬**.
 *
 * ── 🔴 행을 코드에 박지 않는다 ──────────────────────────────────────────
 * 예전에는 부품 27~31 · O/H 부품 34~46 · 작업비 H48 · 합계 I70~I72 로 박아
 * 두었다. 2026-08-31 에 들어온 새 양식은 부품이 8줄, O/H 부품이 12줄, 작업비가
 * 50행, 합계가 72~74행이었다. 그대로 썼다면 **「2) OH 부품 비용」 이라는 머리글
 * 자체가 부품 이름으로 덮어써진** 문서가 고객사로 나갔을 것이다.
 *
 * 이제 D열 머리글로 자리를 찾고 담을 만큼 줄을 늘리고 줄인다. O/H 부품 13줄
 * 상한도 함께 없앴다.
 *
 * ── 🔴 절사 줄을 합계 범위에 넣으면 순환 참조가 된다 ────────────────────
 * 이 양식의 사슬은 이렇게 돈다:
 *
 *     G{셈}   = SUM(I{부품머리글}:I{통전 마지막})   ← 날 합계
 *     H{셈}   = G{셈}/10000
 *     H{내림} = ROUNDDOWN(H{셈},0)*10000            ← 만원 단위로 내림
 *     I{내림} = H{내림} - G{셈}                      ← 내린 만큼(음수)
 *     I{절사} = I{내림}                              ← 문서에 보이는 절사 줄
 *     I{공급가} = H{내림}
 *
 * 절사 줄은 공급가 **바로 위**에 있어서, 합계 범위를 '공급가 바로 윗줄까지'로
 * 잡으면 자기 자신을 더하게 된다. 그래서 범위의 끝은 **통전검사 묶음의 마지막
 * 항목**이다 — 양식이 원래 그렇게 잡아 두었고, 그것이 옳다.
 *
 * ⚠️ 그 자리는 **통전검사 줄 수가 바뀌면 따라 움직인다.** 빈 목록을 받아 양식
 * 그대로 두었을 때는 양식의 줄 수를 써야 한다(`workScopeRowCount`).
 *
 * ── 작업 내역 세 묶음을 채운다 ──────────────────────────────────────────
 * 「① 인수 조사 · ② OH 및 수리 작업 · ③ 통전검사」. ② 는 양식에 줄이 0개라
 * ① 의 줄을 본으로 복제한다. **빈 묶음은 양식 그대로 둔다.**
 *
 * 내림 규칙 자체는 손대지 않는다 — **수식을 그대로 두고** 그 수식이 낼 값을
 * `<v>` 로 함께 적을 뿐이다(아래).
 *
 * ── 🔴 이 양식의 공급가는 **앱이 목록에서 보여 주는 금액과 다르다** ─────
 * 위 사슬대로 공급가가 **만원 단위로 내려간다.** 부품 합 + 작업비가 1,612,344
 * 원이면 이 문서의 공급가는 1,610,000 원이고, 차액 -2,344 원이 절사 줄에 찍힌다.
 * 앱의 `domain/quote-list.ts` 는 내림을 하지 않으므로(그 함수에 내림이 없다 —
 * 2026-12-12 실측) 목록·미리보기는 1,612,344 를 보인다. 🔴 **2026-12-12 사용자
 * 결정으로 그대로 둔다** — 고객에게 나가는 것은 문서이고 목록은 참고값이다. 까닭과
 * 「고치지 마라」는 아래 내림 셈 자리와 `domain/quote-list.ts` 양쪽에 적어 두었다.
 *
 * 🔴 그래서 아래에서 `<v>` 로 적는 값은 **이 문서의 수식이 낼 값**이다. 앱의
 * 셈을 적으면 같은 문서 안에서 공급가와 절사 줄이 서로 어긋나고, Excel 로 여는
 * 순간 우리 값만 덮여 「열기 전과 후가 다른 견적서」가 된다.
 *
 * ── 🔴 금액 칸에는 계산값도 함께 적는다 (2026-12-12) ───────────────────
 * 까닭은 quote-template.ts 머리말의 같은 절에 적어 두었다 — 앱이 만들어 준
 * 엑셀을 사람이 그대로 다시 올리면 받는 쪽이 Excel 이 아니라 우리 읽개다.
 *

 * ── 외부 통합문서 링크 ──────────────────────────────────────────────────
 * 예전 양식은 22개 칸이 `[1]내자견적서!D10` 꼴로 **다른 파일**을 참조했다. 그대로
 * 내보내면 받아 본 쪽에서 "다른 데이터 원본 링크가 있습니다" 경고가 뜬다. 그래서
 * 남은 참조를 값으로 굳히고 링크 파트를 들어낸다.
 *
 * 새 양식에는 링크 파트가 없고 그 자리가 `#REF!` 로 죽어 있는데, 우리가 줄을
 * 실제 개수에 맞추면서 그 칸들을 전부 덮거나 지우므로 문서에는 남지 않는다.
 * ============================================================================
 */

/**
 * 그림 파트(직인·로고가 들어 있다). 양식에 따라 둘 이상일 수 있다.
 *
 * 🔵 정규식 대신 앞뒤 글자로 본다 — 이 판정은 세 양식 모듈에 같은 꼴로 들어가는데,
 * 경로 구분자가 든 정규식은 옮겨 적다 조용히 깨지기 쉽다.
 */
function isDrawingPart(name: string): boolean {
  return name.startsWith("xl/drawings/drawing") && name.endsWith(".xml");
}

export const OH_QUOTE_SHEET_NAME = "OH견적서";

export const OH_QUOTE_CELLS = {
  quoteDate: "D10",
  quoteNumber: "D11",
  customerName: "D12",
  subject: "D13",
  /** 표 위의 요약 금액. 양식이 공급가를 받아 쓴다. */
  amount: "D14",
  validity: "D15",
  delivery: "D16",
  payment: "D17",
  productInfo: "D24",
} as const;

/** D열에서 찾는 머리글. `작업비 (조사,수리,…)` 는 길어서 앞부분만 본다. */
const BLOCK_LABELS = {
  parts: "부품 비용",
  overhaulParts: "OH 부품 비용",
  labor: "작업비",
  /**
   * 작업 내역 세 묶음. **② 가 내자와 다르다** — 이 양식은 `OH 및 수리 작업` 이다.
   * ③ 은 양식에 `통전검사[출하검사]` 로 적혀 있어 앞부분만 보고, **합계 범위의
   * 끝을 정하는 자리**이기도 하다(아래 순환 참조 머리말).
   */
  workScope: {
    INVESTIGATION: { label: "인수 조사", match: "exact" },
    REPAIR: { label: "OH 및 수리 작업", match: "exact" },
    POWER_TEST: { label: "통전검사", match: "prefix" },
  } satisfies WorkScopeLabels,
} as const;

/**
 * 🔴 **제너레이터 O/H 양식의 작업 내역 머리글은 여기 한 곳에만 적는다.**
 * 화면이 쓸 기본 목록을 읽는 쪽(`storage/quote-template.ts`)이 가져다 쓴다 —
 * 두 곳에 따로 적으면 화면과 파일이 다른 말을 하는 날이 온다.
 */
export const OH_QUOTE_WORK_SCOPE_LABELS: WorkScopeLabels = BLOCK_LABELS.workScope;

/**
 * 🔴 **이 양식에만 있는 머리글.** 내자 양식에는 `2) OH 부품 비용` 칸이 없다 —
 * 수기 견적서 읽개(handwritten-quote-reader.ts)가 「이 시트가 어느 양식인가」를
 * 탭 이름이 아니라 이 글자로 가른다(탭 이름은 사람이 바꿀 수 있다).
 * 여기 한 곳에만 적는다 — 위 작업 내역 머리글과 같은 까닭이다.
 */
export const OH_QUOTE_OVERHAUL_PARTS_LABEL: string = BLOCK_LABELS.overhaulParts;

const TOTAL_LABELS = { supply: "공급가", vat: "부가세", total: "합계" } as const;

/** 만원 단위 내림 사슬이 시작하는 자리를 가리키는 G열의 글자. */
const CALC_LABEL = "계산";

const EXTERNAL_LINK_PREFIX = "xl/externalLinks/";

/**
 * 내자 입력에 O/H 부품 칸만 더한 것. `workScope` 와 `powerTestExcluded` 는
 * `GeneratorQuoteInput` 에서 그대로 물려받는다 — 두 양식이 같은 뜻으로 받아야 할
 * 신호라 한 곳에만 적는다(quote-template.ts).
 */
export type OhQuoteInput = GeneratorQuoteInput & {
  /**
   * `2) OH 부품 비용` 칸에 들어갈 부품들. 재고 관리의 O/H 템플릿에서 담아 온
   * 것이고, 비어 있어도 된다(부품 없이 작업비만 받는 O/H 견적이 있다).
   */
  overhaulParts: readonly { name: string; quantity: number; unitPrice: number }[];
};

export function fillOhQuoteWorkbook(templateXlsx: Buffer, input: OhQuoteInput): Buffer {
  validateQuoteInput(input);

  const archive = ZipArchive.fromBuffer(templateXlsx);
  const sheetPart = resolveSheetPart(archive, OH_QUOTE_SHEET_NAME);
  const hasCalcChain = archive.has(CALC_CHAIN_PART);

  const filled = fillSheet(
    archive.readText(sheetPart),
    archive.readTextOrNull(SHARED_STRINGS_PART),
    input
  );

  const entries: ZipEntryInput[] = [];
  for (const name of archive.list()) {
    // 링크 파트와 계산 캐시는 들어낸다(파일 머리말).
    if (name.startsWith(EXTERNAL_LINK_PREFIX)) continue;
    if (name === CALC_CHAIN_PART) continue;

    const bytes = archive.readEntry(name);
    if (!bytes) throw new Error(`양식에서 파트를 읽지 못했습니다: "${name}"`);

    if (name === sheetPart) {
      entries.push({ name, data: toUtf8(filled.xml) });
    } else if (name === WORKBOOK_PART) {
      const workbook = shiftPrintArea(
        cleanWorkbook(bytes.toString("utf8")),
        OH_QUOTE_SHEET_NAME,
        filled.rowShift
      );
      entries.push({ name, data: toUtf8(workbook) });
    } else if (name === CONTENT_TYPES_PART) {
      entries.push({ name, data: toUtf8(cleanContentTypes(bytes.toString("utf8"), hasCalcChain)) });
    } else if (name === WORKBOOK_RELS_PART) {
      entries.push({ name, data: toUtf8(cleanWorkbookRels(bytes.toString("utf8"), hasCalcChain)) });
    } else if (isDrawingPart(name)) {
      // 🔴 **직인을 정사각으로 박는다**(2026-12-16) — 양식의 고정자가 두 칸을
      //    채우는 꼴이라 행 높이가 바뀌면 그림이 늘어나고 눌렸다. 자리는 그대로
      //    두고 크기만 고정한다(xlsx/stamp-anchor.ts 에 까닭).
      entries.push({ name, data: toUtf8(squareStampAnchors(archive, name)) });
    } else {
      entries.push({ name, data: bytes });
    }
  }

  return writeZip(entries);
}

function toUtf8(value: string): Buffer {
  return Buffer.from(value, "utf8");
}

function fillSheet(
  sheetXml: string,
  sharedStringsXml: string | null,
  input: OhQuoteInput
): { xml: string; rowShift: number } {
  const read = createCellTextReader(sheetXml, sharedStringsXml);
  const templateRows = parseSheetRows(sheetXml);

  // 없애기로 한 묶음. 셋 다 켤 수 있다 — 언제 켜지는지는 입력 타입의 각 신호 주석.
  const excluded: WorkScopeExclusions = {
    ...NO_WORK_SCOPE_EXCLUSIONS,
    INVESTIGATION: input.investigationExcluded === true,
    REPAIR: input.repairSectionDropped === true,
    POWER_TEST: input.powerTestExcluded === true,
  };
  // 없앤 묶음의 줄은 여기서 비워진다 — 사라진 자리 아래 남의 줄에 적지 않도록.
  const workScope = dropExcludedWorkScopeLines(
    input.workScope ?? EMPTY_WORK_SCOPE_LINES,
    excluded
  );

  // ── 1) 자리를 찾는다 ──────────────────────────────────────────────
  const parts = findItemBlock(templateRows, read, BLOCK_LABELS.parts);
  const overhaul = findItemBlock(templateRows, read, BLOCK_LABELS.overhaulParts);
  const laborRow = findLabelRow(templateRows, read, COLUMNS.name, BLOCK_LABELS.labor, "prefix");
  const scope = findWorkScopeBlocks(templateRows, read, BLOCK_LABELS.workScope);
  const supplyRow = findSpacedLabelRow(templateRows, read, COLUMNS.unitPrice, TOTAL_LABELS.supply);
  const vatRow = findSpacedLabelRow(templateRows, read, COLUMNS.unitPrice, TOTAL_LABELS.vat);
  const totalRow = findSpacedLabelRow(templateRows, read, COLUMNS.unitPrice, TOTAL_LABELS.total);
  const calcRow = findLabelRow(templateRows, read, COLUMNS.quantity, CALC_LABEL);

  assertAscending([
    [BLOCK_LABELS.parts, parts.headerRow],
    [BLOCK_LABELS.overhaulParts, overhaul.headerRow],
    [BLOCK_LABELS.labor, laborRow],
    [BLOCK_LABELS.workScope.INVESTIGATION.label, scope.INVESTIGATION.headerRow],
    [BLOCK_LABELS.workScope.REPAIR.label, scope.REPAIR.headerRow],
    [BLOCK_LABELS.workScope.POWER_TEST.label, scope.POWER_TEST.headerRow],
    [TOTAL_LABELS.supply, supplyRow],
    [TOTAL_LABELS.vat, vatRow],
    [TOTAL_LABELS.total, totalRow],
    [CALC_LABEL, calcRow],
  ]);

  // 절사 줄은 통전검사 마지막 항목과 공급가 사이에 있는, 금액 칸에 수식이 든
  // 유일한 줄이다. 자리를 박지 않고 **수식이 있는 줄을 찾아** 정한다.
  // (양식의 원본 자리에서 찾는다 — 줄을 밀기 전이라 아래 rowShift 로 옮긴다.)
  const writeOffRow = findWriteOffRow(
    sheetXml,
    scope.POWER_TEST.firstRow + scope.POWER_TEST.count,
    supplyRow
  );

  // ── 2) 줄 수를 맞춘다 — 아래에서부터 ─────────────────────────────
  // 작업 내역 셋(③→②→①) → O/H 부품 → 부품. 위를 먼저 고치면 아래 묶음의
  // 시작 행이 이미 밀려 있어 엉뚱한 줄을 잡는다.
  const resizedScope = resizeWorkScopeBlocks(templateRows, scope, workScope, excluded);
  const resizedOverhaul = resizeRowBlock(resizedScope.rows, {
    firstRow: overhaul.firstRow,
    currentCount: overhaul.count,
    targetCount: input.overhaulParts.length,
  });
  const resizedParts = resizeRowBlock(resizedOverhaul.rows, {
    firstRow: parts.firstRow,
    currentCount: parts.count,
    targetCount: input.parts.length,
  });
  const rows = resizedParts.rows;

  const afterParts = resizedParts.delta;
  const afterOverhaul = afterParts + resizedOverhaul.delta;
  const afterInvestigation = afterOverhaul + resizedScope.deltas.INVESTIGATION;
  const afterRepair = afterInvestigation + resizedScope.deltas.REPAIR;
  const rowShift = afterRepair + resizedScope.deltas.POWER_TEST;

  /**
   * 통전검사 묶음이 갖게 될 줄 수. **빈 목록이면 양식의 줄 수 그대로**이고,
   * **없앴으면 0** 이다 — 합계 범위의 끝이 이 값으로 정해지므로 여기서 틀리면
   * 순환 참조가 된다.
   */
  const powerTestCount = workScopeRowCount(
    scope.POWER_TEST,
    workScope.POWER_TEST,
    excluded.POWER_TEST
  );

  /**
   * 합계 범위의 끝 — 작업 내역의 마지막 줄.
   *
   * 🔴 통전검사를 없앴으면 **머리글까지 사라졌으므로 그 윗줄**(② 의 마지막 줄)이
   * 끝이다. 한 줄이라도 더 내려 잡으면 그 자리로 절사 줄이 올라와 있어 합계가
   * 자기 자신을 삼킨다 — 이 파일 머리말의 순환 참조가 바로 그것이다.
   */
  const powerTestLastRow = excluded.POWER_TEST
    ? scope.POWER_TEST.headerRow - 1
    : scope.POWER_TEST.firstRow + powerTestCount - 1;

  const at = {
    partsFirst: parts.firstRow,
    overhaulFirst: overhaul.firstRow + afterParts,
    labor: laborRow + afterOverhaul,
    investigationFirst: scope.INVESTIGATION.firstRow + afterOverhaul,
    repairFirst: scope.REPAIR.firstRow + afterInvestigation,
    powerTestFirst: scope.POWER_TEST.firstRow + afterRepair,
    powerTestLast: powerTestLastRow + afterRepair,
    writeOff: writeOffRow === null ? null : writeOffRow + rowShift,
    supply: supplyRow + rowShift,
    vat: vatRow + rowShift,
    total: totalRow + rowShift,
    /** 사슬은 `계산` 아래 두 줄에 걸쳐 있다: 날 합계 한 줄, 내림 한 줄. */
    raw: calcRow + 1 + rowShift,
    rounded: calcRow + 2 + rowShift,
  };

  /**
   * 이 장의 금액. **양식의 사슬이 낼 값을 그대로** 미리 셈한다(파일 머리말의 사슬):
   *
   *   raw     = 부품 합 + O/H 부품 합 + 작업비   ← `G{셈} = SUM(…)` 의 범위에 드는
   *                                                 칸은 그 셋뿐이다(사이는 아래에서
   *                                                 전부 비운다)
   *   rounded = TRUNC(raw/10000)*10000           ← `ROUNDDOWN(H{셈},0)*10000`
   *
   * 🔵 그 전제는 짐작이 아니라 시험이 지킨다 — oh-quote-template.test.ts 가 날
   * 합계 범위를 **실제로 더해**(`sumOfRange`) 이 값과 견준다.
   *
   * 🔴 `Math.trunc` 다 — `ROUNDDOWN` 은 **0 쪽으로** 자른다. `Math.floor` 는
   * 음수에서 다르게 움직이고, 금액이 음수로 들어올 길이 지금은 막혀 있어도 그
   * 막힘을 믿고 다른 함수를 쓰면 열리는 날 조용히 어긋난다.
   *
   * 🔴 금액이 없는 장이면 `null` — 계산값을 박지 않는다(`setAmountFormula`).
   *
   * ── 🔴 이 내림은 **O/H 장에만** 있다 — 앱 화면은 따라가지 않는다 (2026-12-12) ─
   * 우리가 채우는 장을 기준으로 내림을 가진 것은 이 양식 하나다 — 제너레이터 내자
   * (`내자견적서` 탭) · 매쳐 둘 · 케이블에는 `ROUNDDOWN` 도 `10000` 도 한 글자가
   * 없다(2026-12-12 실측). ⚠️ 다만 **제너레이터 내자 통합문서에는 `OH견적서` 탭이
   * 함께 들어 있어** 그 파일을 통째로 grep 하면 내림이 잡힌다 — 채우개가 건드리지
   * 않는 탭이다.
   *
   * 그래서 **이 문서의 공급가만 앱 화면의 금액과 다르다** — 1,534,567 원짜리 장이
   * 문서에서는 1,530,000 이고 목록에서는 1,534,567 이다.
   *
   * 🔴 **2026-12-12 사용자 결정으로 화면은 안 따라간다.** 고객에게 나가는 것이
   * 문서이고 목록 숫자는 참고값이다. 같은 결정을 반대쪽에도 적어 두었다 —
   * `domain/quote-list.ts` 의 sumQuoteSupplyAmount 머리말. 🔴 **「금액이 안 맞는
   * 버그」로 읽고 그쪽에 내림을 넣으면 내자 · 매쳐 · 케이블까지 틀어진다**(그 함수는
   * 견적서 종류를 가리지 않고 셈한다).
   */
  const rawTotal =
    totalPartsCost(input.parts) + totalPartsCost(input.overhaulParts) + input.workCost;
  const roundedTotal = Math.trunc(rawTotal / 10_000) * 10_000;
  const amounts = rawTotal > 0 ? quoteAmountsOf(roundedTotal) : null;
  /** 절사 줄에 찍히는 음수 — 양식의 `H{내림} - G{셈}` 그대로. */
  const writeOffAmount = amounts === null ? null : roundedTotal - rawTotal;

  let xml = syncDimension(writeSheetRows(sheetXml, rows), rows);

  /**
   * ── 🔴 조건부 서식도 함께 민다 — `<sheetData>` 밖에 있다 ───────────────
   * 이 양식의 **절사 줄은 「0이면 흰 글씨」 조건부 서식으로 숨겨진다.** 셀 서식이
   * 아니라 규칙이고(`cellIs equal 0` → `<font><color theme="0"/></font>`), 규칙은
   * `<sheetData>` 바깥에 `sqref="I71"` 로 따로 적혀 있다. `resizeRowBlock` 은
   * `<sheetData>` 안만 다시 번호 매기므로 그 규칙은 **제자리에 남는다.**
   *
   * 그래서 절사 줄이 I71 에서 움직인 모든 건(실측: 부품 0개면 I51, 3+2면 I56,
   * 14+18이면 I83)에서 숨김 규칙이 **엉뚱한 줄에** 걸려 있었고, 절사가 0원인
   * 견적서에 「0」 이 그대로 찍혀 나갔다(2026-10-31 신고). 양식에서는 멀쩡한데
   * 시스템이 만든 파일에서만 보이던 것이 이것이다.
   *
   * ── fromRow 는 **부품 칸의 첫 줄** ─────────────────────────────────────
   * 이 양식에서 움직일 수 있는 가장 위의 줄이다. 더 작게 잡으면 그 위에 있는
   * **밀면 안 되는 sqref 넷**까지 끌려 내려간다 — 헤더 입력칸이 비었는지 보는
   * 조건부 서식 둘(`D10:D11 D13:D14` · `K11`), K11 의 드롭다운
   * (`dataValidation`), 그리고 `<sheetView>` 의 커서 자리(`selection
   * sqref="G24"`). 앞의 셋을 밀면 멀쩡한 입력 검증이 빈 줄에 가서 붙는다.
   *
   * ── delta 는 **전체 rowShift 한 번** ───────────────────────────────────
   * 구간마다 미는 양이 다르지만(afterParts → afterOverhaul → afterInvestigation
   * → afterRepair → rowShift), 양식을 전수로 세어 보니 **부품 칸 첫 줄과 절사 줄
   * 사이에는 sqref 가 하나도 없다**(2026-10-31 실측: 시트 전체의 sqref 는 위 넷과
   * I71, 모두 다섯뿐). 남는 것은 모든 구간보다 아래인 절사 줄 하나이고, 그 자리는
   * 위에서 셈한 `at.writeOff`(= `writeOffRow + rowShift`)와 **반드시 같아야** 한다
   * — 수식을 적는 칸과 서식이 걸리는 칸이 어긋나면 안 되므로 같은 값을 쓴다.
   *
   * 🔴 「사이에 아무것도 없다」는 전제는 시험이 지킨다. 양식에 구간 사이
   * 조건부 서식이 생기면 oh-quote-template.test.ts 의 「양식의 sqref 는 부품 칸
   * 위이거나 작업 내역 아래다」가 깨진다 — 그때는 구간별로 나눠 밀어야 한다.
   */
  xml = shiftSqrefRows(xml, parts.firstRow, rowShift);

  // ── 3) 값을 채운다 ────────────────────────────────────────────────
  xml = setDate(xml, OH_QUOTE_CELLS.quoteDate, input.quoteDate);
  xml = setInlineString(xml, OH_QUOTE_CELLS.quoteNumber, input.quoteNumber.trim());
  xml = setInlineString(xml, OH_QUOTE_CELLS.customerName, input.customerName.trim());
  xml = setInlineString(xml, OH_QUOTE_CELLS.subject, input.subject.trim());
  xml = setInlineString(xml, OH_QUOTE_CELLS.productInfo, buildProductInfo(input));

  // 🔴 **납기는 비어 있어도 쓴다**(2026-12-16) — 양식마다 다른 글자가 남는 대신
  //    네 양식이 같은 기본 문구를 쓴다(domain/quote-default-terms.ts 에 까닭).
  xml = setInlineString(xml, OH_QUOTE_CELLS.delivery, resolveQuoteDeliveryTerm(input.delivery));

  for (const [value, cell] of [
    [input.validity, OH_QUOTE_CELLS.validity],
    [input.payment, OH_QUOTE_CELLS.payment],
  ] as const) {
    if (value !== undefined) xml = setInlineString(xml, cell, value.trim());
  }

  xml = fillPartRows(xml, at.partsFirst, input.parts, amounts !== null);
  xml = fillPartRows(xml, at.overhaulFirst, input.overhaulParts, amounts !== null);

  xml = setNumber(xml, `${COLUMNS.quantity}${at.labor}`, 1);
  xml = setNumber(xml, `${COLUMNS.unitPrice}${at.labor}`, input.workCost);
  // 작업비 줄의 금액은 `단가 × 수량` 이고 수량은 바로 위에서 1 로 적었다.
  xml = setAmountFormula(
    xml,
    `${COLUMNS.amount}${at.labor}`,
    `${COLUMNS.unitPrice}${at.labor}*${COLUMNS.quantity}${at.labor}`,
    amounts === null ? null : input.workCost
  );

  // 작업 내역 세 묶음. 빈 묶음은 아무것도 하지 않는다 — 양식의 기본 목록이
  // 그대로 나간다(quote-sheet-layout.ts 의 '빈 묶음은 양식 그대로 둔다').
  // 없앤 묶음도 목록이 비어 있어 아무 일도 일어나지 않는다 — 자리가 사라졌으므로
  // 적을 것도 없다(dropExcludedWorkScopeLines).
  xml = fillWorkScopeRows(xml, at.investigationFirst, workScope.INVESTIGATION);
  xml = fillWorkScopeRows(xml, at.repairFirst, workScope.REPAIR);
  xml = fillWorkScopeRows(xml, at.powerTestFirst, workScope.POWER_TEST);

  // 지운 묶음 수만큼 「④ 서류작업」의 번호가 당겨진다. 없앤 것이 없으면 그 칸은
  // 손도 대지 않는다(quote-sheet-layout.ts 의 '서류작업의 번호를 당긴다').
  xml = renumberPaperworkBlock(xml, templateRows, read, excluded, rowShift);
  // ② 를 지웠으면 그 아래 ③ 통전검사가 ② 가 된다. 자리가 바뀐 묶음이 없으면 손대지
  // 않는다(renumberWorkScopeSectionMarks). 머리글 행은 줄 수를 맞춘 뒤의 자리다.
  xml = renumberWorkScopeSectionMarks(xml, excluded, {
    INVESTIGATION: scope.INVESTIGATION.headerRow + afterOverhaul,
    REPAIR: scope.REPAIR.headerRow + afterInvestigation,
    POWER_TEST: scope.POWER_TEST.headerRow + afterRepair,
  });

  // 작업 내역 문구가 적히는 자리에는 금액이 없어야 한다. 합계 범위 안이라 치운다.
  // (작업 내역 줄은 C·D 열만 쓰므로 방금 적은 값이 지워지지 않는다.)
  for (let row = at.labor + 1; row <= at.powerTestLast; row += 1) {
    xml = clearCellIfPresent(xml, `${COLUMNS.amount}${row}`);
  }

  // ── 4) 옮겨진 자리로 사슬을 다시 쓴다 ────────────────────────────
  const amount = COLUMNS.amount;
  const raw = `${COLUMNS.quantity}${at.raw}`;
  const rounded = `${COLUMNS.unitPrice}${at.rounded}`;

  xml = setAmountFormula(
    xml,
    raw,
    `SUM(${amount}${parts.headerRow}:${amount}${at.powerTestLast})`,
    amounts === null ? null : rawTotal
  );
  xml = setAmountFormula(
    xml,
    `${COLUMNS.unitPrice}${at.raw}`,
    `${raw}/10000`,
    amounts === null ? null : rawTotal / 10_000
  );
  xml = setAmountFormula(
    xml,
    rounded,
    `ROUNDDOWN(${COLUMNS.unitPrice}${at.raw},0)*10000`,
    amounts === null ? null : roundedTotal
  );
  xml = setAmountFormula(xml, `${amount}${at.rounded}`, `${rounded}-${raw}`, writeOffAmount);

  if (at.writeOff !== null) {
    // 절사 줄. 🔴 0 일 때 흰 글씨로 숨기는 조건부 서식이 이 칸에 걸려 있다 — 값을
    // 적어도 0 이면 Excel 에서 보이지 않는다(위 '조건부 서식도 함께 민다').
    xml = setAmountFormula(xml, `${amount}${at.writeOff}`, `${amount}${at.rounded}`, writeOffAmount);
  }

  xml = setAmountFormula(xml, `${amount}${at.supply}`, rounded, amounts?.supply ?? null);
  xml = setAmountFormula(
    xml,
    `${amount}${at.vat}`,
    `${amount}${at.supply}*0.1`,
    amounts?.vat ?? null
  );
  xml = setAmountFormula(
    xml,
    `${amount}${at.total}`,
    `${amount}${at.supply}+${amount}${at.vat}`,
    amounts?.total ?? null
  );
  xml = setAmountFormula(
    xml,
    OH_QUOTE_CELLS.amount,
    `${amount}${at.supply}`,
    amounts?.supply ?? null
  );

  // 마지막으로 **남은 외부 참조를 전부 굳힌다**(아래 함수 주석).
  return { xml: dropErrorValueCaches(freezeExternalReferences(xml)), rowShift };
}

/**
 * 통전검사 마지막 항목과 공급가 사이에서, 금액 칸에 수식이 든 줄. 없으면 `null`.
 *
 * 그 자리가 절사 줄이다. `공급가 - 1` 로 박아 두면 양식이 한 줄만 바뀌어도 엉뚱한
 * 줄에 수식을 쓰게 되고, 그 줄은 서류작업 문구가 적히는 자리일 수도 있다.
 */
function findWriteOffRow(sheetXml: string, from: number, until: number): number | null {
  for (let row = from; row < until; row += 1) {
    let inner: string;
    try {
      inner = readCellInner(sheetXml, `${COLUMNS.amount}${row}`);
    } catch {
      continue; // 그 칸이 없다.
    }
    if (inner.includes("<f")) return row;
  }
  return null;
}

function buildProductInfo(input: {
  modelName?: string;
  serialNumber?: string;
  lotNumber?: string;
}): string {
  const pieces: string[] = [];
  if (input.modelName?.trim()) pieces.push(`MODEL: ${input.modelName.trim()}`);
  if (input.serialNumber?.trim()) pieces.push(`S/N:${input.serialNumber.trim()}`);
  if (input.lotNumber?.trim()) pieces.push(`L/N:${input.lotNumber.trim()}`);
  return pieces.join(", ");
}

/**
 * 아직 남아 있는 `[1]다른통합문서!…` 수식을 **그 자리의 캐시값으로** 바꾼다.
 *
 * 값을 주지 않은 칸은 일부러 건드리지 않는다 — 그것이 "양식의 기본 문구를 그대로
 * 쓴다"는 뜻이다. 그런데 이 양식에서는 그런 칸(예: 납기)이 **외부 수식**이라,
 * 안 건드리면 깨진 링크가 그대로 나간다.
 *
 * 그래서 칸을 하나씩 지정하는 대신 **훑어서 굳힌다.** 앞으로 양식에 외부 참조가
 * 하나 더 생겨도 자동으로 잡힌다 — 목록을 손으로 관리하면 그 하나를 빠뜨리는
 * 날이 오고, 그때 증상은 "받아 본 쪽에서만 보이는 경고"라 우리가 알아채지 못한다.
 */
function freezeExternalReferences(sheetXml: string): string {
  let xml = sheetXml;
  // 셀 하나를 바꿀 때마다 길이가 달라지므로 매번 처음부터 다시 찾는다.
  for (let guard = 0; guard < 200; guard += 1) {
    const found = /<c\s[^>]*>\s*<f>[^<]*\[\d+\][^<]*<\/f>\s*(<v>([^<]*)<\/v>)?\s*<\/c>/.exec(xml);
    if (!found) return xml;
    const cached = found[2];
    const openTag = /^<c\s[^>]*>/.exec(found[0])?.[0] ?? "<c>";
    const replacement =
      cached === undefined ? openTag.replace(/>$/, "/>") : `${openTag}<v>${cached}</v></c>`;
    xml = xml.slice(0, found.index) + replacement + xml.slice(found.index + found[0].length);
  }
  throw new Error("외부 참조가 너무 많아 굳히지 못했습니다. 양식을 확인해 주세요.");
}

/** 외부 링크 선언과 계산 캐시 설정을 뺀다. 다시 계산하게 하는 것은 함께 켠다. */
function cleanWorkbook(workbookXml: string): string {
  return enableFullCalcOnLoad(
    workbookXml.replace(/<externalReferences>[\s\S]*?<\/externalReferences>/, "")
  );
}

function cleanContentTypes(contentTypesXml: string, hasCalcChain: boolean): string {
  const withoutLinks = contentTypesXml.replace(
    /<Override[^>]*PartName="\/xl\/externalLinks\/[^"]*"[^>]*\/>/g,
    ""
  );
  return hasCalcChain ? removeCalcChainOverride(withoutLinks) : withoutLinks;
}

function cleanWorkbookRels(relsXml: string, hasCalcChain: boolean): string {
  const withoutLinks = relsXml.replace(
    /<Relationship[^>]*Target="externalLinks\/[^"]*"[^>]*\/>/g,
    ""
  );
  return hasCalcChain ? removeCalcChainRelationship(withoutLinks) : withoutLinks;
}
