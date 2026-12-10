"use client";

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { ResponsiveList } from "@/components/common/responsive-list";
import {
  ATTACHMENT_CATEGORY_CODES,
  attachmentCategoryLabels,
  malwareScanStatusLabels,
  type AttachmentCategory,
} from "@/lib/domain/attachment-category";
import {
  ATTACHMENT_GALLERY_ZOOM_STORAGE_KEY,
  DEFAULT_GALLERY_ZOOM_PERCENT,
  GALLERY_ZOOM_PERCENT_RANGE,
  GALLERY_ZOOM_STEP_PERCENT,
  canZoomInGallery,
  canZoomOutGallery,
  clampGalleryZoom,
  formatGalleryZoom,
  galleryGridTemplate,
  readGalleryZoom,
  stepGalleryZoom,
  writeGalleryZoom,
  type GalleryZoomStore,
} from "@/lib/domain/attachment-gallery-zoom";
import {
  ATTACHMENT_KIND_LABELS,
  DEFAULT_ATTACHMENT_LIST_FILTERS,
  applyAttachmentListFilters,
  attachmentKindOf,
  countByKind,
  hasActiveFilters,
  type AttachmentListFilters,
} from "@/lib/domain/attachment-list-filters";
import { contactFolderPlaceToQuery } from "@/lib/domain/contact-folder-place";
import { contactFolderSaveFileNameForIndex } from "@/lib/domain/contact-folder-save-file-name";
import type { ImageOrientation } from "@/lib/domain/image-orientation";
import type { RepairCaseAttachmentListItem } from "@/lib/db/queries/attachments";
import AttachmentViewer, { attachmentFingerprintSuffix } from "./AttachmentViewer";
import { saveRotatedAttachment } from "./rotate-image";
import ShareDocFolderPickerDialog from "./ShareDocFolderPickerDialog";
import ShrinkDownloadDialog, { type ShrinkDialogPurpose } from "./ShrinkDownloadDialog";
import {
  decideAutoPreviewBackfill,
  formatPreviewBackfillProgress,
  shouldOfferManualPreviewRebuild,
} from "./preview-backfill";
import { setIdsCheckedInList } from "@/lib/domain/range-selection";
import {
  preventShiftClickTextSelection,
  shiftKeyOf,
  useShiftRangeSelection,
} from "@/lib/hooks/useShiftRangeSelection";
import { fetchAttachmentBlob, saveBlobAs, uploadPreview } from "./shrink-image";
import { createStoredZip, uniqueEntryNames } from "./zip-store";
import { showSavePopup } from "@/components/common/SavePopup";
import {
  CONTACT_FOLDER_SAVED_POPUP_MESSAGE,
  contactFolderPickedSaveNotice,
  isContactFolderSaveFullySucceeded,
  type ContactFolderCopyNotice,
} from "./contact-folder-copy-notice";
import BusyPopup from "@/components/common/BusyPopup";
import {
  CONTACT_FOLDER_SAVE_BUSY_TITLE,
  contactFolderSaveBusyText,
  saveEachToDataFolder,
  type DataSaveProgress,
} from "./contact-folder-data-save";

/**
 * ============================================================================
 * 저장된 첨부 목록 — 보는 방식 두 가지와, 여러 개를 한 번에
 * ============================================================================
 * **썸네일 주소는 `?view=thumb`이다.** 같은 라우트지만 그 값이 붙으면 서버가
 * 사진 형식일 때만 화면 안에 그대로 보여 주고, **감사 로그를 남기지 않는다.**
 * 썸네일 하나마다 FILE_DOWNLOAD가 쌓이면 목록을 한 번 여는 것만으로 감사
 * 기록이 열 줄 늘고, 그렇게 되면 "누가 무엇을 가져갔는가"를 그 안에서 찾을 수
 * 없다. 기록하는 것은 실제로 가져가는 행위뿐이다(라우트 주석 참조).
 *
 * ── 썸네일은 따로 만든 작은 파일이다 ────────────────────────────────────
 * 예전에는 썸네일도 원본을 그대로 받아 CSS로 줄인 것이라, 사진 스무 장짜리
 * 접수 건을 열면 스무 장을 통째로 받았다. 이제는 **올릴 때 브라우저가 480px
 * 짜리 미리보기를 함께 만들어 보낸다**(preview_path). 서버는 이미지 처리를
 * 전혀 하지 않는다 — 네이티브 라이브러리를 들이면 NAS 컨테이너로 옮길 때
 * 짐이 되기 때문이다.
 *
 * 미리보기가 없는 옛 사진은 원본으로 보여 준다(없어도 되는 것이다). 그런 사진이
 * 있으면 **화면이 뜬 뒤 스스로 한 번 채운다**(2026-09-04 요구 — 사람이
 * "미리보기 만들기"를 누르는 일이 없어졌다). 그때도 만드는 쪽은 브라우저다.
 * 돌아도 되는지의 판정은 preview-backfill.ts 에 있고 거기서 검증한다.
 *
 * ── 표와 카드를 직접 고르지 않는다 ───────────────────────────────────────
 * ResponsiveList가 "표가 들어가면 표, 안 들어가면 카드"를 재서 정하고 사용자가
 * 고른 것을 기억한다. 이 서비스의 모든 목록이 쓰는 기준이라 여기서 다시 정하지
 * 않는다 — 화면마다 기준이 다르면 "이 화면은 왜 카드지?"를 따로 기억해야 한다.
 * ============================================================================
 */

type StoredAttachmentListProps = {
  attachments: RepairCaseAttachmentListItem[];
  /**
   * 🔴 [연락서에 저장]의 고르기 창이 **그 건의 연락서 폴더 안을 읽어야** 해서 필요하다
   * (2026-12-10 — 그 전까지는 분류 라디오 목록이라 건이 누구든 같은 열둘이었다).
   * 목록 · 내려받기 · 지우기는 이 값을 한 번도 쓰지 않는다.
   */
  repairCaseId: string;
  /** 지우기를 보일지. 실제 차단은 서버 액션이 다시 한다. */
  canManage: boolean;
  /** 고른 것들을 지운다. 부모가 확인 창을 띄우고 결과를 알린다. */
  onDeleteMany: (items: RepairCaseAttachmentListItem[]) => void;
  /** 지우기·되살리기가 도는 중 — 그동안 조작을 막는다. */
  isBusy: boolean;
  /**
   * 🔴 사내 공유폴더(연락서 폴더) 기능이 **켜져 있는가**(조각 12). 꺼져 있으면
   * [연락서에 저장]을 **아예 그리지 않는다** — 눌러도 막히는 단추를 내밀지 않는다.
   * 🔴 값은 **서버가** 정한다(파일 관리 페이지) — 화면은 설정을 읽지 않는다.
   *
   * 🔴 **Windows 인지는 보지 않는다.** 꽂는 일은 서버가 하므로 그 PC 의 도우미와
   * 무관하다(공유폴더 줄의 [열기]와 다른 점이다).
   */
  contactFolderEnabled?: boolean;
  /** 연락서 폴더에 꽂은 뒤 — 공유폴더 구역을 다시 읽게 한다(조각 10 이 만든 신호). */
  onSavedToContactFolder?: () => void;
};

/**
 * ============================================================================
 * 🔴 **[연락서에 저장]** — 단추에 적히는 글자 (2026-12-10)
 * ============================================================================
 * 2026-10-05 부터 [DATA에 저장]이었다. 쓰는 분이 「[DATA에 저장]을 [연락서에 저장]으로
 * 바꿔주고」를 바랐고, 같은 날 **꽂을 폴더를 고르는 길**이 생겨 이름이 더는 `DATA` 하나를
 * 가리키지 않는다.
 *
 * 🔴 **글자를 상수로 뽑은 까닭**은 올리기 칸의 노란 안내가 이 단추를 **이름으로 가리키기**
 * 때문이다(FilesScreen — 「아래 저장된 파일 목록에서 [연락서에 저장]을 눌러 주세요」).
 * 두 자리에 글자를 따로 적어 두면 이름을 바꾸는 날 한쪽만 고쳐지고, 화면이 **없는 단추**를
 * 가리킨다 — 그것은 오류 없이 화면에서만 드러난다. 상수 하나를 둘이 함께 쓰면 그런 날이
 * 아예 오지 않는다.
 * ============================================================================
 */
export const CONTACT_FOLDER_SAVE_BUTTON_TEXT = "연락서에 저장";

type ViewKind = "list" | "gallery";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTimestamp(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short" });
}

/** 화면 안에서 그대로 볼 수 있는 형식인가 — 서버의 판정과 같은 목록이다. */
function isViewableImage(mimeType: string): boolean {
  return mimeType === "image/jpeg" || mimeType === "image/png";
}

/**
 * 목록의 작은 그림. 🔴 **파일의 지문(체크섬 앞머리)을 주소에 붙인다.**
 *
 * 응답은 `Cache-Control: private, no-store` 라 브라우저가 저장해 두지는 않지만,
 * **이미 그려 놓은 `<img>` 는 주소가 그대로면 다시 받지 않는다.** 「돌린 대로
 * 저장」 뒤 목록을 다시 그려도 눈에는 옛 방향이 남아 있게 되고, 사용자는 그것을
 * 「저장이 안 됐다」로 읽는다.
 *
 * 체크섬은 파일 내용이 바뀌면 함께 바뀌므로(돌려 저장하면 반드시 바뀐다) 주소가
 * 달라져 새 그림을 받아 온다. 서버는 이 인자를 **보지 않는다** — 무엇을 줄지는
 * `view=thumb` 하나가 정한다.
 *
 * 🔴 **지문을 붙이는 규칙은 여기서 짓지 않는다.** 크게 보기의 두 주소
 * (viewerThumbUrl · viewerFullUrl)도 같은 것을 붙이므로, 규칙이 두 군데 적혀
 * 있으면 한쪽만 고쳐지는 날 목록과 크게 보기가 서로 다른 그림을 보여 준다.
 * 정본은 attachmentFingerprintSuffix 하나다.
 */
function previewUrlOf(item: RepairCaseAttachmentListItem): string {
  const fingerprint = attachmentFingerprintSuffix(item.checksumSha256);
  return `/api/attachments/${encodeURIComponent(item.id)}/download?view=thumb${fingerprint}`;
}

function downloadUrlOf(id: string): string {
  return `/api/attachments/${encodeURIComponent(id)}/download`;
}

/**
 * 브라우저에서 그대로 열어 볼 수 있는 문서인가 — 지금은 PDF 뿐이다.
 *
 * **파일명 확장자로 판단하지 않는다.** 이 저장소는 브라우저가 보낸 형식을 믿지
 * 않고 서버가 확장자에서 정본 MIME 을 골라 저장한다(attachment-allowlist.ts).
 * 화면이 이름을 다시 읽어 판단하면 이름만 바꾼 파일에 속는 자리가 하나 더 생긴다.
 *
 * ⚠️ **isViewableImage 와 일부러 갈라 둔다 — PDF 를 "사진"으로 만들지 않는다.**
 *    위쪽 뷰어(AttachmentViewer)는 `<img>` 로 그리므로 PDF 를 받지 못하고,
 *    viewable 목록에 끼워 넣으면 좌우로 넘기다 빈 화면을 만난다. PDF 는 새
 *    탭에서 연다. 거르기(종류 배지)의 사진/문서 구분도 그대로 둔다.
 *
 * 이것이 참이어도 **여는 것을 결정하는 쪽은 서버다** — 화면은 `?view=full` 을
 * 물을 뿐이고, 열어도 되는 형식인지는 download 라우트의 목록 하나가 정한다.
 */
function isViewablePdf(mimeType: string): boolean {
  return mimeType === "application/pdf";
}

/**
 * 「미리보기」를 여는 두 가지 길. 같은 말을 쓰지만 같은 일이 아니다.
 *
 *  - `"viewer"` — 이 화면 위에 뷰어(AttachmentViewer)를 띄운다. 원본을 그리고
 *    **좌우로 다른 사진을 넘겨 볼 수 있다.**
 *  - `"new-tab"` — 새 탭에서 그대로 연다. 뷰어는 `<img>` 로 그려서 PDF 를 받지
 *    못하므로 PDF 가 가는 길이 이쪽이다(위 isViewablePdf 주석).
 *  - `"none"` — 압축 파일·로그처럼 열어 봐야 보여 줄 것이 없는 것들.
 */
export type AttachmentPreviewAffordance = "viewer" | "new-tab" | "none";

/**
 * 이 첨부에 「미리보기」를 내밀어야 하는가 — 내민다면 **어느 길로**인가.
 *
 * 화면 안에 조건을 흩어 두면 세 군데(표·카드·격자)가 서로 어긋나도 아무도
 * 모른다. 그래서 판정만 여기로 뽑았고 시험이 이 함수를 못박는다.
 *
 * 🔴 **previewPath(썸네일)를 보지 않는다.** 두 길 모두 `?view=full` 로 **원본**을
 *    여는 것이라 썸네일이 있고 없고와 아무 상관이 없다. 미리보기가 없는 옛
 *    사진에서 단추가 사라지면, 정작 크게 봐야 확인이 되는 그 사진들만 누를 곳이
 *    없어진다.
 *
 * 🔴 **사진과 PDF 를 한 값으로 뭉치지 않는다.** 뭉치는 순간 PDF 가 사진 목록에
 *    끼어들 길이 생기고, 그러면 뷰어에서 좌우로 넘기다 빈 화면을 만난다.
 */
export function previewAffordanceOf(
  item: RepairCaseAttachmentListItem
): AttachmentPreviewAffordance {
  if (isViewableImage(item.mimeType)) return "viewer";
  if (isViewablePdf(item.mimeType)) return "new-tab";
  return "none";
}

/**
 * ============================================================================
 * 목록을 상자에 담을 것인가 — 접기/펼치기의 유일한 판단
 * ============================================================================
 * 파일이 쌓이면 이 목록 하나로 화면이 한없이 길어진다. 아래에 있는 공유폴더
 * 구역과 휴지통까지 내려가려면 수십 줄을 지나야 한다. 그래서 **기본은 다섯 줄
 * 남짓만 보이는 상자**에 담고 나머지는 그 안에서 굴려 본다.
 *
 * 🔴 **다섯 개 이하면 접지 않는다.** 접을 것이 없는데 「펼치기」가 떠 있으면
 *    누를 까닭이 없는 단추가 하나 느는 것이다. 조건을 걸어 다섯 개 이하로
 *    줄어든 경우도 같다 — 남은 것이 이미 전부 보인다.
 *
 * 🔴 세는 것은 **지금 조건에 맞는 개수**(visible)이지 올라온 전체가 아니다.
 *    화면에 실제로 그려지는 줄이 곧 길이이기 때문이다. 조건이 걸려 있다는
 *    사실은 위 거르기 칸이 「N건 중 M건」으로 따로 알린다.
 *
 * 🔴 **펼친 상태는 접을 것이 없어져도 들고 있는다.** 그래서 isExpanded 를
 *    canCollapse 로 덮어쓰지 않고 받은 그대로 돌려준다 — 펼쳐 놓고 조건을
 *    좁혔다 다시 넓히면 펼쳐져 있던 그대로여야 하고, 파일 하나 지웠다고 다시
 *    접히면 성가시다.
 *
 * 판정을 함수로 뽑아 둔 까닭은 이 저장소의 화면 시험이 **정적 렌더**뿐이라
 * (jsdom 이 없어 단추를 누를 수 없다) 눌린 뒤의 상태를 여기서 못박아야 하기
 * 때문이다 — previewAffordanceOf 와 같은 방식이다.
 */
export const ATTACHMENT_LIST_COLLAPSE_THRESHOLD = 5;

export type AttachmentListCollapse = {
  /** 접을 것이 있는가. 거짓이면 **상자도 단추도 아예 안 그린다.** */
  canCollapse: boolean;
  /** 지금 상자에 갇혀 있는가(= 스크롤 상자로 그린다). */
  isCollapsed: boolean;
  /** 단추의 `aria-expanded`. 접을 것이 없어져도 받은 그대로다(위 주석). */
  isExpanded: boolean;
  /** 단추 글자. 접혀 있을 때는 **전체 개수**를 함께 보여 준다. */
  toggleLabel: string;
};

export function attachmentListCollapse(
  visibleCount: number,
  isExpanded: boolean
): AttachmentListCollapse {
  const canCollapse = visibleCount > ATTACHMENT_LIST_COLLAPSE_THRESHOLD;
  return {
    canCollapse,
    isCollapsed: canCollapse && !isExpanded,
    isExpanded,
    toggleLabel: isExpanded ? "접기" : `펼치기 (전체 ${visibleCount}개)`,
  };
}

/**
 * 화면에서 원본을 그대로 여는 주소. `?view=full` 은 썸네일이 아니라 **원본**을,
 * 첨부가 아니라 **inline** 으로 준다(형식이 서버 목록에 있을 때만).
 *
 * 새 탭에서 연다 — `<iframe>`·`<embed>`·`<object>` 로 이 페이지 안에 끼워 넣는
 * 길은 막혀 있다. next.config.ts 가 모든 응답에 `X-Frame-Options: DENY` 와
 * `frame-ancestors 'none'` 을 걸기 때문이고, 그 헤더는 이것 때문에 풀 만한
 * 것이 아니다(결재·출하 승인 화면이 클릭 가로채기의 표적이다).
 *
 * 이 주소는 감사 로그를 남기지 않는다(inline 이므로). 그래서 `미리보기` 는
 * `내려받기` 를 **대신하지 않는다** — 훑어보는 것과 손에 들고 나가는 것은 다른
 * 일이고, 기록이 남아야 하는 쪽은 뒤엣것이다. 둘을 나란히 둔다.
 */
function inlineViewUrlOf(id: string): string {
  return `/api/attachments/${encodeURIComponent(id)}/download?view=full`;
}

/** 사진인지 문서인지 한눈에. 거르기 칸의 이름과 같은 말을 쓴다. */
function KindBadge({ mimeType }: { mimeType: string }) {
  const kind = attachmentKindOf(mimeType);
  return (
    <span
      className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${
        kind === "image"
          ? "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300"
          : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"
      }`}
    >
      {ATTACHMENT_KIND_LABELS[kind]}
    </span>
  );
}

/** 사진이 아닌 파일의 자리. 확장자를 크게 보여 준다. */
function FileKindBadge({ fileName, className }: { fileName: string; className?: string }) {
  const extension = fileName.split(".").pop()?.toUpperCase() ?? "파일";
  return (
    <div
      className={`flex items-center justify-center bg-zinc-100 text-xs font-semibold text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400 ${className ?? ""}`}
    >
      {extension.length <= 5 ? extension : "파일"}
    </div>
  );
}

/**
 * 목록·격자 어디에나 들어가는 미리보기.
 *
 * 사진이면 **누르면 크게 열린다.** 썸네일로는 파형의 눈금도 외관의 흠집도
 * 확인할 수 없어서, 확인하려고 찍은 사진이 확인할 수 없는 크기로만 남는다.
 * 사진이 아닌 것은 열어 봐야 보여 줄 게 없으므로 누를 수 없다.
 */
function Thumbnail({
  item,
  size,
  onOpen,
}: {
  item: RepairCaseAttachmentListItem;
  size: "small" | "large";
  onOpen?: (item: RepairCaseAttachmentListItem) => void;
}) {
  const box = size === "small" ? "h-10 w-10 shrink-0 rounded" : "aspect-square w-full";
  if (!isViewableImage(item.mimeType)) {
    return <FileKindBadge fileName={item.originalFileName} className={box} />;
  }

  const image = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={previewUrlOf(item)}
      alt={item.originalFileName}
      // 화면에 들어온 것만 받는다. 미리보기가 없는 옛 사진은 원본이 오므로
      // 이 한 줄이 그때 특히 값이 크다.
      loading="lazy"
      decoding="async"
      // object-contain이다 — 잘라 채우면 파형 눈금과 외관 흠집이 양 끝에서
      // 사라져, 무엇을 찍은 것인지 목록에서 알아볼 수 없다. 맞춰 넣으면 정사각
      // 칸에 남는 자리가 생기는데, 그 자리는 bg-zinc-100/800 이 받는다(칸 크기는
      // 그대로다 — box 가 정하는 h/w·aspect 는 건드리지 않았다).
      className={`${box} bg-zinc-100 object-contain dark:bg-zinc-800`}
    />
  );

  if (!onOpen) return image;

  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      aria-label={`${item.originalFileName} 크게 보기`}
      className={`${size === "small" ? "shrink-0" : "block w-full"} overflow-hidden rounded`}
    >
      {image}
    </button>
  );
}

/**
 * 사진의 「미리보기」 단추 — **자리와 모양은 PDF 단추와 같고, 하는 일은 왼쪽
 * 썸네일 누르기와 같다.**
 *
 * 예전에는 조작 칸에 PDF 것만 있었다. 사진은 썸네일을 누르면 열렸는데, 40px
 * 짜리 그림이 눌리는 것이라는 사실이 눈에 띄지 않아 크게 보는 길이 있는 줄
 * 모르는 채로 쓰는 사람이 있었다(2026-09-04 요구로 단추를 붙였다).
 *
 * 🔴 **썸네일 누르기를 대신하지 않는다 — 길을 하나 더 내는 것이다.** 두 길이
 *    같은 뷰어를 연다. 그동안 썸네일로 쓰던 사람의 손이 달라지지 않아야 한다.
 *
 * 🔴 **새 탭이 아니라 뷰어다.** 뷰어는 원본을 그리고 좌우로 넘길 수 있는데,
 *    새 탭으로 열면 그 넘기기가 사라지고 사진 보는 길이 두 갈래로 갈린다.
 *    새 탭인 것은 PDF 뿐이고, 그것은 뷰어가 PDF 를 그리지 못해서다.
 *
 * PDF 쪽이 `<a>` 인 것과 달리 이쪽은 `<button>` 이다 — 가는 곳이 있는 것이
 * 아니라 이 화면에서 여는 것이기 때문이다. 다만 **보이는 모양은 같아야** 사람이
 * "이건 다른 단추인가" 하고 멈추지 않는다. 그래서 클래스를 부르는 쪽에서 받는다
 * (세 목록이 저마다 다른 크기의 PDF 단추를 쓰고 있고, 그것에 맞춘다).
 */
function ImagePreviewButton({
  item,
  onOpen,
  className,
}: {
  item: RepairCaseAttachmentListItem;
  onOpen: (item: RepairCaseAttachmentListItem) => void;
  className: string;
}) {
  if (previewAffordanceOf(item) !== "viewer") return null;

  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      // 한 화면에 같은 말이 여럿이라 무엇을 여는지 이름으로 밝힌다 — PDF 단추와
      // 같은 방식이다(sr-only 로 숨긴 글자는 쓰지 않는다. 아래 표의 주석 참조).
      aria-label={`${item.originalFileName} 미리보기`}
      className={className}
    >
      미리보기
    </button>
  );
}

/**
 * 줄마다 서는 **[연락서에 저장]** — 그 파일 하나를 이 건의 연락서 폴더에 꽂는다
 * (연락서 조각 12 · 2026-12-10 에 이름과 흐름이 바뀌었다).
 *
 * 🔴 **누르면 곧바로 꽂지 않는다**(2026-12-10). 사진이면 「얼마로 넣을까」를 묻는 창이 먼저
 * 서고, 거기서 [다음]을 누르면 **넣을 폴더를 고르는 창**이 선다. 사진이 아니면 줄일 것이
 * 없으므로 폴더 고르기로 바로 간다 — 줄여받기 창은 JPG·PNG 전용이라(그 창의 `items` 주석)
 * CSV 를 거기 넣으면 「사진 1장」이라고 적힌 화면이 뜬다.
 *
 * 🔴 **[내려받기]를 대신하지 않는다 — 길을 하나 더 내는 것이다.** 내려받기는 그대로
 * 있고, 이 단추는 「받아서 탐색기로 옮기기」 두 걸음을 줄인다.
 *
 * 🔴 `<a>` 가 아니라 `<button>` 이다 — 가는 곳이 있는 것이 아니라 서버에게 꽂아 달라고
 * 하는 것이다. 🔴 `print:hidden` — 공유폴더는 그때그때 달라지는 바깥 사정이라 종이에
 * 남길 것이 아니다(공유폴더 구역과 같은 판단).
 *
 * 보이는 모양은 이웃 단추들에게서 받는다(세 목록이 저마다 다른 크기를 쓴다 — 표 · 카드 ·
 * 격자). 🔴 **Windows 가 아니어도 보인다** — 꽂는 일은 서버가 하므로 그 PC 의 도우미와
 * 무관하다.
 */
export const CONTACT_FOLDER_SAVE_ROW_TITLE =
  "이 파일을 이 건의 연락서 폴더에 넣습니다 — 넣을 폴더를 고를 수 있고, 사진이면 줄일 크기를 먼저 정합니다";

/**
 * 묶음 조작 줄의 같은 단추.
 *
 * 🔴 **2026-12-10 오후 — 「여러 장이면 DATA 로」가 글자에서 빠졌다.** 고르기 창이 파일
 * 하나 전용이던 동안에는 여러 장을 고른 사람이 **뜨지 않는 창**을 기다리지 않게 그 사실을
 * 여기 적어 두어야 했다. 창이 탐색기 모양이 되면서 **여러 장도 창을 지나므로** 그 말이
 * 거짓이 됐다 — 실측과 어긋난 안내는 지우는 것이 아니라 **맞게 고친다.**
 */
export const CONTACT_FOLDER_SAVE_BULK_TITLE =
  "고른 파일을 이 건의 연락서 폴더에 넣습니다 — 넣을 폴더를 고를 수 있고, 모두 사진이면 줄일 크기를 먼저 정합니다";

function ContactFolderSaveButton({
  item,
  onSave,
  disabled,
  className,
}: {
  item: RepairCaseAttachmentListItem;
  onSave: (items: RepairCaseAttachmentListItem[]) => void;
  disabled: boolean;
  className: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onSave([item])}
      disabled={disabled}
      // 한 화면에 같은 말이 여럿이라 무엇을 넣는지 이름으로 밝힌다(이웃 단추와 같은 방식).
      aria-label={`${item.originalFileName} ${CONTACT_FOLDER_SAVE_BUTTON_TEXT}`}
      // 🔴 누르면 **창이 먼저 뜬다**는 사실까지 적는다 — 곧바로 꽂히는 줄 알고 눌렀다가
      //    창을 만나면 「잘못 눌렀나」 싶어 닫는다(2026-11-18 의 가리킴 단추와 같은 판단).
      title={CONTACT_FOLDER_SAVE_ROW_TITLE}
      aria-haspopup="dialog"
      className={`print:hidden ${className}`}
    >
      {CONTACT_FOLDER_SAVE_BUTTON_TEXT}
    </button>
  );
}

/**
 * ────────────────────────────────────────────────────────────────────────────
 * 미리보기 크기 — 이 브라우저에 적어 두는 자리
 * ────────────────────────────────────────────────────────────────────────────
 * 판정은 전부 lib/domain/attachment-gallery-zoom.ts 가 한다. 여기 있는 것은
 * `window.localStorage` 를 실제로 두드리는 일과, 그 값이 바뀌었음을 화면에
 * 알리는 일뿐이다.
 *
 * ⚠️ **responsive-list 의 useStoredChoice 를 쓰지 않는다.** 저장한 값을 화면에
 * 들이는 방법(useSyncExternalStore)은 그쪽을 그대로 따랐다 — 첫 렌더에서 그냥
 * 읽으면 서버가 그린 것과 달라져 hydration 이 어긋나고, effect 에서 읽어
 * setState 하면 기본 크기가 한 프레임 스쳐 지나간다. 다만 그 함수는
 * `window.localStorage` 를 try/catch 없이 만져서, 사생활 보호 창처럼 **읽는
 * 것만으로 던지는** 브라우저에서는 첨부 목록 전체가 죽는다(BrowserNotifications
 * 의 getSeenKeyStore 주석이 그 사정을 적어 두었다). 미리보기 크기 하나 때문에
 * 파일을 못 받게 될 수는 없으므로 여기서는 감싼 것을 쓴다.
 */
const galleryZoomListeners = new Set<() => void>();

/**
 * 저장을 막아 둔 브라우저에서도 **이번 방문 동안은** 조절이 먹히게 하는 자리.
 *
 * 화면이 저장소만 보고 그리면, 적히지 않는 브라우저에서는 슬라이더를 아무리
 * 움직여도 값이 되돌아온다 — 고장으로 보인다. 적어 두기와 별개로 여기에 들고
 * 있으면 화면은 따라오고, 못 적은 대가는 다음에 열 때 기본값으로 돌아가는
 * 것뿐이다.
 */
let galleryZoomInMemory: number | null = null;

/**
 * 저장소를 집는다. **속성을 읽는 것 자체가 던진다**(사생활 보호 창, 저장을 막아
 * 둔 브라우저). 그래서 접근을 통째로 감싼다.
 */
function galleryZoomStore(): GalleryZoomStore | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function subscribeGalleryZoom(listener: () => void): () => void {
  galleryZoomListeners.add(listener);
  return () => {
    galleryZoomListeners.delete(listener);
  };
}

/**
 * 지금 배율. 숫자라 값으로 비교되므로 useSyncExternalStore 가 매번 같은 것으로
 * 본다(참조가 흔들려 무한히 다시 그리는 일이 없다).
 */
function readGalleryZoomSnapshot(): number {
  if (galleryZoomInMemory !== null) return galleryZoomInMemory;
  return readGalleryZoom(galleryZoomStore(), ATTACHMENT_GALLERY_ZOOM_STORAGE_KEY);
}

/** 서버에는 저장소가 없다. 아직 아무것도 안 고른 사람과 같은 화면을 준다. */
function readGalleryZoomServerSnapshot(): number {
  return DEFAULT_GALLERY_ZOOM_PERCENT;
}

function setGalleryZoom(percent: number): void {
  galleryZoomInMemory = clampGalleryZoom(percent);
  writeGalleryZoom(galleryZoomStore(), ATTACHMENT_GALLERY_ZOOM_STORAGE_KEY, galleryZoomInMemory);
  for (const listener of galleryZoomListeners) listener();
}

export default function StoredAttachmentList({
  attachments,
  repairCaseId,
  canManage,
  onDeleteMany,
  isBusy,
  contactFolderEnabled = false,
  onSavedToContactFolder,
}: StoredAttachmentListProps) {
  const router = useRouter();
  const [view, setView] = useState<ViewKind>("list");
  /**
   * 미리보기 타일 크기(%). 이 사람 브라우저에 남고 다음에 열어도 그대로다 —
   * 서버에도 DB 에도 보내지 않는다(내 화면을 어떻게 보느냐는 내 사정이다).
   */
  const zoomPercent = useSyncExternalStore(
    subscribeGalleryZoom,
    readGalleryZoomSnapshot,
    readGalleryZoomServerSnapshot
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  /** 크게 보고 있는 사진의 자리. 사진 목록(viewable) 기준이다. */
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  /** 줄여서 받을 대상. 비어 있지 않으면 창이 떠 있다. */
  const [shrinkTargets, setShrinkTargets] = useState<RepairCaseAttachmentListItem[]>([]);
  /**
   * 🔴 그 창을 **무엇으로 열었는가**(2026-12-10). 같은 창이 두 가지로 쓰인다 —
   * [줄여서 받기] · 크게 보기에서 열면 「내려받기」이고, [연락서에 저장]에서 열면
   * 「연락서 폴더에 넣기」다. 🔴 창을 닫을 때 **기본값으로 되돌린다** — 안 되돌리면 다음에
   * [줄여서 받기]로 연 창이 [다음] 단추를 달고 뜬다.
   */
  const [shrinkPurpose, setShrinkPurpose] = useState<ShrinkDialogPurpose>("download");
  /**
   * 🔴 **넣을 자리를 고르는 중인 파일들**(2026-12-10) — 사진이 아니어서 줄여받기 창을
   * 건너뛴 길이다. 전부 사진이면 그 창이 제 손으로 같은 고르기 창을 띄운다
   * (ShrinkDownloadDialog). 🔴 **여러 장일 수 있다**(그날 오후에 창이 탐색기 모양이 되면서
   * 파일 하나 전용이 아니게 됐다). 비어 있으면 창이 떠 있지 않다.
   */
  const [folderPickTargets, setFolderPickTargets] = useState<RepairCaseAttachmentListItem[]>([]);
  /** 여러 개를 묶는 중 — 파일을 하나씩 받아 오므로 진행을 보여 준다. */
  const [bundleProgress, setBundleProgress] = useState<{ current: number; total: number } | null>(null);
  const [bundleError, setBundleError] = useState<string | null>(null);
  /** `DATA` 에 꽂는 중 — 🔴 **한 건씩 차례로** 보내므로 몇 건째인지 보여 준다(조각 12). */
  const [dataSaveProgress, setDataSaveProgress] = useState<DataSaveProgress | null>(null);
  /**
   * 🔴 꽂은 결과는 **화면에 남는 알림**이다(조각 6 과 같은 판단) — 저장 팝업은 0.5 초 뒤
   * 저절로 닫히는 성공 전용이라 읽어야 하는 문장을 담을 자리가 아니다.
   */
  const [dataSaveNotice, setDataSaveNotice] = useState<ContactFolderCopyNotice | null>(null);

  const [filters, setFilters] = useState<AttachmentListFilters>(DEFAULT_ATTACHMENT_LIST_FILTERS);
  /** 옛 사진의 미리보기를 채우는 중. */
  const [previewProgress, setPreviewProgress] = useState<{ current: number; total: number } | null>(null);
  /**
   * 채우기가 **한 번 끝났는가**(자동이든 사람이 누른 것이든).
   *
   * 아래 깃발(useRef)과 다른 물건이다. 저것은 "두 번 돌지 않는다"를 지키는
   * 자물쇠라 화면을 다시 그리지 않고, 이것은 **화면이 읽는 값**이다 — 다 돌고
   * 나서도 남은 것이 있으면 그때 단추를 내밀어야 하기 때문이다.
   */
  const [hasFinishedBackfillRun, setHasFinishedBackfillRun] = useState(false);

  /**
   * 목록을 펼쳐 놓았는가. 🔴 **그냥 이 컴포넌트 안의 상태다** — 주소에도
   * 브라우저에도 남기지 않는다. 이 화면의 다른 접기/펴기(FilterDisclosure, 올리기
   * `<details>`)가 모두 그렇게 하고 있어 결을 맞춘 것이고, 「지금 이 화면에서
   * 길게 보고 있다」는 그때뿐인 사정이라 다음에 열 때까지 기억할 것이 아니다.
   *
   * 🔴 조건을 바꾸거나 파일을 올리고 지워도 **이 값은 그대로다.** 그런 일로
   * 컴포넌트가 다시 마운트되지 않기 때문이다(조건은 아래 filters 상태, 올리기·
   * 지우기는 router.refresh() 로 props 만 바뀐다).
   */
  const [isListExpanded, setIsListExpanded] = useState(false);
  /** 단추가 무엇을 여닫는지 가리키는 이름(aria-controls). FilterDisclosure 와 같은 방식. */
  const listPanelId = useId();

  /** 사진인데 미리보기가 없는 것들 — 목록이 원본을 그대로 받아 오는 대상이다. */
  const missingPreview = useMemo(
    () => attachments.filter((item) => isViewableImage(item.mimeType) && !item.previewPath),
    [attachments]
  );

  /**
   * 미리보기가 없는 사진을 한 장씩 채운다.
   *
   * 🔴 **한 장씩 하는 지금 방식을 유지한다** — 폰에서 여러 장을 동시에 풀면
   *    메모리가 모자라 탭이 죽는다. 병렬로 바꾸지 않는다.
   *
   * 🔴 **오류를 밖으로 내보내지 않는다.** 사람이 누를 때는 던져도 그 자리에서
   *    끝났지만, 이제는 화면이 스스로 부른다 — 처리되지 않은 거절이 렌더 밖으로
   *    나가면 탭 전체가 깨진다. 삼켜서 조용히 끝내되, 남은 것이 있다는 사실은
   *    아래 단추가 알려 준다(shouldOfferManualPreviewRebuild).
   */
  async function buildMissingPreviews() {
    setPreviewProgress({ current: 0, total: missingPreview.length });
    try {
      for (const [index, item] of missingPreview.entries()) {
        setPreviewProgress({ current: index + 1, total: missingPreview.length });
        // 원본을 받아 브라우저에서 줄여 올린다. 한 장씩 하는 이유는 폰에서
        // 여러 장을 동시에 풀면 메모리가 모자라 탭이 죽기 때문이다.
        const source = await fetchAttachmentBlob(item.id);
        await uploadPreview(item.id, source);
      }
    } catch {
      // 조용히 끝낸다(위 주석). 여기서 다시 시도하지 않는다 — 서버가 거절하는
      // 상황이면 원본을 계속 받아 오며 무한히 두드리게 된다.
    } finally {
      setPreviewProgress(null);
      setHasFinishedBackfillRun(true);
      // 목록은 서버가 만든다 — 새 previewPath를 받아 오려면 다시 그려야 한다.
      // 중간에 막혔어도 그때까지 만든 것은 보여야 하므로 finally 에서 부른다.
      try {
        router.refresh();
      } catch {
        // 화면을 떠났을 수 있다 — 다음에 열 때 보인다.
      }
    }
  }

  /**
   * 🔴 화면이 뜬 뒤 **한 번만** 스스로 채운다(2026-09-04 요구).
   *
   * ── 왜 효과 본문에서 곧바로 부르지 않는가 ──────────────────────────────
   * buildMissingPreviews 는 첫 줄부터 상태를 건드려서(setPreviewProgress)
   * 그리자마자 렌더가 연쇄한다. 이 저장소는 그것을 **오류**로 잡는다
   * (react-hooks/set-state-in-effect). 한 틱 미루면 첫 그림은 그대로 나오고
   * 채우기는 그 뒤에 시작된다 — 사람 눈에는 차이가 없다.
   * QuoteEditForm 의 자동 불러오기가 같은 방식이고, 새 우회법을 만들지 않았다.
   *
   * ── 깃발을 타이머 **안에서** 세운다 ────────────────────────────────────
   * 개발 모드의 StrictMode 는 효과를 두 번 도는데, 바깥에서 세우면 첫 번째가
   * 깃발만 세우고 정리(cleanup)에 지워져 채우기가 아예 안 도는 상태가 된다.
   *
   * ── 두 번은 없다 ───────────────────────────────────────────────────────
   * 의존성이 비어 있어 **마운트 때 한 번만** 걸리고, 깃발이 그 안에서 다시 한
   * 번 막는다. 채우기가 끝나면 router.refresh() 로 목록이 다시 그려지지만
   * 컴포넌트가 다시 마운트되는 것이 아니므로 이 효과는 다시 돌지 않는다.
   * 실패해서 남은 것이 있어도 마찬가지다 — 남은 것은 사람이 단추로 처리한다.
   */
  const didStartAutoBackfill = useRef(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      const decision = decideAutoPreviewBackfill({
        canManage,
        missingCount: missingPreview.length,
        hasStarted: didStartAutoBackfill.current,
        isRunning: previewProgress !== null,
        isBusy,
      });
      if (!decision.run) return;
      didStartAutoBackfill.current = true;
      void buildMissingPreviews();
    }, 0);
    return () => clearTimeout(timer);
    // 마운트 때 한 번만이다. missingPreview 나 buildMissingPreviews 를 넣으면
    // 목록이 다시 그려질 때마다 또 돌아 원본을 되풀이해 받아 온다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * 조건에 맞아 지금 화면에 있는 것들.
   *
   * **아래의 모든 조작이 이 목록을 기준으로 한다.** 안 보이는 것을 지우거나
   * 받는 일이 없어야 하기 때문이다 — 조건을 걸어 좁혀 놓고 "전체 선택"을
   * 눌렀는데 화면 밖의 것까지 지워지면 되돌릴 방법이 없다.
   */
  const visible = useMemo(
    () => applyAttachmentListFilters(attachments, filters),
    [attachments, filters]
  );

  /**
   * 접을 것이 있는지, 지금 접혀 있는지. 판정은 전부 attachmentListCollapse 에
   * 있고(위 머리말) 여기서는 **지금 보이는 개수**만 넘긴다.
   */
  const collapse = attachmentListCollapse(visible.length, isListExpanded);

  /**
   * 접힌 상자가 받는 공통 속성 — **표와 카드가 똑같이 받는다.**
   *
   * 🔴 `tabIndex` 를 주는 까닭은 **키보드로도 굴러가야** 하기 때문이다. 스크롤
   *    상자는 포커스를 받을 수 있어야 방향키·PageDown 이 그 상자로 간다.
   *    펼친 뒤에는 굴릴 것이 없으므로 **그때는 주지 않는다** — 아무 일도 하지
   *    않는 탭 정거장이 하나 생기는 셈이 된다.
   *
   * 🔴 `role`·`aria-label` 은 포커스를 받는 자리에 이름이 없으면 낭독기가
   *    「그룹」이라고만 읽기 때문이다. 상자가 둘(표·카드) 동시에 읽히는 일은
   *    없다 — ResponsiveList 는 보이지 않는 표에 aria-hidden 을 걸고, 카드는
   *    표를 보여 주는 동안 아예 그리지 않는다.
   *
   * `data-…` 는 시험이 클래스 이름 대신 잡을 손잡이다(아래 알림 줄의
   * data-contact-folder-data-save-notice 와 같은 방식).
   */
  const collapsedBoxProps = collapse.isCollapsed
    ? ({
        "data-attachment-list-collapsed": "",
        tabIndex: 0,
        role: "region",
        "aria-label": `저장된 파일 목록 (전체 ${visible.length}개) — 스크롤해서 나머지를 봅니다`,
      } as const)
    : ({} as const);

  const kindCounts = useMemo(() => countByKind(attachments), [attachments]);
  /** 지금 목록에 실제로 있는 분류만 고를 수 있게 한다 — 없는 것을 골라 빈 화면을 보지 않도록. */
  const presentCategories = useMemo(
    () => ATTACHMENT_CATEGORY_CODES.filter((code) => attachments.some((item) => item.category === code)),
    [attachments]
  );

  /**
   * 크게 볼 수 있는 것들만 모은다. 압축 파일이나 로그를 사이에 끼워 두면
   * 넘기다 빈 화면을 만난다.
   */
  const viewable = useMemo(
    () => visible.filter((item) => isViewableImage(item.mimeType)),
    [visible]
  );

  function openViewer(item: RepairCaseAttachmentListItem) {
    const position = viewable.findIndex((candidate) => candidate.id === item.id);
    if (position >= 0) setViewerIndex(position);
  }

  /**
   * 🔴 **크게 보기에서 돌린 그대로 원본에 저장한다 — 되돌릴 수 없다**
   * (사용자 결정 2026-09-29).
   *
   * ── 이 함수가 있고 없고가 곧 권한이다 ─────────────────────────────────
   * `canManage` 일 때만 뷰어에 넘긴다. 그 값은 서버 페이지가
   * `repairCases.files WRITE` 로 계산한 것이고(app/(app)/repair-cases/[id]/files/page.tsx),
   * **지금 이 첨부를 지울 수 있는 사람과 같은 기준**이다 — 새 권한을 만들지
   * 않았다. 넘기지 않으면 뷰어에 단추가 아예 없다. 실제 차단은 서버가 다시
   * 한다(rotation 라우트가 같은 판정 함수를 부른다).
   *
   * ── 돌려주는 값 ──────────────────────────────────────────────────────
   * 막혔으면 **서버가 준 문장**을 그대로 올려보낸다. 확인 창이 닫히지 않고 그
   * 문장을 보여 준다 — 화면이 따로 문장을 지으면 서버가 검사를 넓히는 날 둘이
   * 갈라진다.
   *
   * 성공하면 목록을 다시 그린다. 새 체크섬이 내려와 썸네일 주소가 바뀌므로
   * (previewUrlOf) 작은 그림도 그 자리에서 새 방향이 된다.
   */
  async function saveOrientation(
    item: RepairCaseAttachmentListItem,
    orientation: ImageOrientation
  ): Promise<{ ok: true } | { ok: false; message: string }> {
    const result = await saveRotatedAttachment({ attachmentId: item.id, orientation });
    if (!result.ok) return result;
    try {
      router.refresh();
    } catch {
      // 화면을 떠났을 수 있다 — 다음에 열 때 보인다.
    }
    return { ok: true };
  }

  // 화면에 보이는 것만 고른 것으로 친다. 조건을 바꾸면 가려진 것은 선택에서도
  // 빠진다 — 안 보이는 것이 함께 지워지는 일이 없어야 한다. 목록이 바뀐 뒤
  // (올리기·지우기) 이제 없는 id가 남아 있는 경우도 같은 규칙으로 걸러진다.
  const selected = useMemo(
    () => visible.filter((item) => selectedIds.includes(item.id)),
    [visible, selectedIds]
  );
  const allSelected = visible.length > 0 && selected.length === visible.length;
  /** 고른 것 중 줄일 수 있는 것(사진)만. 줄이기는 사진에만 뜻이 있다. */
  const selectedViewable = useMemo(
    () => selected.filter((item) => isViewableImage(item.mimeType)),
    [selected]
  );

  /**
   * 한 개 누르기와 Shift 로 사이를 한꺼번에 고르기(useShiftRangeSelection).
   * 범위의 순서는 조건에 맞아 **지금 보이는 순서**(visible)다 — 표·카드·격자가
   * 모두 같은 순서로 그리므로 어느 보기에서 눌러도 같은 범위가 잡힌다. 조건에
   * 가려진 것은 범위에 들어가지 않는다(위 visible 주석과 같은 이유).
   */
  const rangeSelection = useShiftRangeSelection({
    orderedIds: visible.map((item) => item.id),
    isSelected: (id) => selectedIds.includes(id),
    apply: (ids, checked) => setSelectedIds((previous) => setIdsCheckedInList(previous, ids, checked)),
  });

  function toggle(id: string, shiftKey: boolean) {
    rangeSelection.toggle(id, shiftKey);
  }

  function toggleAll() {
    setSelectedIds(allSelected ? [] : visible.map((item) => item.id));
  }

  /**
   * 고른 것들을 내려받는다.
   *
   * **한 개면 그냥 링크, 여러 개면 ZIP 하나로 묶는다.**
   *
   * 처음에는 링크를 잇달아 눌러 주는 방식이었는데, 실제로 해 보니 **첫 개만
   * 받아지고 나머지는 조용히 사라졌다.** 브라우저가 연속 내려받기를 막기
   * 때문이고, 폰에서는 허용 확인창조차 뜨지 않는다. 그래서 묶는다 — 내려받기가
   * 한 번이면 막힐 일이 없다.
   *
   * 압축은 하지 않는다(zip-store.ts). 담을 것이 이미 압축된 사진이라 다시
   * 압축해도 거의 줄지 않고, 압축 라이브러리는 NAS 컨테이너로 옮길 때 짐이 된다.
   */
  async function downloadSelected() {
    if (selected.length === 0) return;

    if (selected.length === 1) {
      const anchor = document.createElement("a");
      anchor.href = downloadUrlOf(selected[0].id);
      anchor.rel = "noopener";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      return;
    }

    setBundleProgress({ current: 0, total: selected.length });
    setBundleError(null);
    try {
      const names = uniqueEntryNames(selected.map((item) => item.originalFileName));
      const entries = [];
      for (const [index, item] of selected.entries()) {
        setBundleProgress({ current: index + 1, total: selected.length });
        // 감사 로그가 남는 쪽(inline이 아닌 주소)으로 받는다 — 실제로 파일을
        // 가져가는 행위이기 때문이다.
        const response = await fetch(downloadUrlOf(item.id));
        if (!response.ok) throw new Error(`${item.originalFileName}을(를) 받지 못했습니다.`);
        entries.push({
          name: names[index],
          data: new Uint8Array(await response.arrayBuffer()),
        });
      }
      saveBlobAs(createStoredZip(entries), `첨부파일_${entries.length}건.zip`);
    } catch (caught) {
      setBundleError(caught instanceof Error ? caught.message : "묶어서 받지 못했습니다.");
    } finally {
      setBundleProgress(null);
    }
  }

  /**
   * ==========================================================================
   * 🔴 **걷어낸 것** — 「여러 장이면 창 없이 `DATA`」 (2026-12-10 오후)
   * ==========================================================================
   * 이 자리에 `saveToDataFolder(items)` 가 있었다(조각 12). 고른 것들을 **묻지 않고**
   * 그 건의 `DATA` 폴더에 꽂는 길이고, 2026-12-10 **오전**까지 여러 장을 고른 사람이
   * 가던 유일한 길이었다. 창이 **파일 하나 전용**이라 여러 장에 폴더 · 이름을 물을 자리가
   * 없었기 때문이다.
   *
   * 🔴 **그날 오후 쓰는 분 요청으로 없앴다** — 「[공유 폴더]모양으로 … 폴더를 만들기도
   * 하고」와 「여러파일을 선택한 상태에서 파일 이름을 적는다면 (1), (2)처럼」이 한 세트였다.
   * 창이 여러 장을 받고 번호 규칙까지 말하게 된 지금, 묻지 않고 꽂는 길을 남겨 두면 **같은
   * 단추가 장수에 따라 다른 일을 한다.**
   *
   * 🔴 **기능이 사라진 것은 아니다.** 여러 장을 `DATA` 에 넣는 일은 **그대로 된다** —
   * 창이 열리면 `DATA` 에 서 있으므로(기본 자리) 아무 데도 안 가고 [이 위치에 저장]을
   * 누르면 된다. 걸음 하나가 늘었을 뿐이고, 그 걸음에서 사람은 **어디에 들어가는지**를 본다.
   *
   * 🔵 **줄여받기 창의 [DATA에 저장]은 그대로 산다**(ShrinkDownloadDialog) — 그쪽은
   * [줄여서 받기]로 연 창의 단추라 이 갈림길과 무관하다. 그 길이 쓰는
   * `contactFolderDataSaveNotice` 도 그대로다.
   * ==========================================================================
   */

  /**
   * ==========================================================================
   * 🔴 **[연락서에 저장]을 누르면 일어나는 일** (2026-12-10)
   * ==========================================================================
   * 쓰는 분의 말 그대로의 차례다 — 「누르면 [줄여서 내려받기] 팝업으로 이어지는데 …
   * [다음]을 누르면 [연락서 폴더에 저장]이 뜨면서 어떤 폴더에 저장할지 선택」.
   *
   * ── 🔴 **갈림길이 셋에서 둘로 줄었다**(그날 오후) ───────────────────────
   * 아침에는 갈림길이 셋이었고 그중 하나가 「**여러 장이면 창 없이 `DATA`**」였다. 그것은
   * 고르기 창이 **파일 하나 전용**이라는 사실 하나에서 나온 길이었다 — 한 이름을 여러
   * 장에 주면 둘째부터 번호가 붙는데 그 사실을 알릴 자리가 그 창에 없었다. 🔴 그날 오후에
   * 창이 **탐색기 모양**이 되면서 여러 장을 받고 번호 규칙(` (1)` · ` (2)`)까지 칸 아래에
   * 적게 됐으므로 **그 갈림길을 없앴다**(쓰는 분이 요청한 두 가지가 한 세트였다).
   *
   * 남은 둘은 **줄일 수 있는가**로만 갈린다:
   *  ① **전부 사진** → 줄여받기 창(`purpose="contact-folder"`) → [다음] → 고르기 창.
   *  ② **하나라도 사진이 아니면** → 🔴 줄여받기 창을 **건너뛴다.** 그 창은 JPG·PNG 전용
   *     이라(그 창의 `items` 주석) CSV·PDF 를 넣으면 「사진 N장 · 원본 한 장 평균」이 적힌
   *     화면이 뜨고, 비율로 줄이려 들면 캔버스가 그 바이트를 못 읽는다. 🔴 **섞여 있을
   *     때 사진만 골라 줄이지 않는다** — 고른 것 가운데 일부만 창을 지나면 사람이 「내가
   *     고른 것이 다 갔나」를 화면에서 알 수 없다. 줄일 수 없는 것이 섞였으면 **다 같이**
   *     원본으로 간다.
   * ==========================================================================
   */
  function startContactFolderSave(items: RepairCaseAttachmentListItem[]) {
    if (items.length === 0) return;
    // ① 전부 사진 — 얼마로 넣을지 먼저 정한다. 자리는 그 창이 [다음]에서 묻는다.
    if (items.every((item) => isViewableImage(item.mimeType))) {
      setShrinkPurpose("contact-folder");
      setShrinkTargets(items);
      return;
    }
    // ② 사진이 아닌 것이 섞였다 — 줄일 것이 없다.
    setFolderPickTargets(items);
  }

  /**
   * 🔴 **고른 자리에 꽂는다**(2026-12-10) — 위 ③ 의 끝이다. 사진 쪽(②)은 줄여받기 창이
   * 제 안에서 같은 일을 한다(거기서는 바이트를 줄여 함께 보낸다).
   *
   * 🔴 바로 위 saveToDataFolder 와 **다른 것은 `place` 하나**다 — 한 건씩 차례로 · 묶지
   * 않기 · 끝나면 무조건 다시 읽히기가 한 글자도 다르지 않다. 🔴 **말은 갈라진다**:
   * 어느 폴더에 넣었는지를 문장이 가리켜야 사람이 그 폴더를 연다.
   */
  async function saveToPickedFolder(
    items: readonly RepairCaseAttachmentListItem[],
    place: readonly string[],
    fileName: string | null
  ) {
    if (items.length === 0) return;
    setDataSaveNotice(null);
    setDataSaveProgress({ current: 0, total: items.length });
    try {
      const notes = await saveEachToDataFolder(
        items,
        // 🔴 **한 이름을 N 장에 나눠 준다** — 첫 장은 적은 이름 그대로, 둘째부터
        //    ` (1)` · ` (2)` 다(2026-12-10 쓰는 분). 한 장이면 한 글자도 안 붙고,
        //    이름을 안 적었으면 장마다 제 원본 이름이다. 🔴 규칙은 domain 한 자리에 있다.
        async (one, index) => ({
          attachmentId: one.id,
          place: { path: place, fileName: contactFolderSaveFileNameForIndex(fileName, index, items.length) },
        }),
        { onProgress: setDataSaveProgress }
      );
      /**
       * 🔴 **온전히 성공했을 때만 저장 팝업**(2026-12-10 — 쓰는 분의 「[저장 되었습니다.]
       * 팝업이 뜨도록」). 그 팝업은 0.5 초 뒤 저절로 닫히는 성공 전용이라, 못 들어간 건이
       * 있거나 **고른 자리가 아닌 데** 들어갔을 때 그리로 보내면 읽어야 하는 사실이 덮인다.
       * 가르는 판정은 이 화면이 하지 않는다 — isContactFolderSaveFullySucceeded 한 자리다.
       *
       * 🔴 성공이면 화면에 남는 알림을 **안 남긴다.** 두 길(이 자리와 줄여받기 창)이 같은
       * 모양으로 끝나야 하는데, 저쪽은 성공하면 창이 닫혀 알림이 함께 사라진다.
       */
      if (isContactFolderSaveFullySucceeded(notes)) {
        showSavePopup({ message: CONTACT_FOLDER_SAVED_POPUP_MESSAGE, redirectTo: null });
      } else {
        setDataSaveNotice(contactFolderPickedSaveNotice(notes, contactFolderPlaceToQuery(place)));
      }
    } finally {
      setDataSaveProgress(null);
      onSavedToContactFolder?.();
    }
  }

  const filterBar = (
    <div className="flex flex-col gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-wrap items-center gap-2">
        {/* 종류 — 사진이냐 문서냐. 개수를 함께 보여 줘 눌러 보지 않아도 안다. */}
        <div className="flex overflow-hidden rounded-md border border-zinc-300 dark:border-zinc-700">
          {(
            [
              ["all", `전체 ${attachments.length}`],
              ["image", `${ATTACHMENT_KIND_LABELS.image} ${kindCounts.image}`],
              ["file", `${ATTACHMENT_KIND_LABELS.file} ${kindCounts.file}`],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setFilters((previous) => ({ ...previous, kind: value }))}
              aria-pressed={filters.kind === value}
              // 글자를 접지 않는다 — `전체 / 128` 처럼 가운데서 갈리면 단추 셋의
              // 높이가 제각각이 된다. 셋을 합쳐도 200px 남짓이라 제일 좁은 폰에서도
              // 넘치지 않고, 넘칠 만한 것(분류·검색)은 아랫줄로 내려간다.
              className={`px-2.5 py-1.5 text-xs font-medium whitespace-nowrap tabular-nums ${
                filters.kind === value
                  ? "bg-primary-900 text-white dark:bg-primary-50 dark:text-zinc-900"
                  : "text-zinc-700 hover:bg-zinc-50 dark:text-zinc-300 dark:hover:bg-zinc-800"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* 업무 분류 — 지금 목록에 있는 것만 고를 수 있다. */}
        {presentCategories.length > 1 && (
          <select
            value={filters.category}
            onChange={(event) =>
              setFilters((previous) => ({
                ...previous,
                category: event.target.value as AttachmentCategory | "all",
              }))
            }
            aria-label="분류로 거르기"
            // 좁은 화면에서는 **남는 폭을 이 select 가 채운다.** 종류 단추 묶음
            // 뒤에 제 폭만큼만 붙어 있으면 오른쪽이 휑하게 비기 때문이다.
            // `flex-1` 은 자라기만 할 뿐 줄어들지는 않는다 — min-width 가 auto 라
            // 제 내용보다 좁아지지 않고, 줄바꿈도 지금과 똑같이 일어난다(아주
            // 좁은 폰에서는 여전히 제 줄로 내려가 그 줄을 다 쓴다).
            // sm 부터는 `flex-initial` 로 돌아가 지금까지와 같은 제 폭이다 —
            // 넓은 화면에서 분류 상자가 화면 끝까지 늘어나면 안 된다.
            className="flex-1 rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-xs sm:flex-initial dark:border-zinc-700 dark:bg-zinc-950"
          >
            <option value="all">분류 전체</option>
            {presentCategories.map((code) => (
              <option key={code} value={code}>
                {attachmentCategoryLabels[code]}
              </option>
            ))}
          </select>
        )}

        {/*
          검색 — 좁은 화면에서는 **자기 줄을 통째로 쓴다.**

          예전에는 이 입력이 `min-w-0 flex-1` 인 채로 종류·분류와 한 줄에 섞여
          있었다. flex-wrap 은 「더 못 줄이는 것」만 아랫줄로 내려보내는데,
          min-w-0 이 붙은 입력은 0 까지도 줄어들 수 있어 **영영 안 내려간다** —
          폰에서 한 글자도 안 들어가는 폭으로 짜부라져 있던 까닭이다.

          이제 감싼 상자가 좁은 화면에서 `w-full` 이다. 폭이 100% 라 다른 것과
          같은 줄에 들어갈 수 없어 스스로 아랫줄로 내려가고, 내려간 줄에서는
          혼자이므로 그 폭이 그대로 검색창이 된다. sm 부터는 `w-auto flex-1` 로
          돌아가 지금까지와 똑같이 종류·분류와 한 줄에 나란히 선다(sm 은 이
          저장소가 폰/그 위를 가르는 분기점이고 이 파일도 이미 쓴다 — zoomBar).

          「조건 지우기」를 이 상자 안에 같이 넣었다. 밖에 두면 폭을 다 쓴
          검색창에 밀려 혼자 셋째 줄로 내려간다. 검색과 함께 다니는 것이다.
        */}
        <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:flex-1">
          <input
            type="search"
            value={filters.query}
            onChange={(event) => setFilters((previous) => ({ ...previous, query: event.target.value }))}
            placeholder="파일명·설명 검색"
            aria-label="파일명이나 설명으로 검색"
            className="min-w-0 flex-1 rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
          />

          {hasActiveFilters(filters) && (
            <button
              type="button"
              onClick={() => setFilters(DEFAULT_ATTACHMENT_LIST_FILTERS)}
              className="shrink-0 whitespace-nowrap text-xs text-zinc-600 underline dark:text-zinc-400"
            >
              조건 지우기
            </button>
          )}
        </div>
      </div>

      {hasActiveFilters(filters) && (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          {attachments.length}건 중 <strong className="text-zinc-700 dark:text-zinc-300">{visible.length}건</strong>{" "}
          보이는 중입니다. 아래 조작은 <strong>보이는 것에만</strong> 적용됩니다.
        </p>
      )}
    </div>
  );

  /**
   * 고르기와 조작 — 좁은 화면에서는 **두 줄로 나눈다.**
   *
   * 예전에는 「전체 선택」과 단추 묶음이 한 줄에 억지로 같이 있었다. 단추
   * 묶음은 줄바꿈을 못 하는 flex 여서 자리가 모자라면 단추마다 폭이 깎였고,
   * 그러면 글자가 가운데서 접혔다 — `내려받 / 기`, `줄여서 받 / 기`, `목 / 록`.
   *
   * 고친 방향은 **글자를 접는 대신 단추를 내려보내는 것**이다.
   *  - 좁은 화면(기본): 세로로 쌓아 「전체 선택」이 한 줄, 단추 묶음이 그 아래.
   *  - sm 부터: 지금까지와 같이 `flex-row … justify-between` 한 줄.
   *  - 단추 묶음 자체에 flex-wrap 을 줘서, 폭이 모자라면 단추가 아랫줄로 간다.
   *
   * 그다음 손질은 **네 덩어리를 한 줄에 담는 것**이었다 — 「목록|미리보기」가
   * 「내려받기」와 같은 줄에 와야 하고, 오른쪽이 비어 보이지 않아야 한다. 자리는
   * **사이 간격과 좌우 안쪽 여백에서만** 짜냈다(`gap-2 → gap-1.5` 로 6px, 단추
   * 셋 `px-2.5 → px-2` 로 12px, 합쳐 18px). 높이·세로 여백(py-1.5)과 글자
   * 크기(text-xs)는 한 글자도 건드리지 않았다 — 손가락으로 누르는 크기가 줄면
   * 안 된다. sm 부터는 모두 원래 값으로 되돌아간다.
   *
   * 393px 폰(카드 안쪽 ≈338px)에서 내려받기 ≈65 + 줄여서 받기 ≈80 + 지우기 ≈52
   * + 「목록|미리보기」≈113 + 사이 6×3 ≈ 328px 라 한 줄에 들어가고, 남는 자리는
   * `ml-auto` 가 보기 전환 앞으로 모아 양 끝에 맞춘다. 고른 것이 둘 이상이라
   * 「묶어서 받기」·「묶는 중…」으로 글자가 길어지면 다시 접힐 수 있는데, 그때는
   * 접히는 편이 옳다(아래 근거).
   *
   * 🔴 **넘치지 않는 근거** — 글자를 안 접게 만들었으므로 단추 하나하나가 더는
   *    줄어들지 않는다. 대신 제일 넓은 덩어리가 「묶는 중… 999/999」(≈130px)이고
   *    그다음이 「목록|미리보기」(≈113px)라, 제일 좁은 폰(320px, 카드 안쪽
   *    ≈265px)에서도 **한 덩어리가 한 줄을 넘지 않는다.** 줄바꿈은 언제나
   *    덩어리 사이에서 일어나므로 가로로 밀려나갈 자리가 없다.
   *
   * 🔴 「목록|미리보기」는 테두리 하나로 붙은 **한 덩어리**다. 이 줄에서 단독
   *    자식이라 통째로 내려갈 뿐 둘로 갈리지 않는다.
   */
  const selectionBar = (
    <div className="flex flex-col gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-zinc-900">
      {/*
        w-fit 이 있어야 한다 — 세로로 쌓은 줄에서 <label> 이 폭을 다 차지하면
        글자 오른쪽 빈자리를 눌러도 전체 선택이 켜진다(라벨은 그 안 어디를
        눌러도 먹는다). sm 이후로는 어차피 내용만큼이라 달라지는 것이 없다.
      */}
      <label className="flex w-fit items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
        <input
          type="checkbox"
          checked={allSelected}
          onChange={toggleAll}
          disabled={isBusy || visible.length === 0}
          className="h-4 w-4"
        />
        {selected.length > 0 ? `${selected.length}건 선택됨` : "전체 선택"}
      </label>

      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={downloadSelected}
          disabled={isBusy || selected.length === 0 || bundleProgress !== null}
          className="rounded-md border border-zinc-300 px-2 py-1.5 text-xs font-medium whitespace-nowrap text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 sm:px-2.5 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          {bundleProgress
            ? `묶는 중… ${bundleProgress.current}/${bundleProgress.total}`
            : selected.length > 1
              ? "묶어서 받기"
              : "내려받기"}
        </button>
        {/*
          줄일 수 있는 것은 사진뿐이다. 고른 것 중에 사진이 하나도 없으면
          누를 수 없다 — 눌러 놓고 "줄일 게 없습니다"를 보여 주지 않는다.
        */}
        <button
          type="button"
          onClick={() => {
            // 🔴 이 길은 **내려받기**다 — 창의 쓰임을 되돌려 둔다(2026-12-10). 안 되돌리면
            //    바로 전에 [연락서에 저장]으로 열었던 쓰임이 남아 [다음] 단추가 뜬다.
            setShrinkPurpose("download");
            setShrinkTargets(selectedViewable);
          }}
          disabled={isBusy || selectedViewable.length === 0}
          title={
            selected.length > 0 && selectedViewable.length === 0
              ? "고른 것 중에 사진이 없습니다"
              : undefined
          }
          className="rounded-md border border-zinc-300 px-2 py-1.5 text-xs font-medium whitespace-nowrap text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 sm:px-2.5 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          줄여서 받기
        </button>
        {/*
          🔴 **[연락서에 저장]** — 고른 것들을 그 건의 연락서 폴더에 서버가 꽂는다
          (조각 12 · 2026-12-10 에 이름과 흐름이 바뀌었다). [묶어서 받기] 옆이지만
          **묶지 않는다** — 낱개로 각각 간다.

          🔴 **고른 장수에 따라 하는 일이 갈린다**(startContactFolderSave 머리말) — 한
          장이면 넣을 폴더를 고르는 창으로 이어지고, 여러 장이면 지금까지처럼 `DATA` 로
          바로 간다. 🔴 그 갈림을 `title` 이 **미리** 말한다: 여러 장을 골라 놓고 창을
          기다리는 사람이 없어야 하고, 한 장을 골랐는데 창이 떠서 놀라는 사람도 없어야 한다.

          🔴 공유폴더 기능이 꺼져 있으면 **단추가 아예 없다.**
          🔴 Windows 가 아니어도 보인다 — 꽂는 일은 서버가 하므로 도우미와 무관하다.
          `print:hidden` 인 까닭은 공유폴더가 그때그때 달라지는 바깥 사정이라 종이에
          남길 것이 아니기 때문이다(공유폴더 구역과 같은 판단).
        */}
        {contactFolderEnabled && (
          <button
            type="button"
            onClick={() => startContactFolderSave(selected)}
            disabled={isBusy || selected.length === 0 || dataSaveProgress !== null}
            title={CONTACT_FOLDER_SAVE_BULK_TITLE}
            aria-haspopup="dialog"
            className="print:hidden rounded-md border border-zinc-300 px-2 py-1.5 text-xs font-medium whitespace-nowrap text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 sm:px-2.5 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            {dataSaveProgress
              ? `넣는 중… ${dataSaveProgress.current}/${dataSaveProgress.total}`
              : CONTACT_FOLDER_SAVE_BUTTON_TEXT}
          </button>
        )}
        {canManage && (
          <button
            type="button"
            onClick={() => onDeleteMany(selected)}
            disabled={isBusy || selected.length === 0}
            className="rounded-md border border-zinc-300 px-2 py-1.5 text-xs font-medium whitespace-nowrap text-red-700 hover:bg-red-50 disabled:opacity-40 sm:px-2.5 dark:border-zinc-700 dark:text-red-400 dark:hover:bg-red-950"
          >
            지우기
          </button>
        )}
        {/*
          보기 전환 — 목록과 미리보기. 테두리 하나로 붙은 **한 덩어리**라
          위 줄바꿈에서도 통째로 움직인다(shrink-0 으로 깎이지도 않는다).

          `ml-auto` 가 이 덩어리를 **줄의 오른쪽 끝으로 민다** — 좁은 화면에서
          단추 묶음이 카드 폭을 다 쓰므로, 남는 자리가 전부 이 앞으로 모여
          조작 단추(왼쪽)와 보기 전환(오른쪽)이 양 끝에 선다. 오른쪽이 휑하게
          비지 않는다. `justify-between` 을 쓰지 않은 까닭은 **접혔을 때**다 —
          그러면 줄에 남은 단추끼리도 서로 멀리 벌어져 흩어져 보인다. ml-auto 는
          내려받기·줄여서 받기·지우기를 gap 만큼 붙여 둔 채 이것만 오른쪽으로
          보낸다. sm 부터는 묶음 폭이 내용만큼이라 남는 자리가 없어 아무 일도
          일어나지 않지만, 넓은 화면이 절대 달라지지 않도록 `sm:ml-0` 을 못박는다.
        */}
        <div className="ml-auto flex shrink-0 overflow-hidden rounded-md border border-zinc-300 sm:ml-0 dark:border-zinc-700">
          {(["list", "gallery"] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => setView(kind)}
              aria-pressed={view === kind}
              className={`px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                view === kind
                  ? "bg-primary-900 text-white dark:bg-primary-50 dark:text-zinc-900"
                  : "text-zinc-700 hover:bg-zinc-50 dark:text-zinc-300 dark:hover:bg-zinc-800"
              }`}
            >
              {kind === "list" ? "목록" : "미리보기"}
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  // ── 목록: 표 ──────────────────────────────────────────────────────────
  /**
   * 🔴 **다섯 줄을 「줄 수」가 아니라 「높이」로 잘랐다.**
   *
   * 이 표의 한 줄 높이는 고정이 아니다 — 파일명 칸이 40px 썸네일과 두 줄(이름 +
   * 설명)을 함께 담고, 조작 칸의 단추 수가 권한·공유폴더 설정·파일 형식에 따라
   * 달라진다. 줄 수로 자르려면 다섯째 줄 다음부터를 **DOM 에서 빼야** 하는데,
   * 그러면 「스크롤해서 나머지를 본다」가 성립하지 않는다(아래 ⑤). 반대로
   * 다섯째 줄까지만 보이게 CSS 로 가리려면 줄마다 높이를 알아야 하고, 그 높이는
   * 내용마다 다르다. 높이로 자르면 둘 다 피한다 — **모든 줄은 그대로 DOM 에
   * 있고**, 상자가 제 높이만큼만 보여 준다.
   *
   * 20rem(320px)인 근거: 머리글 ≈33px(text-xs 에 위아래 py-2) + 줄 ≈57px
   * (썸네일 40px 에 위아래 py-2, 설명이 붙어도 썸네일이 더 높아 그대로다)
   * × 5 = 318px. 그래서 **다섯 줄이 온전히 보이고 여섯째 줄의 머리가 살짝
   * 걸친다** — 「아래에 더 있다」를 스크롤바 말고도 눈으로 알린다.
   *
   * 🔴 세로 스크롤바는 `overflow-y-scroll` 로 **자리를 늘 비워 둔다**(auto 가
   *    아니다). 숨는 스크롤바를 쓰는 환경에서도 상자라는 것이 드러나야 하고,
   *    더 있다는 것을 알리는 신호가 「살짝 걸친 줄 + 아래 단추의 전체 개수」와
   *    함께 셋이 된다.
   *
   * 🔴 인쇄할 때는 상자를 푼다 — 스크롤 상자는 쪽 나누기에서 쪼갤 수 없는
   *    덩어리라 그대로 두면 첫 장에서 잘린다(ResponsiveList 가 같은 이유로
   *    print:overflow-visible 을 쓴다).
   */
  const table = (
    <div
      {...collapsedBoxProps}
      className={`overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900${
        collapse.isCollapsed
          ? " max-h-80 overflow-y-scroll print:max-h-none print:overflow-visible"
          : ""
      }`}
    >
      <table className="min-w-full text-left text-sm">
        {/*
          🔴 **머리글은 굴러가도 그 자리에 남는다.** 다섯 줄짜리 상자 안에서
          줄을 내리는데 「파일명·종류·분류…」가 같이 올라가 버리면 지금 보는 칸이
          무엇인지 알 수 없다. 이 저장소의 다른 붙박이 머리글과 같은 모양이다
          (RepairCaseTable · MyActiveWorkTable · DomesticOrderListScreen) —
          `sticky top-0 z-10` 은 <thead> 가 쓰고, 가릴 바탕은 <tr> 이 갖는다.
          바탕이 없으면 밑으로 지나가는 줄이 글자에 겹쳐 보인다.

          **접었을 때만 붙인다.** sticky 는 가장 가까운 **굴러가는** 상자를
          기준으로 붙는데, 펼치면 이 껍데기에 높이 제한이 없어 그 안에서는 한
          번도 굴러가지 않는다. 그때 붙여 두어 봐야 하는 일이 없고(헛도는
          선언이 하나 남는다), 펼친 화면은 이 변경 전과 한 픽셀도 다르지 않아야
          한다. 바탕색은 상자 자체가 이미 쓰는 색이라 두 경우 모두 같다.
        */}
        <thead
          className={`border-b border-zinc-200 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400${
            collapse.isCollapsed ? " sticky top-0 z-10" : ""
          }`}
        >
          <tr className="bg-white dark:bg-zinc-900">
            <th scope="col" className="w-10 px-3 py-2" />
            <th scope="col" className="px-3 py-2 font-medium">파일명</th>
            <th scope="col" className="px-3 py-2 font-medium">종류</th>
            <th scope="col" className="px-3 py-2 font-medium">분류</th>
            <th scope="col" className="px-3 py-2 font-medium">크기</th>
            <th scope="col" className="px-3 py-2 font-medium">검사</th>
            <th scope="col" className="px-3 py-2 font-medium">올린 사람</th>
            <th scope="col" className="px-3 py-2 font-medium">올린 시각</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">작업</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {visible.map((item) => (
            <tr key={item.id} className={selectedIds.includes(item.id) ? "bg-zinc-50 dark:bg-zinc-950" : undefined}>
              <td className="px-3 py-2">
                <input
                  type="checkbox"
                  checked={selectedIds.includes(item.id)}
                  onChange={(event) => toggle(item.id, shiftKeyOf(event))}
                  onMouseDown={preventShiftClickTextSelection}
                  disabled={isBusy}
                  aria-label={`${item.originalFileName} 선택`}
                  className="h-4 w-4"
                />
              </td>
              <td className="px-3 py-2">
                {/* 목록에서도 작게나마 보인다 — 파일명만으로는 어느 사진인지 모른다. */}
                <div className="flex items-center gap-2">
                  <Thumbnail item={item} size="small" onOpen={openViewer} />
                  <div className="min-w-0">
                    <span className="block truncate text-zinc-900 dark:text-zinc-50">
                      {item.originalFileName}
                    </span>
                    {item.description && (
                      <span className="block truncate text-xs text-zinc-500 dark:text-zinc-400">
                        {item.description}
                      </span>
                    )}
                  </div>
                </div>
              </td>
              <td className="px-3 py-2 whitespace-nowrap">
                <KindBadge mimeType={item.mimeType} />
              </td>
              <td className="px-3 py-2 text-zinc-700 dark:text-zinc-300">
                {attachmentCategoryLabels[item.category]}
              </td>
              <td className="px-3 py-2 whitespace-nowrap text-zinc-700 dark:text-zinc-300">
                {formatBytes(item.fileSize)}
              </td>
              <td className="px-3 py-2 whitespace-nowrap text-zinc-700 dark:text-zinc-300">
                {malwareScanStatusLabels[item.malwareScanStatus]}
              </td>
              <td className="px-3 py-2 whitespace-nowrap text-zinc-700 dark:text-zinc-300">
                {item.uploadedByName}
              </td>
              <td className="px-3 py-2 whitespace-nowrap text-zinc-700 dark:text-zinc-300">
                {formatTimestamp(item.uploadedAt)}
              </td>
              <td className="px-3 py-2 whitespace-nowrap text-right">
                <div className="flex items-center justify-end gap-2">
                  {/*
                    「미리보기」는 사진과 PDF 둘 다에 붙는다. **자리도 모양도 글자도
                    같지만 여는 길이 다르다** — 사진은 이 화면 위의 뷰어(좌우로
                    넘길 수 있다), PDF 는 새 탭(뷰어가 <img> 라 PDF 를 못 그린다).
                    판정은 previewAffordanceOf 한 곳에 있다.

                    🔴 사진 단추는 왼쪽 썸네일 누르기를 **대신하지 않는다** — 둘 다
                    같은 뷰어를 연다. 작은 썸네일이 눌린다는 것이 눈에 띄지 않아
                    누를 곳을 하나 더 낸 것이다(2026-09-04 요구). 지우지 말 것.
                  */}
                  <ImagePreviewButton
                    item={item}
                    onOpen={openViewer}
                    className="rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  />
                  {isViewablePdf(item.mimeType) && (
                    <a
                      href={inlineViewUrlOf(item.id)}
                      // 새 탭에서 연다(iframe 은 전역 헤더가 막는다).
                      // rel 은 새 탭이 window.opener 로 이 창을 건드리지 못하게 한다.
                      target="_blank"
                      rel="noopener noreferrer"
                      // 한 화면에 같은 말이 여럿이라 무엇을 여는지 이름으로 밝힌다.
                      // (sr-only 로 숨긴 글자는 이 저장소에서 페이지를 굴린 전력이
                      //  있어 쓰지 않는다 — aria-label 로 붙인다.)
                      aria-label={`${item.originalFileName} 미리보기`}
                      className="rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      미리보기
                    </a>
                  )}
                  <a
                    href={downloadUrlOf(item.id)}
                    className="rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    내려받기
                  </a>
                  {/* 🔴 내려받기 옆에 **하나 더** — 공유폴더 기능이 꺼져 있으면 없다(조각 12). */}
                  {contactFolderEnabled && (
                    <ContactFolderSaveButton
                      item={item}
                      onSave={startContactFolderSave}
                      disabled={isBusy || dataSaveProgress !== null}
                      className="rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    />
                  )}
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => onDeleteMany([item])}
                      disabled={isBusy}
                      className="rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-zinc-700 dark:text-red-400 dark:hover:bg-red-950"
                    >
                      지우기
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  // ── 목록: 카드 (폰) ───────────────────────────────────────────────────
  /**
   * 🔴 **카드도 같은 규칙으로 접는다.** 사용자는 「표」를 가리켜 말했지만 같은
   * 목록이 좁은 화면에서는 카드로 그려진다(ResponsiveList 가 정한다). 카드가
   * 길어지는 것은 표가 길어지는 것과 같은 문제이고, 오히려 폰에서 더 아프다.
   *
   * 🔴 **접는 기준은 표와 똑같이 다섯 개**다(attachmentListCollapse 하나가
   *    정한다 — 보기 방식마다 기준이 다르면 폭을 바꿨을 때 단추가 있다 없다
   *    한다). 다른 것은 **상자 높이**뿐이다.
   *
   * 24rem(384px)인 근거: 카드 한 장이 ≈112px(안쪽 여백 24 + 썸네일·글자 줄
   * ≈52 + 단추 줄 ≈36)에 사이 간격 8px 이라 ≈120px 이고, 세 장 남짓이 보인다.
   * **여기서 「다섯 장」으로 하지 않았다** — 다섯 장이면 600px 이 넘어 폰 화면
   * 한 판을 그대로 차지하고, 접어서 얻으려던 것이 없어진다. 표의 다섯 줄
   * (318px)과 비슷한 높이로 맞춘 값이기도 하다.
   *
   * 머리글이 없으므로 붙여 둘 것도 없다(표 쪽의 sticky 와 다른 점).
   */
  const cards = (
    <div
      {...collapsedBoxProps}
      className={
        collapse.isCollapsed
          ? "max-h-96 overflow-y-scroll print:max-h-none print:overflow-visible"
          : undefined
      }
    >
      <ul className="flex flex-col gap-2">
        {visible.map((item) => (
          <li
            key={item.id}
            className={`rounded-lg border p-3 ${
              selectedIds.includes(item.id)
                ? "border-zinc-900 bg-zinc-50 dark:border-zinc-50 dark:bg-zinc-950"
                : "border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
            }`}
          >
            <div className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={selectedIds.includes(item.id)}
                onChange={(event) => toggle(item.id, shiftKeyOf(event))}
                onMouseDown={preventShiftClickTextSelection}
                disabled={isBusy}
                aria-label={`${item.originalFileName} 선택`}
                className="mt-1 h-5 w-5 shrink-0"
              />
              <Thumbnail item={item} size="small" onOpen={openViewer} />
              <div className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-zinc-900 dark:text-zinc-50">
                  {item.originalFileName}
                </span>
                <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                  <KindBadge mimeType={item.mimeType} /> {attachmentCategoryLabels[item.category]} · {formatBytes(item.fileSize)}
                </span>
                <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                  {item.uploadedByName} · {formatTimestamp(item.uploadedAt)}
                </span>
                {item.description && (
                  <span className="mt-1 block text-xs text-zinc-600 dark:text-zinc-300">{item.description}</span>
                )}
              </div>
            </div>
            <div className="mt-2 flex justify-end gap-2">
              {/* 표 보기와 같은 규칙이다 — 사진은 뷰어로, PDF 는 새 탭으로(위 표의 주석 참조). */}
              <ImagePreviewButton
                item={item}
                onOpen={openViewer}
                className="rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
              />
              {isViewablePdf(item.mimeType) && (
                <a
                  href={inlineViewUrlOf(item.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${item.originalFileName} 미리보기`}
                  className="rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
                >
                  미리보기
                </a>
              )}
              <a
                href={downloadUrlOf(item.id)}
                className="rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
              >
                내려받기
              </a>
              {contactFolderEnabled && (
                <ContactFolderSaveButton
                  item={item}
                  onSave={startContactFolderSave}
                  disabled={isBusy || dataSaveProgress !== null}
                  className="rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs font-medium text-zinc-700 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300"
                />
              )}
              {canManage && (
                <button
                  type="button"
                  onClick={() => onDeleteMany([item])}
                  disabled={isBusy}
                  className="rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs font-medium text-red-700 disabled:opacity-50 dark:border-zinc-700 dark:text-red-400"
                >
                  지우기
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );

  // ── 미리보기: 크기 조절 바 ────────────────────────────────────────────
  /**
   * `−` 슬라이더 `+` 배율. 윈도우 사진 앱·탐색기의 확대 바와 같은 모양이다
   * (사용자가 그 화면을 그대로 가리켜 요청했다).
   *
   * 🔴 **미리보기 보기에서만 나온다.** 목록(표·카드) 보기의 썸네일은 40px 고정이라
   * 이 조절과 상관이 없고, 안 듣는 조절 바가 화면에 남아 있으면 그것이 고장이다.
   *
   * 키보드로도 조절된다 — `<input type="range">` 는 방향키를 저절로 받고, 단추와
   * 슬라이더에는 무엇을 조절하는 것인지 이름을 붙였다. 지금 몇 %인지는
   * aria-valuetext 로 낭독기에 전해진다(오른쪽 글자는 그래서 aria-hidden 이다 —
   * 안 그러면 같은 값을 두 번 읽는다).
   */
  const zoomBar = (
    <div className="flex items-center justify-end gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900">
      <span className="text-xs text-zinc-500 dark:text-zinc-400">미리보기 크기</span>
      <button
        type="button"
        onClick={() => setGalleryZoom(stepGalleryZoom(zoomPercent, -1))}
        disabled={!canZoomOutGallery(zoomPercent)}
        aria-label="미리보기 크기 줄이기"
        className="rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium leading-none text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
      >
        −
      </button>
      <input
        type="range"
        min={GALLERY_ZOOM_PERCENT_RANGE.min}
        max={GALLERY_ZOOM_PERCENT_RANGE.max}
        step={GALLERY_ZOOM_STEP_PERCENT}
        value={zoomPercent}
        onChange={(event) => setGalleryZoom(Number(event.target.value))}
        aria-label="미리보기 크기"
        aria-valuetext={formatGalleryZoom(zoomPercent)}
        className="w-24 cursor-pointer accent-zinc-900 sm:w-40 dark:accent-zinc-100"
      />
      <button
        type="button"
        onClick={() => setGalleryZoom(stepGalleryZoom(zoomPercent, 1))}
        disabled={!canZoomInGallery(zoomPercent)}
        aria-label="미리보기 크기 키우기"
        className="rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium leading-none text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
      >
        +
      </button>
      <span
        aria-hidden="true"
        className="w-10 text-right text-xs tabular-nums text-zinc-600 dark:text-zinc-400"
      >
        {formatGalleryZoom(zoomPercent)}
      </span>
    </div>
  );

  // ── 미리보기: 격자 ────────────────────────────────────────────────────
  /**
   * 칸 수를 못 박지 않는다. **타일 너비만 정하고 칸 수는 브라우저가 센다**
   * (auto-fill) — 그래야 사람이 고른 크기가 그대로 나오고, 자리가 좁아지면
   * 칸이 저절로 줄어든다. 예전에는 화면 너비만 보고 2·3·4칸으로 못 박혀 있어서
   * 사람이 정할 여지가 없었다(그 결과가 "크게만 나온다"였다).
   *
   * Tailwind 로는 못 쓴다 — 클래스 이름을 값에서 만들어 내면 빌드 때 그 클래스가
   * 없다. 그래서 style 로 준다(값 계산은 attachment-gallery-zoom.ts).
   */
  const gallery = (
    <ul className="grid gap-3" style={{ gridTemplateColumns: galleryGridTemplate(zoomPercent) }}>
      {visible.map((item) => {
        const isSelected = selectedIds.includes(item.id);
        return (
          <li
            key={item.id}
            className={`overflow-hidden rounded-lg border ${
              isSelected
                ? "border-zinc-900 dark:border-zinc-50"
                : "border-zinc-200 dark:border-zinc-800"
            } bg-white dark:bg-zinc-900`}
          >
            {/*
              누르는 자리가 둘이다 — 그림은 크게 열고, 모서리 동그라미는
              고른다. 폰 갤러리 앱과 같은 약속이다. 동그라미는 손가락이
              닿을 만큼(44px) 키워 두었다.
            */}
            <div className="relative">
              <Thumbnail item={item} size="large" onOpen={openViewer} />
              <button
                type="button"
                onClick={(event) => toggle(item.id, shiftKeyOf(event))}
                onMouseDown={preventShiftClickTextSelection}
                disabled={isBusy}
                aria-pressed={isSelected}
                aria-label={`${item.originalFileName} 선택`}
                className="absolute left-0 top-0 flex h-11 w-11 items-center justify-center disabled:opacity-50"
              >
                <span
                  aria-hidden="true"
                  className={`flex h-6 w-6 items-center justify-center rounded-full border-2 text-xs font-bold ${
                    isSelected
                      ? "border-white bg-primary-900 text-white dark:bg-primary-50 dark:text-zinc-900"
                      : "border-white/90 bg-black/40 text-transparent"
                  }`}
                >
                  ✓
                </span>
              </button>
            </div>
            <div className="flex flex-col gap-1 p-2">
              <span className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-50">
                {item.originalFileName}
              </span>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                <KindBadge mimeType={item.mimeType} /> {attachmentCategoryLabels[item.category]} · {formatBytes(item.fileSize)}
              </span>
              <div className="mt-1 flex justify-between gap-2">
                {/*
                  왼쪽 한 덩어리로 묶는다 — 이 줄은 justify-between 이라
                  묶지 않으면 단추가 셋일 때 `내려받기` 가 가운데로 흩어지고
                  `지우기` 만 오른쪽에 남는다. 표 보기와 같은 규칙으로 `미리보기`
                  가 붙는다 — 사진은 뷰어로, PDF 는 새 탭으로(위 표의 주석 참조).
                */}
                <div className="flex min-w-0 items-center gap-2">
                  <ImagePreviewButton
                    item={item}
                    onOpen={openViewer}
                    className="text-[11px] font-medium text-zinc-700 underline dark:text-zinc-300"
                  />
                  {isViewablePdf(item.mimeType) && (
                    <a
                      href={inlineViewUrlOf(item.id)}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${item.originalFileName} 미리보기`}
                      className="text-[11px] font-medium text-zinc-700 underline dark:text-zinc-300"
                    >
                      미리보기
                    </a>
                  )}
                  <a
                    href={downloadUrlOf(item.id)}
                    className="text-[11px] font-medium text-zinc-700 underline dark:text-zinc-300"
                  >
                    내려받기
                  </a>
                  {contactFolderEnabled && (
                    <ContactFolderSaveButton
                      item={item}
                      onSave={startContactFolderSave}
                      disabled={isBusy || dataSaveProgress !== null}
                      className="shrink-0 whitespace-nowrap text-[11px] font-medium text-zinc-700 underline disabled:opacity-40 dark:text-zinc-300"
                    />
                  )}
                </div>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => onDeleteMany([item])}
                    disabled={isBusy}
                    className="text-[11px] font-medium text-red-700 underline disabled:opacity-50 dark:text-red-400"
                  >
                    지우기
                  </button>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="flex flex-col gap-2">
      {filterBar}
      {selectionBar}

      {/*
        옛 사진 채우기. 미리보기가 생기기 전에 올라온 것들은 목록에서 원본을
        그대로 받아 오므로 느리다. 이제는 화면이 뜬 뒤 스스로 한 번 채우므로
        (위 useEffect) 사람이 누를 일이 없다. 만드는 쪽은 여기서도 브라우저다 —
        서버는 이미지 처리를 하지 않는다.

        그래서 **노란 경고 띠를 조용한 진행 표시로 바꿨다.** 사람이 할 일이
        아니게 됐으니 경고할 일도 아니고, 끝나면 사라진다.
      */}
      {previewProgress !== null && (
        <p
          aria-live="polite"
          className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400"
        >
          {formatPreviewBackfillProgress(previewProgress)}
        </p>
      )}

      {/*
        🔴 단추를 없애지 않는다. 저절로 채우다 **막혀서 남은 것이 있을 때만**
        내민다 — 자동 재시도는 하지 않기로 했으므로(원본을 계속 받아 오며
        무한히 두드리게 된다) 그때 빠져나갈 길이 여기 하나다. 이때는 실제로
        무언가 잘못된 것이라 노란색이 제 뜻으로 쓰인다.
      */}
      {shouldOfferManualPreviewRebuild({
        canManage,
        hasFinishedRun: hasFinishedBackfillRun,
        missingCount: missingPreview.length,
        isRunning: previewProgress !== null,
      }) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs dark:border-amber-900 dark:bg-amber-950">
          <span className="text-amber-800 dark:text-amber-300">
            사진 {missingPreview.length}장은 미리보기를 만들지 못했습니다 — 그 사진은 목록이 원본을 그대로 받아 옵니다.
          </span>
          <button
            type="button"
            onClick={() => void buildMissingPreviews()}
            disabled={isBusy}
            className="rounded-md border border-amber-300 px-2.5 py-1.5 font-medium text-amber-900 disabled:opacity-50 dark:border-amber-800 dark:text-amber-200"
          >
            미리보기 다시 만들기
          </button>
        </div>
      )}

      {bundleError && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-400">
          {bundleError}
        </p>
      )}

      {/*
        🔴 [DATA에 저장]의 결과는 **화면에 남는다**(조각 12) — 저장 팝업은 0.5 초 뒤
        저절로 닫히는 성공 전용이라 읽어야 하는 문장을 담을 자리가 아니다(조각 6 과 같은
        판단). 여럿이면 몇 건 되고 몇 건 안 됐는지가 이 한 줄에 들어 있다.
        인쇄에는 찍지 않는다 — 공유폴더는 그때그때 달라지는 바깥 사정이다.
      */}
      {dataSaveNotice && (
        <p
          role={dataSaveNotice.tone === "error" ? "alert" : "status"}
          aria-live="polite"
          data-contact-folder-data-save-notice=""
          className={
            dataSaveNotice.tone === "error"
              ? "print:hidden rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-400"
              : "print:hidden rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700 dark:border-green-900 dark:bg-green-950 dark:text-green-400"
          }
        >
          {dataSaveNotice.text}
        </p>
      )}
      {visible.length === 0 ? (
        <div className="rounded-lg border border-zinc-200 bg-white p-6 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
          조건에 맞는 파일이 없습니다.{" "}
          <button
            type="button"
            onClick={() => setFilters(DEFAULT_ATTACHMENT_LIST_FILTERS)}
            className="underline"
          >
            조건 지우기
          </button>
        </div>
      ) : view === "gallery" ? (
        // 조절 바는 격자 바로 위에 둔다 — 여기가 그 조절이 실제로 듣는 유일한
        // 자리이고, 위 도구 줄에 얹으면 목록 보기에서도 보여 안 듣는 조절이 된다.
        <>
          {zoomBar}
          {gallery}
        </>
      ) : (
        /*
          🔴 접기/펴기는 **표와 카드를 함께** 여닫는다 — 단추가 ResponsiveList
          바깥에 하나뿐인 까닭이다. 안에 두면 보기 방식을 바꿀 때마다 단추가 두
          벌이 되고, 같은 id 를 두 상자가 함께 갖게 된다(ResponsiveList 는 보이지
          않는 표도 DOM 에 남겨 두고 계속 폭을 잰다).

          그래서 aria-controls 가 가리키는 것은 상자 하나가 아니라 **이 목록
          구역 전체**다. 무엇이 여닫히는지와 실제로 여닫히는 것이 같은 자리다.
        */
        <>
          <div id={listPanelId}>
            <ResponsiveList listId="repair-case-stored-attachments" table={table} cards={cards} />
          </div>

          {/*
            🔴 **접을 것이 있을 때만 그린다.** 다섯 개 이하면 — 조건을 걸어
            줄어든 경우도 마찬가지로 — 남은 것이 이미 전부 보이므로 단추가 아예
            없다(attachmentListCollapse).

            🔴 진짜 `<button>` 이고 `aria-expanded` 를 갖는다. 접혀 있을 때
            글자에 **전체 개수**가 들어가, 지금 보고 있는 다섯 줄이 몇 개 중
            몇 개인지 눌러 보지 않고도 안다.

            `print:hidden` — 종이에서는 상자를 풀어 전부 찍으므로(위 표·카드의
            print 규칙) 누를 수 없는 단추를 함께 찍을 이유가 없다.
          */}
          {collapse.canCollapse && (
            <div className="flex justify-center print:hidden">
              <button
                type="button"
                onClick={() => setIsListExpanded((previous) => !previous)}
                aria-expanded={collapse.isExpanded}
                aria-controls={listPanelId}
                className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                {collapse.toggleLabel}
              </button>
            </div>
          )}
        </>
      )}

      {viewerIndex !== null && (
        <AttachmentViewer
          items={viewable}
          initialIndex={viewerIndex}
          onClose={() => setViewerIndex(null)}
          onShrinkDownload={(item) => {
            // 🔴 크게 보기에서 오는 길도 **내려받기**다 — 쓰임을 되돌려 둔다(위 [줄여서
            //    받기]와 같은 까닭). 2026-12-10 에 창이 두 가지로 쓰이게 되면서 생긴 줄이다.
            setShrinkPurpose("download");
            setShrinkTargets([item]);
          }}
          /* 🔴 파일을 고칠 수 있는 사람에게만 길을 준다 — 없으면 단추가 없다. */
          onSaveOrientation={canManage ? saveOrientation : undefined}
        />
      )}

      {shrinkTargets.length > 0 && (
        <ShrinkDownloadDialog
          items={shrinkTargets}
          /* 🔴 [연락서에 저장]으로 연 창이 그 건의 폴더 안을 읽는다(내려받기는 안 쓴다). */
          repairCaseId={repairCaseId}
          onClose={() => {
            setShrinkTargets([]);
            // 🔴 닫을 때 **기본 쓰임으로 되돌린다** — 안 되돌리면 다음에 [줄여서 받기]로
            //    연 창이 [다음] 단추를 달고 뜬다(열 때도 한 번 더 정하지만, 두 자리 가운데
            //    한쪽만 남겨 두면 길이 하나 더 생기는 날 조용히 샌다).
            setShrinkPurpose("download");
          }}
          /* 🔴 무엇으로 연 창인가 — [연락서에 저장]에서 오면 [다음]이 선다(2026-12-10). */
          purpose={shrinkPurpose}
          /* 🔴 꺼져 있으면 그 창에도 [DATA에 저장]이 없다(조각 12). */
          contactFolderEnabled={contactFolderEnabled}
          onSavedToContactFolder={onSavedToContactFolder}
        />
      )}

      {/*
        🔴 **사진이 아닌 것이 섞인 묶음**이 여기로 온다(startContactFolderSave ②). 전부
        사진이면 줄여받기 창이 제 안에서 같은 창을 띄우므로 이 자리로 오지 않는다 — 한
        화면에 고르기 창이 둘 뜨는 일은 없다(둘 다 「눌러야 뜬다」이고, 두 길이 서로를
        배타로 가른다).

        🔴 `subjects` 에 **원본 파일 이름들**을 준다. 이 길은 줄이지 않으므로 서버가 꽂을
        이름이 곧 그 이름이고, 한 장이면 그 창이 그 값을 이름 칸 기본값으로 삼는다.
        🔴 **[취소]면 저장 요청이 한 번도 나가지 않는다** — 닫기만 한다.
      */}
      {folderPickTargets.length > 0 && (
        <ShareDocFolderPickerDialog
          repairCaseId={repairCaseId}
          subjects={folderPickTargets.map((item) => item.originalFileName)}
          onCancel={() => setFolderPickTargets([])}
          onSave={(place, fileName) => {
            const picked = folderPickTargets;
            setFolderPickTargets([]);
            void saveToPickedFolder(picked, place, fileName);
          }}
        />
      )}

      {/*
        🔴 **「저장 중」 알림**(2026-12-10 오후 쓰는 분) — 꽂는 동안 **또렷한 팝업**이 선다.
         · 🔴 **저절로 닫히는 저장 팝업(0.5 초)을 쓰지 않는다** — 일이 끝나기도 전에 사라진다.
         · 🔴 **끄는 자리는 `finally` 하나**다 — 성공이든 실패든 반드시 꺼진다.
         · 🔵 이 길에는 **줄이는 단계가 없다**(사진이 아닌 것이 섞인 묶음이라 원본 그대로
           간다) — 그래서 늘 「넣는 중」이다.
      */}
      {dataSaveProgress !== null && (
        <BusyPopup
          title={CONTACT_FOLDER_SAVE_BUSY_TITLE}
          line={contactFolderSaveBusyText("put", dataSaveProgress)}
        />
      )}
    </div>
  );
}
