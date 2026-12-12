import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  QUOTE_EXCEL_AUTOFILL_FIELDS,
  isBlankFormValue,
  planQuoteExcelAutofill,
  quoteExcelAutofillFieldLabels,
  quoteExcelAutofillNoticeLines,
  quoteExcelConflictText,
  quoteExcelPlanFormValues,
  type QuoteExcelFormValues,
} from "./quote-excel-autofill";
import { QUOTE_EXCEL_LEGACY_XLS_TEXT, type QuoteExcelReadFields } from "./quote-excel-parse";

/**
 * ============================================================================
 * 수기 견적서 엑셀로 폼 칸 채우기 — 채울 계획 · 알림 문장 (견적서 ①b)
 * ============================================================================
 * 「채우는 방식」(2026-09-16 사용자 선택): 빈 칸만 채우고, 이미 적힌 칸이 엑셀과 다르면 덮지 않고
 * 제안한다. 종류도 같다 — 폼의 종류는 늘 「적힌 값」이라 채우지 않고, 읽은 종류가 null 이면
 * 어느 목록에도 넣지 않는다. 값은 전부 지어낸 것이다(실제 고객 파일 · 이름이 아니다).
 *
 * 🔴 **예외 하나**(2026-12-11 사용자 요청): 엑셀 전용 장의 **공급가액**은 적혀 있어도 엑셀 값으로
 * 바꾼다(`overwrites`). 맨 아래 「🔴 엑셀 전용 장의 공급가액」 묶음이 **양쪽을 다 못 박는다** —
 * 엑셀 전용이면 그 한 칸이 덮이고, 그 밖(다른 칸 · 보통 견적서)은 지금까지처럼 제안만 한다.
 * ============================================================================
 */

/**
 * 계획에 함께 넘기는 장의 갈래. 🔴 **둘 다 쓴다** — 하나만 쓰면 울타리를 빼도 시험이 안 문다.
 *  · `EXCEL_ONLY` — 실제로 도는 쪽이다(폼은 엑셀 전용 장에서만 엑셀을 읽는다).
 *  · `NORMAL` — 공급가액까지 2026-09-16 규칙 그대로인 쪽. 예외가 번지지 않았나를 잰다.
 */
const EXCEL_ONLY = { isExcelOnly: true } as const;
const NORMAL = { isExcelOnly: false } as const;

const ALL_NULL: QuoteExcelReadFields = {
  kind: null,
  quoteNumber: null,
  quoteDate: null,
  customerNameText: null,
  subject: null,
  modelNameText: null,
  lotNumberText: null,
  serialNumberText: null,
  validity: null,
  delivery: null,
  payment: null,
  manualSupplyAmount: null,
};

const EXCEL: QuoteExcelReadFields = {
  kind: "OVERHAUL",
  quoteNumber: "DSS 2026-077",
  quoteDate: "2026-09-10",
  customerNameText: "가나 테크",
  subject: "RFK300 수리 件",
  modelNameText: "RFK300FH-AD1",
  lotNumberText: "L-12",
  serialNumberText: "S-2201",
  validity: "발행일로부터 4주",
  delivery: "발주일로부터 3주 이내",
  payment: "귀사 결제 조건",
  manualSupplyAmount: "3500000",
};

/** 빈 폼 — 종류는 늘 값이 있다(기본 내자). 발행일자도 비워 둔 모양으로 시작한다. */
const BLANK_FORM: QuoteExcelFormValues = {
  kind: "DOMESTIC",
  quoteNumber: "",
  quoteDate: "",
  customerNameText: "",
  subject: "",
  modelNameText: "",
  lotNumberText: "",
  serialNumberText: "",
  validity: "",
  delivery: "",
  payment: "",
  manualSupplyAmount: "",
};

const fieldsOf = (changes: readonly { field: string }[]) => changes.map((change) => change.field);

describe("칸 목록", () => {
  test("읽개의 칸을 빠짐없이, 폼에 놓인 차례로 — 신고증상은 없다", () => {
    assert.deepEqual([...QUOTE_EXCEL_AUTOFILL_FIELDS].sort(), Object.keys(quoteExcelAutofillFieldLabels).sort());
    assert.deepEqual([...QUOTE_EXCEL_AUTOFILL_FIELDS].sort(), Object.keys(ALL_NULL).sort());
    assert.ok(!(QUOTE_EXCEL_AUTOFILL_FIELDS as readonly string[]).includes("faultDescriptionText"));
    assert.equal(QUOTE_EXCEL_AUTOFILL_FIELDS[0], "kind");
    assert.equal(QUOTE_EXCEL_AUTOFILL_FIELDS.at(-1), "manualSupplyAmount");
  });

  test("빈 칸 — 앞뒤 공백뿐이면 빈 칸이다", () => {
    assert.equal(isBlankFormValue(""), true);
    assert.equal(isBlankFormValue("  \t"), true);
    assert.equal(isBlankFormValue(" a "), false);
  });
});

describe("🔴 빈 칸은 곧바로 채운다", () => {
  test("빈 폼 — 종류를 뺀 모든 칸을 채우고, 종류는 다르면 제안만 한다", () => {
    const plan = planQuoteExcelAutofill(BLANK_FORM, EXCEL, EXCEL_ONLY);
    assert.deepEqual(fieldsOf(plan.fills), QUOTE_EXCEL_AUTOFILL_FIELDS.filter((field) => field !== "kind"));
    assert.deepEqual(fieldsOf(plan.conflicts), ["kind"], "종류를 채웠거나 빠뜨렸다");
    // 🔴 빈 칸은 「채운 칸」이지 「바꾼 칸」이 아니다 — 엑셀 전용이어도 공급가액이 fills 에 있다.
    assert.deepEqual(plan.overwrites, []);
    assert.deepEqual(plan.unchanged, []);
    const byField = Object.fromEntries(plan.fills.map((change) => [change.field, change]));
    assert.equal(byField.quoteNumber.excelValue, "DSS 2026-077");
    assert.equal(byField.quoteDate.excelValue, "2026-09-10", "발행일자는 YYYY-MM-DD 그대로");
    // 공급가액은 폼이 들고 있는 모양(콤마 없음) — 칸이 콤마를 붙여 보여 준다.
    assert.equal(byField.manualSupplyAmount.excelValue, "3500000");
    assert.equal(byField.manualSupplyAmount.excelDisplay, "3,500,000");
    assert.equal(byField.customerNameText.label, "공급처");
  });

  test("앞뒤 공백뿐인 폼 칸도 빈 칸이다 — 엑셀 값은 공백을 걷어 넣는다", () => {
    const plan = planQuoteExcelAutofill(
      { ...BLANK_FORM, customerNameText: "   " },
      { ...ALL_NULL, customerNameText: "  가나 테크  " },
      EXCEL_ONLY
    );
    assert.deepEqual(plan.fills.map((change) => [change.field, change.excelValue]), [["customerNameText", "가나 테크"]]);
    assert.deepEqual(plan.conflicts, []);
  });

  test("소수가 있는 공급가액 — 칸이 만드는 모양 그대로", () => {
    const plan = planQuoteExcelAutofill(BLANK_FORM, { ...ALL_NULL, manualSupplyAmount: "1234567.5" }, EXCEL_ONLY);
    assert.equal(plan.fills[0].excelValue, "1234567.5");
    assert.equal(plan.fills[0].excelDisplay, "1,234,567.5");
  });
});

describe("🔴 같은 값은 다르지 않다 — 공백 · 콤마 차이", () => {
  test("앞뒤 공백만 다른 글자 · 콤마만 다른 금액 · 소수 끝의 0 은 같은 칸이다", () => {
    const plan = planQuoteExcelAutofill(
      {
        ...BLANK_FORM,
        kind: "OVERHAUL",
        quoteNumber: "  DSS 2026-077 ",
        customerNameText: "가나 테크",
        manualSupplyAmount: "3,500,000",
      },
      {
        ...ALL_NULL,
        kind: "OVERHAUL",
        quoteNumber: "DSS 2026-077",
        customerNameText: " 가나 테크 ",
        manualSupplyAmount: "3500000",
      },
      EXCEL_ONLY
    );
    assert.deepEqual(plan.fills, []);
    assert.deepEqual(plan.conflicts, []);
    // 🔴 같은 금액은 엑셀 전용이어도 바꿀 것이 아니다 — 콤마 차이로 알림이 뜨면 안 된다.
    assert.deepEqual(plan.overwrites, []);
    assert.deepEqual(plan.unchanged, ["kind", "quoteNumber", "customerNameText", "manualSupplyAmount"]);

    const decimals = planQuoteExcelAutofill({ ...BLANK_FORM, manualSupplyAmount: "3500000.00" }, { ...ALL_NULL, manualSupplyAmount: "3500000" }, EXCEL_ONLY);
    assert.deepEqual(decimals.unchanged, ["manualSupplyAmount"]);
    assert.deepEqual(decimals.overwrites, []);
  });

  test("가운데 공백 · 대소문자는 다른 값이다 — 사람이 적은 것을 짐작으로 같다고 하지 않는다", () => {
    const plan = planQuoteExcelAutofill(
      { ...BLANK_FORM, quoteNumber: "DSS2026-077", modelNameText: "rfk300" },
      { ...ALL_NULL, quoteNumber: "DSS 2026-077", modelNameText: "RFK300" },
      EXCEL_ONLY
    );
    assert.deepEqual(fieldsOf(plan.conflicts), ["quoteNumber", "modelNameText"]);
  });
});

describe("🔴 이미 적힌 칸이 엑셀과 다르면 덮지 않고 제안한다 (공급가액의 예외는 맨 아래 묶음)", () => {
  test("다른 칸은 conflicts — 폼 값 · 엑셀 값을 사람이 읽는 모양으로", () => {
    // 🔴 보통 견적서로 잰다 — 엑셀 전용이면 공급가액만 overwrites 로 간다(아래 묶음이 그쪽을 잰다).
    const plan = planQuoteExcelAutofill(
      { ...BLANK_FORM, quoteDate: "2026-09-16", customerNameText: "다라 전자", manualSupplyAmount: "2100000", payment: "" },
      { ...ALL_NULL, quoteDate: "2026-09-10", customerNameText: "가나 테크", manualSupplyAmount: "3500000", payment: "현금" },
      NORMAL
    );
    assert.deepEqual(fieldsOf(plan.fills), ["payment"]);
    assert.deepEqual(plan.overwrites, [], "보통 견적서에서 공급가액을 덮었다");
    assert.deepEqual(fieldsOf(plan.conflicts), ["quoteDate", "customerNameText", "manualSupplyAmount"]);
    const customer = plan.conflicts.find((change) => change.field === "customerNameText");
    assert.deepEqual(customer, {
      field: "customerNameText",
      label: "공급처",
      excelValue: "가나 테크",
      formDisplay: "다라 전자",
      excelDisplay: "가나 테크",
    });
    const amount = plan.conflicts.find((change) => change.field === "manualSupplyAmount");
    assert.equal(amount?.excelValue, "3500000");
    assert.equal(quoteExcelConflictText(amount!), "공급가액(폼: 2,100,000 / 엑셀: 3,500,000)");
    assert.equal(quoteExcelConflictText(customer!), "공급처(폼: 다라 전자 / 엑셀: 가나 테크)");
  });

  test("적힌 날짜는 계획 함수만으로는 「적힌 값」이다 — 빈 칸처럼 보는 것은 quoteExcelPlanFormValues 가 정한다", () => {
    const plan = planQuoteExcelAutofill({ ...BLANK_FORM, quoteDate: "2026-09-16" }, { ...ALL_NULL, quoteDate: "2026-09-10" }, EXCEL_ONLY);
    assert.deepEqual(plan.fills, []);
    assert.deepEqual(fieldsOf(plan.conflicts), ["quoteDate"]);
  });

  test("바꾼 뒤(폼이 엑셀 값이 되면) 목록에서 빠진다 — 계획을 지금 값으로 다시 뽑으면 된다", () => {
    const form = { ...BLANK_FORM, customerNameText: "다라 전자", subject: "옛 품명" };
    const excel = { ...ALL_NULL, customerNameText: "가나 테크", subject: "RFK300 수리 件" };
    const before = planQuoteExcelAutofill(form, excel, EXCEL_ONLY);
    assert.deepEqual(fieldsOf(before.conflicts), ["customerNameText", "subject"]);
    const customer = before.conflicts[0];
    const after = planQuoteExcelAutofill({ ...form, [customer.field]: customer.excelValue }, excel, EXCEL_ONLY);
    assert.deepEqual(fieldsOf(after.conflicts), ["subject"]);
    assert.deepEqual(after.unchanged, ["customerNameText"]);
  });
});

describe("🔴 견적서 종류", () => {
  test("읽은 종류가 null(매쳐) 이면 건드리지 않고 어느 목록에도 없다", () => {
    for (const kind of ["DOMESTIC", "OVERHAUL"] as const) {
      const plan = planQuoteExcelAutofill({ ...BLANK_FORM, kind }, { ...EXCEL, kind: null }, EXCEL_ONLY);
      assert.ok(!fieldsOf(plan.fills).includes("kind"));
      assert.ok(!fieldsOf(plan.conflicts).includes("kind"));
      assert.ok(!plan.unchanged.includes("kind"));
    }
  });

  test("값이 있고 폼과 같으면 아무것도 하지 않는다", () => {
    const plan = planQuoteExcelAutofill({ ...BLANK_FORM, kind: "OVERHAUL" }, { ...ALL_NULL, kind: "OVERHAUL" }, EXCEL_ONLY);
    assert.deepEqual(plan, { fills: [], overwrites: [], conflicts: [], unchanged: ["kind"] });
  });

  test("🔴 값이 있고 폼과 다르면 제안만 한다 — 팝업에서 고른 종류를 말없이 바꾸지 않는다", () => {
    const plan = planQuoteExcelAutofill({ ...BLANK_FORM, kind: "OVERHAUL" }, { ...ALL_NULL, kind: "DOMESTIC" }, EXCEL_ONLY);
    assert.deepEqual(plan.fills, []);
    assert.deepEqual(plan.conflicts, [
      { field: "kind", label: "견적서 종류", excelValue: "DOMESTIC", formDisplay: "OH 견적서", excelDisplay: "내자 견적서" },
    ]);
    assert.equal(quoteExcelConflictText(plan.conflicts[0]), "견적서 종류(폼: OH 견적서 / 엑셀: 내자 견적서)");
  });
});

describe("🔴 엑셀 값이 null 인 칸은 건드리지 않는다", () => {
  test("모든 fields 가 null 이면 아무것도 없다", () => {
    assert.deepEqual(planQuoteExcelAutofill(BLANK_FORM, ALL_NULL, EXCEL_ONLY), { fills: [], overwrites: [], conflicts: [], unchanged: [] });
    // 🔴 엑셀을 못 읽은 공급가액(null)은 엑셀 전용이어도 건드리지 않는다 — 적어 둔 100 이 살아남는다.
    assert.deepEqual(
      planQuoteExcelAutofill({ ...BLANK_FORM, customerNameText: "다라 전자", manualSupplyAmount: "100" }, ALL_NULL, EXCEL_ONLY),
      { fills: [], overwrites: [], conflicts: [], unchanged: [] }
    );
  });

  test("공백뿐인 엑셀 값도 없는 것이다", () => {
    const plan = planQuoteExcelAutofill({ ...BLANK_FORM, customerNameText: "다라 전자" }, { ...ALL_NULL, customerNameText: "  ", subject: "" }, EXCEL_ONLY);
    assert.deepEqual(plan, { fills: [], overwrites: [], conflicts: [], unchanged: [] });
  });
});

describe("🔴 발행일자 — 새 견적서에서 손대지 않은 기본값(오늘)만 빈 칸처럼 채운다 (2026-09-16 사용자 결정)", () => {
  const TODAY = "2026-09-16";
  const EXCEL_DATE = { ...ALL_NULL, quoteDate: "2026-09-10" };
  const planWith = (
    quoteDate: string,
    flags: { isNewQuote: boolean; touched: boolean },
    excel: QuoteExcelReadFields = EXCEL_DATE
  ) =>
    planQuoteExcelAutofill(quoteExcelPlanFormValues({ ...BLANK_FORM, quoteDate }, flags), excel, EXCEL_ONLY);

  test("새 견적서 · 손대지 않음 → 엑셀 날짜로 곧바로 채운다(다른 칸 목록에 없다)", () => {
    const plan = planWith(TODAY, { isNewQuote: true, touched: false });
    assert.deepEqual(plan.fills.map((change) => [change.field, change.excelValue]), [["quoteDate", "2026-09-10"]]);
    assert.deepEqual(plan.conflicts, []);
  });

  test("새 견적서 · 손댐 → 제안만", () => {
    const plan = planWith("2026-09-01", { isNewQuote: true, touched: true });
    assert.deepEqual(plan.fills, []);
    assert.deepEqual(fieldsOf(plan.conflicts), ["quoteDate"]);
  });

  test("🔴 새 견적서 · 손댔다가 오늘로 되돌림 → 고친 것은 고친 것 — 제안만", () => {
    const plan = planWith(TODAY, { isNewQuote: true, touched: true });
    assert.deepEqual(plan.fills, []);
    assert.deepEqual(fieldsOf(plan.conflicts), ["quoteDate"]);
    assert.equal(plan.conflicts[0].formDisplay, TODAY);
  });

  test("저장된 견적서 → 늘 「적힌 값」 — 제안만", () => {
    const plan = planWith(TODAY, { isNewQuote: false, touched: false });
    assert.deepEqual(plan.fills, []);
    assert.deepEqual(fieldsOf(plan.conflicts), ["quoteDate"]);
  });

  test("🔴 자동 채우기 뒤 다시 고름 → 제안만(채운 것도 손댐이다)", () => {
    const first = planWith(TODAY, { isNewQuote: true, touched: false });
    assert.deepEqual(fieldsOf(first.fills), ["quoteDate"]);
    // 폼은 채울 때 editQuoteDate 를 타 손댐이 켜진다(화면 시험이 원본으로 본다).
    const second = planWith(first.fills[0].excelValue, { isNewQuote: true, touched: true }, { ...ALL_NULL, quoteDate: "2026-08-31" });
    assert.deepEqual(second.fills, []);
    assert.deepEqual(fieldsOf(second.conflicts), ["quoteDate"]);
  });

  test("빈 칸처럼 보는 것은 날짜 하나뿐 — 다른 칸 · 엑셀 날짜가 없을 때는 그대로", () => {
    const values = { ...BLANK_FORM, quoteDate: TODAY, customerNameText: "다라 전자" };
    assert.deepEqual(quoteExcelPlanFormValues(values, { isNewQuote: true, touched: false }), { ...values, quoteDate: "" });
    assert.equal(quoteExcelPlanFormValues(values, { isNewQuote: true, touched: true }), values);
    assert.equal(quoteExcelPlanFormValues(values, { isNewQuote: false, touched: false }), values);
    // 엑셀에 날짜가 없으면 오늘 날짜는 건드리지 않는다.
    assert.deepEqual(planWith(TODAY, { isNewQuote: true, touched: false }, ALL_NULL), { fills: [], overwrites: [], conflicts: [], unchanged: [] });
  });
});

/**
 * ============================================================================
 * 🔴 엑셀 전용 장의 공급가액 — 적혀 있어도 엑셀 값으로 바꾼다 (2026-12-11 사용자 요청)
 * ============================================================================
 * 엑셀 전용 견적서는 붙인 엑셀이 곧 그 견적서라 금액이 나올 곳이 공급가액 칸 하나뿐이다. 즉 그
 * 장에서 폼의 공급가액은 「사람이 따로 정한 값」이 아니라 엑셀 값을 옮겨 적어 둔 것이다 —
 * 둘이 다르면 엑셀 쪽이 맞다.
 *
 * 🔴 **까닭을 「그 칸이 필수라서」로 적지 마라** — 여기에 그렇게 적혀 있었는데 같은 날 그 필수가
 * 걷혔다(validation/quote-input.ts 의 「엑셀 전용 견적서의 규칙」 2번 — 공급가액은 비워 둔 채로도
 * 저장된다). 🔴 **덮는 규칙 자체는 그대로 맞다**: 「옮겨 적은 칸」인 것과 「필수인가」는 상관이
 * 없다. 2번이 없어졌으니 이 덮기도 없애자고 가는 사람이 나오지 않게 까닭을 고쳐 적는다.
 *
 * 🔴 **울타리를 양쪽에서 잰다** — 예외가 보통 견적서로 · 다른 칸으로 번지면 여기서 깨진다.
 * ============================================================================
 */
describe("🔴 엑셀 전용 장의 공급가액은 엑셀 값으로 덮는다 — 그 한 칸뿐", () => {
  /** 폼에 2,100,000 이 적혀 있고 엑셀은 3,500,000 인 장(저장된 견적서를 다시 여는 자리). */
  const FORM = { ...BLANK_FORM, manualSupplyAmount: "2100000" };
  const EXCEL_AMOUNT = { ...ALL_NULL, manualSupplyAmount: "3500000" };

  test("엑셀 전용 — overwrites 로 가고 「엑셀과 다른 칸」에는 없다", () => {
    const plan = planQuoteExcelAutofill(FORM, EXCEL_AMOUNT, EXCEL_ONLY);
    assert.deepEqual(plan.fills, []);
    // 🔴 바꿔 놓고 「덮지 않았습니다」 목록에 띄우면 화면이 거짓말한다.
    assert.deepEqual(plan.conflicts, []);
    assert.deepEqual(plan.unchanged, []);
    assert.deepEqual(plan.overwrites, [
      {
        field: "manualSupplyAmount",
        label: "공급가액",
        excelValue: "3500000",
        formDisplay: "2,100,000",
        excelDisplay: "3,500,000",
      },
    ]);
  });

  test("🔴 울타리 — 보통 견적서면 지금까지 그대로 제안만 한다", () => {
    const plan = planQuoteExcelAutofill(FORM, EXCEL_AMOUNT, NORMAL);
    assert.deepEqual(plan.overwrites, [], "예외가 보통 견적서까지 번졌다");
    assert.deepEqual(fieldsOf(plan.conflicts), ["manualSupplyAmount"]);
    assert.equal(plan.conflicts[0].excelValue, "3500000");
  });

  test("🔴 넓히지 않았다 — 엑셀 전용이어도 공급가액 말고는 한 칸도 덮지 않는다", () => {
    const plan = planQuoteExcelAutofill(
      {
        kind: "DOMESTIC",
        quoteNumber: "DSS 2026-001",
        quoteDate: "2026-09-16",
        customerNameText: "다라 전자",
        subject: "옛 품명",
        modelNameText: "RFK100",
        lotNumberText: "L-00",
        serialNumberText: "S-0000",
        validity: "2주",
        delivery: "2주",
        payment: "현금",
        manualSupplyAmount: "2100000",
      },
      EXCEL,
      EXCEL_ONLY
    );
    assert.deepEqual(fieldsOf(plan.overwrites), ["manualSupplyAmount"]);
    assert.deepEqual(
      fieldsOf(plan.conflicts),
      QUOTE_EXCEL_AUTOFILL_FIELDS.filter((field) => field !== "manualSupplyAmount"),
      "2026-09-16 결정(빈 칸만 채운다)이 다른 칸에서 깨졌다"
    );
    assert.deepEqual(plan.fills, []);
  });

  test("🔴 0 으로도 덮는다 — 0 은 허용된 금액이다(무상 견적)", () => {
    const plan = planQuoteExcelAutofill(FORM, { ...ALL_NULL, manualSupplyAmount: "0" }, EXCEL_ONLY);
    assert.deepEqual(fieldsOf(plan.overwrites), ["manualSupplyAmount"]);
    assert.equal(plan.overwrites[0].excelValue, "0");
    assert.equal(plan.overwrites[0].excelDisplay, "0");
    // 빈 폼이면 0 도 지금까지처럼 「채운 칸」이다.
    const blank = planQuoteExcelAutofill(BLANK_FORM, { ...ALL_NULL, manualSupplyAmount: "0" }, EXCEL_ONLY);
    assert.deepEqual(fieldsOf(blank.fills), ["manualSupplyAmount"]);
    assert.equal(blank.fills[0].excelValue, "0");
  });

  test("🔴 엑셀을 못 읽었으면(null) 폼 값을 건드리지 않는다 — 적어 둔 금액이 지워지면 안 된다", () => {
    assert.deepEqual(planQuoteExcelAutofill(FORM, ALL_NULL, EXCEL_ONLY), {
      fills: [],
      overwrites: [],
      conflicts: [],
      unchanged: [],
    });
  });

  test("폼이 비어 있으면 「바꾼 칸」이 아니라 「채운 칸」이다", () => {
    const plan = planQuoteExcelAutofill({ ...BLANK_FORM, manualSupplyAmount: "   " }, EXCEL_AMOUNT, EXCEL_ONLY);
    assert.deepEqual(fieldsOf(plan.fills), ["manualSupplyAmount"]);
    assert.deepEqual(plan.overwrites, []);
  });

  test("바꾼 뒤 다시 뽑으면 어느 목록에도 없다 — 화면이 그릴 때마다 다시 부르는 그 길", () => {
    const first = planQuoteExcelAutofill(FORM, EXCEL_AMOUNT, EXCEL_ONLY);
    const applied = { ...FORM, manualSupplyAmount: first.overwrites[0].excelValue };
    const second = planQuoteExcelAutofill(applied, EXCEL_AMOUNT, EXCEL_ONLY);
    assert.deepEqual(second.overwrites, []);
    assert.deepEqual(second.conflicts, []);
    assert.deepEqual(second.unchanged, ["manualSupplyAmount"]);
  });
});

describe("알림 문장 — 한 함수", () => {
  /**
   * 🔵 아래 묶음들의 `sheet: null` 은 **「어느 탭을 읽었는지 모른다」**는 뜻이다(2026-12-13 에
   * 생긴 칸) — 그때는 탭 줄이 서지 않으므로, 여기 적힌 기대값은 그 칸이 생기기 전과 한 글자도
   * 다르지 않다. 탭 줄 자체는 맨 아래 「어느 탭으로 채웠나」 묶음이 값으로 잰다.
   */
  test("채운 칸 · 다른 칸 · 경고를 사람이 읽는 줄로", () => {
    const lines = quoteExcelAutofillNoticeLines({
      kind: "read",
      sheet: null,
      filled: ["quoteNumber", "customerNameText", "manualSupplyAmount"],
      overwritten: [],
      readCount: 5,
      conflictCount: 2,
      warnings: ["공급가 칸(H40)의 금액이 글자로 적혀 있어 숫자로 읽었습니다."],
    });
    assert.deepEqual(lines, [
      { text: "엑셀에서 빈 칸 3개를 채웠습니다: 발행번호 · 공급처 · 공급가액", tone: "normal" },
      {
        text: "폼에 이미 적힌 값과 다른 칸 2개는 덮지 않았습니다 — 아래 목록에서 엑셀 값으로 바꿀 수 있습니다",
        tone: "warning",
      },
      { text: "공급가 칸(H40)의 금액이 글자로 적혀 있어 숫자로 읽었습니다.", tone: "warning" },
    ]);
  });

  test("다른 칸을 다 바꾸면 그 줄이 사라진다 — 지금 수로 셈한다", () => {
    const lines = quoteExcelAutofillNoticeLines({ kind: "read", sheet: null, filled: ["quoteNumber"], overwritten: [], readCount: 3, conflictCount: 0, warnings: [] });
    assert.deepEqual(lines, [{ text: "엑셀에서 빈 칸 1개를 채웠습니다: 발행번호", tone: "normal" }]);
  });

  test("읽은 값이 없다 · 폼이 이미 같다", () => {
    assert.deepEqual(
      quoteExcelAutofillNoticeLines({ kind: "read", sheet: null, filled: [], overwritten: [], readCount: 0, conflictCount: 0, warnings: ["경고"] }),
      [
        { text: "엑셀에서 읽은 값이 없어 칸을 채우지 않았습니다", tone: "warning" },
        { text: "경고", tone: "warning" },
      ]
    );
    assert.deepEqual(quoteExcelAutofillNoticeLines({ kind: "read", sheet: null, filled: [], overwritten: [], readCount: 4, conflictCount: 0, warnings: [] }), [
      { text: "폼의 칸이 엑셀과 같습니다 — 채울 칸이 없습니다", tone: "normal" },
    ]);
  });

  test("🔴 바꾼 칸은 「채웠습니다」가 아니라 제 줄로 — 그 줄이 없으면 금액이 소리 없이 바뀐 것이 된다", () => {
    const lines = quoteExcelAutofillNoticeLines({
      kind: "read",
      sheet: null,
      filled: ["quoteNumber"],
      overwritten: ["manualSupplyAmount"],
      readCount: 4,
      conflictCount: 1,
      warnings: [],
    });
    assert.deepEqual(lines, [
      { text: "엑셀에서 빈 칸 1개를 채웠습니다: 발행번호", tone: "normal" },
      { text: "엑셀 전용 견적서라 폼에 적혀 있던 값을 엑셀 값으로 바꿨습니다: 공급가액", tone: "warning" },
      {
        text: "폼에 이미 적힌 값과 다른 칸 1개는 덮지 않았습니다 — 아래 목록에서 엑셀 값으로 바꿀 수 있습니다",
        tone: "warning",
      },
    ]);
    // 🔴 바꾼 칸뿐이어도 「채울 칸이 없습니다」가 나오면 안 된다 — 바꿔 놓고 안 바꿨다고 하는 꼴이다.
    assert.deepEqual(
      quoteExcelAutofillNoticeLines({
        kind: "read",
        sheet: null,
        filled: [],
        overwritten: ["manualSupplyAmount"],
        readCount: 4,
        conflictCount: 0,
        warnings: [],
      }),
      [{ text: "엑셀 전용 견적서라 폼에 적혀 있던 값을 엑셀 값으로 바꿨습니다: 공급가액", tone: "warning" }]
    );
  });

  test("🔴 실패는 사유 한 줄 — 옛 .xls 는 정한 문장 그대로", () => {
    assert.deepEqual(quoteExcelAutofillNoticeLines({ kind: "failed", reason: QUOTE_EXCEL_LEGACY_XLS_TEXT, code: "XLS_LEGACY" }), [
      { text: "옛 엑셀 형식이라 칸을 채우지 못했습니다 — 엑셀에서 xlsx 로 다시 저장해 올리면 채워집니다", tone: "warning" },
    ]);
    assert.deepEqual(
      quoteExcelAutofillNoticeLines({ kind: "failed", reason: "견적서 시트를 찾지 못했습니다.", code: "NO_QUOTE_SHEET" }),
      [{ text: "엑셀을 읽지 못해 칸을 채우지 못했습니다 — 견적서 시트를 찾지 못했습니다", tone: "warning" }]
    );
    assert.deepEqual(quoteExcelAutofillNoticeLines({ kind: "failed", reason: "  ", code: null }), [
      { text: "엑셀을 읽지 못해 칸을 채우지 못했습니다 — 까닭을 알 수 없습니다", tone: "warning" },
    ]);
  });
});

/**
 * ============================================================================
 * 🔴 「어느 탭으로 채웠나」 — 폼의 값과 PDF 가 같은 탭인가를 사람에게 말한다 (2026-12-13)
 * ============================================================================
 * 수기 엑셀 한 장에 내자 · OH 가 함께 들어 있다. 폼은 **그 장의 종류에 맞는 탭**을 읽고
 * (QuoteEditForm 의 readQuoteKindSheet), 꽂는 사본도 **같은 종류의 탭**을 활성으로 세운다
 * (server/services/quote-issue.ts). 그러니 보통은 「그 탭으로 채웠고 PDF 도 그 탭」이다.
 *
 * 🔴 **읽은 뒤에 종류를 바꾸면 갈린다** — 폼의 금액은 먼저 읽은 탭의 것인데 PDF 는 새 종류의
 * 탭으로 나간다. 그 한 줄이 없으면 **화면 어디에도 그 차이가 보이지 않는다.**
 * ============================================================================
 */
describe("🔴 어느 탭으로 채웠나", () => {
  const base = { kind: "read", filled: [], overwritten: [], readCount: 4, conflictCount: 0, warnings: [] } as const;

  test("① 그 종류의 탭으로 채웠다 — 맨 위에 서고, PDF 도 그 탭이라고 함께 적는다", () => {
    const lines = quoteExcelAutofillNoticeLines({
      ...base,
      sheet: { readName: "내자견적서", kindName: "내자견적서", kind: "DOMESTIC" },
      filled: ["quoteNumber"],
    });
    assert.deepEqual(lines, [
      { text: "엑셀의 「내자견적서」 시트로 채웠습니다. 저장 뒤 PDF 도 그 탭으로 나갑니다.", tone: "normal" },
      { text: "엑셀에서 빈 칸 1개를 채웠습니다: 발행번호", tone: "normal" },
    ]);
  });

  test("② 그 종류의 시트가 이 엑셀에 없다 — 읽은 탭을 적고, PDF 는 엑셀에 저장된 탭 그대로라고 알린다", () => {
    assert.deepEqual(
      quoteExcelAutofillNoticeLines({ ...base, sheet: { readName: "매쳐견적서", kindName: null, kind: "OVERHAUL" } }),
      [
        {
          text: "OH 견적서의 시트가 이 엑셀에 없어 「매쳐견적서」 시트로 채웠습니다 — 저장 뒤 PDF 는 엑셀에 저장된 탭 그대로 나갑니다.",
          tone: "warning",
        },
        { text: "폼의 칸이 엑셀과 같습니다 — 채울 칸이 없습니다", tone: "normal" },
      ]
    );
  });

  test("🔴 ③ 읽은 뒤에 종류를 바꿨다 — 두 탭을 다 적고 경고로 세운다(금액이 어긋나는 자리다)", () => {
    const lines = quoteExcelAutofillNoticeLines({
      ...base,
      sheet: { readName: "내자견적서", kindName: "OH견적서", kind: "OVERHAUL" },
    });
    assert.deepEqual(lines[0], {
      text: "폼은 「내자견적서」 시트로 채웠는데 지금 고른 OH 견적서의 시트는 「OH견적서」입니다 — 저장 뒤 PDF 는 「OH견적서」 탭으로 나갑니다. 엑셀을 다시 고르면 그 탭으로 채웁니다.",
      tone: "warning",
    });
    // 🔵 ① 과 **같은 재료인데 종류만 다르다** — 이 묶음이 공짜로 통과하지 않는다는 증거다.
    assert.notDeepEqual(
      lines[0],
      quoteExcelAutofillNoticeLines({
        ...base,
        sheet: { readName: "내자견적서", kindName: "내자견적서", kind: "DOMESTIC" },
      })[0]
    );
  });

  test("🔴 읽은 값이 하나도 없어도 어느 탭을 읽었는지는 말한다 · 모르면(sheet null) 아무 말도 하지 않는다", () => {
    assert.deepEqual(
      quoteExcelAutofillNoticeLines({
        ...base,
        readCount: 0,
        sheet: { readName: "내자견적서", kindName: "내자견적서", kind: "DOMESTIC" },
      }),
      [
        { text: "엑셀의 「내자견적서」 시트로 채웠습니다. 저장 뒤 PDF 도 그 탭으로 나갑니다.", tone: "normal" },
        { text: "엑셀에서 읽은 값이 없어 칸을 채우지 않았습니다", tone: "warning" },
      ]
    );
    const unknown = quoteExcelAutofillNoticeLines({ ...base, readCount: 0, sheet: null });
    assert.deepEqual(unknown, [{ text: "엑셀에서 읽은 값이 없어 칸을 채우지 않았습니다", tone: "warning" }]);
    assert.ok(!unknown.some((line) => line.text.includes("시트")), "탭 이름을 지어내 적었다");
  });

  test("🔴 실패에는 탭 줄이 없다 — 채운 탭이 없으니 할 말이 아니다", () => {
    const lines = quoteExcelAutofillNoticeLines({ kind: "failed", reason: "서버에 닿지 못했습니다", code: null });
    assert.equal(lines.length, 1);
    assert.ok(!lines[0].text.includes("시트"), lines[0].text);
  });
});
