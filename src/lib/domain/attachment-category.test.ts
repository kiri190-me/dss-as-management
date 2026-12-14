import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ATTACHMENT_CATEGORY_CODES,
  ATTACHMENT_OWNER_KINDS,
  DEFAULT_MALWARE_SCAN_STATUS,
  MALWARE_SCAN_STATUS_CODES,
  PRODUCT_MODEL_ONLY_CATEGORIES,
  QUOTE_ATTACHMENT_FILES_PER_SLOT,
  QUOTE_ATTACHMENT_SLOT_CATEGORIES,
  QUOTE_RETIRED_SLOT_CATEGORIES,
  REPAIR_CASE_ONLY_CATEGORIES,
  REPAIR_CASE_RETIRED_CATEGORIES,
  attachmentCategoriesForOwner,
  attachmentCategoryLabels,
  isAttachmentCategory,
  isAttachmentCategoryAllowedForOwner,
  isAttachmentCategoryAllowedForProductModelKind,
  isMalwareScanStatus,
  isProductModelOnlyCategory,
  isQuoteAttachmentSlotCategory,
  isQuoteAttachmentUploadAllowed,
  isQuoteRetiredSlotCategory,
  isRepairCaseOnlyCategory,
  isRepairCaseRetiredCategory,
  liveQuoteAttachmentInSlot,
  malwareScanStatusLabels,
  quoteAttachmentIdsDisplacedBy,
  type AttachmentCategory,
} from "./attachment-category";
import {
  ATTACHMENT_CATEGORY_CODES as DEMO_CATEGORY_CODES,
  attachmentCategoryLabels as demoCategoryLabels,
} from "./local/attachments/attachment-types";
import { attachmentCategoryEnum, malwareScanStatusEnum } from "@/lib/db/schema";

/**
 * ============================================================================
 * 이 파일이 지키려는 것 — 같은 목록이 세 곳에 있고, 어긋나면 조용히 깨진다
 * ============================================================================
 * 첨부 분류는 지금 세 군데에 적혀 있다.
 *
 *   1. 데모 화면    src/lib/domain/local/attachments/attachment-types.ts
 *   2. 도메인 기준  src/lib/domain/attachment-category.ts   (이 테스트의 대상)
 *   3. DB enum      src/lib/db/schema/attachments.ts
 *
 * 스키마 레이어는 도메인 레이어를 import 하지 않는 것이 이 저장소의 규칙이라
 * (repair-cases.ts의 billingTypeEnum 주석) 3번은 값을 복제해서 들고 있고,
 * 1번은 데모가 걷힐 때까지 그대로 남는다. 즉 **어느 한 곳만 고치는 일이
 * 실제로 가능하다.**
 *
 * 한 곳만 고쳐지면 무슨 일이 나는가: 화면이 새 분류로 업로드를 시도하는데
 * DB enum에 그 값이 없어 INSERT가 터지거나, 반대로 DB에는 있는데 화면에
 * 라벨이 없어 코드가 그대로 노출된다. 둘 다 배포하고 나서야 알게 되는 종류의
 * 고장이다. 그래서 여기서 세 목록을 **순서까지** 맞춰 본다.
 * ============================================================================
 */

// ─────────────────────────────────────────── 데모 화면 목록과 어긋나지 않는가

// SCREENSHOT(개선 요청 스크린샷, 2026-09-13)과 견적서 두 칸 SIGNED_QUOTE_PDF ·
// QUOTE_EXCEL(2026-09-15), 제품 모델 전용 셋 PARAMETER · POWER_TEST ·
// CHECKLIST(2026-09-30), 그리고 수리 건 전용 셋 PASS_SLIP(통문증, 2026-10-01) ·
// REPAIR_REQUEST(수리 의뢰서, 2026-10-19) · DATA(2026-11-26)는
// 정본과 DB enum 에만 있고 데모에는 없다 — 데모 계층은
// 손대지 않는다(attachment-category.ts 헤더의 '데모 파일과의 관계'). 그래서 아래 두
// 대조는 「정본에서 그 아홉을 뺀 것 = 데모」를 본다. 빼는 것은 그 아홉 값뿐이라, 다른
// 한 줄이라도 어긋나면 여전히 걸린다.
const DEMO_ABSENT_CATEGORIES: readonly string[] = [
  "SCREENSHOT",
  "SIGNED_QUOTE_PDF",
  "QUOTE_EXCEL",
  "PARAMETER",
  "POWER_TEST",
  "CHECKLIST",
  "PASS_SLIP",
  "REPAIR_REQUEST",
  "DATA",
];

test("분류 코드가 데모 파일 목록과 순서까지 정확히 같다 — 주인 전용 분류 셋만 빼고", () => {
  assert.deepEqual(
    ATTACHMENT_CATEGORY_CODES.filter((code) => !DEMO_ABSENT_CATEGORIES.includes(code)),
    [...DEMO_CATEGORY_CODES]
  );
  for (const code of DEMO_ABSENT_CATEGORIES) {
    assert.equal(
      (DEMO_CATEGORY_CODES as readonly string[]).includes(code),
      false,
      `데모에 ${code} 가 생겼다면 이 예외를 거둘 때다`
    );
  }
});

test("분류 라벨이 데모 파일과 글자까지 같다 — 주인 전용 분류 셋만 빼고", () => {
  // 코드만 맞추고 라벨이 갈리면 같은 파일이 화면마다 다른 이름으로 보인다.
  const labelsWithoutOwnerOnly = Object.fromEntries(
    Object.entries(attachmentCategoryLabels).filter(([code]) => !DEMO_ABSENT_CATEGORIES.includes(code))
  );
  assert.deepEqual(labelsWithoutOwnerOnly, demoCategoryLabels);
});

test("교산 문서 분류는 남아 있다", () => {
  // 폐기된 것은 '교산 승인 증빙을 첨부 대상으로 삼는 일'이지 교산과 주고받는
  // 문서 분류가 아니다. 워크플로의 교산 단계도 그대로 살아 있다 — 이 분류가
  // 사라지면 그 단계에서 받은 문서를 넣을 칸이 없어진다.
  assert.ok(ATTACHMENT_CATEGORY_CODES.includes("KYOSAN_DOCUMENT"));
  assert.equal(attachmentCategoryLabels.KYOSAN_DOCUMENT, "교산 문서");
});

// ──────────────────────────────────────────────── DB enum과 어긋나지 않는가

test("DB의 attachment_category enum이 이 목록과 순서까지 같다", () => {
  assert.deepEqual([...attachmentCategoryEnum.enumValues], [...ATTACHMENT_CATEGORY_CODES]);
});

test("DB의 attachment_malware_scan_status enum이 이 목록과 순서까지 같다", () => {
  assert.deepEqual([...malwareScanStatusEnum.enumValues], [...MALWARE_SCAN_STATUS_CODES]);
});

test("검사 상태 기본값은 DB enum에 실재하는 값이다", () => {
  assert.ok(malwareScanStatusEnum.enumValues.includes(DEFAULT_MALWARE_SCAN_STATUS));
  assert.equal(DEFAULT_MALWARE_SCAN_STATUS, "NOT_SCANNED");
});

// ───────────────────────────────────────────────────── 목록 자체의 무결성

test("분류 코드는 24종이고 중복이 없다", () => {
  // 개수를 적어 두는 이유는 **DB enum과 함께 움직이기 때문**이다. 코드에만
  // 더하고 마이그레이션을 잊으면 화면에서는 고를 수 있는데 저장할 때 서버가
  // 거절한다 — 그 어긋남이 이 줄에서 먼저 걸린다.
  //
  // 11 → 14: 수리 중·수리 후·출하 사진을 더했다(마이그레이션 0047).
  // 14 → 15: 견적서를 더했다(마이그레이션 0083).
  // 15 → 16: 스크린샷을 더했다(마이그레이션 0097 — 개선 요청 글의 화면 사진).
  // 16 → 18: 결재 견적서 PDF · 수기 견적서 엑셀을 더했다(마이그레이션 0099 — 견적서 첨부).
  // 18 → 21: 파라미터 · 통전검사 · 점검표를 더했다(2026-09-30 — 제품 모델 전용 기본 자료).
  // 21 → 22: 통문증을 더했다(마이그레이션 0109 — 주성 통문증 사진).
  // 22 → 23: 수리 의뢰서를 더했다(마이그레이션 0118 — 고객이 보내오는 의뢰 서류).
  // 23 → 24: DATA 를 더했다(마이그레이션 0134 — 연락서 폴더의 `DATA` 에 들어갈 자료).
  assert.equal(ATTACHMENT_CATEGORY_CODES.length, 24);
  assert.equal(new Set(ATTACHMENT_CATEGORY_CODES).size, 24);
});

test("스크린샷은 회로도 뒤에 있고 이름표는 「스크린샷」이다", () => {
  // 새 분류를 끝에 붙이지 않는다(아래 '기타는 언제나 목록의 맨 끝이다'). DB enum
  // 과 같은 차례인지는 위 enum 대조가 따로 본다. 스크린샷 바로 뒤는 이제 기타가
  // 아니라 견적서 두 칸이다(아래 시험).
  assert.equal(attachmentCategoryLabels.SCREENSHOT, "스크린샷");
  const index = ATTACHMENT_CATEGORY_CODES.indexOf("SCREENSHOT");
  assert.equal(ATTACHMENT_CATEGORY_CODES[index - 1], "CIRCUIT_DIAGRAM");
  assert.equal(ATTACHMENT_CATEGORY_CODES[index + 1], "SIGNED_QUOTE_PDF");
  assert.ok(attachmentCategoryEnum.enumValues.includes("SCREENSHOT"));
});

test("견적서 두 칸은 스크린샷 뒤에 결재 PDF · 엑셀 차례로 있다", () => {
  // 0099 가 둘 다 `ADD VALUE ... BEFORE 'OTHER'` 로 더한다 — DB enum 과 같은 차례인지는
  // 위 enum 대조가 따로 본다. 엑셀 바로 뒤는 이제 기타가 아니라 모델 전용 셋이다
  // (아래 시험) — 기타는 여전히 맨 끝이다.
  assert.equal(attachmentCategoryLabels.SIGNED_QUOTE_PDF, "결재 견적서 PDF");
  assert.equal(attachmentCategoryLabels.QUOTE_EXCEL, "수기 견적서 엑셀");
  const index = ATTACHMENT_CATEGORY_CODES.indexOf("SIGNED_QUOTE_PDF");
  assert.equal(ATTACHMENT_CATEGORY_CODES[index - 1], "SCREENSHOT");
  assert.equal(ATTACHMENT_CATEGORY_CODES[index + 1], "QUOTE_EXCEL");
  assert.ok(attachmentCategoryEnum.enumValues.includes("SIGNED_QUOTE_PDF"));
  assert.ok(attachmentCategoryEnum.enumValues.includes("QUOTE_EXCEL"));
});

// ─────────────────────── 모델 기본 자료 셋 (2026-09-30)

test("모델 기본 자료 셋은 수기 견적서 엑셀 뒤·기타 앞에 파라미터 · 통전검사 · 점검표 차례로 있다", () => {
  // 사용자가 말한 차례 그대로다(파라미터 · 통전검사 · 점검표). 화면의 고르는 차례가
  // 이 배열 순서이므로 자리가 곧 사람이 보는 목록의 자리다. DB enum 과 같은 차례인지는
  // 위 enum 대조가 따로 본다 — `ADD VALUE ... BEFORE 'OTHER'` 셋으로 들어간다.
  assert.equal(attachmentCategoryLabels.PARAMETER, "파라미터");
  assert.equal(attachmentCategoryLabels.POWER_TEST, "통전검사");
  assert.equal(attachmentCategoryLabels.CHECKLIST, "점검표");
  const index = ATTACHMENT_CATEGORY_CODES.indexOf("PARAMETER");
  assert.equal(ATTACHMENT_CATEGORY_CODES[index - 1], "QUOTE_EXCEL");
  assert.equal(ATTACHMENT_CATEGORY_CODES[index + 1], "POWER_TEST");
  assert.equal(ATTACHMENT_CATEGORY_CODES[index + 2], "CHECKLIST");
  // 점검표 바로 뒤는 2026-10-01 부터 기타가 아니라 통문증이다(아래 시험). 기타는
  // 여전히 맨 끝이고, 그것은 '기타는 언제나 목록의 맨 끝이다' 가 따로 못박는다.
  assert.equal(ATTACHMENT_CATEGORY_CODES[index + 3], "PASS_SLIP");
  // 자리는 셋이 나란하다 — 주인이 갈리는 것과 목록의 차례는 다른 이야기다.
  for (const code of ["PARAMETER", "POWER_TEST", "CHECKLIST"] as const) {
    assert.ok(attachmentCategoryEnum.enumValues.includes(code), `DB enum 에 ${code} 가 없다`);
  }
});

test("🔴 파라미터 · 통전검사는 제품 모델에만 붙는다 — 수리 건 「파일관리」에는 나오지 않는다", () => {
  // 사용자가 명시적으로 가른 것이다(2026-09-30): "이건 각 모델들에 따른 기본 자료고,
  // [파일관리]에 입력되는 자료가 아니야." 화면의 선택지도 올리기 통로의 거절도
  // createAttachmentRecord 의 마지막 방어선도 전부 이 함수 하나를 본다.
  //
  // 🔴 **둘이다 — 점검표는 여기 없다.** 같은 날 사용자가 점검표만 정정해 수리 건에도
  // 열었다(아래 시험). 셋으로 되돌리면 수리 건 파일 탭에서 점검표가 사라진다.
  assert.deepEqual([...PRODUCT_MODEL_ONLY_CATEGORIES], ["PARAMETER", "POWER_TEST"]);
  for (const code of PRODUCT_MODEL_ONLY_CATEGORIES) {
    assert.equal(isProductModelOnlyCategory(code), true, code);
    assert.equal(isAttachmentCategoryAllowedForOwner(code, "PRODUCT_MODEL"), true, code);
    assert.equal(isAttachmentCategoryAllowedForOwner(code, "REPAIR_CASE"), false, `${code} 가 수리 건에 열렸다`);
    assert.equal(isAttachmentCategoryAllowedForOwner(code, "QUOTE"), false, `${code} 가 견적서에 열렸다`);
  }
  assert.equal(isProductModelOnlyCategory("CHECKLIST"), false, "점검표가 모델 전용으로 되돌아갔다");

  // 화면이 그대로 map 하는 목록에서도 갈린다 — 한쪽에만 있으면 화면과 서버가 갈라진다.
  const repairCaseChoices = attachmentCategoriesForOwner("REPAIR_CASE");
  const productModelChoices = attachmentCategoriesForOwner("PRODUCT_MODEL");
  for (const code of PRODUCT_MODEL_ONLY_CATEGORIES) {
    assert.equal(repairCaseChoices.includes(code), false, `수리 건 선택지에 ${code} 가 있다`);
    assert.equal(productModelChoices.includes(code), true, `모델 선택지에 ${code} 가 없다`);
  }
  // 🔴 **2026-12-10 에 이쪽이 둘에서 일곱이 됐다.** 그날 수리 건 파일 탭에서 다섯을
  // 거두면서(REPAIR_CASE_RETIRED_CATEGORIES — 견적서 · 오실로스코프 데이터 · 로그 파일 ·
  // 펌웨어 · 회로도) 그 다섯도 「모델에만 있는 것」이 됐다. **뜻은 다르다** — 앞의 다섯은
  // 수리 건에서 **쓰지 않기로 해 거둔** 것이고, 뒤의 둘은 모델마다 한 벌 두는 **기본
  // 자료**라 수리 건에 애초에 붙지 않는 것이다. 그래서 목록도 둘로 나뉘어 있고, 이 줄은
  // 「모델에만 있는 것」의 **합**을 잰다. 차례는 ATTACHMENT_CATEGORY_CODES 의 차례다.
  assert.deepEqual(productModelChoices.filter((code) => !repairCaseChoices.includes(code)), [
    "QUOTE",
    "OSCILLOSCOPE_DATA",
    "LOG_FILE",
    "FIRMWARE",
    "CIRCUIT_DIAGRAM",
    "PARAMETER",
    "POWER_TEST",
  ]);
  // 반대 방향은 2026-10-01 에 비지 않게 됐다 — 수리 건 전용 통문증이 생겼다(아래 시험).
  // 2026-10-19 수리 의뢰서가 둘째로, 2026-11-26 DATA 가 셋째로 들어왔다. 빈 배열로
  // 두면 그 셋이 모델 화면에 새어 나가도 여기서 안 걸린다.
  assert.deepEqual(repairCaseChoices.filter((code) => !productModelChoices.includes(code)), [
    "PASS_SLIP",
    "REPAIR_REQUEST",
    "DATA",
  ]);
});

test("🔴 점검표는 두 주인 모두에 붙는다 — 모델은 빈 양식, 수리 건은 채워 인쇄한 기록", () => {
  // 2026-09-30 사용자 정정: "수리건 상세의 [파일관리]에도 점검표 항목은 있었으면
  // 좋겠어. 이건 실제로 인쇄한 점검표를 기록차원에서 올려놓는 자리야."
  //
  // 🔴 이 시험이 그 뜻을 지킨다. 앞선 시험이 「모델 전용 셋」을 못박고 있었으므로,
  // 그것만 고치고 이것을 안 두면 다음 사람이 점검표를 도로 모델 전용으로 옮겨도
  // 아무 시험도 깨지지 않는다.
  assert.equal(attachmentCategoryLabels.CHECKLIST, "점검표");
  assert.equal(isAttachmentCategoryAllowedForOwner("CHECKLIST", "PRODUCT_MODEL"), true);
  assert.equal(isAttachmentCategoryAllowedForOwner("CHECKLIST", "REPAIR_CASE"), true);
  // 견적서에는 여전히 안 붙는다 — 거기 붙는 것은 결재 PDF · 수기 엑셀 두 칸뿐이다.
  assert.equal(isAttachmentCategoryAllowedForOwner("CHECKLIST", "QUOTE"), false);

  // 두 화면의 선택지에 **모두** 나온다 — 화면은 이 목록을 그대로 map 한다.
  assert.ok(attachmentCategoriesForOwner("REPAIR_CASE").includes("CHECKLIST"), "수리 건 선택지에 점검표가 없다");
  assert.ok(attachmentCategoriesForOwner("PRODUCT_MODEL").includes("CHECKLIST"), "모델 선택지에 점검표가 없다");
  // 두 목록에서 자리(차례)도 목록 맨 끝 쪽 그대로다. 2026-10-01 통문증(수리 건 전용)이
  // 점검표와 기타 사이에 들어오면서 **수리 건에서만** 점검표 바로 뒤가 기타가 아니게
  // 됐고, 2026-10-19 수리 의뢰서가, 2026-11-26 DATA 가 그 뒤에 한 칸씩 더 붙었다 —
  // 모델 쪽은 그 셋이 걸러지므로 점검표 다음이 그대로 기타다. 자리를 느슨하게
  // 보지 않고 주인마다 끝 꼬리를 통째로 못박는다.
  assert.deepEqual(attachmentCategoriesForOwner("REPAIR_CASE").slice(-5), [
    "CHECKLIST",
    "PASS_SLIP",
    "REPAIR_REQUEST",
    "DATA",
    "OTHER",
  ]);
  assert.deepEqual(attachmentCategoriesForOwner("PRODUCT_MODEL").slice(-2), ["CHECKLIST", "OTHER"]);
});

// ─────────────────────── 통문증 (2026-10-01)

test("통문증은 점검표 뒤·기타 앞에 있고 이름표는 「통문증」이다", () => {
  // 새 분류를 끝에 붙이지 않는다(아래 '기타는 언제나 목록의 맨 끝이다'). 0109 가
  // `ADD VALUE ... BEFORE 'OTHER'` 로 더한다 — DB enum 과 같은 차례인지는 위 enum
  // 대조가 따로 본다. 화면의 고르는 차례가 이 배열 순서이므로 자리가 곧 사람이 보는
  // 목록의 자리다.
  assert.equal(attachmentCategoryLabels.PASS_SLIP, "통문증");
  const index = ATTACHMENT_CATEGORY_CODES.indexOf("PASS_SLIP");
  assert.equal(ATTACHMENT_CATEGORY_CODES[index - 1], "CHECKLIST");
  // 통문증 바로 뒤는 2026-10-19 부터 기타가 아니라 수리 의뢰서다(아래 시험). 기타는
  // 여전히 맨 끝이고, 그것은 '기타는 언제나 목록의 맨 끝이다' 가 따로 못박는다.
  assert.equal(ATTACHMENT_CATEGORY_CODES[index + 1], "REPAIR_REQUEST");
  assert.ok(attachmentCategoryEnum.enumValues.includes("PASS_SLIP"));
});

test("🔴 통문증은 수리 건에만 붙는다 — 제품 모델 · 견적서에는 나오지 않는다", () => {
  // 고객사 주성엔지니어링이 발행하는 반출·환입 서류이고 **그 장비와 함께 그 건으로**
  // 들어온다(2026-10-01 사용자). 모델마다 한 벌 두는 기본 자료가 아니고, 견적서에 붙는
  // 결재 PDF · 수기 엑셀 두 칸과도 무관하다. 화면의 선택지도 올리기 통로의 거절도
  // createAttachmentRecord 의 마지막 방어선도 전부 이 함수 하나를 본다.
  //
  // 🔴 **여기서 가리는 것은 주인(수리 건)이지 고객사가 아니다.** 주성 통문증이
  // 대표적일 뿐 다른 고객사도 통문증을 쓴다(2026-10-01 사용자) — 그래서 아래 단언은
  // 고객사를 묻지 않고 **모든 수리 건**에 대해 참이어야 한다. 주성에만 해당하는 것은
  // 통문번호를 읽어 고객 안내 표에 채우는 일이고, 그것은 다음 조각의 일이다.
  //
  // 🔴 이 자리(REPAIR_CASE_ONLY_CATEGORIES)는 통문증 때문에 새로 생겼다 — 그 전에는
  // 「제품 모델 전용」과 「견적서 전용」만 있었다. 목록을 못박아 두면 다음 사람이 그 자리를
  // 거두거나 통문증을 거기서 빼도 여기서 걸린다. 2026-10-19 수리 의뢰서가 둘째로,
  // 2026-11-26 DATA 가 셋째로 들어왔다(아래 시험) — 차례도 목록에 적힌 그대로 본다.
  assert.deepEqual([...REPAIR_CASE_ONLY_CATEGORIES], ["PASS_SLIP", "REPAIR_REQUEST", "DATA"]);
  assert.equal(isRepairCaseOnlyCategory("PASS_SLIP"), true);
  assert.equal(isAttachmentCategoryAllowedForOwner("PASS_SLIP", "REPAIR_CASE"), true);
  assert.equal(isAttachmentCategoryAllowedForOwner("PASS_SLIP", "PRODUCT_MODEL"), false, "통문증이 모델에 열렸다");
  assert.equal(isAttachmentCategoryAllowedForOwner("PASS_SLIP", "QUOTE"), false, "통문증이 견적서에 열렸다");
  // 다른 분류가 수리 건 전용으로 끌려 들어가지 않았다 — 두 전용 목록은 서로 겹치지 않는다.
  assert.equal(isRepairCaseOnlyCategory("CHECKLIST"), false);
  assert.equal(isRepairCaseOnlyCategory("OTHER"), false);
  assert.equal(isProductModelOnlyCategory("PASS_SLIP"), false);
  assert.equal(isQuoteAttachmentSlotCategory("PASS_SLIP"), false);

  // 화면이 그대로 map 하는 목록에서도 갈린다 — 한쪽에만 있으면 화면과 서버가 갈라진다.
  assert.ok(attachmentCategoriesForOwner("REPAIR_CASE").includes("PASS_SLIP"), "수리 건 선택지에 통문증이 없다");
  assert.equal(attachmentCategoriesForOwner("PRODUCT_MODEL").includes("PASS_SLIP"), false);
  assert.equal(attachmentCategoriesForOwner("QUOTE").includes("PASS_SLIP"), false);
});

// ─────────────────────── 수리 의뢰서 (2026-10-19)

test("수리 의뢰서는 통문증 뒤·기타 앞에 있고 이름표는 「수리 의뢰서」다", () => {
  // 새 분류를 끝에 붙이지 않는다(아래 '기타는 언제나 목록의 맨 끝이다'). 0118 이
  // `ADD VALUE ... BEFORE 'OTHER'` 로 더한다 — DB enum 과 같은 차례인지는 위 enum
  // 대조가 따로 본다. 화면의 고르는 차례가 이 배열 순서이므로 자리가 곧 사람이 보는
  // 목록의 자리다.
  assert.equal(attachmentCategoryLabels.REPAIR_REQUEST, "수리 의뢰서");
  const index = ATTACHMENT_CATEGORY_CODES.indexOf("REPAIR_REQUEST");
  assert.equal(ATTACHMENT_CATEGORY_CODES[index - 1], "PASS_SLIP");
  // 수리 의뢰서 바로 뒤는 2026-11-26 부터 기타가 아니라 DATA 다(아래 시험). 기타는
  // 여전히 맨 끝이고, 그것은 '기타는 언제나 목록의 맨 끝이다' 가 따로 못박는다.
  assert.equal(ATTACHMENT_CATEGORY_CODES[index + 1], "DATA");
  assert.ok(attachmentCategoryEnum.enumValues.includes("REPAIR_REQUEST"));
});

test("🔴 수리 의뢰서(REPAIR_REQUEST)는 수리 보고서(REPAIR_REPORT)와 다른 분류다", () => {
  // 🔴 코드가 닮아 한쪽을 다른 쪽으로 고치거나 둘을 하나로 합치기 쉽다. 둘은 서류가
  // 오가는 **방향이 반대**다:
  //   · REPAIR_REPORT  = 수리를 마치고 **우리가 만들어 고객에게 보내는** 문서
  //   · REPAIR_REQUEST = 수리를 맡기며 **고객이 보내오는** 문서
  // 그래서 주인도 다르다 — 수리 보고서는 제품 모델에도 붙고, 수리 의뢰서는 접수 건
  // 전용이다. 수리 보고서를 REPAIR_CASE_ONLY_CATEGORIES 에 끌어 넣으면 제품 모델
  // 파일 화면에서 수리 보고서가 조용히 사라진다 — 이 시험이 그것을 잡는다.
  assert.notEqual(attachmentCategoryLabels.REPAIR_REQUEST, attachmentCategoryLabels.REPAIR_REPORT);
  assert.equal(attachmentCategoryLabels.REPAIR_REPORT, "수리 보고서");
  assert.ok(ATTACHMENT_CATEGORY_CODES.includes("REPAIR_REPORT"), "수리 보고서가 수리 의뢰서로 둔갑했다");
  assert.ok(attachmentCategoryEnum.enumValues.includes("REPAIR_REPORT"));
  // 수리 보고서는 전용 목록 어디에도 없다 — 접수 건 · 제품 모델 둘 다에 붙는다.
  assert.equal(isRepairCaseOnlyCategory("REPAIR_REPORT"), false, "수리 보고서가 접수 건 전용이 됐다");
  assert.equal(isAttachmentCategoryAllowedForOwner("REPAIR_REPORT", "REPAIR_CASE"), true);
  assert.equal(isAttachmentCategoryAllowedForOwner("REPAIR_REPORT", "PRODUCT_MODEL"), true);
  // 자리도 멀다 — 수리 보고서는 목록 앞쪽(견적서 앞)이고 수리 의뢰서는 기타 바로 앞이다.
  assert.ok(
    ATTACHMENT_CATEGORY_CODES.indexOf("REPAIR_REPORT") < ATTACHMENT_CATEGORY_CODES.indexOf("REPAIR_REQUEST")
  );
});

test("🔴 수리 의뢰서는 수리 건에만 붙는다 — 제품 모델 · 종류 서류함 · 견적서에는 나오지 않는다", () => {
  // 고객이 수리를 맡기며 **그 건과 함께** 보내오는 서류다(2026-10-19 사용자). 모델마다
  // 한 벌 두는 기본 자료가 아니고, 견적서에 붙는 결재 PDF · 수기 엑셀 두 칸과도 무관하다.
  // 화면의 선택지도 올리기 통로의 거절도 createAttachmentRecord 의 마지막 방어선도
  // 전부 isAttachmentCategoryAllowedForOwner 하나를 본다.
  assert.equal(isRepairCaseOnlyCategory("REPAIR_REQUEST"), true);
  assert.equal(isAttachmentCategoryAllowedForOwner("REPAIR_REQUEST", "REPAIR_CASE"), true);
  assert.equal(
    isAttachmentCategoryAllowedForOwner("REPAIR_REQUEST", "PRODUCT_MODEL"),
    false,
    "수리 의뢰서가 모델에 열렸다"
  );
  assert.equal(
    isAttachmentCategoryAllowedForOwner("REPAIR_REQUEST", "QUOTE"),
    false,
    "수리 의뢰서가 견적서에 열렸다"
  );
  // 다른 전용 목록에 끌려 들어가지 않았다 — 셋은 서로 겹치지 않는다.
  assert.equal(isProductModelOnlyCategory("REPAIR_REQUEST"), false);
  assert.equal(isQuoteAttachmentSlotCategory("REPAIR_REQUEST"), false);

  // 화면이 그대로 map 하는 목록에서도 갈린다 — 한쪽에만 있으면 화면과 서버가 갈라진다.
  assert.ok(
    attachmentCategoriesForOwner("REPAIR_CASE").includes("REPAIR_REQUEST"),
    "수리 건 선택지에 수리 의뢰서가 없다"
  );
  assert.equal(attachmentCategoriesForOwner("PRODUCT_MODEL").includes("REPAIR_REQUEST"), false);
  assert.equal(attachmentCategoriesForOwner("QUOTE").includes("REPAIR_REQUEST"), false);
});

// ─────────────────────── DATA (2026-11-26)

test("DATA 는 수리 의뢰서 뒤·기타 앞에 있고 이름표는 **글자 그대로 `DATA`** 다", () => {
  // 새 분류를 끝에 붙이지 않는다(아래 '기타는 언제나 목록의 맨 끝이다'). 0134 가
  // `ADD VALUE ... BEFORE 'OTHER'` 로 더한다 — DB enum 과 같은 차례인지는 위 enum
  // 대조가 따로 본다. 화면의 고르는 차례가 이 배열 순서이므로 자리가 곧 사람이 보는
  // 목록의 자리다.
  //
  // 🔴 **이름표가 한글이 아닌 유일한 분류다.** 그 글자가 그대로 연락서 폴더의 하위
  // 폴더 이름이 되어야 하고(contact-folder-naming.ts 의 contactFolderCategoryFolderName),
  // 거기에는 [DATA에 저장] 단추가 쓰는 `DATA` 폴더가 이미 있다. 둘이 같은 폴더를
  // 가리킨다는 사실은 storage/contact-folder-subfolders.test.ts 가 **디스크로** 재고,
  // 여기서는 글자 하나를 못 박는다 — 「다른 분류처럼 한글로」 옮기면 여기서 걸린다.
  assert.equal(attachmentCategoryLabels.DATA, "DATA");
  assert.equal(/^[A-Z]+$/.test(attachmentCategoryLabels.DATA), true, "이름표가 영문 대문자가 아니다");
  assert.equal(/[[\]]/.test(attachmentCategoryLabels.DATA), false, "이름표에 대괄호가 들어갔다");
  const index = ATTACHMENT_CATEGORY_CODES.indexOf("DATA");
  assert.ok(index > 0, "DATA 가 목록에 없다");
  assert.equal(ATTACHMENT_CATEGORY_CODES[index - 1], "REPAIR_REQUEST");
  assert.equal(ATTACHMENT_CATEGORY_CODES[index + 1], "OTHER");
  assert.ok(attachmentCategoryEnum.enumValues.includes("DATA"));
});

test("🔴 DATA 는 수리 건에만 붙는다 — 제품 모델 · 종류 서류함 · 견적서에는 나오지 않는다", () => {
  // 사용자가 수리 건 상세의 [파일관리]에서 쓰겠다고 한 분류다(2026-11-26). 주인을
  // 가리는 까닭은 앞의 둘(통문증 · 수리 의뢰서)과 결이 조금 다르다 — **가리킬 폴더가
  // 그 건에만 있어서**다. 연락서 폴더는 수리 건마다 하나씩 있는 자리이고, 제품 모델 ·
  // 종류 서류함 · 견적서에는 그런 폴더가 없다. 거기서 고를 수 있게 두면 갈 곳 없는
  // 선택지가 된다.
  assert.equal(isRepairCaseOnlyCategory("DATA"), true);
  assert.equal(isAttachmentCategoryAllowedForOwner("DATA", "REPAIR_CASE"), true);
  assert.equal(isAttachmentCategoryAllowedForOwner("DATA", "PRODUCT_MODEL"), false, "DATA 가 모델에 열렸다");
  assert.equal(isAttachmentCategoryAllowedForOwner("DATA", "QUOTE"), false, "DATA 가 견적서에 열렸다");
  // 다른 전용 목록에 끌려 들어가지 않았다 — 셋은 서로 겹치지 않는다.
  assert.equal(isProductModelOnlyCategory("DATA"), false);
  assert.equal(isQuoteAttachmentSlotCategory("DATA"), false);

  // 화면이 그대로 map 하는 목록에서도 갈린다 — 한쪽에만 있으면 화면과 서버가 갈라진다.
  assert.ok(attachmentCategoriesForOwner("REPAIR_CASE").includes("DATA"), "수리 건 선택지에 DATA 가 없다");
  assert.equal(attachmentCategoriesForOwner("PRODUCT_MODEL").includes("DATA"), false);
  assert.equal(attachmentCategoriesForOwner("QUOTE").includes("DATA"), false);
});

test("🔴 DATA 를 더하면서 **다른 분류의 이름표는 한 글자도 안 바뀌었다**", () => {
  // 🔴 이름표가 곧 공유폴더의 분류 폴더 이름이다 — 하나라도 글자가 바뀌면 운영에 이미
  // 쌓인 폴더와 갈라지고(옛 폴더는 남은 채 새 폴더가 하나 더 선다), 그 어긋남은 오류
  // 없이 탐색기에서만 드러난다. 그래서 DATA 를 뺀 스물셋을 **글자로 다시 적어** 맞댄다
  // (모듈을 그대로 베끼면 둘 다 틀려도 통과한다).
  const beforeData: Record<string, string> = {
    INTAKE_PHOTO: "인수 사진",
    EXTERNAL_CONDITION: "외관 상태",
    IN_REPAIR: "수리 중",
    AFTER_REPAIR: "수리 후",
    SHIPMENT_PHOTO: "출하 사진",
    INSPECTION_REPORT: "검사 보고서",
    REPAIR_REPORT: "수리 보고서",
    QUOTE: "견적서",
    KYOSAN_DOCUMENT: "교산 문서",
    CUSTOMER_DOCUMENT: "고객사 문서",
    OSCILLOSCOPE_DATA: "오실로스코프 데이터",
    LOG_FILE: "로그 파일",
    FIRMWARE: "펌웨어",
    CIRCUIT_DIAGRAM: "회로도",
    SCREENSHOT: "스크린샷",
    SIGNED_QUOTE_PDF: "결재 견적서 PDF",
    QUOTE_EXCEL: "수기 견적서 엑셀",
    PARAMETER: "파라미터",
    POWER_TEST: "통전검사",
    CHECKLIST: "점검표",
    PASS_SLIP: "통문증",
    REPAIR_REQUEST: "수리 의뢰서",
    OTHER: "기타",
  };
  // 표본이 비어 공짜로 통과하지 않게, 먼저 「무엇을 재는가」를 못 박는다.
  assert.equal(Object.keys(beforeData).length, 23, "맞댈 표본이 스물셋이 아니다");
  assert.equal(Object.keys(beforeData).length + 1, ATTACHMENT_CATEGORY_CODES.length);
  for (const [code, label] of Object.entries(beforeData)) {
    assert.equal(attachmentCategoryLabels[code as AttachmentCategory], label, `${code} 의 이름표가 바뀌었다`);
  }
});

test("「통전검사」 코드는 이 저장소가 이미 쓰는 말이다 — POWER_TEST", () => {
  // 새 말을 만들지 않았다. xlsx/oh-quote-template.ts 가 POWER_TEST 의 이름표를
  // 「통전검사」로 적고, quote_work_scope_section · repair_labor_scope 두 DB enum 도
  // 통전을 POWER_TEST 로 적는다. 여기만 다른 낱말을 쓰면 같은 것을 두 이름으로
  // 부르는 저장소가 된다.
  assert.ok((ATTACHMENT_CATEGORY_CODES as readonly string[]).includes("POWER_TEST"));
  assert.equal(attachmentCategoryLabels.POWER_TEST, "통전검사");
});

test("업무 순서대로 늘어놓는다 — 화면의 고르는 차례가 이 순서다", () => {
  // 인수 → 외관 → 수리 중 → 수리 후 → 출하. 현장에서 사진을 찍는 순서와 같아야
  // 목록에서 찾을 때 헤매지 않는다.
  const photos = ATTACHMENT_CATEGORY_CODES.filter((code) =>
    ["INTAKE_PHOTO", "EXTERNAL_CONDITION", "IN_REPAIR", "AFTER_REPAIR", "SHIPMENT_PHOTO"].includes(code)
  );
  assert.deepEqual(photos, [
    "INTAKE_PHOTO",
    "EXTERNAL_CONDITION",
    "IN_REPAIR",
    "AFTER_REPAIR",
    "SHIPMENT_PHOTO",
  ]);
});

test("검사 보고서는 이름표만 바뀌었다 — 코드는 여전히 INSPECTION_REPORT다", () => {
  // 이름표가 '점검 보고서'에서 '검사 보고서'로 바뀌었다. 바뀐 것은 사람이 보는
  // 글자뿐이고, **코드를 함께 바꾸면 이미 올라간 파일들이 깨진다** — attachments
  // 표의 category 컬럼에 'INSPECTION_REPORT' 가 그대로 적혀 있고, DB enum 에서
  // 그 값을 없애는 순간 그 행들은 어느 분류에도 속하지 않게 된다. 이름표를
  // 고치려다 코드까지 손대는 일을 이 줄이 막는다.
  assert.ok(ATTACHMENT_CATEGORY_CODES.includes("INSPECTION_REPORT"));
  assert.ok(attachmentCategoryEnum.enumValues.includes("INSPECTION_REPORT"));
  assert.equal(attachmentCategoryLabels.INSPECTION_REPORT, "검사 보고서");
});

test("견적서는 수리 보고서 뒤·교산 문서 앞에 있다", () => {
  // 우리가 만들어 고객에게 보내는 문서끼리 모은 자리다. 화면의 고르는 차례가
  // 이 배열 순서 그대로라(AttachmentFilters·ProductModelFilesSection 이 map 한다),
  // 자리가 곧 사용자가 보는 목록의 자리다.
  assert.ok(ATTACHMENT_CATEGORY_CODES.includes("QUOTE"));
  assert.equal(attachmentCategoryLabels.QUOTE, "견적서");
  const quoteIndex = ATTACHMENT_CATEGORY_CODES.indexOf("QUOTE");
  assert.equal(ATTACHMENT_CATEGORY_CODES[quoteIndex - 1], "REPAIR_REPORT");
  assert.equal(ATTACHMENT_CATEGORY_CODES[quoteIndex + 1], "KYOSAN_DOCUMENT");
});

test("기타는 언제나 목록의 맨 끝이다", () => {
  // 사람이 목록을 훑을 때의 관례다 — '기타'가 가운데 있으면 그 뒤의 분류들은
  // 사실상 읽히지 않는다. 새 분류를 더할 때 끝에 붙이지 않도록 못 박는다.
  assert.equal(ATTACHMENT_CATEGORY_CODES[ATTACHMENT_CATEGORY_CODES.length - 1], "OTHER");
});

test("모든 분류에 한국어 라벨이 있다", () => {
  for (const code of ATTACHMENT_CATEGORY_CODES) {
    assert.ok(attachmentCategoryLabels[code]?.trim().length > 0, `${code}에 라벨이 없다`);
  }
  assert.equal(Object.keys(attachmentCategoryLabels).length, ATTACHMENT_CATEGORY_CODES.length);
});

test("모든 검사 상태에 한국어 라벨이 있다", () => {
  for (const code of MALWARE_SCAN_STATUS_CODES) {
    assert.ok(malwareScanStatusLabels[code]?.trim().length > 0, `${code}에 라벨이 없다`);
  }
  assert.equal(Object.keys(malwareScanStatusLabels).length, MALWARE_SCAN_STATUS_CODES.length);
});

// ─────────────────────────────────────────────────────────── 좁히기 함수

test("목록에 없는 값은 분류로 인정되지 않는다", () => {
  assert.equal(isAttachmentCategory("INTAKE_PHOTO"), true);
  assert.equal(isAttachmentCategory("SHIPMENT_APPROVAL_EVIDENCE"), false);
  assert.equal(isAttachmentCategory("intake_photo"), false);
  assert.equal(isAttachmentCategory(""), false);
});

// ─────────────────────────────────── 분류와 주인의 짝 (2026-09-13)

test("주인 종류는 셋이다 — 첨부 표의 세 주인 칸(접수 건 · 제품 모델 · 견적서)", () => {
  assert.deepEqual([...ATTACHMENT_OWNER_KINDS], ["REPAIR_CASE", "PRODUCT_MODEL", "QUOTE"]);
});

test("스크린샷은 어느 주인에도 붙지 않는다 — 값은 남기고 새로 들어올 길만 막는다", () => {
  // 값을 목록에서 빼지 않는 것은 DB enum(attachment_category)과 이미 그 값으로
  // 저장된 행 때문이다(attachment-category.ts 의 OWNERLESS_ATTACHMENT_CATEGORIES).
  assert.ok((ATTACHMENT_CATEGORY_CODES as readonly string[]).includes("SCREENSHOT"));
  for (const owner of ATTACHMENT_OWNER_KINDS) {
    assert.equal(isAttachmentCategoryAllowedForOwner("SCREENSHOT", owner), false, owner);
  }
});

test("접수 건 · 제품 모델의 선택지는 정해진 것만 빠진 목록이다 — 차례는 그대로", () => {
  // 화면(FilesScreen · ProductModelFilesSection)이 이 목록을 그대로 map 한다. 차례가
  // 바뀌면 사람이 보는 고르는 차례가 바뀐다.
  //
  // 빼는 것은 주인 없는 스크린샷과 견적서 두 칸 — 그리고 접수 건에서는 모델 전용
  // 둘과 **2026-12-10 에 거둔 다섯**이, 제품 모델에서는 수리 건 전용 셋이 더 빠진다
  // (2026-09-30 · 2026-10-01 · 2026-10-19 · 2026-11-26 · 2026-12-10).
  const ownerless = ["SCREENSHOT", "SIGNED_QUOTE_PDF", "QUOTE_EXCEL"];
  // 🔴 **둘이다** — 점검표는 수리 건에도 붙으므로 여기 없다(2026-09-30 정정).
  const modelOnly = ["PARAMETER", "POWER_TEST"];
  // 2026-10-01 — 반대쪽이 생겼다. 통문증은 수리 건에만 붙으므로 **모델 쪽에서** 빠진다.
  // 2026-10-19 수리 의뢰서가 둘째로, 2026-11-26 DATA 가 셋째로 들어왔다 — 이제
  // 수리 건 전용이 **셋**이고 모델 전용이 둘이라 **양쪽 수가 같지 않다.**
  const repairCaseOnly = ["PASS_SLIP", "REPAIR_REQUEST", "DATA"];
  // 🔴 2026-12-10 — 넷째 갈래다. 수리 건에서 **거둔** 다섯이고, 모델 쪽에는 그대로
  // 남으므로 위 modelOnly 와 **합치지 말 것**(둘은 까닭이 다르다 —
  // attachment-category.ts 의 REPAIR_CASE_RETIRED_CATEGORIES 머리말).
  const retiredFromRepairCase = ["QUOTE", "OSCILLOSCOPE_DATA", "LOG_FILE", "FIRMWARE", "CIRCUIT_DIAGRAM"];

  const shared = ATTACHMENT_CATEGORY_CODES.filter((code) => !ownerless.includes(code));
  const productModelExpected = shared.filter((code) => !repairCaseOnly.includes(code));
  const repairCaseExpected = shared.filter(
    (code) => !modelOnly.includes(code) && !retiredFromRepairCase.includes(code)
  );
  // 주인 없는 셋 + 그 주인에서 빠지는 것 — 모델은 3 + 3, 수리 건은 3 + 2 + 5 다.
  assert.equal(productModelExpected.length, ATTACHMENT_CATEGORY_CODES.length - 6);
  assert.equal(repairCaseExpected.length, ATTACHMENT_CATEGORY_CODES.length - 10);
  assert.deepEqual(attachmentCategoriesForOwner("REPAIR_CASE"), repairCaseExpected);
  assert.deepEqual(attachmentCategoriesForOwner("PRODUCT_MODEL"), productModelExpected);
  // 🔴 **2026-12-10 에 뒤집힌 두 줄이다.** 여기에는 「수리 건 파일 탭의 「견적서」(QUOTE)
  // 분류는 그대로 남는다 — 견적서 주인 전용 두 칸과 다른 것이다」가 적혀 있었고, 그날
  // 사용자가 그 분류를 수리 건에서 거두면서 **사실이 반대가 됐다.** 지우지 않고 같은
  // 강도로 뒤집어 둔다 — 초록 ✔ 옆의 글은 의심받지 않아서, 옛 설계가 적힌 채로 두면
  // 다음 사람이 그것을 믿고 되돌린다.
  //
  // 🔴 **두 줄이 한 짝이다** — 수리 건에서 빠진 것과 모델에 남은 것을 함께 재지 않으면
  // 둘 다에서 사라져도 이 시험이 통과한다(모델 쪽 회로도 자료가 그렇게 끊긴다).
  assert.equal(
    attachmentCategoriesForOwner("REPAIR_CASE").includes("QUOTE"),
    false,
    "견적서 분류가 수리 건 선택지로 돌아왔다"
  );
  assert.ok(attachmentCategoriesForOwner("PRODUCT_MODEL").includes("QUOTE"), "견적서 분류가 모델에서도 사라졌다");
  // 기타는 여전히 맨 끝이다.
  assert.equal(attachmentCategoriesForOwner("REPAIR_CASE").at(-1), "OTHER");
});

// ─────────────────────── 수리 건에서 거둔 다섯 (2026-12-10 개선요청)

test("🔴 거둔 다섯은 **수리 건에서만** 빠진다 — 제품 모델 · 종류 서류함에는 그대로 있다", () => {
  // 2026-12-10 사용자: 수리 건 상세 [파일관리]의 분류에서 견적서 · 오실로스코프 데이터 ·
  // 로그 파일 · 펌웨어 · 회로도 다섯을 뺀다. **목록에서만** 뺀 것이라 값도 DB enum 도
  // 이미 그 분류로 올라간 파일도 그대로다 — 스크린샷을 거둘 때 쓴 방법과 같다.
  //
  // 🔵 표본이 비어 공짜로 통과하지 않게 **무엇을 재는지부터** 못 박는다 — 다섯이고,
  //    차례는 전체 분류 목록의 차례다(목록이 비면 아래 되풀이가 한 번도 안 돈다).
  assert.deepEqual([...REPAIR_CASE_RETIRED_CATEGORIES], [
    "QUOTE",
    "OSCILLOSCOPE_DATA",
    "LOG_FILE",
    "FIRMWARE",
    "CIRCUIT_DIAGRAM",
  ]);
  assert.equal(REPAIR_CASE_RETIRED_CATEGORIES.length, 5);

  for (const code of REPAIR_CASE_RETIRED_CATEGORIES) {
    assert.equal(isRepairCaseRetiredCategory(code), true, code);
    // 🔴 **한 줄에서 양쪽을 잰다** — 수리 건에서 빠지고 제품 모델에는 남는다. 한쪽만
    //    재면 둘 다에서 빠져도 통과하고, 그러면 모델에 붙어 있는 회로도 자료(2026-12-10
    //    조사: 7건 · 살아 있는 것 4건)에 닿을 길이 없어진다.
    assert.equal(isAttachmentCategoryAllowedForOwner(code, "REPAIR_CASE"), false, `${code} 가 수리 건에 남아 있다`);
    assert.equal(isAttachmentCategoryAllowedForOwner(code, "PRODUCT_MODEL"), true, `${code} 가 모델에서도 빠졌다`);
    // 종류 서류함은 모델 쪽 집합을 그대로 돌려 쓴다 — 거기서도 그대로 선다.
    assert.equal(isAttachmentCategoryAllowedForProductModelKind(code), true, `${code} 가 종류 서류함에서 빠졌다`);
    // 견적서 주인에는 원래 안 붙는다 — 거기 붙는 것은 결재 PDF · 수기 엑셀 두 칸뿐이다.
    assert.equal(isAttachmentCategoryAllowedForOwner(code, "QUOTE"), false, code);

    // 🔴 **값은 지우지 않았다.** 마이그레이션 없이 목록에서만 빼는 것이 이 조각의
    //    전제였고, 값이 사라지면 이미 그 분류로 저장된 행의 분류가 읽히지 않는다.
    assert.ok((ATTACHMENT_CATEGORY_CODES as readonly string[]).includes(code), `${code} 가 분류 목록에서 지워졌다`);
    assert.ok(attachmentCategoryEnum.enumValues.includes(code), `${code} 가 DB enum 에서 지워졌다`);
  }

  // 화면이 그대로 map 하는 목록에서도 갈린다 — 한쪽에만 있으면 화면과 서버가 갈라진다.
  const repairCaseChoices = attachmentCategoriesForOwner("REPAIR_CASE");
  const productModelChoices = attachmentCategoriesForOwner("PRODUCT_MODEL");
  for (const code of REPAIR_CASE_RETIRED_CATEGORIES) {
    assert.equal(repairCaseChoices.includes(code), false, `수리 건 선택지에 ${code} 가 있다`);
    assert.ok(productModelChoices.includes(code), `모델 선택지에서 ${code} 가 사라졌다`);
  }
  // 이름표는 한 글자도 안 건드렸다 — 이미 올라간 파일이 목록에서 그 이름으로 보인다.
  assert.equal(attachmentCategoryLabels.QUOTE, "견적서");
  assert.equal(attachmentCategoryLabels.CIRCUIT_DIAGRAM, "회로도");

  // 🔴 **덩달아 따라 나간 이웃이 없다** — 수리 건에서만 빠진 것이 정확히 이 다섯이다.
  //    (모델 전용 둘은 애초에 수리 건에 없던 것이라 따로 센다.)
  const missingFromRepairCase = productModelChoices.filter((code) => !repairCaseChoices.includes(code));
  assert.deepEqual(missingFromRepairCase, [...REPAIR_CASE_RETIRED_CATEGORIES, ...PRODUCT_MODEL_ONLY_CATEGORIES]);

  // 🔴 네 목록은 서로 겹치지 않는다 — 겹치면 어느 뜻으로 읽어야 할지 알 수 없고,
  //    「모델 전용」 쪽으로 새면 2026-09-30 의 결정이 조용히 뒤집힌다.
  for (const code of REPAIR_CASE_RETIRED_CATEGORIES) {
    assert.equal(isProductModelOnlyCategory(code), false, `${code} 가 모델 전용 목록으로 새어 들어갔다`);
    assert.equal(isRepairCaseOnlyCategory(code), false, code);
    assert.equal(isQuoteAttachmentSlotCategory(code), false, code);
  }
  // 거두지 않은 서류는 그대로 선다 — 다섯만 빠졌다는 반대쪽 증거다.
  for (const code of ["INSPECTION_REPORT", "REPAIR_REPORT", "KYOSAN_DOCUMENT", "CHECKLIST"] as const) {
    assert.equal(isRepairCaseRetiredCategory(code), false, code);
    assert.ok(repairCaseChoices.includes(code), `수리 건 선택지에서 ${code} 가 사라졌다`);
  }
});

// ─────────────────────────────────── 견적서 주인 (2026-09-15)

test("견적서에는 결재 PDF · 엑셀 두 칸만 붙는다 — 다른 분류는 모두 거절", () => {
  assert.deepEqual([...QUOTE_ATTACHMENT_SLOT_CATEGORIES], ["SIGNED_QUOTE_PDF", "QUOTE_EXCEL"]);
  assert.deepEqual(attachmentCategoriesForOwner("QUOTE"), ["SIGNED_QUOTE_PDF", "QUOTE_EXCEL"]);
  for (const code of ATTACHMENT_CATEGORY_CODES) {
    const expected = code === "SIGNED_QUOTE_PDF" || code === "QUOTE_EXCEL";
    assert.equal(isAttachmentCategoryAllowedForOwner(code, "QUOTE"), expected, code);
  }
  // 수리 건 파일 탭의 「견적서」(QUOTE) 분류도 견적서 주인에는 붙지 않는다 — 이름만 비슷하다.
  assert.equal(isAttachmentCategoryAllowedForOwner("QUOTE", "QUOTE"), false);
  // 「기타」도 없다 — 견적서에는 정해진 두 칸뿐이다.
  assert.equal(isAttachmentCategoryAllowedForOwner("OTHER", "QUOTE"), false);
});

test("견적서 두 칸은 견적서 전용이다 — 접수 건 · 제품 모델에는 쓸 수 없다", () => {
  for (const code of QUOTE_ATTACHMENT_SLOT_CATEGORIES) {
    assert.equal(isQuoteAttachmentSlotCategory(code), true, code);
    assert.equal(isAttachmentCategoryAllowedForOwner(code, "QUOTE"), true, code);
    for (const owner of ["REPAIR_CASE", "PRODUCT_MODEL"] as const) {
      assert.equal(isAttachmentCategoryAllowedForOwner(code, owner), false, `${code} → ${owner}`);
    }
  }
  assert.equal(isQuoteAttachmentSlotCategory("QUOTE"), false);
  assert.equal(isQuoteAttachmentSlotCategory("SCREENSHOT"), false);
  assert.equal(isQuoteAttachmentSlotCategory("OTHER"), false);
});

/**
 * ============================================================================
 * 🔴 거둔 견적서 칸 — **새로 올리는 길만** 닫았다 (2026-12-14 사용자 결정)
 * ============================================================================
 * 「[결재 견적서 pdf] 칸을 없애줘. 수기 견적서 엑셀만 넣을 꺼야.」 그런데 2026-12-14 운영에는
 * 그 분류로 올라간 파일이 **2장** 있었다(살아 있는 것 2 · 붙은 견적서 2). 그래서 목록에서
 * 빼는 대신 「무엇을 새로 올릴 수 있나」만 갈랐다.
 *
 * 🔵 **빈 목록으로 공짜로 통과하지 않게** 무엇을 재는지부터 못 박는다 — 거둔 칸은 하나다.
 * ============================================================================
 */
test("🔴 거둔 견적서 칸은 결재 PDF 하나 — 올리는 길만 닫히고 분류 · 주인 · 이름표는 그대로다", () => {
  assert.deepEqual([...QUOTE_RETIRED_SLOT_CATEGORIES], ["SIGNED_QUOTE_PDF"]);
  assert.equal(QUOTE_RETIRED_SLOT_CATEGORIES.length, 1);

  for (const code of QUOTE_RETIRED_SLOT_CATEGORIES) {
    assert.equal(isQuoteRetiredSlotCategory(code), true, code);
    assert.equal(isQuoteAttachmentUploadAllowed(code), false, `${code} 를 아직 올릴 수 있다`);

    /**
     * 🔴 **「있을 수 있는 칸」은 그대로다.** 이 셋 가운데 하나라도 무너지면 운영의 2장이
     * 디스크와 attachments 표에 남은 채 **아무 화면에도 뜨지 않는다** — 칸 조회
     * (db/queries/attachments.ts 의 listQuoteAttachmentSlots)가 이 목록을 그대로 돌고,
     * 행을 만드는 마지막 방어선은 isAttachmentCategoryAllowedForOwner 를 본다.
     */
    assert.equal(isQuoteAttachmentSlotCategory(code), true, `${code} 가 견적서 칸 목록에서 빠졌다`);
    assert.equal(isAttachmentCategoryAllowedForOwner(code, "QUOTE"), true, `${code} 가 견적서 주인에서 빠졌다`);
    assert.ok((ATTACHMENT_CATEGORY_CODES as readonly string[]).includes(code), `${code} 가 분류 목록에서 지워졌다`);
    assert.ok(attachmentCategoryEnum.enumValues.includes(code), `${code} 가 DB enum 에서 지워졌다`);
  }
  assert.equal(attachmentCategoryLabels.SIGNED_QUOTE_PDF, "결재 견적서 PDF");

  // 수기 엑셀 칸은 **아무것도 바뀌지 않았다** — 거둔 칸이 하나라는 반대쪽 증거다.
  assert.equal(isQuoteRetiredSlotCategory("QUOTE_EXCEL"), false);
  assert.equal(isQuoteAttachmentUploadAllowed("QUOTE_EXCEL"), true);

  // 견적서 칸이 아닌 분류는 애초에 올릴 수 없다 — 「거두지 않았으니 열린다」가 아니다.
  for (const code of ["QUOTE", "OTHER", "INTAKE_PHOTO", "CHECKLIST"] as const) {
    assert.equal(isQuoteRetiredSlotCategory(code), false, code);
    assert.equal(isQuoteAttachmentUploadAllowed(code), false, `${code} 를 견적서에 올릴 수 있다`);
  }
});

test("주인 없는 분류는 스크린샷 하나뿐이다 — 나머지는 모두 붙을 자리가 있다", () => {
  // 예전에는 「모든 분류는 적어도 한 주인에 붙는다」였다. 스크린샷을 쓰던 기능이
  // 걷히면서 그 분류만 주인을 잃었고, 값은 DB enum·기존 행 때문에 남겨 둔다.
  // 목록으로 못박아 두면 **다른** 분류가 주인을 잃는 날 여기서 걸린다.
  const ownerless = ATTACHMENT_CATEGORY_CODES.filter(
    (code) => !ATTACHMENT_OWNER_KINDS.some((owner) => isAttachmentCategoryAllowedForOwner(code, owner))
  );
  assert.deepEqual(ownerless, ["SCREENSHOT"]);
});

test("견적서의 한 칸에는 파일 하나 — 같은 칸의 살아 있는 파일만 밀려난다", () => {
  assert.equal(QUOTE_ATTACHMENT_FILES_PER_SLOT, 1);
  const existing = [
    { id: "pdf-old", category: "SIGNED_QUOTE_PDF", isDeleted: false },
    { id: "pdf-trashed", category: "SIGNED_QUOTE_PDF", isDeleted: true },
    { id: "excel-old", category: "QUOTE_EXCEL", isDeleted: false },
  ] as const;
  assert.deepEqual(quoteAttachmentIdsDisplacedBy(existing, "SIGNED_QUOTE_PDF"), ["pdf-old"]);
  assert.deepEqual(quoteAttachmentIdsDisplacedBy(existing, "QUOTE_EXCEL"), ["excel-old"]);
  // 빈 칸에 처음 올리면 밀려나는 것이 없다.
  assert.deepEqual(quoteAttachmentIdsDisplacedBy([], "QUOTE_EXCEL"), []);
  assert.deepEqual(
    quoteAttachmentIdsDisplacedBy([{ id: "excel-trashed", category: "QUOTE_EXCEL", isDeleted: true }], "QUOTE_EXCEL"),
    []
  );
});

test("견적서의 한 칸에 지금 붙어 있는 파일 — 살아 있는 그 칸의 것, 겹치면 가장 나중에 올린 것", () => {
  const existing = [
    { id: "pdf-trashed", category: "SIGNED_QUOTE_PDF", isDeleted: true, uploadedAt: "2026-09-15T03:00:00.000Z" },
    { id: "pdf-live", category: "SIGNED_QUOTE_PDF", isDeleted: false, uploadedAt: "2026-09-15T01:00:00.000Z" },
    { id: "excel-live", category: "QUOTE_EXCEL", isDeleted: false, uploadedAt: new Date("2026-09-15T02:00:00.000Z") },
  ] as const;
  // 🔴 휴지통의 것은 더 나중에 올렸어도 칸의 파일이 아니다(교체로 밀려난 옛 파일).
  assert.equal(liveQuoteAttachmentInSlot(existing, "SIGNED_QUOTE_PDF")?.id, "pdf-live");
  assert.equal(liveQuoteAttachmentInSlot(existing, "QUOTE_EXCEL")?.id, "excel-live");
  assert.equal(liveQuoteAttachmentInSlot([], "QUOTE_EXCEL"), null);
  assert.equal(liveQuoteAttachmentInSlot(existing.slice(0, 2), "QUOTE_EXCEL"), null, "다른 칸의 파일은 고르지 않는다");

  // 규칙을 거치지 않은 행이 겹쳐 있으면 가장 나중에 올린 것 — 시각이 같으면 id 로 가른다.
  const overlapped = [
    { id: "b-old", category: "QUOTE_EXCEL", isDeleted: false, uploadedAt: "2026-09-15T01:00:00.000Z" },
    { id: "c-new", category: "QUOTE_EXCEL", isDeleted: false, uploadedAt: "2026-09-15T05:00:00.000Z" },
    { id: "a-new", category: "QUOTE_EXCEL", isDeleted: false, uploadedAt: "2026-09-15T05:00:00.000Z" },
  ] as const;
  assert.equal(liveQuoteAttachmentInSlot(overlapped, "QUOTE_EXCEL")?.id, "c-new");
  assert.equal(liveQuoteAttachmentInSlot([...overlapped].reverse(), "QUOTE_EXCEL")?.id, "c-new", "넘긴 차례와 무관하다");
});

test("목록에 없는 값은 검사 상태로 인정되지 않는다", () => {
  assert.equal(isMalwareScanStatus("CLEAN"), true);
  // 데모 파일 쪽 값이다. 두 목록을 섞어 쓰면 안 된다.
  assert.equal(isMalwareScanStatus("BLOCKED"), false);
  assert.equal(isMalwareScanStatus("ERROR"), false);
});
