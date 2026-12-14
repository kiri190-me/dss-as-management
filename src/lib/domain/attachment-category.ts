/**
 * ============================================================================
 * 첨부 파일 분류 — 화면과 DB가 함께 쓰는 단 하나의 목록
 * ============================================================================
 * 지금까지 이 목록은 데모 화면 전용 파일
 * (src/lib/domain/local/attachments/attachment-types.ts) 안에만 있었다. 그
 * 파일은 브라우저 localStorage에 메타데이터만 담는 "실제 저장 없음" 데모라,
 * 거기 있는 목록을 DB enum이 그대로 참조할 수는 없다 — 그 파일은 언제든
 * 데모가 걷히면서 사라질 수 있다.
 *
 * 그래서 실제 저장(attachments 테이블)이 기준으로 삼을 목록을 여기로 옮긴다.
 * 옮길 때 값은 **데모 파일과 정확히 같았다.** 새로 만들거나 뺀 분류가 하나도
 * 없었다 — 그 단계는 저장 바닥을 놓는 일이지 분류 정책을 바꾸는 일이 아니었다.
 *
 * ── 데모 파일과의 관계 — 데모에 없는 아홉만 다르다 ─────────────────────────
 * (제목의 수는 아래 목록이 늘 때 함께 고친다. 한때 「셋」이라고 적혀 있었는데 그
 *  사이 여섯이 더 늘어 거짓이 되어 있었다 — 2026-11-26 에 맞췄다.)
 * 2026-09-13 SCREENSHOT(「스크린샷」)이 더해졌다. 이 분류는 **여기와 DB enum에만
 * 있고 데모 파일에는 없다.** 데모는 접수 건 파일 탭의 localStorage 화면이고, 데모
 * 계층(src/lib/domain/local/attachments/*)은 손대지 않는 것이 지금까지의
 * 규칙이다. 2026-09-15 견적서 첨부의 두 칸(SIGNED_QUOTE_PDF · QUOTE_EXCEL)도
 * 같은 까닭으로 데모에 없다. 2026-09-30 모델 기본 자료 셋(PARAMETER ·
 * POWER_TEST · CHECKLIST)도 마찬가지다 — 앞의 둘은 접수 건에 아예 붙지 않고,
 * 점검표는 접수 건에도 붙지만 **데모 계층을 손대지 않는다**는 규칙이 그대로라
 * 데모에는 넣지 않았다(데모는 localStorage 뿐인 옛 화면이고, 실기 화면은
 * StoredAttachmentList 쪽이다). 2026-10-01 통문증(PASS_SLIP)도 같은 까닭으로
 * 데모에 없다 — 수리 건 전용 분류이고, 데모 계층을 손대지 않는 규칙은 그대로다.
 * 2026-10-19 수리 의뢰서(REPAIR_REQUEST)도 마찬가지다 — 같은 수리 건 전용이고
 * 데모 계층은 여전히 손대지 않는다. 2026-11-26 DATA 도 같다 — 역시 수리 건
 * 전용이고, 데모 계층은 그대로 둔다.
 * 그래서 attachment-category.test.ts 는 「데모 목록 =
 * 이 목록에서 그 아홉을 뺀 것」을 순서까지 대조한다 — 다른 한 줄이라도 어긋나면
 * 여전히 걸린다.
 *
 * ── 순수 파일이다 ─────────────────────────────────────────────────────────
 * server-only / drizzle / React 를 import 하지 않는다. DB 스키마
 * (src/lib/db/schema/attachments.ts)도 이 파일을 import 하지 않고 값을 그대로
 * 복제해 둔다 — 이 저장소의 스키마 레이어는 도메인 레이어를 import 하지 않는
 * 규칙이기 때문이다(repair-cases.ts의 billingTypeEnum/priorityEnum 주석 참조).
 * 대신 attachment-category.test.ts가 세 목록(여기 · 데모 파일 · DB enum)이
 * 어긋나지 않는지 검사한다.
 * ============================================================================
 */

export const ATTACHMENT_CATEGORY_CODES = [
  "INTAKE_PHOTO",
  "EXTERNAL_CONDITION",
  "IN_REPAIR",
  "AFTER_REPAIR",
  "SHIPMENT_PHOTO",
  "INSPECTION_REPORT",
  "REPAIR_REPORT",
  // 우리가 만들어 고객에게 보내는 문서끼리 모은 자리다(검사·수리 보고서 뒤).
  // 코드가 QUOTE 인 것은 이 저장소가 견적서를 그렇게 부르기 때문이고
  // (quotes 표·quote-*.ts), 견적서 기능 자체와는 아무 관계가 없다 — 여기 것은
  // 파일에 붙는 분류 이름 하나다.
  "QUOTE",
  "KYOSAN_DOCUMENT",
  "CUSTOMER_DOCUMENT",
  "OSCILLOSCOPE_DATA",
  "LOG_FILE",
  "FIRMWARE",
  "CIRCUIT_DIAGRAM",
  // 화면 사진(2026-09-13). 지금은 **어느 주인에게도 붙지 않는다**(아래
  // OWNERLESS_ATTACHMENT_CATEGORIES) — 값은 DB enum과 이미 저장된 행에 남아 있어
  // 지우지 않는다. 기타 **앞**에 둔다 — 기타는 언제나 목록의 맨 끝이다
  // (attachment-category.test.ts). 데모 파일(local/attachments/attachment-types.ts)에는
  // 없다 — 파일 헤더의 '데모 파일과의 관계' 참조.
  "SCREENSHOT",
  // 견적서(quotes)에 붙는 두 칸이다(2026-09-15) — 결재 사인이 들어간 PDF 와 손으로
  // 만든 엑셀 견적서. 둘 다 **견적서 주인 전용**이다(아래 isAttachmentCategoryAllowedForOwner).
  // 위 QUOTE(「견적서」)와는 다른 것이다 — 그쪽은 수리 건 파일 탭의 분류 이름이고 뜻을
  // 바꾸지 않는다. 기타 **앞**에 둔다(기타는 언제나 맨 끝). 데모 파일에는 없다.
  "SIGNED_QUOTE_PDF",
  "QUOTE_EXCEL",
  // 제품 모델의 기본 자료 셋(2026-09-30 사용자) — 파라미터 · 통전검사 · 점검표.
  // 모델마다 한 벌 두는 자료라 건마다 다시 올리는 것이 아니다.
  //
  // 🔴 **주인이 셋 다 같지는 않다.** 파라미터 · 통전검사는 **제품 모델 전용**이고
  // (아래 PRODUCT_MODEL_ONLY_CATEGORIES), **점검표만 수리 건에도 붙는다** —
  // 같은 분류가 주인에 따라 다른 것을 담기 때문이다(2026-09-30 사용자 정정):
  //   · 제품 모델의 점검표 = 그 모델의 **빈 양식**(기본 자료)
  //   · 수리 건의 점검표   = 그 건에서 **실제로 채워 인쇄한 것**(기록)
  // 둘은 같은 서류의 양식과 기록이라 분류를 둘로 쪼개지 않는다 — 쪼개면 목록에
  // 「점검표(양식)」와 「점검표(기록)」가 나란히 서고, 사람은 그 둘을 구별해 고를
  // 이유가 없다(어느 화면에 있느냐가 이미 그것을 말한다).
  //
  // 영문 코드는 이 저장소가 이미 쓰는 말을 그대로 가져왔다 — 「통전검사」는
  // xlsx/oh-quote-template.ts 의 `POWER_TEST: { label: "통전검사" }` 이고,
  // quote_work_scope_section · repair_labor_scope 두 DB enum 도 통전을
  // POWER_TEST 로 적는다. 새 말을 만들지 않는다.
  //
  // 기타 **앞**에 둔다 — 기타는 언제나 목록의 맨 끝이다(attachment-category.test.ts).
  // 데모 파일에는 없다 — 파일 헤더의 '데모 파일과의 관계' 참조.
  "PARAMETER",
  "POWER_TEST",
  "CHECKLIST",
  // 통문증(2026-10-01 사용자) — 고객사 주성엔지니어링이 발행하는 반출·환입
  // 서류이고, 장비와 함께 들어온다. 지금은 이 사진을 올릴 마땅한 분류가 없었다.
  //
  // 🔴 **고객사를 가리지 않는다.** 주성 통문증이 대표적일 뿐 다른 고객사도 통문증을
  // 쓴다(2026-10-01 사용자: "다른 고객사도 통문증을 사용하기는 해"). 그러니 이
  // 분류는 **모든 수리 건에 열려 있는 것이 맞다** — 「주성 건에서만 보이게」 좁히지
  // 말 것. 주성에만 해당하는 것은 통문번호를 OCR 로 읽어 고객 안내 표에 채우는
  // 일이고, 그것은 분류가 아니라 **다음 조각**의 일이다.
  //
  // 🔴 **수리 건 전용이다**(아래 REPAIR_CASE_ONLY_CATEGORIES) — 들어온 그 건의
  // 서류라 모델마다 한 벌 두는 자료가 아니고(제품 모델 ✕), 견적서에 붙는 두 칸과도
  // 관계가 없다(견적서 ✕).
  //
  // 영문 코드는 이 저장소가 이미 쓰는 말을 그대로 가져왔다 — 통문번호를
  // customer-portal-forms.ts 가 `passNumber`(「통문번호」)로 적는다. 새 말을
  // 만들지 않는다(바로 위 POWER_TEST 와 같은 까닭이다).
  //
  // 기타 **앞**에 둔다 — 기타는 언제나 목록의 맨 끝이다(attachment-category.test.ts).
  // 데모 파일에는 없다 — 파일 헤더의 '데모 파일과의 관계' 참조.
  "PASS_SLIP",
  // 수리 의뢰서(2026-10-19 사용자) — 고객이 수리를 맡기며 함께 보내는 의뢰
  // 서류다. 올릴 마땅한 분류가 없어 「고객사 문서」나 「기타」로 섞여 들어갔다.
  //
  // 🔴 **바로 위 REPAIR_REPORT(「수리 보고서」)와 다른 것이다.** 코드가 닮아
  // 한쪽을 다른 쪽으로 고치거나 하나로 합치기 쉬운데, 둘은 방향이 반대다:
  //   · REPAIR_REPORT  = 수리를 마치고 **우리가 만들어 고객에게 보내는** 문서
  //   · REPAIR_REQUEST = 수리를 맡기며 **고객이 보내오는** 문서
  // 둘 다 남는다 — 어느 쪽도 다른 쪽으로 갈음하지 말 것.
  //
  // 🔴 **수리 건 전용이다**(아래 REPAIR_CASE_ONLY_CATEGORIES) — 그 건으로 들어온
  // 서류라 모델마다 한 벌 두는 자료가 아니고(제품 모델 ✕), 견적서에 붙는 두 칸과도
  // 관계가 없다(견적서 ✕). 통문증과 같은 자리다.
  //
  // 확장자는 좁히지 않는다 — attachment-allowlist.ts 의 두 목록(좁히는
  // CATEGORY_EXTENSION_ALLOWLIST · 다 여는 ANY_EXTENSION_CATEGORIES) 어디에도
  // 넣지 않으면 전체 허용목록 14종을 그대로 쓴다. 통문증과 같은 선택이다.
  //
  // 기타 **앞**에 둔다 — 기타는 언제나 목록의 맨 끝이다(attachment-category.test.ts).
  // 데모 파일에는 없다 — 파일 헤더의 '데모 파일과의 관계' 참조.
  "REPAIR_REQUEST",
  // DATA(2026-11-26 사용자: "분류에 DATA 도 추가") — 측정 자료처럼 그 건에서 나온
  // 날것의 자료를 넣는 자리다.
  //
  // 🔴 **이름표가 영문 `DATA` 인 것은 실수가 아니다 — 고치지 말 것.** 다른 분류는
  // 전부 한글인데 이것만 영문인 까닭은, 연락서 폴더 안에 **이미 있는 `DATA` 하위
  // 폴더와 글자가 같아야** 하기 때문이다(contact-folder-naming.ts 의
  // CONTACT_FOLDER_DATA_FOLDER_NAME — [DATA에 저장] 단추가 쓰는 그 폴더다).
  // 분류 폴더 이름은 아래 이름표를 다듬어 그대로 쓰므로
  // (contactFolderCategoryFolderName), 이 분류로 올린 파일은 그 폴더로 들어간다.
  // 「다른 분류처럼 한글로」 옮기면 같은 자리를 가리키던 두 길이 폴더 둘로 갈라지고,
  // 그 어긋남은 오류 없이 공유폴더에서만 드러난다 — storage/contact-folder-subfolders.test.ts
  // 가 둘이 같은 글자인지 값으로 잰다.
  //
  // 🔴 **수리 건 전용이다**(아래 REPAIR_CASE_ONLY_CATEGORIES). `DATA` 폴더는 그 건의
  // 연락서 폴더 안에만 있는 자리라, 제품 모델 · 종류 서류함 · 견적서에서 이 분류를
  // 고르면 가리킬 폴더가 없다.
  //
  // 확장자는 좁히지 않는다 — attachment-allowlist.ts 의 두 목록(좁히는
  // CATEGORY_EXTENSION_ALLOWLIST · 다 여는 ANY_EXTENSION_CATEGORIES) 어디에도 넣지
  // 않으면 전체 허용목록 14종을 그대로 쓴다. 통문증 · 수리 의뢰서와 같은 선택이다.
  //
  // 기타 **앞**에 둔다 — 기타는 언제나 목록의 맨 끝이다(attachment-category.test.ts).
  // 데모 파일에는 없다 — 파일 헤더의 '데모 파일과의 관계' 참조.
  "DATA",
  "OTHER",
] as const;

export type AttachmentCategory = (typeof ATTACHMENT_CATEGORY_CODES)[number];

export const attachmentCategoryLabels: Record<AttachmentCategory, string> = {
  INTAKE_PHOTO: "인수 사진",
  EXTERNAL_CONDITION: "외관 상태",
  IN_REPAIR: "수리 중",
  AFTER_REPAIR: "수리 후",
  SHIPMENT_PHOTO: "출하 사진",
  // 이름표만 '점검'에서 '검사'로 바꿨다. 코드(INSPECTION_REPORT)는 그대로다 —
  // 이미 올라간 파일들의 category 컬럼에 그 값이 적혀 있어서, 코드를 바꾸면
  // 그 파일들의 분류가 통째로 깨진다.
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
  // 🔴 **한글로 옮기지 말 것.** 이 글자가 그대로 연락서 폴더의 하위 폴더 이름이 되고,
  // 거기에는 [DATA에 저장] 단추가 쓰는 `DATA` 폴더가 이미 있다(위 코드 목록의 주석).
  DATA: "DATA",
  OTHER: "기타",
};

export function isAttachmentCategory(value: string): value is AttachmentCategory {
  return (ATTACHMENT_CATEGORY_CODES as readonly string[]).includes(value);
}

/**
 * ── 분류는 주인을 가린다 ──────────────────────────────────────────────────
 * 첨부의 주인은 셋이다(schema/attachments.ts — 접수 건 · 제품 모델 · 견적서).
 * 분류 목록은 하나라서, 목록을 그대로 도는 화면·통로에는 모든 분류가 보이고
 * 받아진다. 주인마다 쓸 수 있는 분류를 여기 한 자리에서 정한다 — 접수 건·제품
 * 모델 파일 화면의 분류 선택지, 올리기 통로들의 거절, 그리고
 * createAttachmentRecord 의 마지막 방어선이 모두 이 함수를 본다. 규칙을 세 곳에
 * 따로 적으면 화면은 내놓는데 통로가 거절하는(또는 그 반대) 날이 온다.
 *
 * ── 셋째 주인 — 견적서 (2026-09-15) ────────────────────────────────────
 * 견적서(quotes)에 결재 사인이 들어간 PDF 와 손으로 만든 엑셀 견적서를 붙인다.
 * 견적서에는 SIGNED_QUOTE_PDF · QUOTE_EXCEL **둘만** 붙고, 그 둘은 **견적서에만**
 * 붙는다. 수리 건 파일 탭의 QUOTE(「견적서」) 분류는 이 짝과 관계없이 그대로
 * 수리 건 · 모델에 쓰인다(뜻을 바꾸지 않는다).
 */
export const ATTACHMENT_OWNER_KINDS = ["REPAIR_CASE", "PRODUCT_MODEL", "QUOTE"] as const;

export type AttachmentOwnerKind = (typeof ATTACHMENT_OWNER_KINDS)[number];

/**
 * 이제 어느 주인에게도 붙지 않는 분류. 걷어낸 기능이 쓰던 자리이고, 값 자체는
 * **지우지 않는다** — DB enum(attachment_category)에 남아 있고 이미 그 값으로
 * 저장된 행이 있다. 목록에서 값을 빼면 그 행들의 분류가 읽히지 않는다.
 * 새 파일이 이 분류로 들어오는 길만 아래 함수가 막는다.
 */
const OWNERLESS_ATTACHMENT_CATEGORIES: readonly AttachmentCategory[] = ["SCREENSHOT"];

/**
 * 견적서에 붙는 첨부의 칸 — **분류 하나가 칸 하나**이고, 칸마다 파일은 하나다
 * (2026-09-15 사용자: 견적서마다 결재 PDF 1개 + 엑셀 1개). 차례가 곧 화면의 칸 차례다.
 * 같은 칸에 새 파일을 올리면 앞의 파일을 바꾸는 것이 규칙이고(아래
 * quoteAttachmentIdsDisplacedBy), 실제로 바꾸는 통로는 다음 조각이 만든다.
 */
export const QUOTE_ATTACHMENT_SLOT_CATEGORIES = ["SIGNED_QUOTE_PDF", "QUOTE_EXCEL"] as const satisfies readonly AttachmentCategory[];

export type QuoteAttachmentSlotCategory = (typeof QUOTE_ATTACHMENT_SLOT_CATEGORIES)[number];

/** 한 견적서의 한 칸에 둘 수 있는 파일 수(휴지통에 있는 것은 세지 않는다). */
export const QUOTE_ATTACHMENT_FILES_PER_SLOT = 1;

export function isQuoteAttachmentSlotCategory(category: AttachmentCategory): category is QuoteAttachmentSlotCategory {
  return (QUOTE_ATTACHMENT_SLOT_CATEGORIES as readonly AttachmentCategory[]).includes(category);
}

/**
 * 견적서 칸 가운데 **새로 올리는 길을 닫은 칸** (2026-12-14 사용자: 「[결재 견적서 pdf] 칸을
 * 없애줘. 수기 견적서 엑셀만 넣을 꺼야.」) — 결재 견적서 PDF 하나다.
 *
 * ── 🔴 바로 위 목록에서 빼지 **않은** 까닭 ─────────────────────────────────
 * QUOTE_ATTACHMENT_SLOT_CATEGORIES 는 「견적서에 **있을 수 있는** 칸」이고, 화면의 칸 차례만
 * 먹이는 것이 아니라 **칸 조회**(db/queries/attachments.ts 의 listQuoteAttachmentSlots)와 그
 * 응답을 읽는 쪽까지 먹인다. 거기서 빼면 2026-12-14 운영에 붙어 있는 결재 PDF **2장**이
 * 디스크와 attachments 표에 남은 채 **아무 화면에도 뜨지 않는다** — 보지도 지우지도 못하는
 * 가장 나쁜 상태다. 그래서 「무엇이 있을 수 있나」는 그대로 두고 「무엇을 **새로 올릴 수**
 * 있나」만 여기서 가른다. 수리 건에서 다섯을 거둘 때 쓴 방법과 같다
 * (위 REPAIR_CASE_RETIRED_CATEGORIES — 값은 남기고 들어오는 길만 막는다).
 *
 * ── 🔴 지우는 길은 막지 않는다 ────────────────────────────────────────────
 * 붙어 있는 장에서는 칸이 그대로 서고 **보기 · 내려받기 · 지우기**가 된다(바꾸기 · 다시
 * 올리기만 빠진다). 그것이 없으면 운영의 2장을 영영 치울 수 없다. 사람이 지우면 그 장에서도
 * 칸이 사라지고 **돌아올 길은 없다** — 2026-12-14 에 그렇게 정했다.
 *
 * ── 🔴 isAttachmentCategoryAllowedForOwner 는 **그대로 둔다** ──────────────
 * 그 함수는 「이 분류를 이 주인에게 쓸 수 있나」를 답하고 createAttachmentRecord 의 마지막
 * 방어선이다. 거기서 막으면 이미 올라간 2장과 같은 모양의 행을 **아무도 다시 만들 수 없게**
 * 되는데, 견적서 첨부의 칸 교체 · 휴지통 · 되살리기를 재는 시험들이 바로 그 분류로 행을
 * 만들어 잰다(db/mutations/quote-attachments.integration.test.ts). 새로 들어오는 길은 **올리기
 * 통로 하나**뿐이고(서버가 스스로 만드는 견적서 첨부는 QUOTE_EXCEL 뿐이다 —
 * server/services/quote-issue.ts), 그 통로가 아래 문장으로 거절한다.
 */
export const QUOTE_RETIRED_SLOT_CATEGORIES = [
  "SIGNED_QUOTE_PDF",
] as const satisfies readonly QuoteAttachmentSlotCategory[];

export type QuoteRetiredSlotCategory = (typeof QUOTE_RETIRED_SLOT_CATEGORIES)[number];

export function isQuoteRetiredSlotCategory(category: AttachmentCategory): category is QuoteRetiredSlotCategory {
  return (QUOTE_RETIRED_SLOT_CATEGORIES as readonly AttachmentCategory[]).includes(category);
}

/**
 * 이 분류로 견적서에 **새 파일을 올릴 수 있는가** — 화면의 고르기 단추(칸 정의의 uploadable)와
 * 올리기 통로의 거절이 이 함수 하나를 본다. 두 곳에 따로 적으면 「화면에는 단추가 있는데 통로가
 * 거절하는」(또는 그 반대의) 날이 온다.
 */
export function isQuoteAttachmentUploadAllowed(category: AttachmentCategory): boolean {
  return isQuoteAttachmentSlotCategory(category) && !isQuoteRetiredSlotCategory(category);
}

/**
 * 거둔 칸에 올리려 할 때 사람이 읽을 문장 — 올리기 통로의 400 과 화면의 거절 줄이 **같은
 * 문장**이다(형식 거절이 그런 것처럼). 「안 된다」만 적지 않고 **무엇을 대신 쓰는지**와
 * **이미 붙은 것은 어떻게 되는지**까지 적는다 — 그 둘이 없으면 사람이 붙어 있는 PDF 를
 * 지워도 되는 줄 알거나, 왜 막혔는지 몰라 다시 시도한다.
 *
 * 🔵 거둔 칸이 하나뿐이라 이름을 문장에 그대로 적었다. 둘째가 생기면 이름을 분류 이름표에서
 * 뽑는 함수로 바꿀 자리다(attachmentCategoryLabels).
 */
export const QUOTE_RETIRED_SLOT_UPLOAD_MESSAGE =
  "이제 결재 견적서 PDF 는 새로 올릴 수 없습니다 — 견적서에는 수기 견적서 엑셀만 붙입니다. 이미 붙어 있는 결재 PDF 는 보기 · 내려받기 · 지우기만 됩니다.";

/**
 * 제품 모델에만 붙는 분류 (2026-09-30) — 파라미터 · 통전검사 **둘뿐이다.**
 *
 * 🔴 **점검표(CHECKLIST)가 여기 없는 것은 빠뜨린 것이 아니다.** 되돌리지 말 것.
 *
 * 처음에는 셋이었다. 사용자가 모델 기본 자료를 말하며 "이건 각 모델들에 따른 기본
 * 자료고, [파일관리]에 입력되는 자료가 아니야"라고 가른 대로 셋 다 여기 넣었는데,
 * 같은 날 하나를 정정했다 — **"수리건 상세의 [파일관리]에도 점검표 항목은 있었으면
 * 좋겠어. 이건 실제로 인쇄한 점검표를 기록차원에서 올려놓는 자리야."**
 *
 * 그래서 점검표만 두 주인에 붙는다. 같은 분류가 주인에 따라 다른 것을 담는다:
 *   · 제품 모델의 점검표 = 그 모델의 **빈 양식**(기본 자료 — 모델마다 한 벌)
 *   · 수리 건의 점검표   = 그 건에서 **실제로 채워 인쇄한 것**(기록 — 건마다)
 *
 * 파라미터 · 통전검사는 정정되지 않았다 — 그 둘은 **모델 전용 그대로**다. 셋을
 * 한 덩어리로 보고 점검표를 여기 도로 넣으면 수리 건 파일 탭에서 점검표가 사라지고,
 * 그것은 사용자가 명시적으로 요청한 것을 되돌리는 일이다.
 *
 * 견적서 전용 두 칸(QUOTE_ATTACHMENT_SLOT_CATEGORIES)과 **같은 방식**이다 —
 * 목록은 하나고, 주인을 가리는 규칙만 이 파일 한 자리에 모여 있다. 화면의 분류
 * 선택지 · 올리기 통로의 거절 · createAttachmentRecord 의 마지막 방어선이 모두
 * 아래 isAttachmentCategoryAllowedForOwner 하나를 본다.
 */
export const PRODUCT_MODEL_ONLY_CATEGORIES = ["PARAMETER", "POWER_TEST"] as const satisfies readonly AttachmentCategory[];

export type ProductModelOnlyCategory = (typeof PRODUCT_MODEL_ONLY_CATEGORIES)[number];

export function isProductModelOnlyCategory(category: AttachmentCategory): category is ProductModelOnlyCategory {
  return (PRODUCT_MODEL_ONLY_CATEGORIES as readonly AttachmentCategory[]).includes(category);
}

/**
 * 접수 건(수리 건)에만 붙는 분류 (2026-10-01) — 통문증 · 수리 의뢰서 둘이다
 * (수리 의뢰서는 2026-10-19 에 더해졌다).
 *
 * ── 왜 이 자리를 새로 만들었나 ────────────────────────────────────────────
 * 여기에는 「제품 모델 전용」(바로 위 PRODUCT_MODEL_ONLY_CATEGORIES)과 「견적서
 * 전용」(QUOTE_ATTACHMENT_SLOT_CATEGORIES) 두 자리만 있었다. 그래서 **접수 건
 * 하나에만 붙는 분류를 적을 곳이 없었다** — 그대로 두면 통문증이 아래
 * isAttachmentCategoryAllowedForOwner 의 마지막 줄("접수 건 · 제품 모델")에 걸려
 * 제품 모델 파일 화면에도 함께 나온다. 앞의 두 자리와 **대칭이 되게** 셋째 자리를
 * 만든 것이고, 주인을 가리는 규칙은 여전히 이 파일 한 자리에 모여 있다.
 *
 * 통문증이 접수 건 전용인 까닭: 고객사 주성엔지니어링이 발행하는 반출·환입
 * 서류이고 **그 장비와 함께 그 건으로 들어온다.** 모델마다 한 벌 두는 기본 자료가
 * 아니고(제품 모델 ✕), 견적서에 붙는 결재 PDF · 수기 엑셀 두 칸과도 무관하다
 * (견적서 ✕).
 *
 * 🔴 **「접수 건 전용」은 주인을 가린다는 뜻이지 고객사를 가린다는 뜻이 아니다.**
 * 주성 통문증이 대표적일 뿐 다른 고객사도 통문증을 쓴다(2026-10-01 사용자). 이
 * 목록에 고객사 조건을 들이지 말 것 — 이 저장소에는 고객사별 양식을 이름으로
 * 가르는 구조가 따로 있어서(customer-portal-forms.ts) 「주성 건에서만 이 분류를
 * 보이게」가 자연스러운 오해로 들어오기 쉽다. 주성에만 해당하는 것은 통문번호를
 * 읽어 고객 안내 표에 채우는 일이고, 그것은 분류가 아니라 **다음 조각**의 일이다.
 *
 * 목록으로 둔 것은 하나뿐이어서가 아니다 — 다음에 접수 건 전용 분류가 더 생기면
 * 여기 한 줄을 더하는 일이 되고, 함수를 또 고치지 않는다. **그 말대로 됐다** —
 * 2026-10-19 수리 의뢰서(REPAIR_REQUEST)가 둘째로 들어왔고, 고친 것은 이 배열
 * 한 줄뿐이다(아래 isAttachmentCategoryAllowedForOwner 는 그대로다).
 *
 * 수리 의뢰서가 접수 건 전용인 까닭: 고객이 수리를 맡기며 **그 건과 함께**
 * 보내오는 서류다. 모델마다 한 벌 두는 기본 자료가 아니고(제품 모델 ✕),
 * 견적서에 붙는 결재 PDF · 수기 엑셀 두 칸과도 무관하다(견적서 ✕).
 *
 * 🔴 수리 의뢰서(REPAIR_REQUEST)는 **수리 보고서(REPAIR_REPORT)와 다른 분류다.**
 * 그쪽은 우리가 만들어 보내는 문서라 주인을 가리지 않고, 이 목록에 넣으면
 * 제품 모델 파일 화면에서 수리 보고서가 사라진다 — 넣지 말 것.
 *
 * ── 셋째 — DATA (2026-11-26) ────────────────────────────────────────────
 * DATA 가 접수 건 전용인 까닭은 앞의 둘과 결이 조금 다르다. 앞의 둘은 **그 건으로
 * 들어오는 서류**여서였지만, DATA 는 **가리키는 폴더가 그 건에만 있어서**다 —
 * 이 분류의 이름표는 연락서 폴더 안의 `DATA` 하위 폴더와 같은 글자이고
 * (contact-folder-naming.ts 의 CONTACT_FOLDER_DATA_FOLDER_NAME), 연락서 폴더는
 * 수리 건마다 하나씩 있는 자리다. 제품 모델 · 종류 서류함 · 견적서에는 연락서
 * 폴더가 없으므로 거기서 DATA 를 고를 수 있게 두면 **갈 곳 없는 선택지**가 된다.
 */
export const REPAIR_CASE_ONLY_CATEGORIES = ["PASS_SLIP", "REPAIR_REQUEST", "DATA"] as const satisfies readonly AttachmentCategory[];

export type RepairCaseOnlyCategory = (typeof REPAIR_CASE_ONLY_CATEGORIES)[number];

export function isRepairCaseOnlyCategory(category: AttachmentCategory): category is RepairCaseOnlyCategory {
  return (REPAIR_CASE_ONLY_CATEGORIES as readonly AttachmentCategory[]).includes(category);
}

/**
 * 수리 건 파일 탭에서 **거둔** 분류 (2026-12-10 개선요청) — 견적서 · 오실로스코프
 * 데이터 · 로그 파일 · 펌웨어 · 회로도 다섯이다. 현장에서 수리 건에 이 다섯으로
 * 올리는 일이 없어 고르는 칸만 길어지고 있었다.
 *
 * ── 🔴 왜 **넷째** 자리를 만들었나 ────────────────────────────────────────
 * 위의 세 자리는 모두 **반대 방향**이다 — 주인이 아예 없거나(OWNERLESS), 한 주인에만
 * 붙거나(PRODUCT_MODEL_ONLY · REPAIR_CASE_ONLY). 「수리 건에서만 빼고 나머지 주인은
 * 그대로」를 적을 자리가 없었다.
 *
 * 다섯을 PRODUCT_MODEL_ONLY_CATEGORIES 에 더하면 **동작은 똑같다**(수리 건에서 빠지고
 * 제품 모델에만 남는다). 그래도 그러지 않은 까닭은 뜻이다 — 그 목록은 「모델마다 한 벌
 * 두는 **기본 자료**」라고 머리말에 적혀 있고, 시험이 그 뜻을 「파라미터 · 통전검사
 * 둘뿐」으로 못박아 두었다(🔴 되돌리지 말 것이 거기 적혀 있다). 회로도는 기본 자료가
 * 맞지만 견적서 · 로그 파일은 아니다. 뜻이 다른 것을 한 목록에 섞으면, 다음 사람이 그
 * 머리말을 믿고 엉뚱한 줄을 되돌린다.
 *
 * ── 뜻은 하나뿐이다 — 「수리 건에서 **새로 고를 수 없다**」 ───────────────
 * 값은 ATTACHMENT_CATEGORY_CODES 에도 DB enum 에도 그대로 있고, 이미 그 분류로 올라간
 * 파일도 그대로다 — 목록 · 거르기 · 내려받기는 한 글자도 안 바뀐다. 스크린샷을 거둘 때
 * 쓴 방법과 같다(위 OWNERLESS_ATTACHMENT_CATEGORIES). 막는 것은 **새로 들어오는 길**
 * 하나이고, 화면의 선택지 · 올리기 통로의 거절 · createAttachmentRecord 의 마지막
 * 방어선이 모두 아래 isAttachmentCategoryAllowedForOwner 를 본다.
 *
 * 🔴 **제품 모델 · 종류 서류함에서는 그대로 쓴다.** 2026-12-10 에 세어 보니 회로도만
 * 해도 제품 모델 쪽에 7건(살아 있는 것 4건)이 붙어 있었다 — 거기서까지 빼면 그 자료에
 * 닿을 길이 없어진다. 그래서 아래 함수는 **주인이 수리 건일 때만** 이 목록을 본다.
 *
 * 🔵 **다음에 같은 요청이 오면 이 배열에 한 줄을 더하는 일이다** — 함수는 다시 고치지
 * 않는다(REPAIR_CASE_ONLY_CATEGORIES 가 통문증 하나에서 셋이 될 때 그랬듯이). 차례는
 * ATTACHMENT_CATEGORY_CODES 의 차례를 따른다 — 목록이 길어져도 어디쯤인지 눈으로 찾게.
 */
export const REPAIR_CASE_RETIRED_CATEGORIES = [
  "QUOTE",
  "OSCILLOSCOPE_DATA",
  "LOG_FILE",
  "FIRMWARE",
  "CIRCUIT_DIAGRAM",
] as const satisfies readonly AttachmentCategory[];

export type RepairCaseRetiredCategory = (typeof REPAIR_CASE_RETIRED_CATEGORIES)[number];

export function isRepairCaseRetiredCategory(category: AttachmentCategory): category is RepairCaseRetiredCategory {
  return (REPAIR_CASE_RETIRED_CATEGORIES as readonly AttachmentCategory[]).includes(category);
}

/** 이 분류를 이 주인의 첨부에 쓸 수 있는가. */
export function isAttachmentCategoryAllowedForOwner(
  category: AttachmentCategory,
  ownerKind: AttachmentOwnerKind
): boolean {
  if (ownerKind === "QUOTE") return isQuoteAttachmentSlotCategory(category);
  // 모델 전용 셋은 제품 모델에만 — 접수 건에는 나오지도, 받아지지도 않는다.
  if (isProductModelOnlyCategory(category)) return ownerKind === "PRODUCT_MODEL";
  // 접수 건 전용(통문증 · 수리 의뢰서)은 그 반대다 — 제품 모델 파일 화면에는 나오지 않는다.
  if (isRepairCaseOnlyCategory(category)) return ownerKind === "REPAIR_CASE";
  // 2026-12-10 에 거둔 다섯은 **수리 건에서만** 빠진다 — 제품 모델(과 그것을 그대로 쓰는
  // 종류 서류함)에서는 그대로 고를 수 있다(위 REPAIR_CASE_RETIRED_CATEGORIES).
  if (ownerKind === "REPAIR_CASE" && isRepairCaseRetiredCategory(category)) return false;
  // 접수 건 · 제품 모델 — 주인 없는 분류(스크린샷)와 견적서 전용 두 칸만 빠진다.
  return !OWNERLESS_ATTACHMENT_CATEGORIES.includes(category) && !isQuoteAttachmentSlotCategory(category);
}

/**
 * 견적서의 한 칸에 새 파일이 들어올 때 **밀려나는 기존 첨부의 ID** — 칸마다 파일 하나
 * 규칙(QUOTE_ATTACHMENT_FILES_PER_SLOT)을 순수하게 적은 것이다. 같은 칸(분류)에 있고
 * 휴지통에 없는 것만 밀려난다 — 다른 칸의 파일과 이미 지워진 파일은 그대로 둔다.
 * 부르는 쪽은 그 견적서의 첨부만 넘긴다. 밀려난 파일을 어떻게 치우는지(휴지통 · 감사)는
 * 다음 조각의 올리기 통로가 정한다.
 */
export function quoteAttachmentIdsDisplacedBy(
  existing: readonly { id: string; category: AttachmentCategory; isDeleted: boolean }[],
  incoming: QuoteAttachmentSlotCategory
): string[] {
  return existing.filter((item) => !item.isDeleted && item.category === incoming).map((item) => item.id);
}

/**
 * 견적서의 한 칸에 **지금 붙어 있는 파일** — 휴지통에 없고 그 칸(분류)인 것
 * (2026-09-15 Q2). 칸마다 하나라는 규칙은 올리기 통로가 지키므로(칸 교체) 보통은 많아야
 * 하나다. 규칙을 거치지 않은 행이 겹쳐 있으면 **가장 나중에 올린 것**을 고른다 — 사람이
 * 마지막으로 올린 파일이 그 칸의 파일이라는 뜻과 같다(시각이 같으면 id 로 가른다 —
 * 부를 때마다 같은 답을 내야 한다).
 *
 * 견적서 수정 화면의 칸 조회(queries/attachments.ts)와 견적서 받기의 파일 고르기
 * (api/quotes/[id]/xlsx/download-source.ts)가 이것 하나를 본다. 없으면 null.
 */
export function liveQuoteAttachmentInSlot<
  T extends { id: string; category: AttachmentCategory; isDeleted: boolean; uploadedAt: Date | string },
>(existing: readonly T[], slot: QuoteAttachmentSlotCategory): T | null {
  let picked: T | null = null;
  for (const item of existing) {
    if (item.isDeleted || item.category !== slot) continue;
    if (picked === null) {
      picked = item;
      continue;
    }
    const itemTime = new Date(item.uploadedAt).getTime();
    const pickedTime = new Date(picked.uploadedAt).getTime();
    if (itemTime > pickedTime || (itemTime === pickedTime && item.id > picked.id)) picked = item;
  }
  return picked;
}

/** 이 주인의 올리기 칸에 내놓을 분류 — ATTACHMENT_CATEGORY_CODES 의 차례 그대로. */
export function attachmentCategoriesForOwner(ownerKind: AttachmentOwnerKind): AttachmentCategory[] {
  return ATTACHMENT_CATEGORY_CODES.filter((code) => isAttachmentCategoryAllowedForOwner(code, ownerKind));
}

/**
 * ── 넷째 주인 — 제품 **종류** 공통 서류함 (2026-10-06) ─────────────────────
 *
 * 🔴 **왜 위 ATTACHMENT_OWNER_KINDS 에 넣지 않았는가.** 그 목록은 첨부 표의
 * **FK 주인 칸 셋**(repair_case_id · product_model_id · quote_id)과 한 줄씩 짝을
 * 이루고, 내려받기·지우기 통로가 「주인 종류 → 물을 권한」 표를 그 목록으로 돈다.
 * 종류 서류함의 주인 칸(product_model_kind)은 **FK 가 아니라 enum** 이라
 * (schema/attachments.ts 의 "이 주인은 행이 아니라 분류다") 그 짝이 성립하지 않고,
 * 목록에 끼워 넣으면 「주인 종류는 셋이다」를 못 박아 둔 기존 시험과 통로 표가
 * 모두 그 사실을 다르게 말하게 된다.
 *
 * 🔴 **받는 분류는 제품 모델과 같은 집합이다 — 목록을 베끼지 않는다.** 종류
 * 서류함에 올라오는 것은 모델 기본 자료와 같은 성격의 서류(점검표 · 파라미터 ·
 * 통전검사 · 회로도 …)이고, 한 단 위에서 공유된다는 것만 다르다. 그래서 집합을
 * 손으로 적지 않고 `isAttachmentCategoryAllowedForOwner(…, "PRODUCT_MODEL")` 을
 * 그대로 돌려 쓴다 — 모델 쪽 집합이 넓어지거나 좁아지는 날 이 서류함이 저절로
 * 따라온다(한쪽만 고쳐져 「화면에는 보이는데 통로가 거절하는」 날이 오지 않는다).
 */
export function isAttachmentCategoryAllowedForProductModelKind(category: AttachmentCategory): boolean {
  return isAttachmentCategoryAllowedForOwner(category, "PRODUCT_MODEL");
}

/** 종류 서류함의 올리기 칸에 내놓을 분류 — 모델 파일 구역과 같은 목록·같은 차례다. */
export function attachmentCategoriesForProductModelKind(): AttachmentCategory[] {
  return attachmentCategoriesForOwner("PRODUCT_MODEL");
}

/**
 * ── 악성코드 검사 상태 ────────────────────────────────────────────────────
 * 검사 엔진은 아직 없다. 이번 단계에서 만드는 것은 **상태를 적을 자리**뿐이고,
 * 모든 행은 NOT_SCANNED 로 시작한다.
 *
 * 자리를 지금 만들어 두는 이유: 나중에 엔진을 붙일 때 컬럼을 새로 만들면 이미
 * 저장된 파일 전부가 "검사한 적 있는지 없는지 알 수 없는" 상태가 된다. 처음부터
 * NOT_SCANNED 로 남겨 두면 그 파일들은 "검사 안 함"이 사실로 기록된 것이다.
 *
 * 데모 파일의 LocalMalwareScanStatus 와 값이 다르다(BLOCKED/ERROR 대신
 * INFECTED/FAILED). 데모 쪽 값을 따라가지 않은 것은 승인된 설계가
 * INFECTED/FAILED 이기 때문이고, 두 목록을 섞어 쓰지 않는다 — 데모는 데모대로
 * 남고 이 목록만 DB enum이 된다.
 */
export const MALWARE_SCAN_STATUS_CODES = [
  "NOT_SCANNED",
  "PENDING",
  "CLEAN",
  "INFECTED",
  "FAILED",
] as const;

export type MalwareScanStatus = (typeof MALWARE_SCAN_STATUS_CODES)[number];

export const malwareScanStatusLabels: Record<MalwareScanStatus, string> = {
  NOT_SCANNED: "미검사",
  PENDING: "검사 대기",
  CLEAN: "이상 없음",
  INFECTED: "감염 확인",
  FAILED: "검사 실패",
};

/** 새 첨부 행이 갖는 초기 검사 상태. DB 기본값과 같아야 한다. */
export const DEFAULT_MALWARE_SCAN_STATUS: MalwareScanStatus = "NOT_SCANNED";

export function isMalwareScanStatus(value: string): value is MalwareScanStatus {
  return (MALWARE_SCAN_STATUS_CODES as readonly string[]).includes(value);
}
