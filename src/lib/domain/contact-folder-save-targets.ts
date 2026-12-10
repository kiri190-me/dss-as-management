import { attachmentCategoryLabels, type AttachmentCategory } from "./attachment-category";
import { CONTACT_FOLDER_COMMON_FOLDER_NAME } from "./contact-folder-naming";

/**
 * ============================================================================
 * [연락서 폴더에 저장] — **어느 폴더에 넣을 것인가** (2026-11-18)
 * ============================================================================
 * 수리 건 상세 「파일 관리」의 [그 종류 공통 서류] · [이 제품 모델 전용 서류] 구역에서
 * 한 줄의 [연락서 폴더에 저장]을 누르면, 2026-10-08 부터 **곧바로 `공통` 에** 꽂혔다.
 * 2026-11-18 사용자 결정으로 그 사이에 **고르는 창**이 하나 들어간다 — 사람이 넣을 폴더를
 * 고른 뒤에 꽂는다.
 *
 * ── 🔴 고를 거리는 **「공통」 + 서류 분류 열하나**다 ───────────────────────
 * 분류 스물넷(domain/attachment-category.ts) 전부를 내놓지 않는다. 사용자가 세 안 중에서
 * 「공통 + 서류 분류만」을 골랐다(2026-11-18 — 그때는 열둘이었고, 2026-11-26 에 DATA 가
 * 더해져 열셋이 됐다가, 2026-12-10 에 둘이 빠져 **열하나**가 됐다. 아래 두 항목 참조):
 *  · **사진 분류 다섯**(인수 사진 · 외관 상태 · 수리 중 · 수리 후 · 출하 사진)과
 *    **파일관리에서 거둔 다섯**(견적서 · 오실로스코프 데이터 · 로그 파일 · 펌웨어 ·
 *    회로도), 그리고 스크린샷 · 파라미터 · 통전검사는 **뺀다.**
 *    (2026-11-18 에는 이 줄이 「데이터류 넷(오실로스코프 데이터 · 로그 파일 · 펌웨어 ·
 *     파라미터)」이었다 — 2026-12-10 에 견적서 · 회로도가 그 옆으로 옮겨 가면서 묶는
 *     이름을 넓혔다. 빠지는 쪽은 열하나에서 **열셋**으로 늘었다.)
 *  · 까닭은 **부르는 자리**다 — 이 단추는 [공통서류] · [전용서류] 구역에서만 서고, 그 줄이
 *    가리키는 것은 점검표 같은 **서류**다. 사진 분류를 섞으면 목록이 스물넷이 되어
 *    사람이 고르기 어렵고, 실제로 고를 일이 없는 칸이 대부분을 차지한다.
 *
 * 🔴 **빠진 분류가 사라진 것은 아니다.** 올리기 통로는 여전히 분류 스물넷을 다 받고
 * (isAttachmentCategoryAllowedForOwner), 그쪽으로 올린 파일은 그대로 제 분류 폴더로 간다.
 * 여기서 좁힌 것은 **이 단추가 내미는 선택지**뿐이다.
 *
 * ── 🔴 DATA 가 **들어왔다** (2026-11-26 사용자) ──────────────────────────
 * 그날 첨부 분류에 `DATA` 가 더해졌고(기타 바로 앞), 사용자가 **이 창에도 내놓기로**
 * 정했다. 그래서 2026-11-18 의 열둘이 열셋이 됐다 — 늘어난 것은 그 한 줄뿐이고
 * 나머지 열둘의 값도 차례도 한 글자도 안 바뀌었다. (그 뒤 2026-12-10 에 둘이 빠져
 * 열하나가 됐고, `DATA` 는 열셋째에서 **열째**로 밀렸다 — 아래 항목.)
 *
 * 🔴 **그 자리는 `REPAIR_REQUEST` 와 `OTHER` 사이다** — 차례는 전체 분류 목록의
 * 차례를 따르고(바로 아래 항목), 거기서 DATA 가 그 자리이기 때문이다. 「새로 더한
 * 것이니 끝에」 하고 `OTHER` 뒤로 내리면 「기타는 언제나 맨 끝」이 깨진다.
 *
 * ── 🔴 견적서 · 회로도가 **나갔다** (2026-12-10 개선요청) ────────────────
 * 그날 수리 건 상세 [파일관리]의 분류에서 다섯(견적서 · 오실로스코프 데이터 · 로그 파일 ·
 * 펌웨어 · 회로도)을 거뒀다(domain/attachment-category.ts 의
 * REPAIR_CASE_RETIRED_CATEGORIES). 이 창에 서 있던 것은 그중 **견적서 · 회로도 둘**이라
 * 열셋이 **열하나**가 됐다 — 나머지 셋은 2026-11-18 에 이미 빠져 있었다.
 *
 * 🔴 **까닭이 「서류가 아니라서」가 아니다.** 둘 다 서류가 맞고, 2026-11-18 의 기준으로는
 * 지금도 설 자리다. 뺀 까닭은 **수리 건에서 그 분류를 더 쓰지 않기로 했기** 때문이고,
 * 그래서 이 창(수리 건 상세에서만 서는 창)에서도 함께 내린다. 두 목록이 같은 결정을
 * 따르되 자동으로 묶여 있지는 않다 — 분류 쪽은 주인을 가리는 규칙이고 여기는 「이 단추가
 * 내미는 선택지」라, 다음에 또 거두는 분류가 생기면 **여기도 손으로** 지워야 한다.
 *
 * 🔵 제품 모델 · 종류 서류함 쪽에는 회로도가 그대로 남아 있다(위 참조) — 이 창이 수리 건
 * 상세의 것이라 여기서만 내려간 것이지, 회로도라는 분류가 사라진 것이 아니다.
 *
 * 🔵 **`DATA` 가 가리키는 폴더는 이 창의 다른 칸들과 성격이 하나 다르다** — 그 폴더
 * (`연락서폴더/DATA/`)는 분류 폴더가 생기기 전부터 있던 자리이고, [DATA에 저장]
 * 단추도 같은 곳에 꽂는다(domain/contact-folder-naming.ts 의
 * CONTACT_FOLDER_DATA_FOLDER_NAME). 이름표가 영문 `DATA` 인 것도 그래서다 —
 * 이 창에 뜨는 글자도 그대로 `DATA` 이고, 한글로 옮기면 폴더가 둘로 갈라진다.
 *
 * ── 🔴 보일 글자를 여기 적지 않는다 ─────────────────────────────────────
 * 이름표는 domain/attachment-category.ts 의 `attachmentCategoryLabels` 한 자리에만 있다.
 * 베껴 적으면 이름표가 바뀌는 날 **이 창만 옛 글자**로 남고, 그 어긋남은 오류 없이 화면에서만
 * 드러난다. 여기서 새로 정하는 것은 **고를 코드 열하나와 그 차례**뿐이다.
 *
 * ── 🔴 차례는 전체 분류 목록의 차례 그대로다 ────────────────────────────
 * 손으로 적되 `ATTACHMENT_CATEGORY_CODES` 를 거른 결과와 **같아야 한다**(아래 시험이 잰다).
 * 그래야 「기타는 언제나 맨 끝」 같은 그 목록의 규율이 이 창에서도 지켜지고, 올리기 칸의
 * 차례와 이 창의 차례가 갈라지지 않는다.
 *
 * ── 🔴 서버도 이 목록을 **제 손으로** 본다 ──────────────────────────────
 * 고른 값은 브라우저가 보낸다 — 주소는 아무 웹페이지나 만든다. 「화면에서 열하나만 보여
 * 주니까」는 울타리가 아니므로, 통로가 아래 readContactFolderSaveTarget 으로 다시 가른다
 * (app/api/repair-cases/[id]/share-docs/contact-folder/route.ts).
 *
 * 순수 파일이다 — server-only · React · drizzle 을 물지 않는다(창과 통로가 함께 쓴다).
 * ============================================================================
 */

/**
 * 고를 수 있는 **서류 분류 열하나**. 차례가 곧 창에 서는 차례다(위 머리말).
 *
 * 🔴 `공통` 은 여기 없다 — 분류가 아니라 **지금까지의 자리**이고, 고르는 창에서는 맨 위에
 * 따로 선다(아래 CONTACT_FOLDER_SAVE_TARGET_OPTIONS).
 *
 * 🔴 **`QUOTE`(견적서)와 `CIRCUIT_DIAGRAM`(회로도)은 2026-12-10 에 나갔다** — 되돌리지
 * 말 것(위 머리말의 「견적서 · 회로도가 나갔다」). 바로 아래 `SIGNED_QUOTE_PDF` ·
 * `QUOTE_EXCEL` 은 **견적서 주인에 붙는 다른 두 칸**이라 그대로 남는다 — 이름이 닮아
 * 셋을 한 덩어리로 보기 쉽다.
 */
export const CONTACT_FOLDER_SAVE_TARGET_CATEGORIES = [
  "INSPECTION_REPORT",
  "REPAIR_REPORT",
  "KYOSAN_DOCUMENT",
  "CUSTOMER_DOCUMENT",
  "SIGNED_QUOTE_PDF",
  "QUOTE_EXCEL",
  "CHECKLIST",
  "PASS_SLIP",
  "REPAIR_REQUEST",
  // 🔴 2026-11-26 사용자가 더한 줄(그때는 열셋째였고 2026-12-10 에 둘이 빠져 지금은
  // 열째다). 자리는 **전체 분류 목록의 차례 그대로**다 —
  // 거기서도 DATA 가 수리 의뢰서와 기타 사이에 있다. 「기타는 언제나 맨 끝」이라
  // `OTHER` 뒤로 내리지 말 것(위 머리말의 「DATA 가 들어왔다」).
  "DATA",
  "OTHER",
] as const satisfies readonly AttachmentCategory[];

export type ContactFolderSaveTargetCategory = (typeof CONTACT_FOLDER_SAVE_TARGET_CATEGORIES)[number];

/** 이 값이 고를 수 있는 분류인가. 🔴 **통로가 쓰는 울타리**다(화면이 아니라). */
export function isContactFolderSaveTargetCategory(value: string): value is ContactFolderSaveTargetCategory {
  return (CONTACT_FOLDER_SAVE_TARGET_CATEGORIES as readonly string[]).includes(value);
}

/**
 * 창에서 `공통` 칸이 쓰는 값. 🔴 **분류 코드가 아니다** — 분류 목록에 없는 글자여야 한다
 * (아래 시험이 겹치지 않는지 잰다). 화면은 `공통` 일 때 통로에 이 값을 **보내지 않는다**
 * (주소가 2026-10-08 과 한 글자도 달라지지 않게). 그래도 통로는 이 값을 받아 주는데,
 * 나중에 화면이 명시적으로 보내게 바뀌어도 조용히 400 이 되지 않게 하려는 것이다.
 */
export const CONTACT_FOLDER_SAVE_TARGET_COMMON_VALUE = "COMMON";

export type ContactFolderSaveTargetOption = {
  /** 라디오의 값 — 분류 코드이거나 `공통` 의 값이다. */
  value: string;
  /** 사람이 보는 글자. 🔴 이름표 표에서 그대로 온다(여기서 짓지 않는다). */
  label: string;
  /** 🔴 `null` 이면 `공통` — 지금까지의 자리이고, 창의 **기본 선택**이다. */
  category: ContactFolderSaveTargetCategory | null;
};

/**
 * 창에 서는 **열둘**: 맨 위가 `공통`(기본 선택), 그 뒤로 서류 분류 열하나.
 *
 * 🔴 `공통` 의 글자도 베끼지 않는다 — 폴더 이름을 정한 상수를 그대로 쓴다
 * (domain/contact-folder-naming.ts 의 CONTACT_FOLDER_COMMON_FOLDER_NAME). 사람이 탐색기에서
 * 보게 될 폴더 이름과 창의 글자가 같아야 한다.
 */
export const CONTACT_FOLDER_SAVE_TARGET_OPTIONS: readonly ContactFolderSaveTargetOption[] = [
  { value: CONTACT_FOLDER_SAVE_TARGET_COMMON_VALUE, label: CONTACT_FOLDER_COMMON_FOLDER_NAME, category: null },
  ...CONTACT_FOLDER_SAVE_TARGET_CATEGORIES.map((category) => ({
    value: category,
    label: attachmentCategoryLabels[category],
    category,
  })),
];

/**
 * 고른 자리의 **폴더 이름** — 화면이 「어디에 넣었는가」를 말할 때 쓴다.
 *
 * 🔴 분류 쪽은 이름표 그대로이고, 서버가 만드는 폴더 이름도 같은 이름표에서 나온다
 * (contactFolderCategoryFolderName 이 그 이름표를 다듬는다). 열하나가 다듬기를 지나도 글자가
 * 바뀌지 않는다는 사실은 아래 시험이 **둘을 맞대어** 재므로, 금지 글자가 섞인 이름표가
 * 생기는 날 조용히 어긋나지 않고 시험이 걸린다.
 */
export function contactFolderSaveTargetLabel(category: ContactFolderSaveTargetCategory | null): string {
  return category === null ? CONTACT_FOLDER_COMMON_FOLDER_NAME : attachmentCategoryLabels[category];
}

/** 통로가 받은 값을 가른 결과. 🔴 `null` 은 **거절**이다(「공통」이 아니다). */
export type ContactFolderSaveTarget =
  | { kind: "common" }
  | { kind: "category"; category: ContactFolderSaveTargetCategory };

/**
 * 통로가 받은 `?category=` 를 가른다. **던지지 않는다.**
 *
 *  · 칸이 아예 없거나 빈 글자 → 🔴 **`공통`**. 2026-10-08 부터의 동작 그대로다 — 아무것도
 *    고르지 않은 사람에게 예전과 다른 일이 일어나면 안 된다.
 *  · 창의 `공통` 값 → 같은 자리(위 상수 주석).
 *  · 고를 수 있는 분류 열하나 → 그 분류.
 *  · 그 밖의 모든 것(사진 분류 · 없는 코드 · 소문자 · 폴더 이름) → **null = 거절.**
 *    🔴 「모르면 공통」으로 삼키지 않는다 — 삼키면 틀린 값을 보낸 쪽이 그 사실을 영영
 *    모르고, 사람은 고른 적 없는 폴더에서 파일을 찾게 된다.
 */
export function readContactFolderSaveTarget(value: string | null | undefined): ContactFolderSaveTarget | null {
  const picked = typeof value === "string" ? value.trim() : "";
  if (picked === "" || picked === CONTACT_FOLDER_SAVE_TARGET_COMMON_VALUE) return { kind: "common" };
  return isContactFolderSaveTargetCategory(picked) ? { kind: "category", category: picked } : null;
}
