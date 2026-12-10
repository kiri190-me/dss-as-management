"use client";

import { contactFolderPlaceToQuery } from "@/lib/domain/contact-folder-place";
import { readContactFolderCopyNote, type ContactFolderCopyNote } from "./contact-folder-copy-notice";

/**
 * ============================================================================
 * [연락서 폴더에 저장] — 가리킨 공유폴더 서류를 이 건 폴더로 가져온다 (2026-10-08)
 * ============================================================================
 * 수리 건 상세 「파일 관리」의 두 구역(그 종류의 공통 서류 · 이 제품 모델 전용 서류)에서
 * 한 줄의 [열기] 옆에 선 단추가 쓴다. **바이트는 브라우저를 지나지 않는다** — 화면이
 * 하는 일은 「그 자리를 이 건 폴더로 가져와 달라」고 한 번 부르는 것뿐이고, 서버가 읽어
 * 서버가 쓴다.
 *
 * 이웃 [DATA에 저장](contact-folder-data-save.ts)을 **본떴다**:
 *  · 🔴 **던지지 않는다** — 무슨 일이 나도 note 하나로 끝난다(네트워크 끊김 · 서버 거절).
 *  · 🔴 **한 번에 한 줄** — 몰아 보내지 않는다. 결과도 그 줄 옆에 그대로 붙는다.
 *  · 응답 모양이 올리기 · [DATA에 저장]과 같아 **읽개를 그대로 쓴다**
 *    (readContactFolderCopyNote — 모르는 모양이면 null 이라 화면이 거짓말을 하지 않는다).
 *
 * 🔴 **다른 것은 보내는 값 하나**다 — 첨부 id 가 아니라 **공유폴더 루트 기준 상대 경로**다.
 * 그 값은 서버가 다시 검사한다(통로 머리말 — 화면이 보낸 경로를 믿지 않는다).
 *
 * ── 🔴 **어느 자리에 넣을지** 함께 보낸다 (2026-11-18 · 2026-12-10) ──────
 * 2026-11-18 에 고르는 창이 생기면서 값이 하나 늘었다(`?category=` — 분류 코드 하나).
 * 2026-12-10 에 그 창이 **탐색기 모양**이 되면서 고른 값이 **자리**가 됐고, 칸 이름도
 * `&place=` 로 바뀌었다. 🔴 **안 고르면 칸을 붙이지 않는다**: 요청이 2026-10-08 과 **한
 * 글자도 달라지지 않게** 하려는 것이고, 통로의 기본값도 그래서 `공통` 이다. 보낸 값이 쓸
 * 수 있는 자리인지는 **서버가 제 손으로** 다시 본다(domain/contact-folder-place.ts).
 * 🔵 통로의 `?category=` 는 걷어내지 않았다 — 이 화면이 더는 그 칸을 안 보낼 뿐이다.
 *
 * ── 🔴 **어떤 이름으로 넣을지**도 함께 보낸다 (2026-11-26) ───────────────
 * 고르는 창에 파일 이름 칸이 붙으면서 값이 하나 더 늘었다 — `?name=`. 🔴 **`category` 와
 * 똑같은 규율이다**: 손대지 않았거나 비웠으면 **칸 자체가 없고**, 그때 나가는 주소는
 * 2026-11-18 과 한 글자도 다르지 않다. 창이 그것을 가려 준다
 * (domain/contact-folder-save-file-name.ts 의 contactFolderSaveFileNameToSend) — 🔴 이
 * 모듈은 **받은 값을 그대로 싼다**(여기서 다듬거나 판정하지 않는다). 쓸 수 있는 이름인지는
 * 창이 한 번, **서버가 제 손으로** 한 번 더 본다.
 *
 * 🔴 `&place=` **뒤**에 붙인다 — 칸 차례가 바뀌면 주소가 달라져, 「안 고르고 안 적으면
 * 예전 주소 그대로」를 재는 시험이 가려내지 못하는 변화가 생긴다.
 *
 * fetch 를 바꿔 끼울 수 있다 — 네트워크 없이 값으로 시험한다.
 * ============================================================================
 */

/**
 * 통로 주소. 가리킨 **원본** 자리는 `?path=` 로 간다(목록 통로 둘과 같은 모양).
 *
 * 🔴 **넣을 자리는 `&place=`** 다(2026-12-10) — `?path=` 가 이미 원본 자리를 뜻하므로 한
 * 이름을 나눠 쓸 수 없다. 🔴 **안 주면(`null`) 칸 자체가 없고**, 그때는 통로가 2026-10-08
 * 부터의 `공통` 에 꽂는다. 🔴 **빈 배열은 칸이 붙는다**(빈 글자) — 그것은 「연락서 폴더
 * 바로 아래」라는 또렷한 자리이고 「안 골랐다」가 아니다.
 *
 * 적은 이름은 `&name=` 으로 붙고, 비었으면 칸 자체가 없다.
 */
export function shareDocContactFolderSaveUrl(
  repairCaseId: string,
  relativePath: string,
  place: readonly string[] | null = null,
  fileName: string | null = null
): string {
  const url = `/api/repair-cases/${encodeURIComponent(repairCaseId)}/share-docs/contact-folder?path=${encodeURIComponent(
    relativePath
  )}`;
  const withPlace = place === null ? url : `${url}&place=${encodeURIComponent(contactFolderPlaceToQuery(place))}`;
  // 빈 글자도 「안 적었다」와 같은 뜻이다 — 칸을 붙여 봐야 통로가 똑같이 원본 이름으로 읽는다.
  return fileName === null || fileName === "" ? withPlace : `${withPlace}&name=${encodeURIComponent(fileName)}`;
}

export type ShareDocSaveRequest = {
  repairCaseId: string;
  /** 🔴 공유폴더 루트 **기준 상대 경로**. 가리킴 한 줄이 들고 있는 값 그대로다. */
  relativePath: string;
  /**
   * 🔴 사람이 탐색기형 창에서 고른 **자리**(연락서 폴더 안에서의 마디, 두 겹까지).
   * **`null`(또는 안 줌)이면 `공통`** — 2026-10-08 부터의 길 그대로다.
   */
  place?: readonly string[] | null;
  /** 🔴 사람이 적은 파일 이름. **`null`(또는 안 줌)이면 원본 이름 그대로** — 지금까지와 같다. */
  fileName?: string | null;
};

type ShareDocSaveResponse = {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
};

export type ShareDocSaveFetch = (url: string, init: { method: "POST" }) => Promise<ShareDocSaveResponse>;

const NETWORK_FAILED_REASON = "서버에 닿지 못했습니다(네트워크 상태를 확인해 주세요)";
const UNREADABLE_RESPONSE_REASON = "서버 응답을 읽지 못했습니다";

function rejectedReason(status: number): string {
  return `서버가 요청을 처리하지 못했습니다(HTTP ${status})`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 실패 응답 `{ error, code }` 의 문장 — 서버 문장 그대로다(경로가 없는 문장이다). */
async function failureReason(response: ShareDocSaveResponse): Promise<string> {
  const payload = await response.json().catch(() => null);
  const error = isRecord(payload) && typeof payload.error === "string" ? payload.error.trim() : "";
  return error !== "" ? error : rejectedReason(response.status);
}

/** 한 줄을 이 건의 연락서 폴더로 가져온다. **던지지 않는다.** */
export async function saveShareDocToContactFolder(
  request: ShareDocSaveRequest,
  fetchImpl: ShareDocSaveFetch = (url, init) => fetch(url, init)
): Promise<ContactFolderCopyNote> {
  let response: ShareDocSaveResponse;
  try {
    response = await fetchImpl(
      shareDocContactFolderSaveUrl(
        request.repairCaseId,
        request.relativePath,
        request.place ?? null,
        request.fileName ?? null
      ),
      { method: "POST" }
    );
  } catch {
    return { status: "failed", reason: NETWORK_FAILED_REASON };
  }
  if (!response.ok) return { status: "failed", reason: await failureReason(response) };
  const note = readContactFolderCopyNote(await response.json().catch(() => null));
  return note ?? { status: "failed", reason: UNREADABLE_RESPONSE_REASON };
}
