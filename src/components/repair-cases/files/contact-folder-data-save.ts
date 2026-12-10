"use client";

import { contactFolderPlaceToQuery } from "@/lib/domain/contact-folder-place";
import { readContactFolderCopyNote, type ContactFolderCopyNote } from "./contact-folder-copy-notice";

/**
 * ============================================================================
 * [연락서에 저장] — 고른 파일을 그 건의 연락서 폴더에 꽂게 한다 (연락서 조각 12)
 * ============================================================================
 * 🔵 파일 이름이 `…data-save` 인 것은 2026-10-05 의 단추 이름([DATA에 저장])에서 왔다.
 * 그 길은 **지금도 그대로 살아 있고**(여러 장을 고른 경우 — 아래 `place` 주석), 2026-12-10
 * 에 **사람이 고른 폴더로 가는 길**이 같은 통로에 더해졌다. 파일 이름을 바꾸지 않은 까닭은
 * 바꾸면 이 모듈을 가리키는 시험 · 주석 열 몇 자리가 함께 흔들리기 때문이고, 통로가
 * **한 곳**이라 모듈도 한 곳이어야 하기 때문이다.
 *
 * 사용자는 「내려받을 때 기본으로 `DATA` 에 저장되게」를 바랐지만 **웹페이지는 브라우저의
 * 저장 위치를 지정할 수 없다**(보안). 그래서 **서버가 직접 꽂는다** — 「받아서 탐색기로
 * 옮기기」 두 걸음이 한 번 누르기가 된다(2026-10-05 승인).
 *
 * ── 🔴 묶지 않는다 ──────────────────────────────────────────────────────
 * 내려받기가 여러 개를 ZIP 으로 묶는 것은 기능이 아니라 **브라우저가 연속 내려받기를
 * 막기 때문**이다(zip-store.ts 머리말). 이 길은 내려받기가 아니므로 그 제약이 없다 —
 * 🔴 **낱개로 각각** 꽂는다. 공유폴더에 ZIP 을 두면 탐색기에서 또 풀어야 하고 [열기]로
 * 바로 못 연다. 그래서 이 파일은 zip-store 를 **가져오지 않는다**.
 *
 * ── 🔴 한 건씩 차례로 ───────────────────────────────────────────────────
 * 몰아 보내지 않는다(올리기 · 지우기와 같은 규율). 한 건이 막혀도 나머지는 간다 —
 * 여러 개를 고른 사람에게 「하나가 안 되니 전부 취소」는 도움이 안 된다. 결과는
 * **건마다** 돌려주고, 어느 것이 되고 어느 것이 안 됐는지는 화면이 한 줄로 말한다
 * (contact-folder-copy-notice.ts 의 contactFolderDataSaveNotice).
 *
 * ── 🔴 던지지 않는다 ────────────────────────────────────────────────────
 * 무슨 일이 나도 그 건의 note 하나로 끝난다(네트워크 끊김 · 서버 거절 · 사진 줄이기
 * 실패). 화면이 멈추지 않아야 하고, 이미 꽂힌 것은 그대로 남는다.
 *
 * fetch 를 바꿔 끼울 수 있다 — 네트워크 없이 값으로 시험한다.
 * ============================================================================
 */

/**
 * 🔴 **어느 자리에 · 어떤 이름으로** 넣을지 (2026-12-10 — [연락서에 저장]의 고르기 창).
 *
 * 🔴 이 값을 **아예 안 주면**(`undefined` · `null`) 주소에 칸이 하나도 안 붙고, 그러면
 * 통로가 2026-10-05 그대로 `DATA` 에 꽂는다. 창을 거치지 않는 길이 그 길이다.
 *
 * 🔴 **2026-12-10 오후에 칸이 바뀌었다** — 창이 **탐색기 모양**이 되면서 고른 값이 분류
 * 코드 하나(`category`)에서 **자리**(마디들)로 바뀌었다. 🔵 통로의 `?category=` 는
 * **그대로 살아 있다**(걷어내지 않았다) — 다만 이 화면이 더는 그 칸을 보내지 않는다.
 */
export type ContactFolderSavePlace = {
  /**
   * 🔴 연락서 폴더 **안에서의** 자리(두 겹까지). **빈 배열은 연락서 폴더 바로 아래**이고,
   * 「안 골랐다」가 아니다 — 그래서 주소에는 **빈 글자라도 칸이 붙는다**: 이 통로에서
   * **칸이 없다**는 것은 `DATA` 를 뜻하므로, 맨 위를 빈 칸으로 보내면 엉뚱한 폴더로 간다.
   */
  path: readonly string[];
  /**
   * 🔴 `null` 이면 **서버가 지은 이름 그대로**다 — 창이 그렇게 가려 준다(손대지 않았거나
   * 비웠을 때. domain/contact-folder-save-file-name.ts 의 contactFolderSaveFileNameToSend).
   * 🔴 이 모듈은 **받은 값을 그대로 싼다** — 다듬지도 판정하지도 않는다. 쓸 수 있는
   * 이름인지는 창이 한 번, **서버가 제 손으로** 한 번 더 본다. 여러 장에 붙는 번호
   * (` (1)` · ` (2)`)도 **부르는 쪽이** 이미 붙여 넘긴 값이다.
   */
  fileName: string | null;
};

/**
 * 통로 주소. `shrunk` 가 붙으면 본문이 **브라우저가 줄인 사진의 바이트**다.
 *
 * 🔴 `place` 를 안 주면 **2026-10-05 와 한 글자도 다르지 않은 주소**가 나온다 — 그래야
 * 「창을 거치지 않은 요청」이 달라지지 않았음을 값으로 잴 수 있다.
 */
export function contactFolderDataSaveUrl(
  attachmentId: string,
  shrunkLabel?: string,
  place?: ContactFolderSavePlace | null
): string {
  const url = `/api/attachments/${encodeURIComponent(attachmentId)}/contact-folder`;
  const params = new URLSearchParams();
  if (shrunkLabel !== undefined) params.set("shrunk", shrunkLabel);
  if (place !== undefined && place !== null) {
    // 🔴 **빈 글자라도 칸을 붙인다**(위 `path` 주석) — 칸이 없는 것은 `DATA` 라는 뜻이다.
    params.set("place", contactFolderPlaceToQuery(place.path));
    // 빈 글자도 「안 적었다」와 같은 뜻이다 — 칸을 붙여 봐야 통로가 똑같이 읽는다.
    if (place.fileName !== null && place.fileName !== "") params.set("name", place.fileName);
  }
  const query = params.toString();
  return query === "" ? url : `${url}?${query}`;
}

/** 한 건을 꽂으라는 부탁. */
export type DataSaveRequest = {
  attachmentId: string;
  /**
   * 줄여서 꽂을 때만. `label` 은 줄여받기가 파일 이름에 붙이는 꼬리와 **같은 값**이고
   * (`50pct` · `500KB`), `body` 는 브라우저가 줄인 바이트다. 없으면 서버가 **저장된
   * 원본**을 읽어 꽂는다(원본은 그대로다).
   */
  shrunk?: { label: string; body: Blob };
  /**
   * 🔴 사람이 탐색기형 창에서 고른 **자리**(2026-12-10). **안 주면 `DATA`** — 2026-10-05
   * 부터의 길 그대로다.
   * 🔴 파일 이름의 **줄기와 꼬리는 여전히 서버가 짓는다**(`shrunk` 의 이름표가 그 꼬리다).
   * 여기 실리는 이름은 그 위에 사람이 **창에서 직접 적은** 것이고, 확장자는 서버가 지은
   * 이름의 것으로 되돌아간다(통로 머리말).
   */
  place?: ContactFolderSavePlace | null;
};

type DataSaveResponse = {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
};

export type DataSaveFetch = (url: string, init: { method: "POST"; body?: Blob }) => Promise<DataSaveResponse>;

const NETWORK_FAILED_REASON = "서버에 닿지 못했습니다(네트워크 상태를 확인해 주세요)";
const UNREADABLE_RESPONSE_REASON = "서버 응답을 읽지 못했습니다";

function rejectedReason(status: number): string {
  return `서버가 요청을 처리하지 못했습니다(HTTP ${status})`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 실패 응답 `{ error, code }` 의 문장 — 서버 문장 그대로다. */
async function failureReason(response: DataSaveResponse): Promise<string> {
  const payload = await response.json().catch(() => null);
  const error = isRecord(payload) && typeof payload.error === "string" ? payload.error.trim() : "";
  return error !== "" ? error : rejectedReason(response.status);
}

/** 한 건을 꽂는다. **던지지 않는다** — 무슨 일이 나도 note 하나로 끝난다. */
export async function saveOneToDataFolder(
  request: DataSaveRequest,
  fetchImpl: DataSaveFetch = (url, init) => fetch(url, init)
): Promise<ContactFolderCopyNote> {
  let response: DataSaveResponse;
  try {
    response = await fetchImpl(
      contactFolderDataSaveUrl(request.attachmentId, request.shrunk?.label, request.place),
      {
        method: "POST",
        ...(request.shrunk === undefined ? {} : { body: request.shrunk.body }),
      }
    );
  } catch {
    return { status: "failed", reason: NETWORK_FAILED_REASON };
  }
  if (!response.ok) return { status: "failed", reason: await failureReason(response) };
  const note = readContactFolderCopyNote(await response.json().catch(() => null));
  return note ?? { status: "failed", reason: UNREADABLE_RESPONSE_REASON };
}

export type DataSaveProgress = { current: number; total: number };

/**
 * ============================================================================
 * 🔴 **「저장 중」 알림의 글자** (2026-12-10 오후 쓰는 분)
 * ============================================================================
 * 쓰는 분이 13 장을 한 번에 저장해 보고 말했다 — 「여러건을 한번에 저장할 경우 이렇게
 * 어정쩡한 화면이 지속되는데, 이러지 말고 **[저장 중] 팝업**을 띄우면 좋을 것 같아.」
 *
 * 🔴 **글자를 두 화면이 함께 쓴다.** 띄우는 자리가 둘이고(줄여받기 창 · 저장된 파일 목록)
 * 두 자리가 서로 다른 말을 하면 같은 일이 두 가지로 보인다.
 *
 * 🔴 **단계가 둘**이다 — 브라우저가 사진을 줄이는 동안과, 서버가 공유폴더에 꽂는 동안.
 * 13 장이면 둘 다 꽤 걸리므로 **지금 무엇을 하는 중인지**를 갈라 적는다. 사진이 아닌
 * 묶음에는 줄이는 단계가 아예 없다(목록 쪽이 `put` 만 쓴다).
 * ============================================================================
 */
export const CONTACT_FOLDER_SAVE_BUSY_TITLE = "저장 중";

/** 지금 어느 단계인가 — 브라우저가 줄이는 중(`shrink`) · 서버가 꽂는 중(`put`). */
export type ContactFolderSaveStage = "shrink" | "put";

const SAVE_STAGE_TEXT: Record<ContactFolderSaveStage, string> = {
  shrink: "사진을 줄이는 중…",
  put: "연락서 폴더에 넣는 중…",
};

/**
 * 「저장 중」 알림 안의 **한 줄**. 🔴 여러 장일 때만 몇 장째인지 붙인다 — 한 장짜리에
 * 「1장 중 1장째」가 뜨면 읽을 거리만 늘어난다.
 */
export function contactFolderSaveBusyText(
  stage: ContactFolderSaveStage,
  progress: DataSaveProgress | null
): string {
  const text = SAVE_STAGE_TEXT[stage];
  if (progress === null || progress.total <= 1) return text;
  // 🔴 `current` 는 **시작한 장**이다(한 건을 보내기 **전에** 올라온다 — saveEachToDataFolder).
  return `${text} ${progress.total}장 중 ${Math.min(progress.current, progress.total)}장째`;
}

/**
 * 고른 것들을 **한 건씩 차례로** 꽂는다. 결과는 **건마다** 같은 차례로 돌아온다.
 *
 * `prepare` 가 그 건의 부탁을 만든다 — 저장된 파일은 id 하나면 되고, 줄여서 꽂을 때는
 * 거기서 사진을 줄인다(🔴 한 장씩 줄여야 폰에서 메모리가 터지지 않는다 — 기존 줄여받기와
 * 같은 규율). `prepare` 가 실패해도 그 건만 실패로 적고 다음으로 간다.
 */
export async function saveEachToDataFolder<T>(
  items: readonly T[],
  prepare: (item: T, index: number) => Promise<DataSaveRequest>,
  options: {
    fetchImpl?: DataSaveFetch;
    onProgress?: (progress: DataSaveProgress) => void;
  } = {}
): Promise<ContactFolderCopyNote[]> {
  const notes: ContactFolderCopyNote[] = [];
  for (const [index, item] of items.entries()) {
    options.onProgress?.({ current: index + 1, total: items.length });
    let request: DataSaveRequest;
    try {
      request = await prepare(item, index);
    } catch (caught) {
      notes.push({
        status: "failed",
        reason: caught instanceof Error && caught.message.length > 0 ? caught.message : UNREADABLE_RESPONSE_REASON,
      });
      continue;
    }
    notes.push(await saveOneToDataFolder(request, options.fetchImpl));
  }
  return notes;
}
