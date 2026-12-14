import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  buildPortalExportRow,
  buildPortalExportRows,
  CUSTOMER_PORTAL_EXPORT_SPECS,
  findPortalExportSpec,
  matchesPortalExportPrefix,
  nextPortalExportFileName,
  normalizePortalExportHeader,
  numberedPortalExportFileName,
  parsePortalExportFileName,
  pickLatestPortalExportFile,
  portalExportStamp,
  type PortalExportCell,
  type PortalExportItem,
} from "./customer-portal-export";
import {
  CUSTOMER_PORTAL_FORMS,
  findPortalFormById,
  type CustomerPortalForm,
} from "./customer-portal-forms";
import { DUE_DATE_FROM_DOMESTIC_ORDER_SHORT_LABEL } from "./requested-due-date-link";
// 🔴 네 상태의 글자를 이 시험에 **베껴 적지 않는다** — 도메인에서 가져다 돈다.
//    (그 글자가 도메인 말고 어디에도 없어야 한다는 울타리는 화면 쪽 배선 시험이 문다.)
import { PORTAL_TARGET_DATE_NOTE_STATUS_LABELS } from "./customer-portal-target-date-note";

/*
 * 🔴 실제 고객 자료를 쓰지 않는다. 파일 이름의 **모양**만 실측(2026-09-30, 공유폴더)에서
 * 가져왔다 — 그 모양을 못 읽으면 직전 파일을 영영 못 찾기 때문이다.
 */

const REAL_FILE_NAMES = {
  ICD: "ICD 수리 품목 현황 관련 정리 자료_260928.xlsx",
  INVENIA: "INVENIA_RF Gen Matcher 수리 현황_260929.xlsx",
  JUSUNG: "JUSUNG_LGD RF Gen Matcher 수리 현황_260929.xlsx",
} as const;

function item(overrides: Partial<PortalExportItem> = {}): PortalExportItem {
  return {
    intakeNumber: "AS-2026-0001",
    endUserName: "가상 사이트",
    modelName: "MBK300M-AD2",
    lotNumber: "WU0001",
    serialNumber: "0016020",
    receivedAt: "2026-09-15",
    quoteNumber: "DSS2026-001",
    quoteIssuedDate: "2026-09-18",
    orderIssuedDate: "2026-09-20",
    customerRequestedDueDate: "2026-10-10",
    statusLabel: "수리 진행 중",
    statusNote: "비고 한 줄",
    /*
     * 🔴 **일부러 채워 둔다**(2026-12-14). 이 값이 비고로 나가는 것은 현 진행 상황이
     * 네 가지(수리 대기 · 수리 중 · 수리 완료 · 출하대기) 중 하나일 때뿐인데, 이
     * 기본 줄의 상태 「수리 진행 중」은 그 넷이 아니다 — 그래서 **채워 두어도 어느
     * 칸에도 안 나가는 것**이 이 묶음 전체의 기본값이고, 그 사실을 아래 묶음이
     * 따로 못 박는다. 비워 두면 「날짜가 없어서」 안 나간 것인지 가릴 수 없다.
     */
    internalTargetShipmentDate: "2026-10-31",
    /*
     * 🔴 **켜 둔다**(2026-12-14, 양식마다의 스위치). 행이 없는 양식은 켬이고
     * (domain/customer-portal-form-settings.ts), 세 양식 모두 켜진 채로 이 기능이
     * 들어갔다 — 이 묶음의 기본 줄이 그 상태를 그대로 흉내 낸다. 끈 줄은 아래
     * 묶음이 **일부러 꺼서** 따로 잰다. 🔵 여기 `false` 를 기본으로 두면 위 ④
     * 묶음 전체가 「꺼져 있어서」 통과해 버린다.
     */
    showsInternalTargetDate: true,
    formValues: {},
    ...overrides,
  };
}

describe("내보내기 규칙 — 양식마다 하나씩", () => {
  test("세 양식 모두 규칙이 있고, 화면 양식 목록과 짝이 맞는다", () => {
    assert.equal(CUSTOMER_PORTAL_EXPORT_SPECS.length, CUSTOMER_PORTAL_FORMS.length);
    for (const form of CUSTOMER_PORTAL_FORMS) {
      assert.notEqual(findPortalExportSpec(form.id), null, `${form.id} 규칙이 없다`);
    }
  });

  test("탭 다루기는 양식마다 다르다 — JUSUNG 만 탭을 더한다", () => {
    assert.equal(findPortalExportSpec("ICD")?.placement.kind, "REPLACE");
    assert.equal(findPortalExportSpec("INVENIA")?.placement.kind, "REPLACE_AND_RENAME");
    assert.equal(findPortalExportSpec("JUSUNG")?.placement.kind, "PREPEND_COPY");
  });

  test("머리글 줄과 시작 열은 실측 그대로다", () => {
    assert.deepEqual(
      CUSTOMER_PORTAL_EXPORT_SPECS.map((spec) => [spec.formId, spec.headerRow, spec.firstColumn]),
      [
        ["ICD", 5, "B"],
        ["INVENIA", 3, "B"],
        ["JUSUNG", 4, "B"],
      ]
    );
  });

  test("그 주의 날짜를 적는 칸은 JUSUNG 의 N1 뿐이다", () => {
    assert.equal(findPortalExportSpec("JUSUNG")?.dateCell, "N1");
    assert.equal(findPortalExportSpec("ICD")?.dateCell, undefined);
    assert.equal(findPortalExportSpec("INVENIA")?.dateCell, undefined);
  });
});

describe("만든 날짜", () => {
  test("YYMMDD — 그 지역의 달력 날짜다", () => {
    assert.equal(portalExportStamp(new Date(2026, 8, 30)), "260930");
    assert.equal(portalExportStamp(new Date(2026, 0, 1)), "260101");
    assert.equal(portalExportStamp(new Date(2030, 11, 31)), "301231");
  });

  test("자정 직후에도 그날 날짜다(UTC 로 미끄러지지 않는다)", () => {
    assert.equal(portalExportStamp(new Date(2026, 8, 30, 0, 5)), "260930");
  });
});

describe("파일 이름 — 실측한 세 모양을 읽는다", () => {
  test("셋 다 `…_YYMMDD.xlsx` 로 읽힌다", () => {
    for (const [formId, fileName] of Object.entries(REAL_FILE_NAMES)) {
      const parsed = parsePortalExportFileName(fileName);
      assert.notEqual(parsed, null, `${formId} 이름을 못 읽었다`);
      assert.equal(parsed?.copyNumber, 1);
      assert.match(parsed?.stamp ?? "", /^\d{6}$/);
    }
    assert.equal(parsePortalExportFileName(REAL_FILE_NAMES.ICD)?.stamp, "260928");
    assert.equal(parsePortalExportFileName(REAL_FILE_NAMES.JUSUNG)?.stamp, "260929");
  });

  test("같은 날 두 번 저장해 붙은 ` (2)` 도 읽는다", () => {
    const parsed = parsePortalExportFileName("INVENIA_RF Gen Matcher 수리 현황_260929 (2).xlsx");
    assert.equal(parsed?.stamp, "260929");
    assert.equal(parsed?.copyNumber, 2);
    assert.equal(parsed?.base, "INVENIA_RF Gen Matcher 수리 현황");
  });

  test("엑셀이 아니거나 날짜가 없으면 읽지 않는다", () => {
    assert.equal(parsePortalExportFileName("INVENIA 현황.xlsx"), null);
    assert.equal(parsePortalExportFileName("INVENIA_현황_260929.xls"), null);
    assert.equal(parsePortalExportFileName("INVENIA_현황_26092.xlsx"), null);
    // 엑셀이 열어 둔 파일의 잠금 파일.
    assert.equal(parsePortalExportFileName("~$INVENIA_현황_260929.xlsx"), null);
  });

  test("🔴 새 이름은 만든 날짜만 갈아 끼운다 — 제목은 물려받는다", () => {
    const stamp = "260930";
    for (const fileName of Object.values(REAL_FILE_NAMES)) {
      const parsed = parsePortalExportFileName(fileName);
      assert.notEqual(parsed, null);
      const next = nextPortalExportFileName(parsed!, stamp);
      assert.ok(next.endsWith(`_${stamp}.xlsx`), `${next} 에 오늘 날짜가 없다`);
      assert.equal(next, fileName.replace(/_\d{6}\.xlsx$/, `_${stamp}.xlsx`));
    }
  });

  test("` (2)` 는 제목의 일부가 아니라 떼어낸다", () => {
    const parsed = parsePortalExportFileName("ICD 정리 자료_260928 (3).xlsx");
    assert.equal(nextPortalExportFileName(parsed!, "260930"), "ICD 정리 자료_260930.xlsx");
  });

  test("같은 이름이 있을 때의 다음 후보", () => {
    assert.equal(numberedPortalExportFileName("가_260930.xlsx", 1), "가_260930.xlsx");
    assert.equal(numberedPortalExportFileName("가_260930.xlsx", 2), "가_260930 (2).xlsx");
    // 그 이름도 다시 읽혀야 다음 날 직전 파일로 뽑힌다.
    assert.equal(parsePortalExportFileName("가_260930 (2).xlsx")?.copyNumber, 2);
  });
});

describe("어느 파일이 그 고객사의 것인가", () => {
  test("앞머리 뒤가 공백 · 밑줄 · 붙임표여야 한다", () => {
    const icd = findPortalExportSpec("ICD")!;
    assert.equal(matchesPortalExportPrefix(icd, REAL_FILE_NAMES.ICD), true);
    assert.equal(matchesPortalExportPrefix(icd, "icd 소문자_260929.xlsx"), true);
    assert.equal(matchesPortalExportPrefix(icd, "ICD2 다른 회사_260929.xlsx"), false);
    assert.equal(matchesPortalExportPrefix(icd, "구 ICD 자료_260929.xlsx"), false);
  });

  test("양식끼리 서로의 파일을 가져가지 않는다", () => {
    for (const spec of CUSTOMER_PORTAL_EXPORT_SPECS) {
      for (const [formId, fileName] of Object.entries(REAL_FILE_NAMES)) {
        assert.equal(
          matchesPortalExportPrefix(spec, fileName),
          spec.formId === formId,
          `${spec.formId} 가 ${fileName} 을 ${spec.formId === formId ? "못" : "잘못"} 집었다`
        );
      }
    }
  });
});

describe("🔴 직전 파일 고르기 — 이름의 날짜가 먼저", () => {
  const spec = findPortalExportSpec("JUSUNG")!;

  test("이름의 날짜가 가장 늦은 것을 고른다", () => {
    const picked = pickLatestPortalExportFile(spec, [
      { fileName: "JUSUNG_현황_260901.xlsx", modifiedAtMs: 100 },
      { fileName: "JUSUNG_현황_260929.xlsx", modifiedAtMs: 50 },
      { fileName: "JUSUNG_현황_260915.xlsx", modifiedAtMs: 200 },
    ]);
    assert.equal(picked?.entry.fileName, "JUSUNG_현황_260929.xlsx");
  });

  test("🔴 수정 시각이 새로워도 옛 날짜 파일을 고르지 않는다(복사만 해도 시각이 바뀐다)", () => {
    const picked = pickLatestPortalExportFile(spec, [
      { fileName: "JUSUNG_현황_260929.xlsx", modifiedAtMs: 1 },
      { fileName: "JUSUNG_현황_250101.xlsx", modifiedAtMs: 9_999_999 },
    ]);
    assert.equal(picked?.entry.fileName, "JUSUNG_현황_260929.xlsx");
  });

  test("같은 날짜면 번호가 큰 쪽 — 그날 나중에 저장한 것이다", () => {
    const picked = pickLatestPortalExportFile(spec, [
      { fileName: "JUSUNG_현황_260929.xlsx", modifiedAtMs: 500 },
      { fileName: "JUSUNG_현황_260929 (2).xlsx", modifiedAtMs: 100 },
    ]);
    assert.equal(picked?.entry.fileName, "JUSUNG_현황_260929 (2).xlsx");
  });

  test("날짜도 번호도 같으면 수정 시각이 새로운 쪽", () => {
    const picked = pickLatestPortalExportFile(spec, [
      { fileName: "JUSUNG_가_260929.xlsx", modifiedAtMs: 100 },
      { fileName: "JUSUNG_나_260929.xlsx", modifiedAtMs: 900 },
    ]);
    assert.equal(picked?.entry.fileName, "JUSUNG_나_260929.xlsx");
  });

  test("🔴 사람이 손으로 만든 이름은 아예 보지 않는다", () => {
    assert.equal(
      pickLatestPortalExportFile(spec, [
        { fileName: "JUSUNG 임시본.xlsx", modifiedAtMs: 900 },
        { fileName: "메모.txt", modifiedAtMs: 900 },
      ]),
      null
    );
  });

  test("남의 고객사 파일만 있으면 없는 것이다", () => {
    assert.equal(
      pickLatestPortalExportFile(spec, [{ fileName: REAL_FILE_NAMES.ICD, modifiedAtMs: 900 }]),
      null
    );
  });
});

describe("머리글 대조 — 첫 줄만, 공백은 뗀다", () => {
  test("🔴 ICD 처럼 한 칸에 여러 줄이어도 첫 줄이 같으면 같다", () => {
    const excel =
      "중국 재 수출 마감 일자 (LGD CO 만)\r\n* 수리 시, 하기 날짜 참고 부탁드립니다.\r\n* 마감 일자는 해당 일자 전, 반드시 출하되어야 합니다.";
    const label = findPortalFormById("ICD")!.columns[11].label;
    assert.equal(normalizePortalExportHeader(excel), normalizePortalExportHeader(label));
  });

  test("띄어쓰기가 달라도 같다", () => {
    assert.equal(normalizePortalExportHeader("Site 명"), normalizePortalExportHeader("Site명"));
  });

  test("낱말이 다르면 다르다", () => {
    assert.notEqual(normalizePortalExportHeader("납품 요청일"), normalizePortalExportHeader("수리 예정일"));
  });

  test("빈 칸은 빈 글자다", () => {
    assert.equal(normalizePortalExportHeader(null), "");
    assert.equal(normalizePortalExportHeader("   "), "");
  });
});

describe("줄 자료 — 열 차례는 양식이 정한 그대로", () => {
  test("칸 수가 열 수와 같다(세 양식 모두)", () => {
    for (const form of CUSTOMER_PORTAL_FORMS) {
      const [row] = buildPortalExportRows(form, [item()]);
      assert.equal(row.length, form.columns.length, `${form.id} 칸 수가 다르다`);
    }
  });

  test("첫 칸은 줄 번호이고 1부터 센다", () => {
    const form = findPortalFormById("JUSUNG")!;
    const rows = buildPortalExportRows(form, [item(), item(), item()]);
    assert.deepEqual(
      rows.map((row) => row[0]),
      [
        { kind: "number", value: 1 },
        { kind: "number", value: 2 },
        { kind: "number", value: 3 },
      ]
    );
  });

  test("시스템 칸은 접수 건의 같은 이름 칸을 그대로 읽는다", () => {
    const form = findPortalFormById("INVENIA")!;
    const [row] = buildPortalExportRows(form, [item({ modelName: "RFG-1", lotNumber: "LOT-9" })]);
    const at = (key: string) => row[form.columns.findIndex((column) => column.key === key)];
    assert.deepEqual(at("model"), { kind: "text", text: "RFG-1" });
    assert.deepEqual(at("lotNumber"), { kind: "text", text: "LOT-9" });
  });

  test("날짜처럼 생긴 값은 날짜로 알린다 — 어떤 칸이 될지는 통합문서가 정한다", () => {
    const form = findPortalFormById("INVENIA")!;
    const [row] = buildPortalExportRows(form, [item({ receivedAt: "2026-09-15" })]);
    const index = form.columns.findIndex((column) => column.key === "receivedAt");
    assert.deepEqual(row[index], { kind: "date", iso: "2026-09-15" });
  });

  test("🔴 8) 손으로 적은 값이 제자리 열에 들어간다", () => {
    const form = findPortalFormById("JUSUNG")!;
    const row = buildPortalExportRow(
      form,
      item({
        formValues: {
          prvNumber: "R2405-2246391",
          qCode: "Q1",
          qLevel: "L2",
          passNumber: "EP2406030019",
          repairRequestDate: "2026-09-22",
        },
      }),
      1
    );
    const at = (key: string) => row[form.columns.findIndex((column) => column.key === key)];
    assert.deepEqual(at("prvNumber"), { kind: "text", text: "R2405-2246391" });
    assert.deepEqual(at("qCode"), { kind: "text", text: "Q1" });
    assert.deepEqual(at("qLevel"), { kind: "text", text: "L2" });
    assert.deepEqual(at("passNumber"), { kind: "text", text: "EP2406030019" });
    assert.deepEqual(at("repairRequestDate"), { kind: "date", iso: "2026-09-22" });
  });

  test("🔴 그 양식이 모르는 손 입력 키는 어느 칸에도 들어가지 않는다", () => {
    const form = findPortalFormById("INVENIA")!;
    // INVENIA 에는 손으로 적는 칸이 없다 — JUSUNG 의 값이 섞여 들어와도 버려진다.
    const row = buildPortalExportRow(form, item({ formValues: { prvNumber: "몰래", qCode: "몰래" } }), 1);
    assert.equal(
      row.some((cell: PortalExportCell) => cell.kind === "text" && cell.text === "몰래"),
      false
    );
  });

  test("상태 · 비고는 그 자리에, 빈 값은 빈칸", () => {
    const form = findPortalFormById("ICD")!;
    const row = buildPortalExportRow(form, item({ statusLabel: "입고 대기", statusNote: null }), 1);
    const at = (key: string) => row[form.columns.findIndex((column) => column.key === key)];
    assert.deepEqual(at("progress"), { kind: "text", text: "입고 대기" });
    assert.deepEqual(at("note"), { kind: "empty" });
  });

  test("모르는 모델명의 Parts 명은 빈칸이다 — 짐작해 채우지 않는다", () => {
    const form = findPortalFormById("ICD")!;
    const row = buildPortalExportRow(form, item({ modelName: "ZZZ-없는모델" }), 1);
    assert.deepEqual(row[form.columns.findIndex((column) => column.key === "partsName")], { kind: "empty" });
  });
});

/**
 * ============================================================================
 * 🔴 「납품 요청일」이 고객사 엑셀 칸이 되기까지 (2026-11-26)
 * ============================================================================
 * 🔵 **여기서는 「빌려 온 날짜인가」가 보이지 않는다 — 그것이 맞다.** 어느 날짜가
 * 이기는지(건에 적힌 값이 먼저, 비면 내자에서 빌린다)는 조회가 이미 골라 두었고
 * (db/queries/customer-portal.ts), 이 자리가 받는 것은 **고른 결과 한 글자**다.
 * 내보내는 쪽은 그 표시를 아예 모르고, 그래서 고객사 파일에 출처가 적힐 길이 없다.
 * 🔵 **화면 표도 마찬가지다** — 출처 표시는 2026-11-26 에 붙였다가 사용자가 화면을
 * 보고 빼신 것이라(「(내자) 표시는 없어도 돼」), 지금은 표와 엑셀이 **같은 글자**다.
 *
 * 🔴 그러니 여기서 재는 것은 셋이다: **고른 값이 손대지 않고 그 칸에 가는가** ·
 * **없으면 비는가** · **다른 양식 둘은 안 바뀌는가**. 값으로 ①②③(적힌 값 · 빌려 온
 * 값 · 둘 다 없음)을 가르는 것은 내자 줄이 실제로 있어야 해서 여기서 못 한다 —
 * db/queries/customer-portal-requested-due-date.integration.test.ts 가 한다.
 * ============================================================================
 */
describe("🔴 납품 요청일 — 고른 날짜가 그대로 엑셀 칸이 된다 (2026-11-26)", () => {
  const jusung = findPortalFormById("JUSUNG")!;
  const cellAt = (row: PortalExportCell[], key: string) =>
    row[jusung.columns.findIndex((column) => column.key === key)];

  test("🔵 먼저 — 그 열이 JUSUNG 양식에 있다(아래 단언들이 잴 것이 있다)", () => {
    const index = jusung.columns.findIndex((column) => column.key === "deliveryRequestDate");
    assert.notEqual(index, -1, "열이 없어졌다 — 아래 단언이 전부 뜻을 잃는다");
    assert.equal(jusung.columns[index].label, "납품 요청일");
  });

  test("날짜가 있으면 **그 날짜**가 날짜로 들어간다", () => {
    const row = buildPortalExportRow(jusung, item({ customerRequestedDueDate: "2026-10-22" }), 1);
    assert.deepEqual(cellAt(row, "deliveryRequestDate"), { kind: "date", iso: "2026-10-22" });
  });

  test("🔴 **없으면 빈칸이다** — 오늘도, 다른 납기일도 메우지 않는다", () => {
    const row = buildPortalExportRow(jusung, item({ customerRequestedDueDate: null }), 1);
    assert.deepEqual(cellAt(row, "deliveryRequestDate"), { kind: "empty" });
    // 🔵 짝 — 「언제나 빈칸」이라서 통과한 것이 아니다.
    const filled = buildPortalExportRow(jusung, item({ customerRequestedDueDate: "2026-10-22" }), 1);
    assert.notDeepEqual(cellAt(filled, "deliveryRequestDate"), { kind: "empty" });
  });

  test("🔴 값에 출처 표시가 섞이지 않는다 — 엑셀에는 날짜만 간다", () => {
    const row = buildPortalExportRow(jusung, item({ customerRequestedDueDate: "2026-10-22" }), 1);
    assert.equal(
      cellAt(row, "deliveryRequestDate").kind,
      "date",
      "글자가 되었다 — 날짜 말고 다른 것이 붙었다는 뜻이다"
    );
    for (const cell of row) {
      assert.ok(
        !(cell.kind === "text" && cell.text.includes(DUE_DATE_FROM_DOMESTIC_ORDER_SHORT_LABEL)),
        "줄 어딘가에 출처 표시가 적혔다"
      );
    }
  });

  test("🔴 **ICD · INVENIA 는 이 값을 아예 안 적는다** — 그 둘은 한 칸도 안 바뀐다", () => {
    for (const formId of ["ICD", "INVENIA"] as const) {
      const form = findPortalFormById(formId)!;
      assert.deepEqual(
        buildPortalExportRow(form, item({ customerRequestedDueDate: "2026-10-22" }), 1),
        buildPortalExportRow(form, item({ customerRequestedDueDate: null }), 1),
        `${formId} 줄이 납품 요청일 값에 따라 달라진다`
      );
    }
  });
});

/**
 * ============================================================================
 * 🔴 비고 칸 — 네 상태의 줄에는 **사내 목표 완료일**이 한 줄 더 붙는다 (2026-12-14)
 * ============================================================================
 * 쓰는 분 개선요청(2026-12-14). 판정과 문구 자체는
 * domain/customer-portal-target-date-note.test.ts 가 값으로 다 재므로, 여기서 재는
 * 것은 **그 글자가 엑셀 칸이 되기까지**다:
 *
 *  ① 🔴 **글자 칸이 된다** — 날짜 칸이 아니다. `textOrEmpty` 는 줄 전체가
 *     `YYYY-MM-DD` 일 때만 날짜로 알리는데(ISO_DATE), 이 값에는 머리말과 줄바꿈이
 *     섞여 있다. 날짜로 나가면 그 칸의 서식에 먹혀 1900년대 숫자로 보인다.
 *  ② 🔴 **세 양식 **모두**에 나간다** — 비고 열은 ICD · INVENIA · JUSUNG 에 다 있다.
 *     한 곳만 빠지면 그 고객사만 조용히 못 받는다.
 *  ③ 🔴 **비고 열 말고는 한 칸도 안 바뀐다.**
 *  ④ 🔴 날짜가 없거나 네 상태 밖이면 **있던 그대로**다.
 *  ⑤ 🔴 **그 양식을 꺼 두면 아무 줄에도 안 붙는다**(2026-12-14, 같은 날 다음 조각).
 *     쓰는 분이 「양식별로 넣을지 뺄지 고르게 해 달라」고 해서 생긴 스위치다 —
 *     켬/끔은 줄에 실려 온다(`showsInternalTargetDate`). 🔴 끈 줄의 엑셀 줄은
 *     스위치가 생기기 전과 **한 칸도 다르지 않아야** 한다.
 * ============================================================================
 */
describe("🔴 비고 — 네 상태의 줄에 사내 목표 완료일이 붙는다 (2026-12-14)", () => {
  const noteCellAt = (form: CustomerPortalForm, row: PortalExportCell[]) =>
    row[form.columns.findIndex((column) => column.kind === "NOTE")];

  test("🔵 먼저 — 세 양식 모두에 비고 열이 하나씩 있다(아래가 잴 것이 있다)", () => {
    for (const form of CUSTOMER_PORTAL_FORMS) {
      const noteColumns = form.columns.filter((column) => column.kind === "NOTE");
      assert.equal(noteColumns.length, 1, `${form.id} 의 비고 열이 ${noteColumns.length}개다`);
    }
  });

  test("🔴 ①② 세 양식 모두 — 사람이 친 글 **뒤에** 줄바꿈으로 붙고, 칸은 **글자**다", () => {
    for (const form of CUSTOMER_PORTAL_FORMS) {
      const row = buildPortalExportRow(
        form,
        item({
          statusLabel: "수리 중",
          statusNote: "부품 입고 대기 중",
          internalTargetShipmentDate: "2026-12-20",
        }),
        1
      );
      assert.deepEqual(noteCellAt(form, row), {
        kind: "text",
        text: "부품 입고 대기 중\n목표 완료일 : 2026-12-20",
      });
    }
  });

  test("🔴 ① 비고가 비어 날짜 줄만 남아도 **날짜 칸이 아니라 글자 칸**이다", () => {
    const form = findPortalFormById("ICD")!;
    const row = buildPortalExportRow(
      form,
      item({ statusLabel: "수리 완료", statusNote: null, internalTargetShipmentDate: "2026-12-20" }),
      1
    );
    assert.deepEqual(noteCellAt(form, row), { kind: "text", text: "목표 완료일 : 2026-12-20" });
  });

  test("🔴 운영 글자의 공백이 어떻든 붙는다 — 「수리 대기」도 「수리대기」도", () => {
    const form = findPortalFormById("JUSUNG")!;
    for (const statusLabel of ["수리 대기", "수리대기", "출하대기", "출하 대기"]) {
      const cell = noteCellAt(
        form,
        buildPortalExportRow(
          form,
          item({ statusLabel, statusNote: null, internalTargetShipmentDate: "2026-12-20" }),
          1
        )
      );
      assert.deepEqual(cell, { kind: "text", text: "목표 완료일 : 2026-12-20" }, `${statusLabel} 에서 빠졌다`);
    }
  });

  test("🔴 ④ 앞 셋(점검대기 · 점검중 · PO대기중)에는 안 붙는다 — 비고가 있던 그대로다", () => {
    const form = findPortalFormById("INVENIA")!;
    for (const statusLabel of ["점검대기", "점검중", "PO대기중"]) {
      const row = buildPortalExportRow(
        form,
        item({ statusLabel, statusNote: "비고 한 줄", internalTargetShipmentDate: "2026-12-20" }),
        1
      );
      assert.deepEqual(noteCellAt(form, row), { kind: "text", text: "비고 한 줄" }, `${statusLabel} 에 붙었다`);
    }
  });

  test("🔴 ④ 네 상태인데 날짜가 없으면 꼬리표도 없다 — 비고가 비면 빈 칸이다", () => {
    const form = findPortalFormById("ICD")!;
    const withNote = buildPortalExportRow(
      form,
      item({ statusLabel: "수리 중", statusNote: "비고 한 줄", internalTargetShipmentDate: null }),
      1
    );
    assert.deepEqual(noteCellAt(form, withNote), { kind: "text", text: "비고 한 줄" });
    const withoutNote = buildPortalExportRow(
      form,
      item({ statusLabel: "수리 중", statusNote: null, internalTargetShipmentDate: null }),
      1
    );
    assert.deepEqual(noteCellAt(form, withoutNote), { kind: "empty" });
  });

  test("🔴 ③ 비고 말고는 한 칸도 안 바뀐다 — 날짜가 있든 없든", () => {
    for (const form of CUSTOMER_PORTAL_FORMS) {
      const base = item({ statusLabel: "수리 중", statusNote: "비고 한 줄" });
      const withDate = buildPortalExportRow(
        form,
        { ...base, internalTargetShipmentDate: "2026-12-20" },
        1
      );
      const withoutDate = buildPortalExportRow(
        form,
        { ...base, internalTargetShipmentDate: null },
        1
      );
      const noteIndex = form.columns.findIndex((column) => column.kind === "NOTE");
      withDate.forEach((cell, index) => {
        if (index === noteIndex) return;
        assert.deepEqual(cell, withoutDate[index], `${form.id} 의 ${form.columns[index].key} 칸이 달라졌다`);
      });
      // 🔵 짝 — 비고 칸은 **달라야** 한다. 안 그러면 위 반복문이 공짜로 통과한 것이다.
      assert.notDeepEqual(withDate[noteIndex], withoutDate[noteIndex], `${form.id} 의 비고가 안 바뀌었다`);
    }
  });

  test("🔴 상태를 안 정한 줄에는 붙지 않는다 — 고객 화면에 `-` 로 보이는 줄이다", () => {
    const form = findPortalFormById("ICD")!;
    const row = buildPortalExportRow(
      form,
      item({ statusLabel: null, statusNote: "비고 한 줄", internalTargetShipmentDate: "2026-12-20" }),
      1
    );
    assert.deepEqual(noteCellAt(form, row), { kind: "text", text: "비고 한 줄" });
  });

  /*
   * ⑤ 🔴 **양식을 꺼 둔 줄** — 쓰는 분이 「양식별로 선택」을 요청해 2026-12-14 에
   *    달린 스위치다. 재는 자리가 여기인 까닭: 끄는 일이 실제로 뜻을 갖는 곳이
   *    **고객사 엑셀 칸**이고, 그 칸이 되기까지의 길이 이 파일이다.
   */
  test("🔴 ⑤ 꺼 둔 양식 — 네 상태 + 날짜가 다 있어도 비고가 사람이 친 글 그대로다", () => {
    for (const form of CUSTOMER_PORTAL_FORMS) {
      const off = item({
        statusLabel: "수리 중",
        statusNote: "부품 입고 대기 중",
        internalTargetShipmentDate: "2026-12-20",
        showsInternalTargetDate: false,
      });
      assert.deepEqual(
        noteCellAt(form, buildPortalExportRow(form, off, 1)),
        { kind: "text", text: "부품 입고 대기 중" },
        `${form.id} — 껐는데 날짜가 나갔다`
      );
      // 🔵 짝 — 같은 줄을 **켜면** 달라진다. 안 그러면 이 시험은 「붙을 조건이
      //    애초에 아니어서」 통과한 것이다(상태·날짜가 맞는지까지 함께 잰다).
      assert.deepEqual(
        noteCellAt(form, buildPortalExportRow(form, { ...off, showsInternalTargetDate: true }, 1)),
        { kind: "text", text: "부품 입고 대기 중\n목표 완료일 : 2026-12-20" },
        `${form.id} — 켠 줄에 안 붙었다`
      );
    }
  });

  test("🔴 ⑤ 꺼 둔 줄은 **한 칸도** 안 바뀐다 — 비고 밖으로도 새지 않는다", () => {
    for (const form of CUSTOMER_PORTAL_FORMS) {
      const base = item({
        statusLabel: "수리 중",
        statusNote: "부품 입고 대기 중",
        internalTargetShipmentDate: "2026-12-20",
        showsInternalTargetDate: false,
      });
      // 🔴 「날짜가 아예 없는 줄」과 **통째로** 같아야 한다 — 끈다는 것은 그 값이
      //    없던 때로 돌아간다는 뜻이다.
      assert.deepEqual(
        buildPortalExportRow(form, base, 1),
        buildPortalExportRow(form, { ...base, internalTargetShipmentDate: null }, 1),
        `${form.id} — 꺼 둔 줄이 날짜 값에 따라 달라진다`
      );
    }
  });

  test("🔴 ⑤ 꺼 두면 **어느 상태에서도** 안 붙는다 — 네 상태를 하나씩 다 본다", () => {
    const form = findPortalFormById("JUSUNG")!;
    for (const statusLabel of PORTAL_TARGET_DATE_NOTE_STATUS_LABELS) {
      const off = item({
        statusLabel,
        statusNote: null,
        internalTargetShipmentDate: "2026-12-20",
        showsInternalTargetDate: false,
      });
      assert.deepEqual(
        noteCellAt(form, buildPortalExportRow(form, off, 1)),
        { kind: "empty" },
        `꺼 뒀는데 「${statusLabel}」 줄에 날짜가 나갔다`
      );
      // 🔵 짝 — 켜면 그 상태에서 실제로 붙는다(넷을 하나씩 확인하는 셈이다).
      assert.deepEqual(
        noteCellAt(form, buildPortalExportRow(form, { ...off, showsInternalTargetDate: true }, 1)),
        { kind: "text", text: "목표 완료일 : 2026-12-20" },
        `켰는데 「${statusLabel}」 줄에 안 붙었다`
      );
    }
  });
});
