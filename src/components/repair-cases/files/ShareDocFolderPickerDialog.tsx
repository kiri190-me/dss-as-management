"use client";

import { useEffect, useState } from "react";

import {
  CONTACT_FOLDER_PLACE_DEFAULT,
  CONTACT_FOLDER_PLACE_MAX_DEPTH,
  CONTACT_FOLDER_PLACE_ROOT_LABEL,
  canAddContactFolderDepth,
  checkContactFolderNewFolderName,
  contactFolderNewFolderSuggestions,
  contactFolderPlaceToQuery,
} from "@/lib/domain/contact-folder-place";
import {
  checkContactFolderSaveFileName,
  contactFolderSaveFileNameDefault,
  contactFolderSaveFileNameToSend,
} from "@/lib/domain/contact-folder-save-file-name";
import { shareFolderEntryMeta } from "@/lib/domain/share-folder-entry-meta";
import {
  CONTACT_FOLDER_SECTION_FOLDER_LABEL,
  loadContactFolderEntries,
  type ContactFolderEntriesFetch,
  type ContactFolderEntryView,
  type ContactFolderSectionState,
} from "./ContactFolderSection";
import { makeContactFolder, type MakeContactFolderFetch } from "./contact-folder-make-folder";

/**
 * ============================================================================
 * [연락서에 저장] — **어느 폴더에 넣을까요** (2026-11-18 · 2026-12-10 탐색기로)
 * ============================================================================
 * 2026-10-08 부터 [연락서 폴더에 저장]은 **누르면 곧바로** 꽂았다. 2026-11-18 에 그 사이에
 * 창이 하나 섰고(분류 **라디오 목록** 열둘), 2026-12-10 에 쓰는 분이 그것을 바꾸라고 했다:
 *
 *   「기존의 [분류 목록]중에서 선택하는 방식에서 **[공유 폴더]모양으로 해서 폴더를
 *     만들기도 하고, 폴더 속에 폴더를 만들 수도 있도록** 해줘.
 *     버튼은 **[취소]/[이 위치에 저장]**으로 있도록 해줘.
 *     여러파일을 선택한 상태에서 파일 이름을 적는다면 **(1), (2)처럼 붙도록** 해줘.」
 *
 * ── 🔴 **창 하나가 아니라 「판 + 창」 둘이다** (2026-12-10 오후) ──────────
 * 쓰는 분이 띄워 보고 하나를 더 말했다 — 「[줄여서 연락서에 저장] 팝업에서 다음을 눌렀을
 * 때, **새 팝업이 겹쳐서 뜨는 게 아니라 폴더를 고르는 단계로 넘어가는 느낌**으로 해줘.」
 * 그래서 내용을 **판**(ShareDocFolderPickerPanel)으로 떼어 내고, 바탕을 가리는 창은 그
 * 판을 감싸는 껍데기 하나로 두었다:
 *  · **혼자 뜰 때**(가리킴 한 줄의 [연락서 폴더에 저장]) — 기본 내보내기
 *    ShareDocFolderPickerDialog 가 `fixed inset-0` 가림막과 함께 띄운다. 2026-11-18 부터의
 *    그 길이고 **한 글자도 달라지지 않았다.**
 *  · **단계로 뜰 때**(줄여받기 창의 [다음]) — 그 창이 제 몸 안에 판만 끼워 넣는다
 *    (`variant="step"`). 창이 둘 겹치지 않고, 되돌아갈 단추가 [취소] 대신 **[뒤로]** 다 —
 *    🔴 거기서 [취소]라고 적으면 「저장을 그만둔다」로 읽히는데, 실제로는 **앞 단계로**
 *    돌아갈 뿐이다(줄여받기 창은 그대로 남는다).
 *
 * ── 🔴 **고를 거리가 목록에서 「지금 서 있는 자리」로 바뀌었다** ──────────
 * 라디오가 사라지고 **그 건의 연락서 폴더 실제 내용**이 뜬다. 폴더 줄을 눌러 들어가고,
 * [위로] · 길 표시로 되돌아 나온다. [이 위치에 저장]은 **지금 보고 있는 자리**에 꽂는다.
 * 🔴 그래서 넘기는 값이 **분류 코드 하나**에서 **마디들**(두 겹까지)로 바뀌었다.
 *
 * ── 🔴 **첫 화면은 연락서 폴더 맨 위** (2026-12-10 오후 — 뒤집힌 결정) ────
 * 그날 낮의 지시는 「기본 자리를 `DATA` 로」였고 실제로 한 겹 들어간 채 열리게 만들었다.
 * 🔴 **쓰는 분이 화면을 보고 뒤집었다** — 맨 위에서 시작해야 사람이 어디서 출발하는지
 * 안다. `DATA` 는 그 안의 폴더 중 하나로 보인다(없으면 [새 폴더]로 만든다 — 아래).
 * 그 자리는 domain 의 CONTACT_FOLDER_PLACE_DEFAULT 한 자리에 있다.
 *
 * ── 🔴 **[새 폴더] — 고르거나 적거나** (2026-12-10 오후 쓰는 분) ─────────
 * 「[+새 폴더]를 눌렀을 때, **분류 목록중에서 선택하든 폴더 명을 적든지** 할 수 있도록」.
 * 🔴 **길은 하나다** — 고르면 **이름 칸에 적어 줄 뿐**이고, 만드는 것은 [만들기] 하나다.
 * 둘을 따로 두지 않은 까닭 둘: ① 검사(길이 · 금지 글자 · 감추는 이름)가 두 벌이 되면
 * 갈라진다 ② 🔴 **앱은 폴더를 지우지 않는다** — 잘못 누른 한 번이 되돌릴 수 없는 폴더가
 * 되면 안 된다. 고를 거리의 글자는 domain 이 짓는다(자동 저장이 만드는 폴더와 **같은 이름**
 * 이어야 한다 — contactFolderNewFolderSuggestions).
 *
 * 🔴 **2026-12-11 — 알약 격자가 드롭다운이 됐다.** 「폴더 이름 템플릿을 알약이 아니라
 * **드롭다운 형식**으로 바꾸고, 내용을 **이 분류들**로」(수리 건 [파일관리]의 「분류」 칸을
 * 가리키며). 그래서 고를 거리가 **그 칸과 한 벌**이 됐다 — 사진 다섯이 들어오고 견적서에만
 * 붙는 두 칸과 `공통` 이 빠져 **열둘에서 열넷**이 됐다(까닭은 domain 머리말). 🔴 **바뀐
 * 것은 생김새와 거리뿐이고 길은 그대로다** — 고르면 이름 칸에 적히기만 한다.
 *
 * ── 🔴 **두 겹까지만 판다** (쓰는 분이 정한 것) ─────────────────────────
 * 세 겹째는 **들어가는 단추도 [새 폴더]도 서지 않고**, 그 까닭이 한 줄로 뜬다. 🔴 화면이
 * 막는 것은 가림막일 뿐이고 **통로가 값으로 다시 막는다**(주소는 아무 웹페이지나 만든다 —
 * domain/contact-folder-place.ts · api/.../contact-folder/folders).
 *
 * ── 🔴 **줄의 짜임을 공유폴더 구역에서 그대로 베끼지 않았다** ────────────
 * 그 구역은 `sm:grid-cols-[minmax(0,1fr)_10rem_5rem_9rem]` 로 네 칸을 고정한다
 * (domain/share-folder-entry-meta.ts). 🔴 **그 폭은 화면 전체를 쓰는 구역의 것**이고, 이
 * 판은 창 안이라 **고정 칸 합계(24rem)가 상자보다 넓다** — 실제로 띄워 보니 이름 칸이
 * 0 에 가깝게 눌려 `DATA` 가 **한 글자씩 세로로** 쌓이고 날짜가 이름 자리로 올라왔다
 * (2026-12-10 쓰는 분이 잡았다). 그래서 이 판은 **칸을 고정하지 않는다**: 이름이
 * `min-w-0 flex-1` 로 남은 자리를 쓰고, 날짜 · 크기는 `shrink-0` 으로 오른쪽 끝에 선다.
 * 🔴 **글자를 짓는 일은 그대로 공용 함수**(shareFolderEntryMeta)를 쓴다 — 갈린 것은
 * 「어디에 놓는가」뿐이고 「무엇이라 적는가」가 아니다.
 *
 * ── 🔴 **읽기도 만들기도 규칙을 이 판이 들지 않는다** ────────────────────
 *  · 목록은 공유폴더 구역이 쓰는 **그 함수**를 그대로 부른다(ContactFolderSection 의
 *    loadContactFolderEntries) — 주소도 상한도 읽개도 거기 한 자리에 있다.
 *  · 폴더 만들기는 contact-folder-make-folder.ts 가 한 번 부른다.
 *  · 이름이 쓸 수 있는지(폴더 · 파일 둘 다)는 domain 의 거절형 검사자가 말하고, **그
 *    글귀를 그대로** 보여 준다 — 서버가 같은 함수로 같은 말을 하므로 둘이 갈라지지 않는다.
 *
 * ── 🔴 **저장은 여전히 이 판이 하지 않는다** ────────────────────────────
 * 고른 자리와 적은 이름을 `onSave` 로 넘길 뿐이고, [취소]·[뒤로]는 `onCancel` 하나다 —
 * 🔴 **그 길로 닫으면 저장 요청이 한 번도 나가지 않는다.** 🔵 다만 [새 폴더]는 **누른 그
 * 자리에서** 서버를 부른다(창을 닫았다 열어야 만들어지면 탐색기가 아니다). 🔴 그래서
 * **닫아도 만든 폴더는 남는다** — 사람이 탐색기에서 폴더를 만들고 창을 닫는 것과 같다.
 *
 * ── 🔴 **여러 장도 이 판을 지난다** (2026-12-10) ─────────────────────────
 * 2026-11-18 의 창은 **파일 하나 전용**이었고(`relativePath` 가 단수였다) 그래서 여러 장을
 * 고른 길은 창 없이 `DATA` 로 갔다. 이제 여러 장을 받으므로 **그 갈림이 없어졌다.**
 *  · 🔴 **이름 칸의 기본값이 장수에 따라 다르다** — 한 장이면 2026-11-26 그대로 「지금
 *    저장될 이름」이 적혀 있고, 여러 장이면 **빈 칸**이다.
 *  · 🔴 **비워 두면 장마다 제 원본 이름**이다. 적으면 그 이름이 N 장에 가고 둘째부터
 *    ` (1)` · ` (2)` 가 붙는다 — 번호를 **이 판이 붙이지 않는다**(부르는 쪽이
 *    domain 의 contactFolderSaveFileNameForIndex 로 붙인다. 한 장이면 안 붙는다).
 *
 * ── 🔵 이름을 `SHARE_DOC_…` 그대로 둔 까닭 ──────────────────────────────
 * 이 창은 이제 세 곳이 쓴다(가리킨 공유폴더 서류 · 저장된 첨부 · 줄여받기의 둘째 단계).
 * 그래도 export 이름과 `data-` 속성은 2026-11-18 의 `SHARE_DOC_…` 그대로다:
 *  · `data-` 속성은 **시험이 쥐는 손잡이**다. 함께 바꾸면 이 조각의 diff 가 「시험을 다시
 *    썼다」로 보여, 정작 봐야 할 **동작 변화**가 묻힌다.
 *  · 같은 판단의 전례가 바로 옆에 있다 — `contact-folder-data-save.ts` 는 [DATA에 저장]이
 *    [연락서에 저장]으로 바뀐 날에도 이름을 안 바꿨고, 그 까닭이 머리말에 적혀 있다.
 *  · 🔴 이름이 가리키는 것이 **거짓은 아니다**: 이 창이 처음 선 자리가 가리킴 한 줄의
 *    [연락서 폴더에 저장]이고, 그 길은 지금도 그대로 있다.
 *
 * ── 🔴 줄 안에서 태어나지만 줄의 글자 모양을 물려받지 않는다 ────────────
 * 이 창은 가리킴 한 줄의 단추 **옆자리**에서 그려진다. 그 자리는 `text-xs` · `text-right`
 * 이고, `fixed` 로 띄워도 **글자 크기와 정렬은 DOM 부모를 따라 내려온다** — 실제로 표 칸
 * 안에서 태어난 팝업의 글이 오른쪽으로 쏠린 일이 있었다. 그래서 창 안쪽 상자에 `text-left`
 * 와 글자 크기를 **다시 적는다**(지우지 말 것 — 지우면 글이 오른쪽에 붙는다).
 * ============================================================================
 */

export const SHARE_DOC_FOLDER_PICKER_TITLE = "어느 폴더에 넣을까요?";
/** 🔴 쓰는 분의 말 그대로다 — 「버튼은 [취소]/[이 위치에 저장]으로」. */
export const SHARE_DOC_FOLDER_PICKER_SAVE_TEXT = "이 위치에 저장";
export const SHARE_DOC_FOLDER_PICKER_CANCEL_TEXT = "취소";
/** 🔴 **단계로 설 때의 되돌아가기**(2026-12-10 오후) — 저장을 그만두는 것이 아니다. */
export const SHARE_DOC_FOLDER_PICKER_BACK_TEXT = "뒤로";
/**
 * ============================================================================
 * 🔴 **걷어낸 것** — 판 맨 위의 안내 문단 (2026-12-10 오후)
 * ============================================================================
 * 「이 건의 연락서 폴더 안에서 지금 보고 있는 자리에 사본을 넣습니다 — 없는 폴더는 저장할
 * 때 만들고, 공유폴더의 원본은 그대로 둡니다.」 두 줄이 판 맨 위에 서 있었다. 쓰는 분이
 * 13 장을 고른 창을 보고 **파일 목록과 함께** 가리키며 「이 내용들은 안보여도 돼」라고 했다.
 *
 * 🔴 **그 말이 말하던 일 하나는 화면에서 더는 일어나지 않는다.** 「없는 폴더는 저장할 때
 * 만든다」는 **기본 자리가 `DATA`** 였을 때의 사실이었다 — 그 폴더가 없는 건에서도 거기
 * 서 있었기 때문이다. 2026-12-10 오후에 첫 화면이 **맨 위**로 바뀌면서, 사람이 설 수 있는
 * 자리는 **목록에 보이는 폴더**이거나 **방금 [새 폴더]로 만든 폴더**뿐이다.
 *
 * 🔴 **「원본은 그대로」는 다른 자리에 그대로 있다** — 단추의 곁말이다
 * (ShareDocContactFolderButton 의 SHARE_DOC_CONTACT_FOLDER_SAVE_TITLE · 목록 쪽
 * CONTACT_FOLDER_SAVE_ROW_TITLE). 거기서 지우지 않았다.
 * ============================================================================
 */

export const SHARE_DOC_FOLDER_PICKER_FILE_NAME_LABEL = "파일 이름";
/**
 * 🔴 칸 아래에 **두 가지를 미리 말해 둔다.** 둘 다 눌러 본 뒤에 알면 늦는 것이다:
 * 확장자를 지워도 돌아온다는 것과, 비우면 원본 이름이 된다는 것(domain 머리말).
 */
export const SHARE_DOC_FOLDER_PICKER_FILE_NAME_HINT =
  "확장자는 원본과 같게 유지됩니다. 비워 두면 원본 이름 그대로 넣습니다.";
/**
 * 🔴 여러 장일 때만 — 적은 이름이 **그대로 가지 않는다**는 사실을 미리 말한다.
 *
 * 🔴 **2026-12-10 오후에 고친 글이다.** 처음에는 「둘째 장부터 (1) (2) 가 붙습니다」였는데
 * 쓰는 분이 띄워 보고 **첫 장부터** 붙어야 한다고 바로잡았다(「[연습] … 4개 … [연습 (1)],
 * [연습 (2)], [연습 (3)], [연습 (4)]」). 🔴 글이 그대로면 화면이 **거짓말**을 한다.
 */
export const SHARE_DOC_FOLDER_PICKER_FILE_NAME_MANY_HINT =
  "비워 두면 각 파일의 원본 이름 그대로 넣습니다. 이름을 적으면 고른 차례대로 (1) (2) 처럼 번호가 붙습니다(한 장일 때는 안 붙습니다).";

export const SHARE_DOC_FOLDER_PICKER_UP_TEXT = "위로";
export const SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_TEXT = "새 폴더";
export const SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_LABEL = "새 폴더 이름";
/** 🔴 드롭다운의 이름표 (2026-12-11) — 알약 격자가 고르는 칸 하나로 바뀌면서 생겼다. */
export const SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_SUGGEST_LABEL = "분류에서 고르기";
/**
 * 🔴 드롭다운의 **첫 칸**(빈 값) — 창이 열릴 때 서 있는 자리다. 그 자리에서 아래 이름 칸도
 * 비어 있어야 한다: 열자마자 한 분류가 골라져 있으면 그것이 곧 「이 폴더를 만들어라」다.
 */
export const SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_SUGGEST_NONE_TEXT = "고르지 않음";
/**
 * 🔴 고른 것이 **곧바로 만들어지지 않는다**는 사실을 미리 말한다(위 머리말의 까닭).
 *
 * 🔴 **2026-12-11 에 다시 쓴 글이다.** 그 전 글은 「자주 쓰는 폴더를 **누르면** 아래 칸에
 * 적힙니다」였는데, 그것은 **알약을 누르던 때**의 말이다. 드롭다운에는 「누르는」 알약이
 * 없으므로 글이 그대로면 화면이 거짓말을 한다. 🔴 드롭다운은 「고르는 순간 일이 벌어지는」
 * 꼴로 읽히기 더 쉬워서, **고르는 것과 만드는 것이 다른 일**이라는 사실이 이 한 줄에 더
 * 또렷이 적혀 있어야 한다. 🔵 이름 칸에 **직접 적어도 된다**는 것도 함께 말한다 — 쓰는
 * 분의 말이 「분류 목록중에서 선택하든 폴더 명을 적든지」였다.
 */
export const SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_SUGGEST_HINT =
  "고르면 아래 칸에 적히기만 합니다 — [만들기]를 눌러야 실제로 생깁니다. 아래 칸에 직접 적어도 됩니다.";
export const SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_CONFIRM_TEXT = "만들기";
export const SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_CANCEL_TEXT = "그만두기";
export const SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_BUSY_TEXT = "만드는 중…";
/** 🔴 **왜** 안 되는지까지 적는다 — 까닭 없는 죽은 단추를 만들지 않는다. */
export const SHARE_DOC_FOLDER_PICKER_TOO_DEEP_TEXT = `폴더는 ${CONTACT_FOLDER_PLACE_MAX_DEPTH}겹까지입니다 — 여기서는 더 들어가거나 만들 수 없고, 이 위치에 저장할 수는 있습니다.`;

export const SHARE_DOC_FOLDER_PICKER_LOADING_TEXT = "불러오는 중…";
export const SHARE_DOC_FOLDER_PICKER_EMPTY_TEXT = "이 폴더가 비어 있습니다";
export const SHARE_DOC_FOLDER_PICKER_NO_FOLDER_TEXT =
  "연락서 폴더가 아직 없습니다 — 「기본 정보」의 [폴더 만들고 열기]로 폴더를 먼저 만들어 주세요.";
export const SHARE_DOC_FOLDER_PICKER_MULTIPLE_TEXT =
  "연락서 폴더가 여럿입니다 — 공유폴더에서 하나로 정리해 주세요.";
export const SHARE_DOC_FOLDER_PICKER_FAILED_TEXT = "공유폴더를 읽지 못했습니다";

const MUTED_CLASS = "text-xs text-zinc-500 dark:text-zinc-400";
const WARNING_CLASS = "text-xs font-medium text-amber-700 dark:text-amber-400";

/**
 * 🔴 **한 줄의 짜임 — 칸을 고정하지 않는다**(위 머리말의 「베끼지 않았다」).
 * 이름이 남은 자리를 다 쓰고(`min-w-0 flex-1`), 날짜 · 크기는 밀리지 않는다(`shrink-0`).
 * 🔴 `min-w-0` 을 빼면 긴 이름이 칸을 밀어내 날짜가 다음 줄로 떨어진다.
 */
/**
 * 🔴 [새 폴더] 드롭다운에 서는 **고를 거리** — 값도 차례도 domain 이 짓는다
 * (contactFolderNewFolderSuggestions). 🔴 그릴 때마다 다시 뽑지 않는다: 순수 함수라 답이
 * 늘 같고, 같은 목록을 쓰는 이웃 화면도 같은 꼴로 한 번만 뽑는다(FilesScreen 의
 * REPAIR_CASE_UPLOAD_CATEGORIES).
 */
const NEW_FOLDER_SUGGESTIONS = contactFolderNewFolderSuggestions();

const ENTRY_ROW_CLASS = "flex items-baseline gap-2 py-1.5";
const ENTRY_NAME_CLASS = "min-w-0 flex-1 break-all text-left text-sm";
const ENTRY_META_CLASS = "shrink-0 text-xs tabular-nums whitespace-nowrap text-zinc-500 dark:text-zinc-400";

/** 판이 **혼자 뜨는 창 안인가**(`dialog`) **앞 창의 한 단계인가**(`step`). */
export type ShareDocFolderPickerVariant = "dialog" | "step";

export type ShareDocFolderPickerPanelProps = {
  /** 어느 건의 연락서 폴더를 보여 줄 것인가. 목록 통로 주소에 그대로 간다. */
  repairCaseId: string;
  /**
   * 🔴 무엇을 넣는 중인지 — 판이 여러 줄 위에 떠도 사람이 헷갈리지 않게 그대로 적는다.
   * 🔴 **한 장이면 이름 칸의 기본값을 여기서 뽑는다**(마지막 마디가 원본 이름이다).
   *    여러 장이면 칸은 **빈 채**로 선다(머리말).
   */
  subjects: readonly string[];
  /**
   * [이 위치에 저장] — **지금 서 있는 자리**와 적은 이름을 넘긴다.
   *  · `place` 가 빈 배열이면 **연락서 폴더 바로 아래**다.
   *  · 🔴 `fileName` 이 `null` 이면 **원본 이름 그대로**다 — 손대지 않았거나 비웠다는
   *    뜻이고, 번호(`(1)` · `(2)`)도 그때는 붙지 않는다.
   */
  onSave: (place: readonly string[], fileName: string | null) => void;
  /** [취소](창) · [뒤로](단계) — 🔴 **저장 요청을 한 번도 안 보내고** 물러선다. */
  onCancel: () => void;
  /** 🔴 어느 모양으로 서는가(위 ShareDocFolderPickerVariant). 기본은 혼자 뜨는 창이다. */
  variant?: ShareDocFolderPickerVariant;
  /** 🔵 시험에서만 바꿔 끼운다 — 네트워크 없이 값으로 그려 본다. */
  entriesFetch?: ContactFolderEntriesFetch;
  makeFolderFetch?: MakeContactFolderFetch;
};

/**
 * 🔴 **고르는 내용 그 자체.** 가림막도 머리말도 여기 없다 — 혼자 뜰 때는 아래
 * ShareDocFolderPickerDialog 가 감싸고, 단계로 설 때는 앞 창이 제 몸 안에 끼운다.
 */
export function ShareDocFolderPickerPanel({
  repairCaseId,
  subjects,
  onSave,
  onCancel,
  variant = "dialog",
  entriesFetch,
  makeFolderFetch,
}: ShareDocFolderPickerPanelProps) {
  /**
   * 지금 서 있는 자리 — 연락서 폴더 **안에서의** 마디들. 🔴 처음에는 **맨 위**다
   * (2026-12-10 오후 쓰는 분이 화면을 보고 정한 것 — domain 의 기본 자리).
   */
  const [place, setPlace] = useState<readonly string[]>(CONTACT_FOLDER_PLACE_DEFAULT);
  /** 받은 답은 **어느 자리의 것인지와 함께** 든다 — 자리를 옮기는 사이에 지난 목록이 비치지 않게. */
  const [answer, setAnswer] = useState<{ path: string; state: ContactFolderSectionState } | null>(null);
  /** 목록을 다시 읽으라는 신호(폴더를 만든 뒤). */
  const [reloadToken, setReloadToken] = useState(0);

  /** [새 폴더] 칸이 열려 있는가 · 적은 글자 · 까닭 한 줄 · 보내는 중인가. */
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderError, setNewFolderError] = useState<string | null>(null);
  const [makingFolder, setMakingFolder] = useState(false);

  /**
   * 🔴 칸에 **처음부터 적혀 있는 글자** — 한 장이면 「지금 저장될 이름」(2026-11-26),
   * 여러 장이면 **빈 칸**이다(머리말). 판은 열릴 때마다 새로 태어나므로 처음 한 번
   * 읽는 것으로 충분하다.
   */
  const [fileName, setFileName] = useState(() =>
    subjects.length === 1 ? contactFolderSaveFileNameDefault(subjects[0]) : ""
  );
  /** 쓸 수 없는 이름을 적었을 때의 **까닭 한 줄**. 🔴 글귀는 domain 이 적어 준 그대로다. */
  const [fileNameError, setFileNameError] = useState<string | null>(null);

  const insidePath = contactFolderPlaceToQuery(place);
  const atTop = place.length === 0;
  /**
   * 🔴 **들어가기와 [새 폴더]가 같은 판정을 쓴다** — 세 겹째가 생기는 길이 그 둘뿐이고,
   * 한쪽만 막으면 다른 쪽으로 뚫린다. 숫자는 domain 이 쥔다(화면이 세지 않는다).
   */
  const canGoDeeper = canAddContactFolderDepth(place);

  useEffect(() => {
    let cancelled = false;
    void loadContactFolderEntries(repairCaseId, entriesFetch, insidePath).then((state) => {
      if (!cancelled) setAnswer({ path: insidePath, state });
    });
    return () => {
      cancelled = true;
    };
  }, [repairCaseId, insidePath, reloadToken, entriesFetch]);

  const state: ContactFolderSectionState =
    answer !== null && answer.path === insidePath ? answer.state : { kind: "loading" };

  function goTo(next: readonly string[]) {
    setNewFolderOpen(false);
    setNewFolderError(null);
    setPlace(next);
  }

  async function handleMakeFolder() {
    if (makingFolder) return;
    // 🔴 판이 먼저 본다 — 걸리면 **요청이 나가지 않고** 적던 글자를 그대로 쥔 채 고친다.
    //    글귀를 여기서 짓지 않는다(서버가 같은 함수로 같은 말을 한다).
    const reason = checkContactFolderNewFolderName(newFolderName);
    if (reason !== null) {
      setNewFolderError(reason);
      return;
    }
    setMakingFolder(true);
    try {
      // 🔴 던지지 않는다 — 무슨 일이 나도 결과 하나로 끝난다(그 모듈의 약속).
      const result = await makeContactFolder(
        { repairCaseId, parentSegments: place, folderName: newFolderName.trim() },
        makeFolderFetch
      );
      if (result.status === "failed") {
        setNewFolderError(result.reason);
        return;
      }
      // 🔴 만들었든 이미 있었든 **그 폴더로 들어간다**(그 모듈이 둘을 가르지 않는다).
      //    🔴 다시 읽게 해 둔다 — [위로]로 나왔을 때 새 폴더가 보여야 한다.
      setReloadToken((token) => token + 1);
      setNewFolderName("");
      goTo([...place, result.folderName]);
    } finally {
      setMakingFolder(false);
    }
  }

  function handleSave() {
    const reason = checkContactFolderSaveFileName(fileName);
    if (reason !== null) {
      // 🔴 판을 닫지 않는다 — 적던 글자를 쥔 채 그 자리에서 고치게 한다.
      setFileNameError(reason);
      return;
    }
    // 🔴 한 장일 때만 「손대지 않았으면 null」을 가린다(기본값과 견준다). 여러 장은 기본값이
    //    빈 칸이라 적은 그대로가 곧 「적었다」이고, 빈 칸은 contactFolderSaveFileNameToSend
    //    가 null 로 돌려준다 — 두 길 다 **비우면 원본 이름**이다.
    onSave(place, contactFolderSaveFileNameToSend(fileName, subjects.length === 1 ? subjects[0] : ""));
  }

  const trail = [
    { label: CONTACT_FOLDER_PLACE_ROOT_LABEL, path: [] as readonly string[] },
    ...place.map((segment, index) => ({ label: segment, path: place.slice(0, index + 1) })),
  ];
  const entries: ContactFolderEntryView[] = state.kind === "found" ? state.entries : [];

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {/* ── 길 표시 — 지금 어디인가. 토막마다 그 자리로 돌아간다 ───────────── */}
      <nav
        aria-label="저장할 위치"
        data-share-doc-folder-picker-trail=""
        className="flex flex-wrap items-baseline gap-1 text-xs text-zinc-500 dark:text-zinc-400"
      >
        {trail.map((step, index) => (
          <span key={`${index}:${step.label}`} className="flex min-w-0 items-baseline gap-1">
            {index > 0 && <span aria-hidden="true">›</span>}
            {index === trail.length - 1 ? (
              <span aria-current="true" className="min-w-0 break-all font-medium text-zinc-700 dark:text-zinc-300">
                {step.label}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => goTo(step.path)}
                data-share-doc-folder-picker-trail-step=""
                className="min-w-0 break-all text-left underline underline-offset-2 hover:text-zinc-800 dark:hover:text-zinc-200"
              >
                {step.label}
              </button>
            )}
          </span>
        ))}
        {!atTop && (
          <button
            type="button"
            onClick={() => goTo(place.slice(0, -1))}
            data-share-doc-folder-picker-up=""
            className="shrink-0 rounded border border-zinc-300 px-1.5 py-0.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            {SHARE_DOC_FOLDER_PICKER_UP_TEXT}
          </button>
        )}
      </nav>

      {/* ── 지금 자리의 내용 ──────────────────────────────────────────────── */}
      <div
        data-share-doc-folder-picker-entries=""
        className="max-h-56 min-h-[3rem] min-w-0 overflow-y-auto rounded-md border border-zinc-200 px-2 py-1 dark:border-zinc-800"
      >
        {state.kind === "loading" && (
          <p aria-live="polite" className={MUTED_CLASS}>
            {SHARE_DOC_FOLDER_PICKER_LOADING_TEXT}
          </p>
        )}
        {state.kind === "not-found" && <p className={WARNING_CLASS}>{SHARE_DOC_FOLDER_PICKER_NO_FOLDER_TEXT}</p>}
        {state.kind === "multiple" && <p className={WARNING_CLASS}>{SHARE_DOC_FOLDER_PICKER_MULTIPLE_TEXT}</p>}
        {state.kind === "disabled" && <p className={WARNING_CLASS}>{SHARE_DOC_FOLDER_PICKER_FAILED_TEXT}</p>}
        {state.kind === "failed" && (
          <div className="flex flex-col gap-0.5">
            <p className={WARNING_CLASS}>{SHARE_DOC_FOLDER_PICKER_FAILED_TEXT}</p>
            <p className="break-all text-xs text-zinc-500 dark:text-zinc-400">{state.reason}</p>
          </div>
        )}
        {state.kind === "found" && entries.length === 0 && (
          <p className={MUTED_CLASS}>{SHARE_DOC_FOLDER_PICKER_EMPTY_TEXT}</p>
        )}
        {state.kind === "found" && entries.length > 0 && (
          <ul className="flex min-w-0 flex-col divide-y divide-zinc-200 dark:divide-zinc-800">
            {entries.map((entry) => {
              // 🔴 「폴더」 글자를 베끼지 않는다 — 공유폴더 구역이 쓰는 그 낱말 그대로다.
              const meta = shareFolderEntryMeta(entry, CONTACT_FOLDER_SECTION_FOLDER_LABEL);
              // 🔴 **두 겹까지만 들어간다** — 세 겹째 줄은 단추가 아니다(까닭은 아래 한 줄).
              const enterable = entry.isDirectory && canGoDeeper;
              return (
                <li
                  key={`${entry.isDirectory ? "d" : "f"}:${entry.name}`}
                  data-share-doc-folder-picker-entry={entry.isDirectory ? "folder" : "file"}
                  className={ENTRY_ROW_CLASS}
                >
                  {enterable ? (
                    <button
                      type="button"
                      onClick={() => goTo([...place, entry.name])}
                      data-share-doc-folder-picker-enter=""
                      title={`${entry.name} 폴더 안을 봅니다`}
                      className={`${ENTRY_NAME_CLASS} text-zinc-700 underline underline-offset-2 dark:text-zinc-300`}
                    >
                      📁 {entry.name}
                    </button>
                  ) : (
                    <span className={`${ENTRY_NAME_CLASS} text-zinc-500 dark:text-zinc-400`}>
                      {entry.isDirectory ? "📁 " : ""}
                      {entry.name}
                    </span>
                  )}
                  <span className={ENTRY_META_CLASS}>{meta.modifiedText}</span>
                  <span className={ENTRY_META_CLASS}>{meta.sizeText}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* ── [새 폴더] — 🔴 두 겹까지. 세 겹째는 단추가 아니라 **까닭 한 줄**이다 ── */}
      {!canGoDeeper ? (
        <p data-share-doc-folder-picker-too-deep="" className={MUTED_CLASS}>
          {SHARE_DOC_FOLDER_PICKER_TOO_DEEP_TEXT}
        </p>
      ) : newFolderOpen ? (
        <div className="flex min-w-0 flex-col gap-1">
          {/*
            🔴 **분류에서 고르거나 이름을 적거나**(2026-12-10 오후 쓰는 분). 고르면
            이름 칸에 적어 줄 뿐이고 만드는 것은 [만들기] 하나다 — 까닭은 머리말에 있다.
            🔴 글자는 domain 이 짓는다(자동 저장이 만드는 폴더와 같은 이름이어야 한다).
          */}
          {/*
            ── 🔴 **알약 격자 → 드롭다운** (2026-12-11 쓰는 분) ─────────────────
            「폴더 이름 템플릿을 **알약이 아니라 드롭다운 형식**으로 바꾸고, 내용을 **이
            분류들**로 바꾸고 싶어」 — 가리킨 것은 수리 건 [파일관리]의 「분류」 칸이다.
            그래서 생김새와 함께 **고를 거리도** 그 칸과 한 벌이 됐다(열둘 → 열넷 —
            domain 의 contactFolderNewFolderSuggestions 머리말에 그 결정이 적혀 있다).

            🔴 **첫 칸은 「고르지 않음」(빈 값)이다** — 창이 열릴 때 아무것도 고르지 않은
            상태여야 하고, 그때 아래 이름 칸도 비어 있다.

            🔴 **고른 칸을 따로 기억하지 않는다 — 이름 칸에서 거꾸로 읽는다.** 두 자리에
            상태를 두면 서로 다른 말을 하는 날이 온다. 이름 칸을 손으로 고치면 고른 칸이
            저절로 「고르지 않음」으로 돌아가고, 그것이 사실에 맞다(적은 글자는 더 이상
            고른 분류가 아니다). 🔵 **손으로 적는 길은 그대로 열려 있다** — 쓰는 분의 말이
            「분류 목록중에서 선택하든 폴더 명을 적든지」였다.

            🔵 **알약 때의 자르기(`truncate`) 고민은 여기서 사라졌다 — 되살릴 자리가
            아니다.** 알약은 한 줄에 둘 · 셋이 나란히 서야 해서 「결재 견적서 PDF」 같은 긴
            글자가 칸을 밀었고, 그래서 글자를 자르고 `title` 로 보게 했다. 고를 거리가
            **열둘**이어야 했던 까닭(2 로도 3 으로도 나누어떨어져 마지막 줄에 혼자 남는 칸이
            없다)도 거기서 나왔다. 드롭다운은 **한 줄에 하나씩** 펼치므로 자를 까닭도, 고를
            거리의 수가 몇이어야 할 까닭도 없다 — 🔴 분류가 늘거나 줄어도 여기는 다시 볼
            자리가 아니다.
          */}
          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              {SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_SUGGEST_LABEL}
            </span>
            <select
              value={NEW_FOLDER_SUGGESTIONS.includes(newFolderName) ? newFolderName : ""}
              onChange={(event) => {
                const name = event.target.value;
                setNewFolderName(name);
                // 고르기 시작하면 지난 까닭은 치운다 — 아래 이름 칸과 같은 손놀림이다.
                setNewFolderError(null);
              }}
              data-share-doc-folder-picker-new-folder-suggestions=""
              className="w-full min-w-0 rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
            >
              <option value="">{SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_SUGGEST_NONE_TEXT}</option>
              {NEW_FOLDER_SUGGESTIONS.map((name) => (
                <option key={name} value={name} data-share-doc-folder-picker-new-folder-suggestion="">
                  {name}
                </option>
              ))}
            </select>
          </label>
          <span className={MUTED_CLASS}>{SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_SUGGEST_HINT}</span>
          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              {SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_LABEL}
            </span>
            <input
              type="text"
              value={newFolderName}
              onChange={(event) => {
                setNewFolderName(event.target.value);
                // 고치기 시작하면 지난 까닭은 치운다 — 이미 고친 글자 옆에 옛 꾸지람이 남지 않게.
                setNewFolderError(null);
              }}
              data-share-doc-folder-picker-new-folder-name=""
              autoComplete="off"
              spellCheck={false}
              aria-invalid={newFolderError !== null}
              className="w-full min-w-0 rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
            />
          </label>
          {newFolderError !== null && (
            <span role="alert" data-share-doc-folder-picker-new-folder-error="" className={WARNING_CLASS}>
              {newFolderError}
            </span>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setNewFolderOpen(false);
                setNewFolderError(null);
              }}
              data-share-doc-folder-picker-new-folder-cancel=""
              className="rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
            >
              {SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_CANCEL_TEXT}
            </button>
            <button
              type="button"
              onClick={() => void handleMakeFolder()}
              disabled={makingFolder}
              aria-busy={makingFolder}
              data-share-doc-folder-picker-new-folder-confirm=""
              className="rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium text-zinc-700 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300"
            >
              {makingFolder
                ? SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_BUSY_TEXT
                : SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_CONFIRM_TEXT}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex justify-start">
          <button
            type="button"
            onClick={() => setNewFolderOpen(true)}
            data-share-doc-folder-picker-new-folder=""
            className="rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            + {SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_TEXT}
          </button>
        </div>
      )}

      {/*
        🔴 목록 **아래**다 — 사용자가 적은 차례가 「저장될 폴더를 선택한 다음에 파일 이름을」이다.
        🔴 `min-w-0` 과 `w-full` 을 둘 다 적는다: 이 판은 표 줄 안에서 태어날 수 있고, 긴 한글
           이름이 들어오면 칸이 상자를 밀어내 단추가 화면 밖으로 나간다.
      */}
      <label className="flex min-w-0 flex-col gap-1">
        <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
          {SHARE_DOC_FOLDER_PICKER_FILE_NAME_LABEL}
        </span>
        <input
          type="text"
          value={fileName}
          onChange={(event) => {
            setFileName(event.target.value);
            setFileNameError(null);
          }}
          data-share-doc-folder-picker-file-name=""
          autoComplete="off"
          spellCheck={false}
          aria-invalid={fileNameError !== null}
          className="w-full min-w-0 rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
        />
        {/* 🔴 `break-all` 을 쓰지 않는다 — 한글이 글자마다 끊겨 읽기 어려워진다. */}
        <span className="text-xs text-zinc-500 dark:text-zinc-400">
          {subjects.length === 1
            ? SHARE_DOC_FOLDER_PICKER_FILE_NAME_HINT
            : SHARE_DOC_FOLDER_PICKER_FILE_NAME_MANY_HINT}
        </span>
        {fileNameError !== null && (
          <span
            role="alert"
            data-share-doc-folder-picker-file-name-error=""
            className="text-xs font-medium text-amber-700 dark:text-amber-400"
          >
            {fileNameError}
          </span>
        )}
      </label>

      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          data-share-doc-folder-picker-cancel=""
          className="rounded-md border border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
        >
          {/* 🔴 단계 안에서는 **[뒤로]** 다 — 저장을 그만두는 것이 아니라 앞 단계로 간다. */}
          {variant === "step" ? SHARE_DOC_FOLDER_PICKER_BACK_TEXT : SHARE_DOC_FOLDER_PICKER_CANCEL_TEXT}
        </button>
        <button
          type="button"
          onClick={handleSave}
          data-share-doc-folder-picker-save=""
          className="rounded-md bg-primary-900 px-4 py-2 text-sm font-medium whitespace-nowrap text-white dark:bg-primary-50 dark:text-zinc-900"
        >
          {SHARE_DOC_FOLDER_PICKER_SAVE_TEXT}
        </button>
      </div>
    </div>
  );
}

export type ShareDocFolderPickerDialogProps = Omit<ShareDocFolderPickerPanelProps, "variant">;

/**
 * 🔴 **혼자 뜨는 창** — 가리킴 한 줄의 [연락서 폴더에 저장]과 목록의 [연락서에 저장]이
 * 쓴다. 바탕을 가리고 판 하나를 띄운다. 🔴 줄여받기 창의 둘째 단계는 **이것을 쓰지 않고**
 * 위 판을 제 몸 안에 끼운다(창이 겹치지 않게 — 머리말).
 */
export default function ShareDocFolderPickerDialog(props: ShareDocFolderPickerDialogProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={SHARE_DOC_FOLDER_PICKER_TITLE}
      data-share-doc-folder-picker=""
      className="print:hidden fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
    >
      {/* 🔴 `text-left` 와 글자 크기를 다시 적는다 — 줄에서 물려받는 `text-right`·`text-xs` 를 끊는다. */}
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col gap-3 overflow-y-auto rounded-t-2xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-left text-sm text-zinc-900 sm:rounded-2xl sm:pb-5 dark:bg-zinc-900 dark:text-zinc-50">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
              {SHARE_DOC_FOLDER_PICKER_TITLE}
            </h2>
            <ShareDocFolderPickerSubjects subjects={props.subjects} />
          </div>
          <button
            type="button"
            onClick={props.onCancel}
            aria-label="닫기"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xl leading-none text-zinc-500 dark:text-zinc-400"
          >
            ×
          </button>
        </div>
        <ShareDocFolderPickerPanel {...props} variant="dialog" />
      </div>
    </div>
  );
}

/**
 * ============================================================================
 * 🔴 **무엇을 넣는 중인가** — 한 줄로만 적는다 (2026-12-10 오후 쓰는 분)
 * ============================================================================
 * 처음에는 고른 파일 이름을 **장마다 한 줄씩** 적었다. 쓰는 분이 13 장을 한 번에 저장하려고
 * 창을 열어 보고 말했다 — 「여러건을 한번에 저장하려 할 때, **목록들이 많이 나와 있는데
 * 안보이게** 해줘. … 이 내용들은 안보여도 돼.」 열세 줄이 창의 절반을 차지해 **정작 골라야
 * 할 폴더 목록이 밀려났다.**
 *
 * 🔴 **수까지 숨기지는 않는다.** 이름을 통째로 감추면 **몇 장을 저장하는지도 사라지는데**,
 * 그것은 [이 위치에 저장]을 누르기 직전에 꼭 필요한 사실이다(13 장인 줄 모르고 누르면 안
 * 된다). 그래서 **한 줄로 수만** 남긴다.
 *
 * 🔴 **한 장일 때는 이름 그대로**다. 한 장은 「목록」이 아니라 「무엇을 저장하는가」이고,
 * 🔴 **혼자 뜨는 창**(가리킴 한 줄의 [연락서 폴더에 저장])은 **늘 한 장**이라 거기서
 * 이름이 사라지면 어느 줄의 창인지 알 수 없게 된다. 그 두 가지가 같은 한 줄로 지켜진다.
 *
 * 🔵 접었다 펴는 ▸ 도 생각했지만 두지 않았다 — 쓰는 분이 「이 내용들은 안 보여도 돼」라고
 * 했고, 펴는 손잡이는 **안 눌러도 자리를 차지한다.** 어느 파일이 들어갔는지는 저장이 끝난
 * 뒤 결과 한 줄이 이름까지 적어 말한다(contact-folder-copy-notice.ts).
 * ============================================================================
 */

/** 🔴 머리에 적을 **한 줄** — 한 장이면 그 이름, 여러 장이면 **수만**(위 머리말). */
export function shareDocFolderPickerSubjectText(subjects: readonly string[]): string {
  return subjects.length === 1 ? subjects[0] : `파일 ${subjects.length}개`;
}

/**
 * 🔵 판 바깥에 둔 까닭은 단계로 설 때 **앞 창이 제 머리에 적기** 때문이다 — 창이 둘이
 * 아니라 하나라서 머리도 하나다.
 */
export function ShareDocFolderPickerSubjects({ subjects }: { subjects: readonly string[] }) {
  return (
    <p
      data-share-doc-folder-picker-subjects=""
      className="mt-0.5 min-w-0 break-all text-xs text-zinc-500 dark:text-zinc-400"
    >
      {shareDocFolderPickerSubjectText(subjects)}
    </p>
  );
}
