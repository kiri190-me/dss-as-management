import { attachmentCategoryLabels, type AttachmentCategory } from "./attachment-category";
import {
  buildShareFolderStem,
  compareShareFolderNames,
  isIgnoredShareFolderEntryName,
  matchesShareFolderPrefix,
  numberedShareFolderFileName,
  sanitizeShareFolderNamePiece,
  shareFolderNameByteLength,
  truncateShareFolderNamePiece,
} from "./share-folder-naming";

/**
 * ============================================================================
 * A/S 수리 건마다 두는 **연락서 폴더**의 이름 규칙 (순수 — 파일시스템 없음)
 * ============================================================================
 * 사내 공유폴더에 수리 건 하나당 폴더 하나를 둔다. 사람이 탐색기로 여는 폴더라
 * 이름이 곧 목록이다:
 *
 *   <루트>/
 *     D260908 INVENIA T2RCONT-AD2 WN3947 1802034 점검요청/
 *     = 인수번호 고객사 모델명 L/N S/N 신고증상
 *
 * 다듬기 · 비교 · 길이 줄이기의 원시 규칙은 domain/share-folder-naming.ts 에 있다
 * (견적서 폴더와 **같은 한 벌**이다 — 금지 글자 표가 갈라지지 않게).
 *
 * ── 🔴 찾는 열쇠는 **인수번호 하나뿐**이다 ───────────────────────────────
 * 이 저장소는 이미 같은 판단을 내려 두었다(kyosan/report-match.ts 머리말).
 * 인수번호는 `repair_cases.intake_number` 에 유니크가 걸려 있고 `D`+YY+MM+2자리
 * **정확히 7자**로 CHECK 가 걸려 있으며(vendor/dss-core/src/schema/repair-cases.ts),
 * 수정 통로가 없다(validation/repair-case-update-input.ts 의 고칠 수 있는 칸 목록에
 * `intakeNumber` 가 없다). 그래서 번호 하나는 수리 건 **0 또는 1 개**를 가리킨다.
 *
 * 나머지 넷은 **전부 사후 수정된다.** 고객사명 · 모델명은 마스터에서 고치면
 * (updateCustomer · updateProductModel) 그 고객사의 **모든 건이 한꺼번에** 바뀐다.
 * 그러므로:
 *   · **찾을 때는 인수번호만 쓴다.** 모델 · S/N · L/N · 고객사로 짝을 확정하지 않는다
 *     — 같은 장비가 여러 번 수리를 오기 때문에 S/N 으로 짝지으면 **지난번 수리 건에
 *     이번 자료를 넣는다.**
 *   · **이름을 지을 때만** 여섯 조각을 전부 쓴다(사람이 목록에서 읽기 위한 것이다).
 *
 * ── 🔴 비교할 때와 이을 때가 다르다 ─────────────────────────────────────
 * 비교는 다듬은 이름으로, 경로를 이을 때는 **디스크의 실제 이름**으로 한다. 사람이
 * 적은 폴더 이름은 공백이 두 칸이거나 한글이 풀어쓴(NFD) 모양이라, 다듬은 이름으로
 * 경로를 이으면 **없는 폴더**가 된다.
 * ============================================================================
 */

/**
 * 연락서 폴더 이름 전체의 글자 수 상한(UTF-16 단위 — Windows 경로 한도가 세는 단위).
 *
 * 🔴 견적서의 `QUOTE_ARCHIVE_MAX_STEM_LENGTH` 를 그대로 쓰지 않는다. 그 값은 **견적서
 * 루트 길이와 연도 폴더**를 전제로 뽑은 값이다 — 연락서는 루트가 다르고 연도 폴더가
 * 없다. 같은 두 한도에서 다시 계산한다:
 *
 *   루트 `\\192.168.0.222\2_AS센터\1. 수리 관련\3. 연락서(활용)\2. 연락서` = **49 자**
 *   경로 = 루트(49) + `\`(1) + 폴더 이름(N) + `\`(1) + 그 안의 파일 이름(F)
 *   폴더 안의 파일은 사람이 넣는 연락서 스캔 · 엑셀이고, 실제로 **폴더 이름을 그대로
 *   쓴 파일**이 가장 길다 — F ≤ N + `.xlsx`(5) + ` (99)`(5) = N + 10.
 *
 *   1. **엑셀은 전체 경로 218 자를 넘는 파일을 열지 못한다.**
 *      49 + 1 + N + 1 + (N + 10) ≤ 218  →  2N ≤ 157  →  **N ≤ 78**
 *      (Windows 탐색기의 260 자 한도는 이보다 넉넉하다.)
 *   2. **NAS(Linux) 파일 이름 한도는 UTF-8 255 바이트다.** 한글 한 자가 3 바이트이고,
 *      가장 긴 이름은 폴더가 아니라 그 안의 파일(N + 10)이다.
 *      (N + 10) × 3 ≤ 255  →  **N ≤ 75**
 *
 * 둘 중 작은 쪽 75 에서 **세 자를 남겨 72**. 남기는 까닭은 루트가 지금보다 한 단계
 * 깊어지거나(폴더를 하나 더 두는 날) 사람이 파일 이름을 조금 더 길게 붙여도 견디게
 * 하기 위해서다. 실제로 N = 72 일 때 경로는 205 자, NAS 파일 이름은 246 바이트다.
 *
 * 견적서 상한과 숫자가 같지만 **계산은 다르다**(견적서는 연도 폴더가 있고 줄기가
 * 경로에 두 번 들어간다). 한쪽을 고칠 일이 있어도 다른 쪽을 따라 고치지 말 것.
 */
export const CONTACT_FOLDER_MAX_NAME_LENGTH = 72;

/**
 * 🔴 **엑셀이 열 수 있는 전체 경로의 한도**(UTF-16 글자 수). 바로 위 상한도 아래 파일 이름
 * 상한들도 전부 이 한 숫자에서 나온다 — 2026-12-10 에 경로 예산을 다시 역산하면서 글 속에
 * 흩어져 있던 숫자를 상수로 꺼냈다(아래 contactFolderFileMaxNameLengthAtDepth 가 쓴다).
 * Windows 탐색기의 260 자 한도는 이보다 넉넉해 여기서 먼저 걸린다.
 */
export const CONTACT_FOLDER_MAX_PATH_LENGTH = 218;

/**
 * 🔴 연락서 공유폴더 **루트의 글자 수**:
 * `\\192.168.0.222\2_AS센터\1. 수리 관련\3. 연락서(활용)\2. 연락서` = 49 자.
 *
 * 🔴 **값 자체를 적지 않고 길이만 적는다** — 이 파일은 순수 domain 이고 설정값(.env)을
 * 읽지 않는다. 루트가 한 단계 깊어지는 날 여기 한 줄을 고치면 아래 예산이 전부 따라온다.
 */
export const CONTACT_FOLDER_ARCHIVE_ROOT_NAME_LENGTH = 49;

/**
 * 연락서 폴더 **바로 아래**에 꽂을 때 파일 이름에 남는 글자 수(= 겹 0). 95 다.
 * 🔴 숫자를 적어 두지 않고 **한도와 루트 길이에서 뽑는다**(아래
 * contactFolderFileMaxNameLengthAtDepth 머리말에 셈이 있다).
 */
export const CONTACT_FOLDER_PATH_BUDGET_FOR_FILE_NAME =
  CONTACT_FOLDER_MAX_PATH_LENGTH -
  (CONTACT_FOLDER_ARCHIVE_ROOT_NAME_LENGTH + 1 + CONTACT_FOLDER_MAX_NAME_LENGTH + 1);

/**
 * 신고증상 조각 혼자 쓸 수 있는 글자 수 상한.
 *
 * 🔴 신고증상은 **자유 입력 4000 자**까지 들어온다(validation/repair-case-input.ts 의
 * `MAX_LONG_TEXT`). 줄바꿈 · 일본어 · 금지 글자가 제한 없이 들어 있다. 전체 상한만
 * 두면 가장 긴 조각부터 줄이는 규칙에 걸려 **신고증상이 60 자쯤을 혼자 차지하고**
 * 고객사 · 모델 · L/N · S/N 이 한 글자씩 남는다 — 사람이 목록에서 못 알아본다.
 *
 * 인수번호 7 자 + 조각 사이 공백 다섯을 빼면 다섯 조각이 나눠 쓸 자리가 60 자다.
 * 신고증상에 20 자를 주면 「출력 저하 노이즈 발생」 정도가 들어가고 나머지 40 자가
 * 고객사 · 모델 · L/N · S/N 에 남는다.
 */
export const CONTACT_FOLDER_MAX_SYMPTOM_LENGTH = 20;

/**
 * 이름을 만드는 데 쓰는 수리 건의 칸. 🔴 **DB 의 빈 칸(null)을 그대로 넘긴다** —
 * 화면이 쓰는 `-`(db/mappers/repair-case.ts 의 `?? "-"`)를 넘기지 말 것. 넘겨도
 * 아래에서 빼지만, 그 자리표시는 폴더 이름에 들어갈 값이 아니다.
 */
export type ContactFolderNamingInput = {
  /** 인수번호 `D`+YY+MM+2자리. 🔴 찾는 열쇠다 — 비면 이름을 만들지 않는다. */
  intakeNumber: string;
  customerName?: string | null;
  modelName?: string | null;
  /** L/N — DB 가 nullable 이고 과거 이관 건에 실제로 비어 있다. */
  lotNumber?: string | null;
  /** S/N — 위와 같다. 🔴 고유키가 아니다(같은 S/N 에 모델이 여럿일 수 있다). */
  serialNumber?: string | null;
  /** 신고증상 — 자유 입력. 위 상한까지만 쓴다. */
  reportedSymptom?: string | null;
};

/** 이름을 만들 수 없는 입력(인수번호가 비었다). */
export class ContactFolderNamingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContactFolderNamingError";
  }
}

/** 화면 매퍼가 빈 칸에 넣는 자리표시. 폴더 이름에 들어가면 안 된다. */
const EMPTY_FIELD_PLACEHOLDER = "-";

/**
 * 조각 하나를 다듬되, 화면 자리표시(`-`)면 **빈 조각으로 친다.** 빈 조각은 이름에서
 * 빠진다 — `D260908 INVENIA T2RCONT-AD2 - - 점검요청` 같은 폴더가 생기지 않게.
 */
function namePiece(value: string | null | undefined): string {
  const piece = sanitizeShareFolderNamePiece(value);
  return piece === EMPTY_FIELD_PLACEHOLDER ? "" : piece;
}

/**
 * 새로 만드는 연락서 폴더 이름:
 * `{인수번호} {고객사} {모델명} {L/N} {S/N} {신고증상}` — **빈 조각은 뺀다.**
 *
 * 상한을 넘으면 **가장 긴 조각부터** 줄인다. 🔴 **인수번호는 절대 자르지 않는다** —
 * 그것이 다음에 이 폴더를 찾는 열쇠다.
 */
export function contactFolderName(input: ContactFolderNamingInput): string {
  const intakeNumber = namePiece(input.intakeNumber);
  if (intakeNumber.length === 0) {
    throw new ContactFolderNamingError("인수번호가 비어 있어 연락서 폴더 이름을 만들 수 없습니다.");
  }
  return buildShareFolderStem({
    head: intakeNumber,
    pieces: [
      namePiece(input.customerName),
      namePiece(input.modelName),
      namePiece(input.lotNumber),
      namePiece(input.serialNumber),
      // 자유 입력은 전체 상한에 닿기 전에 제 상한에서 먼저 잘린다.
      truncateShareFolderNamePiece(namePiece(input.reportedSymptom), CONTACT_FOLDER_MAX_SYMPTOM_LENGTH),
    ],
    maxLength: CONTACT_FOLDER_MAX_NAME_LENGTH,
  });
}

/**
 * ============================================================================
 * 연락서 폴더 **안의 하위 폴더** 이름 규칙 (연락서 조각 11)
 * ============================================================================
 * 연락서 폴더 안에 세 가지 하위 폴더가 생긴다:
 *
 *   D260908 INVENIA T2RCONT-AD2 WN3947 1802034 점검요청/
 *     ├─ DATA              ← 폴더를 **처음 만들 때** 함께 만드는 빈 폴더
 *     ├─ 공통/              ← **접수할 때** 그 수리품 종류의 공통 서류가 들어온다
 *     │    ├─ 제너레이터-기본파라미터.pdf
 *     │    └─ 제너레이터-점검표.xlsx
 *     ├─ 인수 사진/         ← 그 분류를 **처음 올릴 때** 생긴다
 *     │    └─ IMG_2847.jpg
 *     └─ 견적서/
 *          └─ 견적서_INVENIA.xlsx
 *
 * 🔴 **분류 폴더는 쓰는 것만 그때그때 만든다**(2026-10-05 사용자 결정) — 분류 전부를
 * 미리 만들지 않는다. 사람의 서류함에 빈 폴더 스물넷이 한꺼번에 서면 안 된다
 * (분류가 늘면 그 수도 는다 — 2026-11-26 현재 스물넷이다).
 * ============================================================================
 */

/**
 * 폴더를 **처음 만들 때** 함께 두는 빈 폴더의 이름.
 *
 * 🔴 **대괄호가 없는 `DATA` 다.** 사용자가 요청 글에서 `[DATA]` 로 적었지만 그 글의
 * `[파일관리]` · `[묶어서 받기]` 와 같은 **화면 요소를 가리키는 표기**이고, 승인받은
 * 그림에서는 `DATA` 로 그려져 있었다. 사람이 측정 자료 같은 것을 넣는 자리다.
 *
 * 🔴 **이미 있던 폴더에는 만들지 않는다.** 운영 공유폴더의 660 여 개에 한꺼번에 생기면
 * 안 된다 — 사람의 서류함에 우리가 폴더를 늘리는 일이다. 그 판정은
 * storage/contact-folder-archive.ts 의 「이번에 만들었을 때만」이 한다.
 *
 * 🔴 **2026-11-26 부터 같은 글자가 분류 이름표에도 있다.** 첨부 분류에 `DATA` 가
 * 더해졌고(domain/attachment-category.ts), 분류 폴더 이름은 그 이름표를 그대로 쓰므로
 * (아래 contactFolderCategoryFolderName) **`DATA` 분류로 올린 파일은 바로 이 폴더로
 * 들어간다** — 사용자가 바란 것이 그것이다. 🔴 그러니 **한쪽만 고치면 안 된다.** 이
 * 상수의 글자를 바꾸면 분류 폴더와 [DATA에 저장] 단추가 서로 다른 폴더를 쓰게 되고, 그
 * 어긋남은 오류 없이 공유폴더에서만 드러난다(storage/contact-folder-subfolders.test.ts
 * 가 둘을 맞대어 잰다).
 */
export const CONTACT_FOLDER_DATA_FOLDER_NAME = "DATA";

/**
 * **접수할 때** 그 수리품 종류의 공통 서류가 들어가는 폴더의 이름 (2026-10-06).
 *
 * 종류(제너레이터 · 매쳐 · T/C)마다 늘 같은 서류가 붙는다 — 기본 파라미터 표 · 점검표
 * 같은 것이다. 그것을 사람이 건마다 탐색기로 복사해 넣던 일을 접수가 대신한다. 어느
 * 서류를 넣는지는 종류 공통 서류함이 정한다(db/queries/product-model-kind-attachments.ts).
 *
 * 🔴 **대괄호가 없는 `공통` 이다** — 위 `DATA` 와 **같은 까닭**이다. 사용자가 글로 적을
 * 때 `[DATA]` · `[공통]` 처럼 대괄호를 두르는 것은 **화면 요소를 가리키는 표기**이고,
 * 승인받은 그림에서는 대괄호 없이 그려져 있었다. 사람이 탐색기에서 보는 이름이다.
 *
 * 🔴 **서류가 0 장이면 이 폴더를 만들지 않는다.** 빈 `공통/` 이 서는 것은 사람의
 * 서류함에 우리가 폴더를 늘리는 일이다 — 그 판정은 부르는 쪽
 * (server/services/create-repair-case.ts)이 한다.
 *
 * 🔴 글자 수는 **2 자**다 — 분류 폴더 이름 상한(아래 10 자)보다 짧으므로, 그 상한에서
 * 뽑은 파일 이름 상한(CONTACT_FOLDER_FILE_MAX_NAME_LENGTH)이 이 한 겹을 그대로 덮는다.
 * 경로가 가장 길 때 49 + 1 + 72 + 1 + **2** + 1 + F ≤ 218 → F ≤ 92 이고, 실제 상한은
 * 그보다 작은 84 다. 상한을 따로 두지 않는 까닭이 그것이다.
 */
export const CONTACT_FOLDER_COMMON_FOLDER_NAME = "공통";

/**
 * 분류 폴더 이름의 **글자 수 상한**. 지금 가장 긴 이름표가 10 자다 — 「오실로스코프
 * 데이터」(28 바이트) · 「결재 견적서 PDF」(20 바이트).
 *
 * 🔴 **이 값은 아래 파일 이름 상한의 재료다.** 더 긴 이름표가 들어오면 경로가 그만큼
 * 길어져 파일 이름 상한을 다시 뽑아야 한다 — 그래서 상한을 넘는 이름표가 생기면
 * storage/contact-folder-subfolders.test.ts 가 걸린다.
 */
export const CONTACT_FOLDER_CATEGORY_MAX_NAME_LENGTH = 10;

/**
 * 그 분류의 파일을 꽂을 **하위 폴더 이름**. 쓸 수 있는 이름이 안 나오면 **null** —
 * 그때 부르는 쪽은 분류 폴더를 만들지 말고 **연락서 폴더 바로 아래**에 꽂는다
 * (그런 분류는 없을 테지만 조용히 깨지면 안 된다).
 *
 * 🔴 **사람이 보는 이름표**를 쓴다(`INTAKE_PHOTO` 가 아니라 `인수 사진`) — 사람이
 * 탐색기에서 여는 폴더다. 이름표는 domain/attachment-category.ts 한 자리에만 있고
 * 여기서 새로 짓지 않는다.
 *
 * 🔴 **이름표가 전부 한글인 것은 아니다**(2026-11-26). `DATA` 분류의 이름표는 영문
 * `DATA` 이고, 그래서 이 함수가 돌려주는 폴더 이름도 `DATA` 다 — 위
 * CONTACT_FOLDER_DATA_FOLDER_NAME 과 **같은 폴더**를 가리킨다(일부러 그렇게 맞췄다).
 * 「한글이어야 하는데 하나가 영문이네」 하고 고치지 말 것.
 *
 * 다듬기는 폴더 · 파일 이름과 **같은 한 벌**이다(sanitizeShareFolderNamePiece) — 이름표에
 * 금지 글자(`/` · `:` …)가 섞여 들어와도 여기서 사라진다.
 */
export function contactFolderCategoryFolderName(category: AttachmentCategory): string | null {
  const name = sanitizeShareFolderNamePiece(attachmentCategoryLabels[category]);
  return name.length === 0 ? null : name;
}

/**
 * **사람이 적는 폴더 이름**의 글자 수 상한 (2026-11-26).
 *
 * 🔴 **2026-12-10 — 주인이 바뀌었다.** 이 상수가 생겼을 때의 주인은 [파일 올리기]의
 * 「폴더 이름 (선택)」이었고, 그 칸은 2026-12-10 에 없어졌다(올린 파일의 자동 공유폴더
 * 사본과 한 세트였다). 지금의 주인은 **[연락서에 저장]의 탐색기형 고르기 창**에서
 * 사람이 [새 폴더]로 적는 이름이다 — 같은 물건이라 숫자를 두 벌로 만들지 않았다:
 * 둘 다 「사람이 적어 공유폴더에 서는 폴더 이름 한 조각」이고, 둘 다 **경로 예산에서
 * 그만큼을 빼야 한다.**
 *
 * 🔴 **20 자인 까닭은 경로 예산 하나뿐이다.** 한 겹이 길어질수록 파일 이름이 그만큼
 * 짧게 잘리므로, 「적고 싶은 만큼」과 「파일 이름이 안 잘리는 만큼」 사이에서 고른 값이다.
 * 20 자면 `2026-11-26 2차점검` 같은 실제로 적을 법한 이름이 들어간다.
 *
 * 🔴 **이 값을 올리면 아래 두 곳이 함께 움직인다** —
 * CONTACT_FOLDER_FILE_MAX_NAME_LENGTH_IN_UPLOAD_FOLDER(한 겹) 과
 * contactFolderFileMaxNameLengthAtDepth(두 겹). 식으로 묶어 두었으니 숫자를 따라 적지 말 것.
 */
export const CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH = 20;

/**
 * 사람이 적은 글자 → 분류 폴더 **안에 만들 폴더 이름**. 쓸 수 있는 이름이 안 나오면
 * **null** 이고, 그때 부르는 쪽은 한 겹을 만들지 말고 **분류 폴더에 바로** 꽂는다
 * (= 아무것도 안 적은 것과 같다).
 *
 * 생김새를 위 contactFolderCategoryFolderName 과 **일부러 맞췄다** — 둘 다 「하위 폴더
 * 이름을 짓고, 못 지으면 null」이고 부르는 쪽(storage/contact-folder-archive.ts)이 같은
 * 모양으로 다룬다.
 *
 * 🔴 **자른다 · 거절하지 않는다.** 거절은 사람이 적는 자리(화면 · 통로)에서 미리 한다 —
 * 🔵 **2026-12-10 현재 그 검사자는 domain/contact-folder-place.ts 의
 * checkContactFolderNewFolderName 이다**(경로 글자 · 목록이 감추는 이름 · 길이). 그 전에는
 * `contact-folder-upload-folder-name.ts` 라는 파일이 그 일을 했는데 [파일 올리기]의 「폴더
 * 이름 (선택)」이 없어지면서 **파일째 사라졌다** — 없는 파일을 가리키던 이 줄을 그날
 * 함께 고쳤다. 여기까지 긴 이름이 내려오는 길은 그 두 겹이 다 빠졌을 때뿐이고, 그때도
 * **경로 예산은 지켜져야 한다** — 그래서 마지막 자리인 여기는 던지지도 거절하지도 않고
 * 상한까지만 남긴다.
 *
 * 다듬기는 폴더 · 파일 이름과 **같은 한 벌**이다(truncateShareFolderNamePiece 가
 * sanitizeShareFolderNamePiece 를 지난다) — 금지 글자 · 제어문자가 공백이 되고 끝의 점이
 * 걷힌다. 점만 적은 이름(`.` · `..`)은 빈 글자가 되어 null 이 된다 = 경로를 거슬러 오르는
 * 이름이 여기서 사라진다.
 *
 * 🔴 **목록이 감추는 이름은 여기서도 만들지 않는다**(`.측정` · `~$측정` · `Thumbs.db`).
 * 다듬기는 맨 앞의 점을 걷지 않으므로 그냥 두면 **만들었는데 화면에도 탐색기에도 안
 * 보이는 폴더**가 선다. 거절은 사람이 적는 자리에서 먼저 하지만(위), 판정을 두 겹에 다
 * 두어야 그 한 겹이 빠지는 날 조용히 숨은 폴더가 생기지 않는다.
 */
export function contactFolderUploadFolderName(value: string | null | undefined): string | null {
  const name = truncateShareFolderNamePiece(value, CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH);
  if (name.length === 0) return null;
  return isIgnoredShareFolderEntryName(name) ? null : name;
}

/**
 * ============================================================================
 * 연락서 폴더 **안에 꽂는 파일**의 이름 규칙 (연락서 조각 6)
 * ============================================================================
 * [파일 관리]에서 올린 파일은 시스템 창고(UPLOADS_DIR)에 UUID 이름으로 들어간다 —
 * 사람이 탐색기에서 찾을 수 없는 이름이다. 그래서 그 건의 연락서 폴더에 **사람이 읽는
 * 이름으로 사본**을 하나 더 꽂는다(2026-10-05 사용자가 「양방향」을 고른 결과 — 같은
 * 파일이 두 곳에 있게 되는 것을 알고 고른 것이다).
 *
 * 이름은 `{다듬은 원본 이름}.{확장자}` 하나뿐이다. 🔴 **분류 라벨을 앞에 붙이지
 * 않는다**(「인수 사진 — IMG_2847.jpg」 같은 것) — 사람의 서류함이 앱 용어로 오염되면
 * 안 된다. 사람이 손으로 넣은 파일과 같은 모양으로 섞여 있어야 한다.
 * ============================================================================
 */

/**
 * 연락서 폴더에 꽂는 파일 이름의 **글자 수 상한**(UTF-16 — Windows 경로 한도가 세는 단위).
 *
 * 🔴 **2026-10-05 조각 11 에서 95 → 84 로 다시 뽑았다.** 조각 6 은 파일을 연락서 폴더
 * **바로 아래**에 꽂았지만, 이제 **분류 폴더가 한 겹 더** 들어간다. 경로가 그만큼 길어지므로
 * 같은 한도에서 계산을 다시 한다:
 *
 *   루트 `\\192.168.0.222\2_AS센터\1. 수리 관련\3. 연락서(활용)\2. 연락서` = **49 자**
 *   경로 = 루트(49) + `\`(1) + 폴더 이름(최대 72 — 위 CONTACT_FOLDER_MAX_NAME_LENGTH)
 *          + `\`(1) + **분류 폴더 이름(최대 10 — CONTACT_FOLDER_CATEGORY_MAX_NAME_LENGTH)**
 *          + `\`(1) + 파일 이름(F)
 *
 *   **엑셀은 전체 경로 218 자를 넘는 파일을 열지 못한다**(폴더 이름 상한을 뽑을 때 쓴 것과
 *   같은 한도다).  49 + 1 + 72 + 1 + 10 + 1 + F ≤ 218  →  **F ≤ 84**
 *   (Windows 탐색기의 260 자 한도는 이보다 넉넉하다 — 최악이 218 자다.)
 *
 * 🔴 **가장 긴 폴더 이름과 가장 긴 분류 이름표를 함께 가정한 보수적인 한 값**이다(조각 6 이
 * N = 72 를 가정한 것과 같다). 분류마다 상한을 달리 두지 않는다 — 같은 파일이 분류에 따라
 * 다른 이름으로 잘리면 사람이 그것을 설명할 수 없다.
 */
export const CONTACT_FOLDER_FILE_MAX_NAME_LENGTH = 84;

/**
 * 같은 상한 — 🔴 **사람이 적은 폴더가 한 겹 더 들어갔을 때**다 (2026-11-26).
 *
 * 올리기 칸의 「폴더 이름 (선택)」에 글자가 적혀 있으면 경로가 이렇게 된다:
 *
 *   경로 = 루트(49) + `\`(1) + 폴더 이름(최대 72) + `\`(1) + 분류 폴더(최대 10)
 *          + `\`(1) + **적은 폴더(최대 20)** + `\`(1) + 파일 이름(F)
 *
 *   49 + 1 + 72 + 1 + 10 + 1 + 20 + 1 + F ≤ 218  →  **F ≤ 63**
 *
 * 🔴 **적은 글자 수가 아니라 상한(20)을 뺀다.** 실제 길이로 빼면 같은 파일이 폴더 이름
 * 길이에 따라 **다른 이름으로 잘린다** — 위 CONTACT_FOLDER_FILE_MAX_NAME_LENGTH 머리말이
 * 「분류마다 상한을 달리 두지 않는다」로 거절한 그 모양이다. 갈림길을 **둘로만** 둔다:
 * 폴더를 안 적으면 84, 적으면 63.
 *
 * 🔴 **바이트 상한(CONTACT_FOLDER_FILE_MAX_NAME_BYTES)은 안 내린다.** 그것은 리눅스(NAS)의
 * 파일 **이름 한 조각** 한도(255 바이트)라 위 폴더가 몇 겹이든 달라지지 않는다 — 길어지는
 * 것은 경로이고, 경로 전체의 한도는 글자 수로 세는 엑셀 쪽(218)이다.
 */
export const CONTACT_FOLDER_FILE_MAX_NAME_LENGTH_IN_UPLOAD_FOLDER =
  CONTACT_FOLDER_FILE_MAX_NAME_LENGTH - (CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH + 1);

/**
 * ============================================================================
 * 🔴 **경로 예산을 다시 역산한다** — 탐색기형 고르기 창 (2026-12-10)
 * ============================================================================
 * 위 두 상수(84 · 63)는 **첫 겹이 분류 폴더**라는 전제에서 나왔다 — 그 이름은 이름표 표에서
 * 오므로 길이가 10 자 아래로 묶여 있다(CONTACT_FOLDER_CATEGORY_MAX_NAME_LENGTH).
 *
 * [연락서에 저장]의 고르기 창이 **탐색기 모양**이 되면서 그 전제가 깨졌다 — 이제 **두 겹
 * 다 사람이 만든 폴더**일 수 있고, 그 이름 상한은 20 자다
 * (CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH). 첫 겹이 10 에서 20 으로 늘었으므로
 * 숫자를 **처음부터 다시 뽑는다**:
 *
 *   루트 `\\192.168.0.222\2_AS센터\1. 수리 관련\3. 연락서(활용)\2. 연락서` = **49 자**
 *   경로 = 루트(49) + `\`(1) + 연락서 폴더 이름(최대 72 — CONTACT_FOLDER_MAX_NAME_LENGTH)
 *          + 겹마다 [`\`(1) + 폴더 이름(최대 20)]
 *          + `\`(1) + 파일 이름(F)
 *
 *   고정 자리 = 49 + 1 + 72 + 1 = **123**
 *   **엑셀은 전체 경로 218 자를 넘는 파일을 열지 못한다**(위 두 상수와 같은 한도다).
 *
 *     겹 0 (연락서 폴더 바로 아래):  123 + F ≤ 218            →  **F ≤ 95**
 *     겹 1:                          123 + 21 + F ≤ 218       →  **F ≤ 74**
 *     겹 2:                          123 + 21 + 21 + F ≤ 218  →  **F ≤ 53**
 *
 *   = `95 - 겹 × 21` 이다(21 = 폴더 이름 20 + 구분자 1).
 *
 * 🔵 **같은 식이 옛 두 숫자도 낸다** — 첫 겹을 10 자(분류 폴더)로 두면 95 − 11 = 84 이고,
 * 거기에 20 자 한 겹을 더하면 84 − 21 = 63 이다. 식을 바꾼 것이 아니라 **첫 겹에 넣는
 * 상한이 달라진 것**뿐이다. 그래서 옛 두 상수를 그대로 둔다(분류 폴더로 꽂는 길 셋이
 * 지금도 그 길이다 — 접수 때의 `공통` · 종류 서류 가져오기 · 올리기 사본).
 *
 * 🔴 **적은 글자 수가 아니라 상한(20)을 뺀다** — 위 CONTACT_FOLDER_FILE_MAX_NAME_LENGTH_
 * IN_UPLOAD_FOLDER 머리말이 적은 그 까닭 그대로다. 실제 길이로 빼면 같은 파일이 **어느
 * 폴더에 넣느냐에 따라 다른 이름으로 잘리고**, 사람은 그 차이를 설명할 수 없다. 갈림길은
 * **겹 수 셋**뿐이다.
 *
 * 🔴 **알고도 안 막은 것 하나** — 사람이 탐색기에서 **이미 만들어 둔** 폴더는 20 자보다
 * 길 수 있고(앱이 만든 것이 아니다), 그런 폴더로 들어가 저장하면 실제 경로가 예산을 넘을
 * 수 있다. 그때도 **저장은 된다** — 리눅스(NAS)의 한도는 경로 전체가 아니라 이름 한 조각
 * 255 바이트이고(CONTACT_FOLDER_FILE_MAX_NAME_BYTES), 218 은 엑셀이 **열 때**의 한도다.
 * 길이를 재서 더 깎는 쪽을 고르지 않은 까닭이 바로 윗줄이다.
 */
export function contactFolderFileMaxNameLengthAtDepth(depth: number): number {
  const depths = Number.isFinite(depth) ? Math.max(0, Math.floor(depth)) : 0;
  return (
    CONTACT_FOLDER_PATH_BUDGET_FOR_FILE_NAME -
    depths * (CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH + 1)
  );
}

/**
 * 같은 이름의 **바이트 수 상한**(UTF-8).
 *
 * 🔴 글자 수만 보면 틀린다. 운영은 NAS(리눅스)이고 리눅스의 파일 이름 한도는 **255
 * 바이트**다 — 한글 한 자가 3 바이트라 한글 95 자는 285 바이트로 `ENAMETOOLONG` 이 난다.
 * 올리기 통로의 `MAX_ORIGINAL_FILE_NAME_LENGTH = 255` 도 **UTF-16 글자 수**라 이 한도를
 * 막아 주지 못한다(한글 255 자 = 765 바이트).
 *
 * 그래서 두 상한을 **둘 다** 만족할 때까지 줄기를 줄인다.
 *
 * 🔴 **조각 11 이후로는 글자 수 쪽이 늘 먼저 걸린다.** 글자 수 상한이 95 → 84 로 내려가
 * 꼬리를 뺀 자리가 78 자인데, UTF-16 한 칸은 UTF-8 로 많아야 3 바이트라 78 자가 234
 * 바이트를 넘을 수 없다(꼬리를 뺀 바이트 자리는 249 다). 그래도 이 상한을 **그대로
 * 둔다** — NAS(리눅스)의 진짜 한도이고, 글자 수 상한을 올리는 날 다시 먼저 걸린다.
 */
export const CONTACT_FOLDER_FILE_MAX_NAME_BYTES = 255;

/**
 * 같은 이름이 있을 때 붙이는 번호의 상한.
 *
 * 🔴 **견적서의 99 를 그대로 쓰지 않는다**(quote-archive.ts). 견적서 폴더에는 파일이
 * 서넛뿐이지만 수리 건의 연락서 폴더에는 **사진이 수십 장** 들어가고, 폰 · 스캐너가
 * 내놓는 이름은 `image.jpg` · `scan.pdf` 처럼 **늘 같은 이름**인 기계가 흔하다 — 한 건에서
 * 99 를 채우는 일이 실제로 일어난다. 번호를 못 붙이면 그 파일만 조용히 공유폴더에 빠진다.
 *
 * 1000 을 넘기지 않는 까닭은 꼬리 길이다 — ` (999)` 는 6 자이고, 그만큼을 위 두 상한에서
 * 미리 빼 두면 번호가 붙은 이름도 **자르지 않고** 상한 안에 들어온다(네 자리가 되면
 * 꼬리가 7 자가 되어 그 계산을 다시 해야 한다).
 *
 * 비싼 값이 아니다: 빈 번호는 폴더 목록을 **한 번 읽어** 메모리에서 고르고, 디스크를
 * 두드리는 것은 고른 번호 하나뿐이다(storage/contact-folder-archive.ts 의 writeNewFile).
 */
export const CONTACT_FOLDER_MAX_NUMBERED_COPIES = 999;

/** 번호 꼬리가 가장 길 때의 길이 — ` (999)`. 글자 수도 바이트 수도 6 이다(ASCII). */
const NUMBER_TAIL_RESERVE = ` (${CONTACT_FOLDER_MAX_NUMBERED_COPIES})`.length;

/**
 * 같은 이름이 있을 때의 후보 이름 — 규칙은 견적서와 **한 벌**이다(share-folder-naming.ts).
 * `n = 1` 이면 그대로, 2 이상이면 확장자 앞에 ` (n)`.
 */
export function numberedContactFolderFileName(fileName: string, n: number): string {
  if (!Number.isInteger(n) || n < 1) {
    throw new ContactFolderNamingError("번호는 1 이상의 정수여야 합니다.");
  }
  return numberedShareFolderFileName(fileName, n);
}

/**
 * 올린 파일의 원본 이름 → 연락서 폴더에 꽂을 이름. 쓸 수 있는 이름이 안 나오면 **null**
 * (부르는 쪽이 「넣지 못했습니다」로 끝낸다 — 억지로 이름을 지어내지 않는다).
 *
 *  · 다듬기는 폴더 이름과 **같은 한 벌**이다(sanitizeShareFolderNamePiece) — 금지 글자 ·
 *    제어문자 · 방향 뒤집기 글자가 여기서 사라지고, 끝의 점도 걷힌다.
 *  · 🔴 **줄기만 자른다.** 확장자는 자르지 않는다 — `.xlsx` 가 `.xls` 가 되면 사람이 그
 *    파일을 두 번 누르게 되고, 번호 꼬리는 자르면 덮어쓰기를 막는 뜻이 사라진다.
 *  · 상한은 **글자 수와 바이트 수 둘 다**이고, 번호 꼬리 자리를 미리 빼 둔다(위 주석).
 *
 * 🔴 `maxNameLength` 는 **글자 수 상한만** 바꾼다(2026-11-26). 사람이 적은 폴더가 한 겹
 * 더 들어가면 경로가 그만큼 길어져 63 자로 내려간다
 * (CONTACT_FOLDER_FILE_MAX_NAME_LENGTH_IN_UPLOAD_FOLDER). 🔴 **안 주면 한 글자도 달라지지
 * 않는다** — 2026-11-26 전의 모든 부르는 쪽이 그 길이다.
 */
export function contactFolderCopyFileName(
  originalFileName: string,
  maxNameLength: number = CONTACT_FOLDER_FILE_MAX_NAME_LENGTH
): string | null {
  const name = typeof originalFileName === "string" ? originalFileName.normalize("NFC") : "";
  // 맨 앞의 점은 확장자 구분자가 아니다(`.gitignore` 는 줄기가 `.gitignore` 다).
  const dot = name.lastIndexOf(".");
  const stem = sanitizeShareFolderNamePiece(dot > 0 ? name.slice(0, dot) : name);
  const extension = dot > 0 ? sanitizeShareFolderNamePiece(name.slice(dot + 1)) : "";
  if (stem.length === 0) return null;
  const suffix = extension.length === 0 ? "" : `.${extension}`;

  const maxLength = maxNameLength - NUMBER_TAIL_RESERVE;
  const maxBytes = CONTACT_FOLDER_FILE_MAX_NAME_BYTES - NUMBER_TAIL_RESERVE;

  // 긴 쪽부터 한 글자씩 줄인다(코드 포인트 단위 — UTF-16 한 쌍을 반으로 가르지 않게).
  // 자른 자리의 공백 · 점은 truncateShareFolderNamePiece 가 걷는다.
  for (let kept = Array.from(stem).length; kept >= 1; kept -= 1) {
    const piece = truncateShareFolderNamePiece(stem, kept);
    if (piece.length === 0) break;
    const candidate = `${piece}${suffix}`;
    if (candidate.length <= maxLength && shareFolderNameByteLength(candidate) <= maxBytes) {
      return candidate;
    }
  }
  // 확장자 하나만으로도 상한을 넘는다 — 올 수 없는 자리지만 null 로 끝낸다(던지지 않는다).
  return null;
}

/**
 * 이미 있는 폴더가 이 수리 건의 연락서 폴더인가 — 다듬은 이름이 **인수번호로 시작하고
 * 바로 뒤가 공백**이면 맞다. 이름이 인수번호 그 자체인 폴더도 맞는 것으로 본다.
 *
 * 🔴 **경계를 본다.** `D2609081 …` 은 `D260908` 의 폴더가 **아니다** — 그냥 앞글자
 * 비교면 남의 수리 건 폴더에 이번 자료를 넣게 된다.
 *
 * 🔴 **대소문자를 접는다.** 사람이 `d260908 …` 로 적었을 수 있고, 리눅스(NAS)에서는
 * 그것이 다른 이름이라 접지 않으면 못 찾고 **폴더가 둘이 된다.** (견적서 번호는 접지
 * 않는다 — 거기는 사람이 적는 발행번호라 대소문자가 뜻을 가질 수 있다.)
 */
export function matchesContactFolder(existingName: string, intakeNumber: string): boolean {
  return matchesShareFolderPrefix(existingName, namePiece(intakeNumber), { foldCase: true });
}

/** 찾기 판정 — 디스크를 보지 않는다. 돌려주는 이름은 **받은 그대로**(디스크의 실제 이름)다. */
export type ContactFolderMatch =
  | { status: "found"; folderName: string }
  /** 🔴 맞는 폴더가 여럿이다 — 사람이 폴더를 둘 만들어 두었다. 앱이 고르지 않는다. */
  | { status: "multiple"; folderNames: string[] }
  | { status: "not-found" };

/**
 * 폴더 이름 목록에서 이 수리 건의 연락서 폴더를 고른다. **순수 함수다** — 디스크를
 * 읽는 일은 storage/contact-folder-archive.ts 가 하고, 규칙은 여기 하나뿐이다.
 *
 * 🔴 **돌려주는 것은 받은 이름 그대로다**(다듬은 이름이 아니다). 다듬은 이름으로
 * 경로를 이으면 없는 폴더가 된다 — NFC/NFD 와 공백 두 칸 때문이다.
 *
 * 여럿이면 고르지 않고 `multiple` 로 돌려준다(이름순). 어느 쪽이 맞는지는 사람이
 * 안다 — 앱이 골라 넣으면 틀렸을 때 조용히 틀린다.
 */
export function pickContactFolder(intakeNumber: string, existingNames: readonly string[]): ContactFolderMatch {
  const matched = existingNames
    .filter((name) => matchesContactFolder(name, intakeNumber))
    .sort(compareShareFolderNames);
  if (matched.length === 0) return { status: "not-found" };
  if (matched.length === 1) return { status: "found", folderName: matched[0] };
  return { status: "multiple", folderNames: matched };
}

/**
 * ============================================================================
 * 🔴 **걷어낸 것** — S/N 으로 「비슷한 폴더」를 훑던 안전장치 (2026-10-05 사용자 결정)
 * ============================================================================
 * 🔴 **되살리지 말 것.** 「안전장치가 빠졌네」 하고 다시 넣기 전에 아래를 읽을 것.
 * 자취는 조각 5 · 조각 8 의 커밋에 남아 있다.
 *
 * ── 조각 5 가 그것을 넣었던 까닭 ────────────────────────────────────────
 * 인수번호로 찾아 없으면 폴더를 만든다. 그런데 폴더가 둘이 되는 길이 하나 남아 있다고
 * 보았다: 사람이 인수번호 없이 만들어 둔 폴더다(`INVENIA T2RCONT-AD2 1802034 점검요청`).
 * 인수번호가 없으니 아래 pickContactFolder 가 못 찾고, 앱이 옆에 하나를 더 만들어 같은
 * 수리 건의 서류가 두 폴더로 갈라진다. 그래서 만들기 직전에 **그 건의 S/N 을 품은
 * 폴더**를 한 번 더 훑어, 걸리면 만들지 않고 사람에게 넘겼다. 화면은 그때 「탐색기에서
 * 그 폴더 이름 앞에 인수번호를 적어 주십시오」라고 안내했다.
 *
 * ── 왜 걷어냈는가 ───────────────────────────────────────────────────────
 *  1. **같은 장비가 다시 수리를 오는 것이 정상이다.** S/N 은 고유키가 아니고 모델 ·
 *     L/N 까지 같은 폴더가 이미 있을 수 있다. 그때 **새 인수번호로 새 폴더가 생겨야
 *     한다** — 훑기는 그것을 막았다. 🔴 폴더를 가르는 기준은 **인수번호 하나뿐**이다.
 *  2. **막아야 할 것은 이미 막혀 있다.** 만들기 전에 인수번호로 먼저 찾고, 있으면 그것을
 *     쓴다(아래 pickContactFolder → storage 의 make). 인수번호가 같은 폴더가 둘 이상이면
 *     여전히 만들지 않는다(`multiple`). 훑기는 그 위에 얹은 과한 장치였다.
 *  3. **걸릴 것이 없으면서 재입고만 막았다.** 운영 공유폴더 실측(2026-10-05) 660 개 중
 *     **656 개에 인수번호가 있고**, 없는 넷은 전부 수리 건 폴더가 아니다(`기타 이슈건` ·
 *     `연락서 폴더 양식` · `17. 2022 내자견적서` · `D170202~5 …` 범위 표기).
 *
 * 함께 걷어낸 것: S/N 견줌 열쇠 · 훑기 함수 · 그 결과를 나르던 상태 · 위 안내 문구 —
 * **통로 · 화면 · 흐름 · 시험 전부**에서.
 * ============================================================================
 */
