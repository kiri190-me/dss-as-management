import { attachmentCategoriesForOwner } from "./attachment-category";
import {
  CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH,
  contactFolderCategoryFolderName,
} from "./contact-folder-naming";
import { isSafeFileNameString } from "./local/attachments/filename";
import { checkQuoteFolderRelativePath } from "./quote-folder-link";
import { isIgnoredShareFolderEntryName, sanitizeShareFolderNamePiece } from "./share-folder-naming";

/**
 * ============================================================================
 * [연락서에 저장] — **연락서 폴더 안의 어느 자리인가** (2026-12-10)
 * ============================================================================
 * 2026-11-18 의 고르기 창은 **라디오 목록**이었다(`공통` + 서류 분류 열하나). 쓰는 분이
 * 그것을 탐색기 모양으로 바꾸라고 했다:
 *
 *   「기존의 [분류 목록]중에서 선택하는 방식에서 [공유 폴더]모양으로 해서 폴더를 만들기도
 *     하고, 폴더 속에 폴더를 만들 수도 있도록 해줘. 버튼은 [취소]/[이 위치에 저장]으로」
 *
 * 그래서 고른 값이 **코드 하나**(`QUOTE_EXCEL` 같은 것)에서 **자리 하나**(연락서 폴더
 * 안에서의 상대 경로)로 바뀌었다. 이 파일이 그 자리의 규칙을 쥔다.
 *
 * ── 🔴 **두 겹까지다** (쓰는 분이 정한 것) ──────────────────────────────
 * 연락서 폴더 아래로 폴더를 **두 번까지** 판다. 세 겹째는 화면이 막고(들어가는 단추를 안
 * 그린다), 🔴 **통로가 값으로 다시 막는다** — 주소는 아무 웹페이지나 만든다. 깊이가
 * 곧 경로 길이라, 한 겹이 늘 때마다 파일 이름에 남는 자리가 21 자씩 줄어든다
 * (domain/contact-folder-naming.ts 의 contactFolderFileMaxNameLengthAtDepth).
 *
 * ── 🔴 **읽는 규칙을 새로 짜지 않았다** ─────────────────────────────────
 * 경로 글자 검사는 **목록 통로가 쓰는 그 함수**다(checkQuoteFolderRelativePath —
 * domain/quote-folder-link.ts). `..` · `.` · 절대 경로 · 드라이브 문자 · UNC · 제어문자 ·
 * Windows 금지 글자 · 빈 마디 · 끝이 점 · 공백인 마디까지 여덟 갈래로 거절한다. 베껴
 * 적으면 한쪽만 고쳐져 **읽을 수 있는 자리와 쓸 수 있는 자리가 갈라진다.**
 *
 * 🔴 그 위에 **이 파일이 더하는 울타리가 셋**이다:
 *  ① **깊이 두 겹** — 마디가 셋 이상이면 거절.
 *  ② **목록이 감추는 이름은 자리가 될 수 없다**(`.사진` · `~$x` · `Thumbs.db`). 탐색기형
 *     창은 그런 줄을 아예 안 보여 주므로 사람이 고를 수 없는 자리이고, 거기에 쓰면
 *     **넣었다는 말은 나오는데 화면에도 탐색기에도 안 보이는 파일**이 생긴다.
 *  ③ 🔴 **마디 하나는 이름 하나여야 한다** — 위 검사가 구분자를 이미 막지만, 이 값이
 *     그대로 `path.join` 에 들어가는 자리라 **값 쪽에서도** 한 겹 더 본다
 *     (storage/contact-folder-archive.ts 가 같은 함수로 다시 읽는다).
 *
 * 🔴 **`assertInsideShareFolderRoot` 로는 모자란다.** 그 함수가 보는 것은 **공유폴더
 * 루트** 안인가이고, `D260908 …/../D260911 …` 은 루트 안이면서 **남의 수리 건 폴더**다.
 * 그래서 `..` 는 디스크를 보기 전에 **여기서** 끊는다 — 그것이 이 파일이 있는 까닭의 절반이다.
 *
 * ── 🔴 **빈 글자는 거절이 아니다** ──────────────────────────────────────
 * 빈 글자는 **연락서 폴더 바로 아래**(겹 0)다 — 탐색기에서 맨 위에 선 채로 [이 위치에
 * 저장]을 누른 자리이고, 쓰는 분이 그 자리를 막으라고 한 적이 없다. 🔴 통로에서 「칸이
 * 아예 없다」와 섞이지 않게 **`has()` 로 가른다**(칸이 없으면 2026-10-05 부터의 `DATA`).
 *
 * 순수 파일이다 — server-only · React · drizzle 을 물지 않는다(창 · 통로 · 저장 모듈이
 * 함께 쓴다).
 * ============================================================================
 */

/** 🔴 연락서 폴더 아래로 팔 수 있는 **겹 수**. 쓰는 분이 정한 값이다(머리말). */
export const CONTACT_FOLDER_PLACE_MAX_DEPTH = 2;

/** 자리의 마디를 잇는 글자. 🔴 **목록 통로의 `?path=` 와 같은 구분자**다(`\` 가 아니다). */
export const CONTACT_FOLDER_PLACE_SEPARATOR = "/";

/**
 * 창이 처음 서 있는 자리 — 🔴 **연락서 폴더 맨 위**(빈 배열).
 *
 * ── 🔴 **2026-12-10 에 두 번 바뀐 자리다** ──────────────────────────────
 *  · 2026-11-18 의 창은 라디오 목록이었고 기본 선택이 `공통` 이었다.
 *  · 그날 낮의 지시는 「기본 자리를 `DATA` 로」였고 실제로 그렇게 만들었다.
 *  · 🔴 **그날 오후, 쓰는 분이 띄워 보고 뒤집었다** — 창이 열리면 **연락서 폴더 맨 위**에
 *    서야 하고, `DATA` 는 그 안의 폴더 **중 하나**로 보여야 한다. 한 겹 들어간 채로 열면
 *    빵부스러기가 `연락서 폴더 › DATA` 로 시작해, 사람이 **어디서 출발한 것인지** 모른 채
 *    [위로]를 먼저 눌러야 했다.
 *
 * 🔴 **되돌리지 말 것.** 「기본이 `DATA` 여야 한다」는 글이 지시서에 남아 있지만 그것은
 * 화면을 보기 전의 판단이고, 쓰는 분이 화면을 보고 바꾼 쪽이 뒤엣것이다.
 */
export const CONTACT_FOLDER_PLACE_DEFAULT: readonly string[] = [];

/**
 * 🔴 **[새 폴더]에서 고를 수 있는 이름들** (2026-12-10 오후 · 2026-12-11 쓰는 분).
 *
 *   「[+새 폴더]를 눌렀을 때, **분류 목록중에서 선택하든 폴더 명을 적든지** 할 수 있도록」
 *     (2026-12-10 오후)
 *   「폴더 이름 템플릿을 **알약이 아니라 드롭다운 형식**으로 바꾸고, 내용을 **이 분류들**로」
 *     (2026-12-11 — 수리 건 [파일관리]의 「분류」 칸을 가리키며)
 *
 * ── 🔴 **2026-12-11 — 거리가 「수리 건에서 고를 수 있는 분류」가 됐다** ──────
 * 그 전에는 2026-11-18 라디오 목록(CONTACT_FOLDER_SAVE_TARGET_CATEGORIES)을 그대로 썼다.
 * 그 목록은 **가리킨 서류 한 줄**을 어느 분류 폴더에 넣을까를 고르던 것이라 **서류만**
 * 담고 있었다 — 사진 분류 다섯(인수 사진 · 외관 상태 · 수리 중 · 수리 후 · 출하 사진)이
 * 빠져 있고, 견적서에 붙는 두 칸(결재 견적서 PDF · 수기 견적서 엑셀)은 들어 있었다.
 *
 * 🔴 쓰는 분이 가리킨 것은 **수리 건 [파일관리]의 「분류」 칸**이고, 그 칸의 목록은
 * `attachmentCategoriesForOwner("REPAIR_CASE")` 하나가 짓는다
 * (components/repair-cases/files/FilesScreen.tsx 의 REPAIR_CASE_UPLOAD_CATEGORIES).
 * 그래서 **그 함수를 그대로 부른다** — 두 화면이 한 글자도 갈라질 수 없게. 🔵 그 함수가
 * 들고 있는 뜻이 「수리 건에 **새로 붙일 수 있는** 분류」라, 위 두 어긋남이 함께 풀린다:
 * 사진 다섯이 들어오고 견적서 두 칸은 **주인이 견적서**라 저절로 빠진다.
 *
 * 🔴 **2026-12-10 에 거둔 다섯은 여기에도 없다**(견적서 · 오실로스코프 데이터 · 로그 파일 ·
 * 펌웨어 · 회로도). 그 판정도 베끼지 않는다 — 위 함수가 REPAIR_CASE_RETIRED_CATEGORIES 를
 * 제 안에서 지나기 때문이다(domain/attachment-category.ts). 「분류 전부로」 하고 목록을
 * 손으로 적으면 **수리 건에서 더 쓰지 않기로 한 분류의 폴더가 다시 생긴다.**
 *
 * 🔴 **`공통` 이 빠졌다**(2026-12-11). 쓰는 분이 가리킨 목록에 없다 — 그것은 분류가 아니라
 * **접수가 만드는 자리**이고, 그 폴더는 종류 공통 서류가 들어올 때 자동 저장이 알아서
 * 만든다(server/services/create-repair-case.ts · storage/contact-folder-archive.ts 의
 * copyCommonInto). 🔵 **없어진 기능이 아니다** — 이름 칸에 직접 적으면 지금도 만들 수 있고,
 * 이미 있는 건에서는 목록에 폴더로 보인다.
 *
 * 🔴 **이름을 여기서 짓지 않는다.** 자동 저장이 만드는 폴더와 **같은 이름**이어야 하므로
 * (다르면 같은 뜻의 폴더가 둘 생긴다) 그 이름을 짓는 함수를 그대로 부른다
 * (contactFolderCategoryFolderName — 2026-12-11 실측으로 열넷 모두 글자를 돌려준다).
 *
 * 🔴 **차례도 여기서 정하지 않는다** — 위 함수가 ATTACHMENT_CATEGORY_CODES 의 차례를
 * 그대로 내놓는다. 그래서 인수 사진이 처음이고 「기타는 언제나 맨 끝」이 여기서도 지켜진다.
 *
 * 🔵 **골라도 곧바로 만들지 않는다** — 창은 이 글자를 이름 칸에 적어 줄 뿐이고, 사람이
 * [만들기]를 눌러야 생긴다. 앱은 폴더를 **지우지 않으므로**, 잘못 고른 한 번이 되돌릴 수
 * 없는 폴더가 되면 안 된다. 🔴 2026-12-11 에 생김새가 알약 격자에서 **드롭다운**으로
 * 바뀌었어도 그대로다 — 드롭다운은 「고르는 순간 일이 벌어지는」 꼴로 읽히기 쉬워서, 창이
 * 그 사실을 곁말로 먼저 말한다(SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_SUGGEST_HINT).
 */
export function contactFolderNewFolderSuggestions(): string[] {
  const names = attachmentCategoriesForOwner("REPAIR_CASE").map((category) =>
    contactFolderCategoryFolderName(category)
  );
  return names.filter((name): name is string => name !== null && name.length > 0);
}

/**
 * 자리를 **한 마디씩** 돌려준다. 🔴 **거절이면 `null`** — 빈 배열(= 연락서 폴더 바로
 * 아래)과 섞으면 안 된다.
 *
 *  · `null` · `undefined` · 글자가 아님 → **거절**. 🔴 「칸이 없다」는 부르는 쪽이
 *    `has()` 로 먼저 가른다(머리말) — 여기서 삼키면 통로마다 기본값이 달라진다.
 *  · `""` → **빈 배열**(연락서 폴더 바로 아래).
 *  · 그 밖 → 위 세 울타리를 지나면 마디들, 하나라도 걸리면 **거절**.
 */
export function readContactFolderPlace(value: string | null | undefined): string[] | null {
  if (typeof value !== "string") return null;
  if (value === "") return [];
  if (checkQuoteFolderRelativePath(value) !== null) return null;

  const segments = value.split(CONTACT_FOLDER_PLACE_SEPARATOR);
  if (segments.length > CONTACT_FOLDER_PLACE_MAX_DEPTH) return null;
  for (const segment of segments) {
    if (!isContactFolderPlaceSegment(segment)) return null;
  }
  return segments;
}

/**
 * 마디 하나가 **그 자리에 설 수 있는 이름**인가 — 🔴 **디스크를 보지 않는다.**
 *
 * 위 readContactFolderPlace 와 저장 모듈이 **함께** 쓴다. 저장 모듈이 한 번 더 보는 까닭은
 * 통로가 하나가 아니고(첨부 · 가리킨 서류) 늘 수 있기 때문이다 — 새 통로가 이 검사를
 * 빠뜨려도 디스크에는 닿지 않아야 한다.
 */
export function isContactFolderPlaceSegment(segment: string): boolean {
  if (typeof segment !== "string" || segment.length === 0) return false;
  // 🔴 마디 하나는 **이름 하나**다 — 구분자 · 상위 이동이 한 글자도 없어야 한다.
  if (segment.includes("/") || segment.includes("\\")) return false;
  if (segment === "." || segment === "..") return false;
  // 🔴 목록이 감추는 이름은 고를 수 없는 자리다(머리말 ②).
  if (isIgnoredShareFolderEntryName(segment)) return false;
  return true;
}

/** 마디들 → 통로에 실어 보낼 글자. 빈 배열이면 **빈 글자**(연락서 폴더 바로 아래)다. */
export function contactFolderPlaceToQuery(segments: readonly string[]): string {
  return segments.join(CONTACT_FOLDER_PLACE_SEPARATOR);
}

/**
 * 🔴 이 자리에서 **한 겹 더 갈 수 있는가** — 들어가기와 [새 폴더]가 **같은 판정**을 쓴다.
 *
 * 둘이 같은 까닭: 세 겹째 폴더가 생기는 길이 그 둘뿐이고, 한쪽만 막으면 **다른 쪽으로
 * 뚫린다.** 🔴 화면이 숫자를 제 손으로 세지 않게 함수로 내놓는다 — 상한이 바뀌는 날
 * 화면 두 자리와 통로가 함께 움직여야 한다.
 *
 * 🔴 **이것은 가림막일 뿐이다.** 진짜 울타리는 통로와 저장 모듈이고(둘 다 값으로 막는다),
 * 여기서 하는 일은 **눌러도 막히는 단추를 안 내미는** 것뿐이다.
 */
export function canAddContactFolderDepth(place: readonly string[]): boolean {
  return place.length < CONTACT_FOLDER_PLACE_MAX_DEPTH;
}


/**
 * 🔴 길 표시의 **맨 앞 토막** — 연락서 폴더 그 자체를 가리키는 말.
 *
 * 🔴 **그 폴더의 진짜 이름을 쓰지 않는다**(고객사 · 모델 · L/N · S/N 이 들어 있다 —
 * domain/contact-folder-naming.ts). 창은 「무엇을 넣는가」를 이미 머리에 적고 있으므로
 * 길 표시까지 고객 정보를 되풀이할 까닭이 없다.
 */
export const CONTACT_FOLDER_PLACE_ROOT_LABEL = "연락서 폴더";

/**
 * ============================================================================
 * 🔴 **[새 폴더]** — 사람이 적는 폴더 이름을 **거절형**으로 본다 (2026-12-10)
 * ============================================================================
 * 🔴 **거절형을 고른 까닭은 파일 이름 칸과 같다**(domain/contact-folder-save-file-name.ts
 * 머리말): 이 글자는 **사람이 방금 적은 이름**이다. 치환형으로 받으면 `2026/11 측정` 이
 * 조용히 `2026 11 측정` 이 되고, 그 사람은 제가 적은 이름이 바뀐 줄 모른 채 탐색기에서
 * 적은 이름을 찾는다. 틀린 글자는 **그 자리에서 말해 주는 것**이 맞다.
 *
 * 🔴 그렇다고 치환형이 빠진 것은 아니다 — 거절을 지난 글자도 저장 모듈에서
 * `contactFolderUploadFolderName`(= truncate + sanitize)을 지나므로 경로 예산과 금지 글자
 * 표는 거기서 한 번 더 지켜진다. 두 자가 겹쳐 서 있고, 거절형은 그 **앞의 한 겹**이다.
 * ============================================================================
 */

/** 적은 이름이 너무 길다 — 🔴 숫자를 여기서 짓지 않는다(경로 예산이 정한 20 자). */
export const CONTACT_FOLDER_NEW_FOLDER_TOO_LONG_REASON = `폴더 이름이 너무 깁니다(${CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH}자까지).`;

/** 경로를 깨는 글자 · 제어문자. 🔴 **폴더 이름은 경로가 아니다.** */
export const CONTACT_FOLDER_NEW_FOLDER_PATH_REASON =
  "폴더 이름에 경로 글자(/ \\ ..)나 보이지 않는 글자를 넣을 수 없습니다.";

/**
 * 🔴 다듬기가 글자를 바꾸는 이름 — Windows 가 이름에 안 받는 글자(`: * ? " < > |`)와
 * 끝의 점이 여기로 모인다. **바꿔서 만들지 않고 돌려보낸다**(위 머리말).
 */
export const CONTACT_FOLDER_NEW_FOLDER_CHARACTER_REASON =
  '폴더 이름에 쓸 수 없는 글자가 있습니다(: * ? " < > | 과 끝의 점 · 공백).';

/** 디스크에는 만들어지지만 **목록에 안 보이는** 이름. */
export const CONTACT_FOLDER_NEW_FOLDER_HIDDEN_REASON =
  "공유폴더 목록이 감추는 이름입니다(점 · ~$ 로 시작하거나 Thumbs.db · desktop.ini) — 다른 이름을 적어 주세요.";

/** 🔴 아무것도 안 적었다 — 창이 [만들기]를 눌렀을 때만 말한다(열자마자 꾸짖지 않는다). */
export const CONTACT_FOLDER_NEW_FOLDER_EMPTY_REASON = "폴더 이름을 적어 주세요.";

/** 🔴 세 겹째다 — 화면이 먼저 막지만 통로도 같은 말로 거절한다. */
export const CONTACT_FOLDER_NEW_FOLDER_TOO_DEEP_REASON = `폴더는 ${CONTACT_FOLDER_PLACE_MAX_DEPTH}겹까지만 만들 수 있습니다.`;

/**
 * 사람이 적은 폴더 이름이 **쓸 수 있는가** — 쓸 수 없으면 **까닭 한 줄**, 괜찮으면 `null`.
 * 생김새는 이웃 `checkContactFolderSaveFileName` 과 같다(까닭을 돌려주는 검사자).
 *
 * 🔴 **창과 통로가 이 함수 하나를 함께 쓴다.** 창은 [만들기]를 누른 자리에서 보고 걸리면
 * **창을 닫지 않고** 까닭을 그대로 보여 준다. 통로는 디스크를 보기 전에 다시 본다 —
 * 주소는 아무 웹페이지나 만들기 때문이다. 🔴 까닭을 두 곳에서 지어 적지 않는 것이
 * 핵심이다: 글귀가 갈라지면 화면이 말하는 것과 서버가 말하는 것이 서로 다른 날이 온다.
 */
export function checkContactFolderNewFolderName(value: string | null | undefined): string | null {
  const typed = typeof value === "string" ? value.trim() : "";
  if (typed === "") return CONTACT_FOLDER_NEW_FOLDER_EMPTY_REASON;
  if (Array.from(typed).length > CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH) {
    return CONTACT_FOLDER_NEW_FOLDER_TOO_LONG_REASON;
  }
  // 🔴 경로 글자 · 제어문자 — 올리기 통로가 파일 이름에 쓰는 그 자다(베끼지 않는다).
  if (!isSafeFileNameString(typed, CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH)) {
    return CONTACT_FOLDER_NEW_FOLDER_PATH_REASON;
  }
  // 🔴 **다듬기가 글자를 바꾸면 거절**이다 — 바꿔서 만들면 사람이 적은 이름과 디스크에
  //    선 이름이 달라진다. `.` · `..` 도 다듬기를 지나면 빈 글자라 여기서 함께 걸린다.
  if (sanitizeShareFolderNamePiece(typed) !== typed.normalize("NFC")) {
    return CONTACT_FOLDER_NEW_FOLDER_CHARACTER_REASON;
  }
  if (isIgnoredShareFolderEntryName(typed)) return CONTACT_FOLDER_NEW_FOLDER_HIDDEN_REASON;
  return null;
}
