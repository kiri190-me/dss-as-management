import { CONTACT_FOLDER_COMMON_FOLDER_NAME } from "@/lib/domain/contact-folder-naming";

/**
 * ============================================================================
 * 꽂은 파일이 **공유폴더에 들어갔는가** — 사실대로 말하는 한 줄 (연락서 조각 6)
 * ============================================================================
 * 공유폴더에 파일을 꽂는 통로들은 결과를 응답의 `contactFolderCopy` 칸에 실어 보내고,
 * 화면이 그것을 한 줄로 말한다. 🔴 **꽂기가 실패해도 그 통로 자체는 성공으로 끝난다** —
 * 시스템 창고에는 이미 들어가 있고, 공유폴더가 느리다고 사람이 한 일을 되돌리지 않는다.
 *
 * ── 🔴 **2026-12-10 — 올리기가 이 길에서 빠졌다** ───────────────────────
 * 이 모듈이 처음 생긴 까닭은 **올리기**였다(조각 6: 올린 파일이 시스템 창고에 들어간 뒤
 * 그 건의 연락서 폴더에도 한 벌 꽂혔다). 쓰는 분이 그 자동 사본을 거뒀다 — 「[파일
 * 올리기]로 올린 파일들이 바로 공유폴더에 저장되지 않도록 해줘.」 🔴 **그래서
 * `contactFolderCopyNotice`(맨 아래) 를 지금 부르는 화면이 없다.**
 *
 * 🔵 **그래도 안 지웠다.** 그 말(「공유폴더에도 넣었습니다」)은 **분류 폴더에 꽂는 일**의
 * 짝이고, 그 일을 하는 storage 쪽 `copyIntoContactFolder` 는 지금도 통로 셋이 쓴다
 * (연락서 서식 · 가리킨 서류 가져오기 · 접수 때의 종류 공통 서류). 읽개
 * (`readContactFolderCopyNote`)와 몸통(buildNotice)은 [DATA에 저장] · [연락서 폴더에
 * 저장] · 줄여받기가 **지금도** 쓴다.
 *
 * 적어도 셋을 **갈라** 말한다:
 *  · 공유폴더에도 넣었다(이름이 바뀌었으면 **그 이름**을 그대로 보여 준다)
 *  · 폴더가 없어 못 넣었다 → 「[폴더 만들고 열기]로 폴더를 먼저 만들어 주세요」
 *  · 넣지 못했다(권한 · 연결 · 폴더가 여럿) → 사유
 *
 * 🔴 **저장 팝업에 싣지 않는다.** 저장 팝업은 0.5 초 뒤 저절로 닫히는 성공 전용이라
 * 읽어야 하는 문장을 담을 자리가 아니다 — 이 줄은 화면에 남는 알림 칸으로 간다.
 *
 * 🔴 기능이 꺼진 환경(CONTACT_FOLDER_ARCHIVE_DIR 이 비어 있다)에서는 응답에 그 칸이 아예
 * 붙지 않는다. 그때는 이 모듈도 **아무 말도 하지 않는다**(null) — 올리기 화면이 예전과
 * 한 글자도 달라지지 않아야 한다.
 *
 * ── 🔴 2026-10-05 조각 12 — 같은 몸통을 **[DATA에 저장]**도 쓴다 ─────────
 * [파일 관리]의 저장된 파일에 붙은 [DATA에 저장]은 그 파일을 연락서 폴더의 `DATA` 폴더에
 * 꽂는다. 결과의 **모양이 올리기와 같아서**(통로가 같은 칸으로 답한다) 읽개 하나로 읽고,
 * **말만 갈라 쓴다**(contactFolderDataSaveNotice) — 올리기는 분류 폴더로, 이 단추는 `DATA`
 * 로 가므로 같은 문장을 쓰면 사람이 어디를 열어야 할지 모른다.
 *
 * 그리고 조각 11 이 남긴 구멍을 메웠다 — 하위 폴더 자리를 **같은 이름의 파일**이 막아
 * 폴더 바로 아래로 비켜 갔을 때, 그 사실을 이제 화면이 말한다(아래 … BLOCKED_TEXT).
 *
 * ── 🔴 2026-11-26 — 올리기에 **사람이 적은 폴더**가 한 겹 더 생겼다 ──────
 * [파일 올리기]의 「폴더 이름 (선택)」에 적으면 분류 폴더 **안에** 그 이름의 폴더가 선다.
 * 그 자리를 같은 이름의 **파일**이 막으면 파일은 **분류 폴더**에 들어가고(한 겹 위), 그
 * 사실이 응답에 실려 온다. 🔴 조각 11 이 남긴 구멍을 조각 12 가 메운 그 일을 **여기서
 * 되풀이하지 않는다** — 읽는 자리(readContactFolderCopyNote)와 말하는 자리를 같은 날 함께
 * 만들었다. 🔵 그 칸은 올리기 길에서만 오므로 나머지 세 길의 글귀는 한 글자도 안 바뀐다.
 *
 * 값으로 시험한다(contact-folder-copy-notice.test.ts) — DOM 도 네트워크도 없다.
 * ============================================================================
 */

/**
 * 응답의 `contactFolderCopy` 칸. 통로의 ContactFolderCopyNote 와 같은 모양이다.
 * 🔴 올리기 통로(조각 6·11)와 [DATA에 저장] 통로(조각 12)가 **같은 모양**으로 답한다.
 */
export type ContactFolderCopyNote =
  /** 새로 꽂았다. `fileName` 은 디스크에 실제로 쓴 이름(번호가 붙었을 수 있다). */
  | {
      status: "copied";
      fileName: string;
      categoryFolderBlockedByFile?: boolean;
      uploadFolderBlockedByFile?: boolean;
    }
  /** 같은 내용이 이미 있어 쓰지 않았다. */
  | {
      status: "unchanged";
      fileName: string;
      categoryFolderBlockedByFile?: boolean;
      uploadFolderBlockedByFile?: boolean;
    }
  /** 🔴 연락서 폴더가 아직 없다 — 앱은 폴더를 만들지 않는다. */
  | { status: "no-folder" }
  /** 맞는 폴더가 여럿이라 앱이 고르지 않았다. */
  | { status: "multiple" }
  | { status: "failed"; reason: string };

export type ContactFolderCopyNotice = { tone: "success" | "error"; text: string };

export const CONTACT_FOLDER_COPY_NO_FOLDER_TEXT =
  "연락서 폴더가 아직 없습니다 — 「기본 정보」의 [폴더 만들고 열기]로 폴더를 먼저 만들어 주세요.";

export const CONTACT_FOLDER_COPY_MULTIPLE_TEXT =
  "연락서 폴더가 여럿이라 어디에 넣을지 알 수 없습니다 — 공유폴더에서 하나로 정리해 주세요.";

/**
 * 🔴 **조각 11 이 남긴 구멍을 메운다**(조각 12).
 *
 * 분류 폴더 자리에 **같은 이름의 파일**이 있으면 서버는 폴더를 만들지 못하고 연락서 폴더
 * **바로 아래**에 꽂은 뒤 `categoryFolderBlockedByFile` 을 싣는다. 그런데 이 모듈이 모르는
 * 칸을 버려서 **화면이 그 사실을 한 번도 말하지 않았다** — 사람은 파일이 분류 폴더에
 * 있으려니 하고 찾다가 못 찾는다. 🔴 앱은 막은 파일을 지우지 않으므로 치우는 것은 사람이다.
 */
export const CONTACT_FOLDER_COPY_CATEGORY_BLOCKED_TEXT =
  "분류 폴더 자리에 같은 이름의 파일이 있어 연락서 폴더 바로 아래에 넣었습니다 — 탐색기에서 그 파일을 치워 주세요.";

/**
 * 같은 일이 **사람이 적은 폴더** 자리에서 일어났을 때(2026-11-26).
 *
 * 🔴 **한 겹 위는 분류 폴더다** — 분류 폴더가 막혔을 때의 윗줄과 **비켜 간 자리가 다르다.**
 * 그래서 글귀를 돌려 쓰지 않는다: 어디를 열어야 파일이 있는지 사람이 알아야 한다.
 * 🔴 앱은 막은 파일을 지우지 않으므로 치우는 것은 사람이다(윗줄과 같다).
 */
export const CONTACT_FOLDER_UPLOAD_FOLDER_BLOCKED_TEXT =
  "적으신 폴더 자리에 같은 이름의 파일이 있어 분류 폴더에 넣었습니다 — 탐색기에서 그 파일을 치우거나 다른 폴더 이름을 적어 주세요.";

/** 같은 일이 `DATA` 자리에서 일어났을 때(조각 12). */
export const CONTACT_FOLDER_DATA_BLOCKED_TEXT =
  "DATA 자리에 같은 이름의 파일이 있어 연락서 폴더 바로 아래에 넣었습니다 — 탐색기에서 그 파일을 치워 주세요.";

/**
 * 같은 일이 **가리킨 서류 가져오기**의 하위 폴더 자리에서 일어났을 때(2026-10-08).
 *
 * 🔴 **폴더 이름을 받는다**(2026-11-18) — 넣을 자리를 사람이 고르게 되면서 `공통` 말고도
 * 열둘이 올 수 있다. 「공통 자리에…」로 못 박아 두면 `견적서` 를 골라 넣었는데 화면만
 * `공통` 을 가리켜, 사람이 엉뚱한 폴더를 열어 보고 파일이 없다고 여긴다.
 */
export function contactFolderSubfolderBlockedText(folderName: string): string {
  return `${folderName} 자리에 같은 이름의 파일이 있어 연락서 폴더 바로 아래에 넣었습니다 — 탐색기에서 그 파일을 치워 주세요.`;
}

/** 그 가운데 `공통` 자리의 문장 — 글자가 2026-10-08 과 한 글자도 다르지 않다. */
export const CONTACT_FOLDER_COMMON_BLOCKED_TEXT = contactFolderSubfolderBlockedText(
  CONTACT_FOLDER_COMMON_FOLDER_NAME
);

const FAILED_PREFIX = "시스템에는 저장했지만";

/**
 * 서버가 보낸 값에서 그 칸을 읽는다. 🔴 **모르는 모양이면 null** — 응답이 바뀌거나 예전
 * 서버가 답해도 화면이 거짓말을 하지 않게(「넣었습니다」를 지어내지 않는다).
 */
export function readContactFolderCopyNote(payload: unknown): ContactFolderCopyNote | null {
  if (typeof payload !== "object" || payload === null) return null;
  const note = (payload as { contactFolderCopy?: unknown }).contactFolderCopy;
  if (typeof note !== "object" || note === null) return null;
  const status = (note as { status?: unknown }).status;
  const fileName = (note as { fileName?: unknown }).fileName;
  const reason = (note as { reason?: unknown }).reason;
  // 🔴 참일 때만 싣는다 — 칸이 없는(예전) 응답을 「막혔다」로 읽지 않는다.
  const blocked = (note as { categoryFolderBlockedByFile?: unknown }).categoryFolderBlockedByFile === true;
  // 🔴 같은 규율으로 한 칸 더 읽는다(2026-11-26) — 폴더를 안 적은 응답에는 칸이 아예 없다.
  const uploadBlocked = (note as { uploadFolderBlockedByFile?: unknown }).uploadFolderBlockedByFile === true;

  if ((status === "copied" || status === "unchanged") && typeof fileName === "string" && fileName.length > 0) {
    return {
      status,
      fileName,
      ...(blocked ? { categoryFolderBlockedByFile: true } : {}),
      ...(uploadBlocked ? { uploadFolderBlockedByFile: true } : {}),
    };
  }
  if (status === "no-folder" || status === "multiple") return { status };
  if (status === "failed" && typeof reason === "string" && reason.length > 0) return { status, reason };
  return null;
}

/** 못 넣은 까닭 한 줄 — 상태마다 사람이 **다음에 할 일**을 알 수 있어야 한다. */
function failureReason(note: ContactFolderCopyNote): string | null {
  if (note.status === "no-folder") return CONTACT_FOLDER_COPY_NO_FOLDER_TEXT;
  if (note.status === "multiple") return CONTACT_FOLDER_COPY_MULTIPLE_TEXT;
  if (note.status === "failed") return note.reason;
  return null;
}

/** 넣기는 넣었는데 **자리가 밀렸는가**(같은 이름의 파일이 하위 폴더 자리를 막았다). */
function wasPlaceBlocked(notes: readonly ContactFolderCopyNote[]): boolean {
  return notes.some(
    (note) =>
      (note.status === "copied" || note.status === "unchanged") && note.categoryFolderBlockedByFile === true
  );
}

/**
 * 같은 물음을 **사람이 적은 폴더** 자리에 (2026-11-26).
 *
 * 🔴 **윗줄과 따로 센다** — 두 겹은 비켜 간 자리가 달라서 할 말이 다르고, 분류 폴더가
 * 막힌 날에는 **둘 다** 참일 수 있다(그때는 두 줄이 다 나간다. 실제로 서로 다른 두 가지가
 * 막힌 것이다).
 *
 * 🔵 이 칸은 **올리기 길에서만** 온다 — [DATA에 저장] · 종류 공통 서류 · 가리킨 서류
 * 가져오기는 폴더 이름을 받지 않아 칸이 아예 붙지 않는다. 그래서 몸통 하나에 두어도
 * 그쪽 세 길의 글귀가 한 글자도 달라지지 않는다.
 */
function wasUploadFolderBlocked(notes: readonly ContactFolderCopyNote[]): boolean {
  return notes.some(
    (note) =>
      (note.status === "copied" || note.status === "unchanged") && note.uploadFolderBlockedByFile === true
  );
}

/**
 * 결과들을 한 줄로 모은다. 할 말이 없으면 null. 올리기와 [DATA에 저장]이 **같은 몸통**을
 * 쓰고 **말만 다르다**(어디에 넣는 일인지 사람이 알아야 한다).
 *
 * 한 번에 여러 장을 다루므로 같은 사유가 여러 번 나온다 — **사유는 겹치지 않게** 모으고
 * 몇 장이 빠졌는지를 앞에 적는다.
 */
function buildNotice(
  notes: readonly ContactFolderCopyNote[],
  words: { copied: string; unchanged: string; failedOne: string; failedMany: (count: number) => string; blocked: string }
): ContactFolderCopyNotice | null {
  if (notes.length === 0) return null;

  const copied = notes.filter((note) => note.status === "copied").map((note) => note.fileName);
  const unchanged = notes.filter((note) => note.status === "unchanged").map((note) => note.fileName);

  const reasons: string[] = [];
  for (const note of notes) {
    const reason = failureReason(note);
    if (reason !== null && !reasons.includes(reason)) reasons.push(reason);
  }

  if (reasons.length === 0) {
    const parts: string[] = [];
    if (copied.length > 0) parts.push(`${words.copied} — ${copied.join(", ")}`);
    if (unchanged.length > 0) parts.push(`${words.unchanged} — ${unchanged.join(", ")}`);
    if (parts.length === 0) return null;
    // 🔴 넣기는 했어도 **자리가 밀렸으면** 그 사실을 말한다(조각 11 이 남긴 구멍).
    if (wasPlaceBlocked(notes)) parts.push(words.blocked);
    // 🔴 사람이 적은 폴더가 막힌 것은 **따로** 말한다 — 비켜 간 자리가 다르다(2026-11-26).
    if (wasUploadFolderBlocked(notes)) parts.push(CONTACT_FOLDER_UPLOAD_FOLDER_BLOCKED_TEXT);
    return { tone: "success", text: parts.join(" / ") };
  }

  const failedCount = notes.length - copied.length - unchanged.length;
  const head = notes.length === 1 ? words.failedOne : words.failedMany(failedCount);
  const tail = [
    `${head} — ${reasons.join(" / ")}`,
    ...(wasPlaceBlocked(notes) ? [words.blocked] : []),
    ...(wasUploadFolderBlocked(notes) ? [CONTACT_FOLDER_UPLOAD_FOLDER_BLOCKED_TEXT] : []),
  ];
  return { tone: "error", text: tail.join(" / ") };
}

/**
 * **분류 폴더**에 꽂은 것들의 결과(조각 6·11).
 *
 * 🔴 **2026-12-10 현재 부르는 화면이 없다.** 원래 올리기가 이 말을 썼는데 그 자동 사본이
 * 없어졌다(이 파일 머리말). 🔵 지우지 않은 까닭도 거기 적어 두었다 — 이 말의 짝인
 * `copyIntoContactFolder` 는 지금도 통로 셋이 쓰고, 그 자리에 사람이 누르는 단추가 생기면
 * 바로 이 말이다. 규율(겹치는 사유를 한 번만 · 자리 밀림을 따로 말하기)은
 * contact-folder-copy-notice.test.ts 가 계속 잰다.
 */
export function contactFolderCopyNotice(
  notes: readonly ContactFolderCopyNote[]
): ContactFolderCopyNotice | null {
  return buildNotice(notes, {
    copied: "공유폴더에도 넣었습니다",
    unchanged: "공유폴더에 같은 파일이 이미 있어 그대로 두었습니다",
    failedOne: `${FAILED_PREFIX} 공유폴더에는 넣지 못했습니다`,
    failedMany: (count) => `${FAILED_PREFIX} ${count}장은 공유폴더에 넣지 못했습니다`,
    blocked: CONTACT_FOLDER_COPY_CATEGORY_BLOCKED_TEXT,
  });
}

/**
 * [DATA에 저장]의 결과(조각 12). 🔴 **어디에 넣은 일인지 말이 달라야 한다** — 올리기는
 * 분류 폴더로, 이 단추는 `DATA` 로 간다.
 */
export function contactFolderDataSaveNotice(
  notes: readonly ContactFolderCopyNote[]
): ContactFolderCopyNotice | null {
  return buildNotice(notes, {
    copied: "DATA 폴더에 넣었습니다",
    unchanged: "DATA 폴더에 같은 파일이 이미 있어 그대로 두었습니다",
    failedOne: "DATA 폴더에 넣지 못했습니다",
    failedMany: (count) => `${count}건은 DATA 폴더에 넣지 못했습니다`,
    blocked: CONTACT_FOLDER_DATA_BLOCKED_TEXT,
  });
}

/**
 * 가리킨 공유폴더 서류를 **이 건 폴더로 가져오기**의 결과(2026-10-08).
 *
 * 🔴 **또 말이 달라야 한다** — 올리기는 그 파일의 분류 폴더로, 위 단추는 `DATA` 로 간다.
 * 같은 문장을 쓰면 사람이 탐색기에서 어느 폴더를 열어야 할지 모른다.
 * 🔴 **몸통은 그대로 쓴다** — 「폴더가 없다 · 여럿이다」의 문장과 자리 밀림 처리가
 * 세 길에서 갈라지면 안 된다.
 *
 * 🔴 **넣은 폴더의 이름을 받는다**(2026-11-18) — 고르는 창이 생겨 `공통` 말고도 열둘이
 * 올 수 있다. 안 주면 `공통` 이라 예전 문장 그대로다. 이름은 창이 내민 그 글자이고,
 * 서버가 만드는 폴더 이름도 **같은 이름표**에서 나온다
 * (domain/contact-folder-save-targets.ts 의 contactFolderSaveTargetLabel).
 */
export function contactFolderShareDocSaveNotice(
  notes: readonly ContactFolderCopyNote[],
  folderName: string = CONTACT_FOLDER_COMMON_FOLDER_NAME
): ContactFolderCopyNotice | null {
  return buildNotice(notes, {
    copied: `연락서 폴더의 ${folderName} 폴더에 넣었습니다`,
    unchanged: `${folderName} 폴더에 같은 파일이 이미 있어 그대로 두었습니다`,
    failedOne: "연락서 폴더에 넣지 못했습니다",
    failedMany: (count) => `${count}건은 연락서 폴더에 넣지 못했습니다`,
    blocked: contactFolderSubfolderBlockedText(folderName),
  });
}

/**
 * 🔴 **연락서 폴더 바로 아래**에 꽂았을 때의 말 (2026-12-10).
 *
 * 탐색기형 창이 생기면서 **맨 위에 선 채로** [이 위치에 저장]을 누를 수 있게 됐다. 그때
 * 「연락서 폴더의 **연락서 폴더** 폴더에 넣었습니다」가 되면 안 되므로 말을 하나 가른다.
 * 🔴 몸통은 그대로 쓴다 — 「폴더가 없다 · 여럿이다」의 문장과 자리 밀림 처리가 갈라지면
 * 안 된다.
 *
 * 🔵 `blocked` 는 **올 수 없는 값**이다(막힐 하위 폴더가 없다). 그래도 빈 글자를 두지
 * 않는 까닭은 buildNotice 가 참일 때 그 글자를 그대로 붙이기 때문이다 — 빈 글자를 두면
 * 언젠가 ` / ` 하나만 덩그러니 붙은 줄이 뜬다.
 */
function contactFolderRootSaveNotice(
  notes: readonly ContactFolderCopyNote[]
): ContactFolderCopyNotice | null {
  return buildNotice(notes, {
    copied: "연락서 폴더에 넣었습니다",
    unchanged: "연락서 폴더에 같은 파일이 이미 있어 그대로 두었습니다",
    failedOne: "연락서 폴더에 넣지 못했습니다",
    failedMany: (count) => `${count}건은 연락서 폴더에 넣지 못했습니다`,
    blocked: CONTACT_FOLDER_COPY_CATEGORY_BLOCKED_TEXT,
  });
}

/**
 * **[연락서에 저장]** — 저장된 첨부를 사람이 **고른 폴더**에 꽂았을 때의 결과(2026-12-10).
 *
 * 🔴 **말을 새로 짓지 않고 바로 위 함수를 그대로 부른다.** 들어가는 자리가 **같기**
 * 때문이다 — 연락서 폴더 안의 열둘(`공통` + 서류 분류 열하나) 가운데 사람이 고른 한 곳이고,
 * 꽂는 함수도 같다(copyIntoContactFolder · copyIntoContactFolderCommonFolder). 두 길이
 * 서로 다른 말을 하면 같은 폴더에 들어간 두 파일을 사람이 **다른 기능의 결과**로 읽는다.
 *
 * 🔵 그런데도 이름을 따로 두는 까닭은 **부르는 자리가 다르기** 때문이다. 저쪽은 공유폴더에
 * 이미 있던 서류를 가져오는 길이고(바이트가 브라우저를 안 지난다), 이쪽은 **시스템 창고의
 * 첨부**를 꽂는 길이다(줄인 사진이면 바이트가 브라우저에서 온다). 화면이 `…ShareDoc…` 을
 * 부르고 있으면 다음 사람이 「이 목록이 공유폴더 서류였나」 하고 멈춘다.
 *
 * 🔴 `DATA` 로 가는 옛 길([DATA에 저장] — 창을 거치지 않는 경우)은 **여전히**
 * contactFolderDataSaveNotice 를 쓴다. 그 길은 폴더를 고르지 않으므로 말할 폴더 이름이 없다.
 *
 * ── 🔴 **2026-12-10 오후 — 받는 값이 「자리」가 됐다** ───────────────────
 * 창이 탐색기 모양이 되면서 고른 자리가 **두 겹**일 수도, **맨 위**일 수도 있다.
 *  · 두 겹이면 그대로 `DATA/1차 측정` 처럼 이어 적는다 — 사람이 탐색기에서 그 길을
 *    그대로 따라가면 된다.
 *  · 🔴 **빈 글자(맨 위)는 말이 다르다** — 「연락서 폴더의 **연락서 폴더** 폴더에」가 되면
 *    안 되므로 갈라 쓴다(바로 위 contactFolderRootSaveNotice).
 */
export function contactFolderPickedSaveNotice(
  notes: readonly ContactFolderCopyNote[],
  folderName: string = CONTACT_FOLDER_COMMON_FOLDER_NAME
): ContactFolderCopyNotice | null {
  return folderName === "" ? contactFolderRootSaveNotice(notes) : contactFolderShareDocSaveNotice(notes, folderName);
}

/**
 * ============================================================================
 * 🔴 **저절로 닫히는 저장 팝업을 띄워도 되는가** (2026-12-10)
 * ============================================================================
 * 쓰는 분이 「팝업에서 최종적으로 [저장]을 누르면 팝업들이 닫히고 [저장 되었습니다.]
 * 팝업이 뜨도록」을 바랐다. 그 팝업(showSavePopup)은 **0.5 초 뒤 저절로 닫히는 성공
 * 전용**이다 — 읽어야 하는 문장을 거기 실으면 다 읽기 전에 사라진다(NoticePopup 머리말에
 * 이 저장소가 실제로 겪은 일로 적혀 있다).
 *
 * 그래서 「온전히 성공」을 **여기 한 자리**에서 가른다. 참이 되는 조건이 셋이다:
 *  · 🔴 **한 건이라도 있어야 한다.** 빈 목록은 참이 아니다 — 아무 일도 안 일어났는데
 *    「저장되었습니다」가 뜨면 그것이 제일 나쁜 거짓말이다.
 *  · 🔴 **전부** `copied` · `unchanged` 여야 한다. 하나라도 못 들어갔으면 **읽어야 하는
 *    일**이다 — 여러 장 가운데 몇 장만 들어간 것을 0.5 초짜리 팝업으로 덮으면 잃어버린
 *    장을 아무도 모른다.
 *  · 🔴 **자리가 밀리지 않았어야 한다.** 같은 이름의 **파일**이 하위 폴더 자리를 막으면
 *    파일은 한 겹 위에 들어간다 — 넣기는 넣었지만 **사람이 고른 자리가 아니다.** 그
 *    사실은 탐색기에서 그 파일을 치워야 풀리므로 읽어야 하는 일이고, 그 문장은 위
 *    buildNotice 가 이미 짓는다(…BLOCKED_TEXT).
 *
 * 🔴 **결과 문장(위 세 함수)을 저장 팝업에 싣지 않는다.** 저장 팝업에 가는 것은 아래
 * 한 줄뿐이고, 사실 전부는 화면에 남는 알림이 말한다.
 * ============================================================================
 */
export function isContactFolderSaveFullySucceeded(notes: readonly ContactFolderCopyNote[]): boolean {
  if (notes.length === 0) return false;
  return notes.every(
    (note) =>
      (note.status === "copied" || note.status === "unchanged") &&
      note.categoryFolderBlockedByFile !== true &&
      note.uploadFolderBlockedByFile !== true
  );
}

/**
 * 저장 팝업에 적는 **한 줄**. 🔴 쓰는 분의 말 그대로다(「[저장 되었습니다.] 팝업이
 * 뜨도록」) — 띄어쓰기만 맞췄다(`저장 되었습니다` → `저장되었습니다`).
 *
 * 🔴 **여기 말고 다른 데 적지 않는다.** 띄우는 자리가 둘이고(줄여받기 창 · 저장된 파일
 * 목록) 두 자리가 서로 다른 글자를 띄우면 같은 일이 두 가지로 보인다.
 */
export const CONTACT_FOLDER_SAVED_POPUP_MESSAGE = "저장되었습니다.";
