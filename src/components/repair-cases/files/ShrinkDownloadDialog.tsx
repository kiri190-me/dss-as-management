"use client";

import { useMemo, useState } from "react";
import {
  DEFAULT_TARGET_AMOUNT,
  DEFAULT_TARGET_UNIT,
  SHRINK_MODES,
  SHRINK_MODE_LABELS,
  SHRINK_RATIO_PRESETS,
  averagePerImageBytes,
  downloadFileName,
  estimateTotalBytes,
  formatBytes,
  parseTargetBytes,
  planShrink,
  ratioLabel,
  type ShrinkMode,
  type ShrinkTarget,
} from "@/lib/domain/image-shrink";
import { contactFolderPlaceToQuery } from "@/lib/domain/contact-folder-place";
import { contactFolderSaveFileNameForIndex } from "@/lib/domain/contact-folder-save-file-name";
import type { RepairCaseAttachmentListItem } from "@/lib/db/queries/attachments";
import { fetchAttachmentBlob, saveBlobAs, shrinkImageBlob, type ShrinkResult } from "./shrink-image";
import { createStoredZip, uniqueEntryNames } from "./zip-store";
import { showSavePopup } from "@/components/common/SavePopup";
import {
  CONTACT_FOLDER_SAVED_POPUP_MESSAGE,
  contactFolderDataSaveNotice,
  contactFolderPickedSaveNotice,
  isContactFolderSaveFullySucceeded,
  type ContactFolderCopyNotice,
} from "./contact-folder-copy-notice";
import BusyPopup from "@/components/common/BusyPopup";
import {
  CONTACT_FOLDER_SAVE_BUSY_TITLE,
  contactFolderSaveBusyText,
  saveEachToDataFolder,
  type ContactFolderSaveStage,
} from "./contact-folder-data-save";
import {
  SHARE_DOC_FOLDER_PICKER_TITLE,
  ShareDocFolderPickerPanel,
  ShareDocFolderPickerSubjects,
} from "./ShareDocFolderPickerDialog";

/**
 * ============================================================================
 * 줄여서 내려받기 — 그리고 **줄여서 DATA 에 저장**(조각 12)
 * ============================================================================
 * 원본은 손대지 않는다. 서버에 있는 파일은 그대로이고, **내려받는 순간에만**
 * 브라우저가 줄여서 저장한다. 그래서 몇 번을 줄여 받아도 원본이 상하지 않는다.
 *
 * ── 🔴 [DATA에 저장]은 **묶지 않는다** ──────────────────────────────────
 * 아래 내려받기가 여러 장을 ZIP 으로 묶는 것은 기능이 아니라 **브라우저가 연속
 * 내려받기를 막기 때문**이다(zip-store.ts 머리말). [DATA에 저장]은 내려받기가 아니라
 * **서버가 꽂는 것**이라 그 제약이 없다 — 줄인 사진을 **낱개로 각각** 보낸다.
 *
 * 🔴 줄이는 쪽은 **여전히 브라우저**다(원본이 안 상한다). 달라지는 것은 그 바이트를
 * 디스크로 내리느냐, 서버로 보내 공유폴더에 꽂게 하느냐뿐이다. 🔴 파일 이름의 꼬리
 * (`_50pct`)도 **같은 규칙**이다 — 다만 이름은 서버가 짓는다(통로 머리말).
 *
 * ── 예상 용량은 예상이다 ─────────────────────────────────────────────────
 * 고르자마자 보여 주는 값은 계산값이고, 실제로 인코딩해 보기 전이다. JPEG는
 * 품질과 크기의 관계가 사진마다 달라서(하늘 사진은 잘 안 줄고 회로 기판은 급히
 * 준다) 정확한 예측이 불가능하다. 대신 목표를 **넘지 않도록** 맞추므로 실제
 * 결과는 예상보다 작거나 같다. 끝나면 실제 크기를 다시 알려 준다.
 *
 * ── 🔴 「원본 용량으로」 — 이 창에서 **안 줄이는** 갈래 (2026-12-10) ──────
 * 쓰는 분이 「[비율로]/[목표 용량으로]/[원본 용량으로]를 선택하도록」을 바랐다.
 * 셋째는 **줄이지 않고 그대로 받는 것**이다.
 *
 * 🔴 창 이름은 그대로 「줄여서 내려받기」다. 이 창을 여는 단추가 [줄여서 받기]이고,
 * 창의 정체는 「내려받을 때 **용량을 정하는 곳**」이다. 이름을 바꾸면 단추와 창이
 * 서로 다른 이름이 되어 같은 창인지 알 수 없어진다. 대신 **고른 갈래에 따라 달라지는
 * 글자**(안내 한 줄 · 진행 · 실행 단추 · 예상 밑줄)가 「줄인다」고 말하지 않게 했다 —
 * 안 줄이면서 줄인다고 적힌 화면이 더 나쁘다.
 *
 * 🔵 고른 것을 **그냥** 받는 길은 목록 쪽 [내려받기]·[묶어서 받기]에 이미 있다. 그래도
 * 여기에 둔다 — 「얼마로 받을까」를 고르다 「역시 원본으로」가 되었을 때 창을 닫고 다른
 * 단추를 찾게 하지 않는다.
 *
 * ── 🔴 **같은 창이 두 가지로 쓰인다** (2026-12-10) ──────────────────────
 * 쓰는 분이 「[DATA에 저장]을 [연락서에 저장]으로 바꿔주고, 누르면 [줄여서 내려받기]
 * 팝업으로 이어지는데 … [취소]/[다음] 이 있고, 다음을 누르면 [연락서 폴더에 저장]이
 * 뜨면서 어떤 폴더에 저장할지 선택」을 바랐다. 그래서 **차례가 뒤집혔다** — 예전에는 이
 * 창 **안에** [DATA에 저장]이 서 있었고, 이제는 단추가 먼저고 이 창이 그다음이다.
 *
 * 🔴 **두 쓰임을 `purpose` 하나로 가른다**(아래 ShrinkDialogPurpose). 창을 둘로 쪼개지
 * 않은 까닭은 **고르는 것이 똑같기** 때문이다 — 비율 · 목표 용량 · 원본 용량 셋과 그
 * 예상 계산이 한 글자도 다르지 않다. 달라지는 것은 「정하고 나서 무엇을 하는가」뿐이라,
 * 그것을 말하는 글자 넷(머리말 · 안내 한 줄 · 진행 · 실행 단추)만 갈랐다.
 *
 * ── 🔴 **[다음]은 창을 띄우지 않는다 — 단계가 넘어간다** (2026-12-10 오후) ──
 * 처음 만들 때는 [다음]이 폴더 고르기 **창을 하나 더** 띄웠다. 쓰는 분이 띄워 보고 말했다:
 * 「[줄여서 연락서에 저장]팝업에서 다음을 눌렀을 때, **새 팝업이 겹쳐서 뜨는 게 아니라
 * 폴더를 고르는 단계로 넘어가는 느낌**으로 해줘.」 뒤에 깔린 창의 글자가 비쳐 보였기
 * 때문이다. 그래서 고르기 창의 **내용만 판으로 떼어**(ShareDocFolderPickerPanel) 이 창
 * 안에 끼운다 — `picking` 이 참이면 머리말과 몸이 **통째로 갈린다.**
 *  · 🔴 **혼자 뜨는 고르기 창은 그대로 산다** — 가리킴 한 줄의 [연락서 폴더에 저장]과
 *    목록의 [연락서에 저장](사진이 아닌 묶음)이 그 길이다. 가림막 · 머리말 · [×] 는 판
 *    **바깥**에 있어 두 길이 서로를 깨지 않는다.
 *  · 🔴 되돌아가는 단추가 **[취소]가 아니라 [뒤로]** 다 — 여기서 물러서면 저장을 그만두는
 *    것이 아니라 **크기 정하는 단계로** 돌아온다(판의 `variant="step"`).
 *
 * 🔴 **두 길을 다 살린다** — 목록의 [줄여서 받기]와 크게 보기의 [줄여서 받기]는 지금껏처럼
 * `purpose="download"` 로 이 창을 열고, 그 안의 [DATA에 저장]도 그대로다(여러 장을 **줄여서**
 * `DATA` 에 넣는 유일한 길이다).
 *
 * 🔵 알고도 안 고친 것 — 갈래 설명 두 줄(「저장된 원본을 그대로 받습니다」 · 「줄이지
 * 않으므로 **받는** 용량이 곧 원본 용량입니다」)에는 아직 「받는다」가 남아 있다. 그 둘은
 * **줄이기 자체**를 설명하는 줄이고, 거기까지 가르면 같은 글귀가 두 벌이 되어 다음에
 * 한쪽만 고쳐진다. 창의 정체는 위 넷이 말한다.
 * ============================================================================
 */

/**
 * 🔴 이 창이 **무엇으로 쓰이는가**.
 *  · `"download"` — 정한 크기로 **내려받는다**(2026-09-29 부터의 쓰임). 기본값이다.
 *  · `"contact-folder"` — 정한 크기로 **이 건의 연락서 폴더에 넣는다**(2026-12-10).
 *    [다음]을 누르면 넣을 폴더를 고르는 창이 그 위에 선다.
 */
export type ShrinkDialogPurpose = "download" | "contact-folder";

/** 창의 머리말 — 🔴 쓰임마다 다르다(안 내려받으면서 「내려받기」라고 적지 않는다). */
export const SHRINK_DIALOG_DOWNLOAD_HEADING = "줄여서 내려받기";
export const SHRINK_DIALOG_CONTACT_FOLDER_HEADING = "줄여서 연락서에 저장";
/**
 * [다음] — 🔴 여기서 꽂지 않는다. **같은 창의 둘째 단계**(넣을 폴더 고르기)로 넘어갈 뿐이다.
 * 🔵 2026-12-10 오후까지는 창을 하나 더 띄웠다 — 쓰는 분이 띄워 보고 「겹쳐서 뜨는 게
 * 아니라 … 단계로 넘어가는 느낌으로」를 바라면서 바뀌었다(곁말도 「창」 → 「단계」).
 */
export const SHRINK_DIALOG_NEXT_TEXT = "다음";
export const SHRINK_DIALOG_NEXT_TITLE =
  "여기서 정한 크기로 이 건의 연락서 폴더에 넣습니다 — 다음 단계에서 넣을 폴더를 고릅니다";

type ShrinkDownloadDialogProps = {
  /** 줄일 수 있는 사진들만 온다(JPG·PNG). 부르는 쪽이 걸러 넘긴다. */
  items: RepairCaseAttachmentListItem[];
  /**
   * 🔴 꽂을 자리를 고르는 창이 **그 건의 연락서 폴더 안을 읽어야** 해서 필요하다
   * (2026-12-10 — 그 전까지는 분류 라디오 목록이라 건이 누구든 같은 열둘이었다).
   * 내려받기 쪽은 이 값을 한 번도 쓰지 않는다.
   */
  repairCaseId: string;
  onClose: () => void;
  /**
   * 🔴 이 창을 **무엇으로 열었는가**(위 ShrinkDialogPurpose). 기본은 지금까지의 쓰임인
   * `"download"` 다 — 안 넘기면 2026-12-10 전과 한 글자도 다르지 않다.
   *
   * 🔴 **2026-12-10 오후부터 여러 장도 온다.** 그 전에는 한 장만 넘겼는데(폴더를 고르는
   * 창이 파일 하나 전용이었다) 그 창이 탐색기 모양이 되면서 여러 장을 받게 됐다 —
   * 목록 쪽의 「여러 장이면 창 없이 `DATA`」 갈림길이 그래서 없어졌다.
   */
  purpose?: ShrinkDialogPurpose;
  /** 🔴 공유폴더 기능이 꺼져 있으면 [DATA에 저장]을 **아예 그리지 않는다**(조각 12). */
  contactFolderEnabled?: boolean;
  /** 연락서 폴더에 꽂은 뒤 — 공유폴더 구역을 다시 읽게 한다(조각 10 이 만든 신호). */
  onSavedToContactFolder?: () => void;
};

type Progress = { current: number; total: number };
/** 🔴 **내려받은 결과**다 — 조각 12 가 이 모양을 한 글자도 바꾸지 않았다. */
type Outcome = { savedCount: number; totalBytes: number; missedTarget: number };

export default function ShrinkDownloadDialog({
  items,
  repairCaseId,
  onClose,
  purpose = "download",
  contactFolderEnabled = false,
  onSavedToContactFolder,
}: ShrinkDownloadDialogProps) {
  const [mode, setMode] = useState<ShrinkMode>("ratio");
  const [ratio, setRatio] = useState(0.5);
  /**
   * 🔴 처음 들어 있는 값은 **한 장당 40KB** 다(2026-12-10 요청). 숫자를 여기 적지 않고
   * 계산 쪽 상수를 쓰는 까닭은, 그 값이 하한(MIN_TARGET_BYTES)과 함께 뜻을 갖기
   * 때문이다 — 둘이 어긋나면 칸에 적힌 값과 실제 목표가 달라지고, 그 어긋남은 화면을
   * 봐서는 모른다. 두 값을 한곳에 두고 시험이 함께 잰다.
   */
  const [amount, setAmount] = useState(DEFAULT_TARGET_AMOUNT);
  const [unit, setUnit] = useState<"KB" | "MB">(DEFAULT_TARGET_UNIT);

  const [progress, setProgress] = useState<Progress | null>(null);
  /**
   * 🔴 **「저장 중」 알림이 떠 있는가**(2026-12-10 오후 쓰는 분). `null` 이 아니면 또렷한
   * 팝업이 선다 — 고르던 화면이 흐려진 채 작은 글씨가 뜨던 그 모양을 없앤다.
   *
   * 🔴 **내려받기와 따로 둔다.** 위 `progress` 는 내려받기도 쓰는 값이고, 그 길의 화면은
   * 한 글자도 바꾸지 않기로 되어 있다(그 길에는 「어정쩡한 화면」이 없다 — 창 안에서
   * 줄이고 바로 받는다). 이 값은 **공유폴더로 꽂는 두 길에서만** 켜진다.
   */
  const [saveStage, setSaveStage] = useState<ContactFolderSaveStage | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  /**
   * 🔴 `DATA` 에 꽂은 결과 — **화면에 남는다**(조각 6·12 와 같은 판단). 저장 팝업은
   * 0.5 초 뒤 저절로 닫히는 성공 전용이라 읽어야 하는 문장을 담을 자리가 아니다.
   */
  const [dataSaveNotice, setDataSaveNotice] = useState<ContactFolderCopyNotice | null>(null);
  /**
   * `DATA` 로 보낼 때 **실제로 얼마나 줄었는가**. 🔴 위 `outcome`(내려받은 결과)과 **따로**
   * 둔다 — 「받았습니다」와 「보냈습니다」는 다른 일이고, 내려받기 쪽 문장을 건드리지 않는다.
   */
  const [dataShrinkSummary, setDataShrinkSummary] = useState<Outcome | null>(null);
  /**
   * 🔴 **둘째 단계(넣을 폴더 고르기)에 와 있는가**(2026-12-10). 처음에는 거짓이다 —
   * [다음]을 눌러야 넘어간다.
   *
   * 🔴 **창을 하나 더 띄우는 값이 아니다**(그날 오후에 바뀐 자리다). 쓰는 분이 「새 팝업이
   * 겹쳐서 뜨는 게 아니라 폴더를 고르는 단계로 넘어가는 느낌으로」를 바랐다 — 이 값이
   * 참이면 **같은 창의 내용이 갈린다.** 🔴 그 판은 **아무것도 보내지 않는다**(제 머리말) —
   * 고른 값을 돌려줄 뿐이고, [뒤로]면 요청이 한 번도 나가지 않는다.
   */
  const [picking, setPicking] = useState(false);

  const originalSizes = useMemo(() => items.map((item) => item.fileSize), [items]);
  const originalTotal = useMemo(
    () => originalSizes.reduce((sum, size) => sum + size, 0),
    [originalSizes]
  );

  const parsedBytes = parseTargetBytes(amount, unit);
  /**
   * 🔵 `null` 은 **고를 수 없는 상태**다 — 「목표 용량으로」에 말이 안 되는 숫자가
   * 적혔을 때 하나뿐이다. 「원본 용량으로」는 적을 숫자가 없으므로 늘 고를 수 있다.
   */
  const target: ShrinkTarget | null =
    mode === "ratio"
      ? { kind: "ratio", ratio }
      : mode === "original"
        ? { kind: "original" }
        : parsedBytes === null
          ? null
          : { kind: "bytes", bytes: parsedBytes };

  const estimated = target ? estimateTotalBytes(target, originalSizes) : null;

  /**
   * 화면의 숫자는 **한 장 기준으로 먼저** 읽혀야 한다.
   *
   * 목표는 처음부터 사진마다 따로 맞춘다(아래 resolveTargetBytes(target,
   * item.fileSize)). 그런데 화면이 합계만 보여 주던 때는 "한 장당 500KB"로 정하고
   * 3장을 고르면 예상이 1.46MB 로 떠서 총합 기준으로 읽혔다. 합계를 지우지는
   * 않는다 — 메일에 붙일 때 전체가 얼마인지도 필요하다. 앞뒤 순서만 바꾼다.
   */
  const originalAverage = averagePerImageBytes(originalTotal, items.length);

  /**
   * 예상 줄의 앞머리 — **한 장에 무엇을 하는지**를 말한다.
   *
   * 두 기준이 같은 문장을 쓰면 "50%가 합계의 절반인가"라는 오해가 그대로
   * 돌아온다. 비율은 장마다 원본 대비이고, 목표 용량은 장마다 그 값 이하다.
   *
   * 🔴 셋째 갈래는 **"이하"를 쓰지 않는다** — 상한이 아니라 원본 그 값이다.
   */
  const perImageTarget =
    target === null
      ? null
      : target.kind === "original"
        ? "원본 그대로"
        : target.kind === "ratio"
          ? `원본의 ${Math.round(target.ratio * 100)}%`
          : `${formatBytes(target.bytes)} 이하`;

  const isBusy = progress !== null;

  /**
   * 파일 이름에 붙는 꼬리 — 🔴 **내려받기와 [DATA에 저장]이 같은 값을 쓴다.** 둘이
   * 갈리면 같은 사진이 길에 따라 다른 이름으로 남아 사람이 그것을 설명할 수 없다.
   * (서버는 이 값을 받아 shrunkFileName 으로 이름을 짓는다 — 통로 머리말.)
   *
   * 🔴 「원본 용량으로」는 **꼬리가 없다**(`null`). 줄이지 않았으니 붙일 말이 없고,
   * 그 길은 이름도 바이트도 원본 그대로 간다(downloadFileName · 통로의 `?shrunk=` 없는
   * 부름). 🔵 빈 글자 `""` 로 두지 않는 까닭은 「꼬리가 없다」와 「아직 못 정했다」가
   * 섞이기 때문이다 — `null` 이면 타입이 둘을 갈라 준다.
   */
  const shrinkLabel: string | null =
    target === null || target.kind === "original"
      ? null
      : target.kind === "ratio"
        ? ratioLabel(target.ratio)
        : `${amount}${unit}`;

  /**
   * 폴더 고르기 창에 적어 보일 **이번에 저장될 이름들** — 🔴 한 장이면 그것이 곧 창의
   * 이름 칸 기본값이 된다(그 창의 규율. domain/contact-folder-save-file-name.ts 머리말).
   * 🔴 **2026-12-10 — 여러 장이 온다.** 창이 파일 하나 전용이던 때는 첫 장만 뽑았는데,
   * 이제 장마다 한 줄씩 적어 사람이 **무엇을 넣는 중인지** 볼 수 있어야 한다.
   *
   * 🔴 그래서 **원본 파일명을 그대로 주지 않는다.** 줄여서 넣으면 서버가 꼬리를 붙여
   * `파형_50pct.jpg` 로 짓는데, 창이 `파형.jpg` 를 보여 주면 사람이 본 이름과 디스크에 선
   * 이름이 달라진다 — 그 뒤 창은 닫혀 있어 차이를 설명할 길이 없다.
   *
   * 🔴 꼬리를 붙일지 말지는 **downloadFileName 한 곳**이 정한다(shrunkFileName 을 직접
   * 부르면 `외관.png` 가 `외관_100pct.jpg` 가 된다 — 그 함수의 머리말). 🔴 `as-is` 면
   * 브라우저가 올릴 바이트가 없어 서버가 **저장된 원본**을 그대로 꽂으므로, 그때 이름도
   * 원본 그대로다(아래 saveToContactFolder 의 같은 판정).
   */
  const pickerFileNames =
    target === null
      ? []
      : items.map((item) =>
          downloadFileName(
            item.originalFileName,
            planShrink(target, item.fileSize).kind === "as-is" ? null : shrinkLabel
          )
        );

  async function run() {
    if (!target) return;
    setError(null);
    setOutcome(null);
    setDataSaveNotice(null);
    setDataShrinkSummary(null);

    const label = shrinkLabel;
    let savedCount = 0;
    let totalBytes = 0;
    let missedTarget = 0;

    try {
      // 줄인 것들을 모아 두었다가 한 번에 내보낸다. 한 장씩 내려받게 하면
      // 브라우저가 연속 내려받기를 막아 **첫 장만 받아지고 나머지는 조용히
      // 사라진다.** 여러 장이면 ZIP 하나로 묶어 한 번만 내려받는다.
      const shrunk: { name: string; blob: Blob }[] = [];

      for (const [index, item] of items.entries()) {
        setProgress({ current: index + 1, total: items.length });

        const source = await fetchAttachmentBlob(item.id);
        /**
         * 🔴 **갈림길은 여기 하나다.** `as-is` 면 받아 온 바이트를 **그대로** 담는다 —
         * shrinkImageBlob 을 부르지 않는다. 「목표를 원본 크기로 주면 어차피 그대로
         * 돌려준다」는 말은 틀렸다: 그 함수는 **받아 온 바이트**와 목표를 견주는데
         * 목표는 **DB 에 적힌 크기**(item.fileSize)로 낸 값이라, 둘이 한 바이트라도
         * 어긋나면 다시 구워 화질이 깎인다(planShrink 머리말).
         */
        const plan = planShrink(target, item.fileSize);
        const result: ShrinkResult =
          plan.kind === "as-is"
            ? { blob: source, reachedTarget: true }
            : await shrinkImageBlob(source, plan.targetBytes);

        shrunk.push({ name: downloadFileName(item.originalFileName, label), blob: result.blob });
        savedCount += 1;
        totalBytes += result.blob.size;
        if (!result.reachedTarget) missedTarget += 1;

        // 한 장을 마칠 때마다 화면에 숨 쉴 틈을 준다 — 안 그러면 진행 표시가
        // 멈춘 것처럼 보이고, 폰에서는 화면이 굳은 것으로 읽힌다.
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }

      if (shrunk.length === 1) {
        saveBlobAs(shrunk[0].blob, shrunk[0].name);
      } else if (shrunk.length > 1) {
        const names = uniqueEntryNames(shrunk.map((entry) => entry.name));
        const entries = await Promise.all(
          shrunk.map(async (entry, index) => ({
            name: names[index],
            data: new Uint8Array(await entry.blob.arrayBuffer()),
          }))
        );
        /**
         * 🔴 묶음 이름도 **줄였을 때만** 「줄인사진」이다. 「원본 용량으로」로 받은
         * 묶음에 그 이름이 붙으면, 나중에 탐색기에서 그 파일을 본 사람이 **줄인 것으로
         * 알고** 원본을 또 받는다. 묶는 방식은 둘이 같다 — 이름만 갈린다.
         */
        if (label === null) {
          saveBlobAs(createStoredZip(entries), `원본사진_${entries.length}건.zip`);
        } else {
          saveBlobAs(createStoredZip(entries), `줄인사진_${entries.length}건.zip`);
        }
      }

      setOutcome({ savedCount, totalBytes, missedTarget });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "사진을 줄이지 못했습니다.");
    } finally {
      setProgress(null);
    }
  }

  /**
   * 🔴 **줄여서 `DATA` 에 저장**(조각 12) — 줄이는 것은 여전히 브라우저가 하고, 그
   * 바이트를 서버로 보내 공유폴더 `DATA` 에 꽂게 한다.
   *
   * 🔴 **묶지 않는다** — 낱개로 각각, **한 건씩 차례로**(saveEachToDataFolder).
   * 🔴 사진은 **한 장씩** 줄인다 — 여러 장을 동시에 풀면 폰에서 메모리가 모자라 탭이
   *    죽는다(위 내려받기와 같은 규율).
   * 🔴 **원본은 그대로다** — 시스템 창고의 파일에 손대지 않는다.
   */
  async function saveToDataFolder() {
    if (!target) return;
    setError(null);
    setOutcome(null);
    setDataSaveNotice(null);
    setDataShrinkSummary(null);

    const label = shrinkLabel;
    let savedCount = 0;
    let totalBytes = 0;
    let missedTarget = 0;

    setProgress({ current: 0, total: items.length });
    // 🔴 **또렷한 「저장 중」 알림을 먼저 세운다**(2026-12-10 오후 쓰는 분).
    setSaveStage("shrink");
    try {
      const notes = await saveEachToDataFolder(
        items,
        async (item) => {
          const plan = planShrink(target, item.fileSize);
          /**
           * 🔴 「원본 용량으로」면 **브라우저가 올릴 것이 없다.** 이름표를 안 붙여 부르면
           * 서버가 저장된 원본을 그대로 꽂는다 — 통로가 처음부터 갖고 있던 길이다
           * (contact-folder-data-save.ts 의 DataSaveRequest 머리말). 원본을 받아서
           * 그대로 되올리면 같은 바이트가 망을 두 번 오가고, 받는 쪽 기록(FILE_DOWNLOAD)
           * 까지 남는다 — 아무것도 안 바꿀 파일 때문에.
           *
           * 🔴 아래 셋(savedCount·totalBytes·missedTarget)은 **줄인 것**을 세는 값이라
           * 이 갈래에서는 건드리지 않는다. 그래서 「줄인 결과」 한 줄도 안 뜬다 —
           * 줄인 것이 없는데 「실제 한 장 평균 3.00 MB」가 뜨면 줄여 놓은 것으로 읽힌다.
           */
          // 🔵 두 조건은 **같은 하나**다 — 줄이지 않으면 붙일 꼬리도 없다. 타입은 그
          //    관계를 모르므로 둘 다 적는다(아래에서 label 이 글자임이 보장된다).
          // 🔴 줄일 것이 없으면 곧바로 「넣는 중」이다(단계를 둘 다 지나지 않는다).
          if (plan.kind === "as-is" || label === null) {
            setSaveStage("put");
            return { attachmentId: item.id };
          }

          setSaveStage("shrink");
          const source = await fetchAttachmentBlob(item.id);
          const result = await shrinkImageBlob(source, plan.targetBytes);
          savedCount += 1;
          totalBytes += result.blob.size;
          if (!result.reachedTarget) missedTarget += 1;
          // 한 장을 마칠 때마다 화면에 숨 쉴 틈을 준다(위 내려받기와 같은 까닭).
          await new Promise((resolve) => window.setTimeout(resolve, 0));
          // 🔴 줄이기가 끝났으니 이제 **넣는 중**이다 — 여러 장이면 그 둘이 번갈아 돈다.
          setSaveStage("put");
          return { attachmentId: item.id, shrunk: { label, body: result.blob } };
        },
        { onProgress: setProgress }
      );
      setDataSaveNotice(contactFolderDataSaveNotice(notes));
      if (savedCount > 0) setDataShrinkSummary({ savedCount, totalBytes, missedTarget });
    } finally {
      setProgress(null);
      // 🔴 **끝나면 반드시 끈다** — 성공이든 실패든. 안 끄면 화면이 통째로 잠긴다.
      setSaveStage(null);
      // 🔴 꽂은 뒤에는 공유폴더 구역을 다시 읽는다(조각 10 의 신호). 하나도 안 들어갔어도
      //    부른다 — 그때는 다시 읽어도 달라질 것이 없고, 위 알림은 그대로 남는다.
      onSavedToContactFolder?.();
    }
  }

  /**
   * 🔴 **[다음] → 폴더 고르기 → 여기** (2026-12-10). 사람이 고른 자리에 꽂는다.
   *
   * 바로 위 saveToDataFolder 와 **줄이는 방식이 한 글자도 다르지 않다** — 브라우저가 한
   * 장씩 줄이고(폰에서 메모리가 터지지 않게), 원본은 그대로이고, 한 건씩 차례로 보낸다.
   * 🔴 달라지는 것은 **통로에 실어 보내는 `place` 하나**다. 그래서 줄이는 규율을 여기서
   * 새로 쓰지 않았다.
   *
   * 🔴 두 함수를 하나로 합치지 않은 까닭은 **말이 다르기** 때문이다 — 위는 「DATA 폴더에
   * 넣었습니다」이고 이쪽은 「연락서 폴더의 {고른 폴더} 폴더에 넣었습니다」다. 합치면 그
   * 갈림이 함수 안으로 들어가 결과 문장이 어느 쪽인지 호출부에서 안 보인다.
   */
  async function saveToContactFolder(place: readonly string[], fileName: string | null) {
    if (!target) return;
    setError(null);
    setOutcome(null);
    setDataSaveNotice(null);
    setDataShrinkSummary(null);

    const label = shrinkLabel;
    let savedCount = 0;
    let totalBytes = 0;
    let missedTarget = 0;
    /**
     * 🔴 **온전히 성공했는가** — `finally` 뒤에서 「두 창을 닫고 저장 팝업」을 할지
     * 정하는 값이다. try 안에서 닫지 않는 까닭은, 닫으면 이 컴포넌트가 사라져 그 뒤의
     * `setProgress(null)` 이 허공에 대고 도는 것이 되기 때문이다 — 차례를 또렷이 둔다.
     */
    let fullySucceeded = false;

    setProgress({ current: 0, total: items.length });
    // 🔴 **또렷한 「저장 중」 알림을 먼저 세운다**(2026-12-10 오후 쓰는 분).
    setSaveStage("shrink");
    try {
      const notes = await saveEachToDataFolder(
        items,
        async (item, index) => {
          /**
           * 🔴 **한 이름을 N 장에 나눠 준다**(2026-12-10 쓰는 분 — 「여러파일을 선택한
           * 상태에서 파일 이름을 적는다면 (1), (2)처럼 붙도록」). 첫 장은 적은 이름
           * 그대로, 둘째부터 ` (1)` · ` (2)` 다. 🔴 **한 장이면 한 글자도 안 붙고**,
           * 이름을 안 적었으면(`null`) 장마다 **제 원본 이름**이다.
           * 🔴 번호를 여기서 세지 않는다 — 규칙은 domain 한 자리에 있다.
           * 자리(`place`)는 여러 장이어도 **다 같다.**
           */
          const savePlace = {
            path: place,
            fileName: contactFolderSaveFileNameForIndex(fileName, index, items.length),
          };
          const plan = planShrink(target, item.fileSize);
          // 🔵 위 saveToDataFolder 와 **같은 판정**이다 — 줄이지 않는 갈래면 브라우저가
          //    올릴 바이트가 없고, 서버가 저장된 원본을 그대로 꽂는다.
          // 🔴 줄일 것이 없으면 곧바로 「넣는 중」이다(위 길과 같은 규율).
          if (plan.kind === "as-is" || label === null) {
            setSaveStage("put");
            return { attachmentId: item.id, place: savePlace };
          }

          setSaveStage("shrink");
          const source = await fetchAttachmentBlob(item.id);
          const result = await shrinkImageBlob(source, plan.targetBytes);
          savedCount += 1;
          totalBytes += result.blob.size;
          if (!result.reachedTarget) missedTarget += 1;
          // 한 장을 마칠 때마다 화면에 숨 쉴 틈을 준다(위 두 길과 같은 까닭).
          await new Promise((resolve) => window.setTimeout(resolve, 0));
          setSaveStage("put");
          return { attachmentId: item.id, shrunk: { label, body: result.blob }, place: savePlace };
        },
        { onProgress: setProgress }
      );
      fullySucceeded = isContactFolderSaveFullySucceeded(notes);
      if (!fullySucceeded) {
        /**
         * 🔴 **못 들어간 것이 있으면 이 창을 닫지 않는다.** 결과 한 줄이 이 안에 뜨고,
         * 사람이 읽고 크기를 다시 정하거나 [다음]을 다시 누를 수 있다 — 0.5 초 뒤 저절로
         * 닫히는 저장 팝업으로 보내면 못 들어갔다는 사실이 덮인다(판정 함수 머리말).
         * 🔴 고른 폴더 이름을 **문장에 함께 넘긴다** — 말이 `DATA` 에 박혀 있으면
         * `견적서` 에 넣고도 화면은 `DATA` 를 가리켜 사람이 빈 폴더를 열어 본다.
         */
        setDataSaveNotice(contactFolderPickedSaveNotice(notes, contactFolderPlaceToQuery(place)));
        if (savedCount > 0) setDataShrinkSummary({ savedCount, totalBytes, missedTarget });
      }
    } finally {
      setProgress(null);
      // 🔴 **끝나면 반드시 끈다** — 성공이든 실패든(안 끄면 화면이 통째로 잠긴다).
      //    🔵 성공이면 바로 아래에서 「저장되었습니다.」가 그 자리를 잇는다.
      setSaveStage(null);
      // 🔴 끝나면 **무조건** 알린다 — 넣었든 못 넣었든(위 두 길과 같은 규율).
      onSavedToContactFolder?.();
    }

    /**
     * 🔴 **온전히 성공하면 창을 닫고 저장 팝업 하나로 끝낸다**(2026-12-10 — 쓰는 분의
     * 「팝업에서 최종적으로 [저장]을 누르면 팝업들이 닫히고 [저장 되었습니다.] 팝업이
     * 뜨도록」). 🔴 **둘 다 닫힌다**: 고르기 창은 [저장]을 누른 자리에서 이미 닫혔고
     * (아래 onSave), 이 줄기가 줄여받기 창을 닫는다. 하나만 닫으면 뒤에 깔린 창이 남아
     * 저장 팝업이 그 위에 뜬다 — 안 닫히는 것보다 나쁘다.
     *
     * 🔴 **[취소]로 닫은 길과 섞이지 않는다** — 그쪽은 `onClose` 만 부르고 여기를 지나지
     * 않으므로 팝업이 안 뜬다(요청도 한 번 안 나간다).
     */
    if (fullySucceeded) {
      showSavePopup({ message: CONTACT_FOLDER_SAVED_POPUP_MESSAGE, redirectTo: null });
      onClose();
    }
  }

  /**
   * 🔴 **머리말과 창 이름이 같은 글자다.** 안 내려받는 쓰임에 「줄여서 내려받기」가 적혀
   * 있으면, [연락서에 저장]을 누른 사람이 이 창을 내려받기 창으로 읽는다. 낭독기가 읽는
   * 이름(aria-label)도 같아야 한다 — 눈으로 보는 이름과 귀로 듣는 이름이 갈리면 안 된다.
   */
  /**
   * 🔴 **머리말과 창 이름이 같은 글자다.** 안 내려받는 쓰임에 「줄여서 내려받기」가 적혀
   * 있으면, [연락서에 저장]을 누른 사람이 이 창을 내려받기 창으로 읽는다. 낭독기가 읽는
   * 이름(aria-label)도 같아야 한다 — 눈으로 보는 이름과 귀로 듣는 이름이 갈리면 안 된다.
   *
   * 🔴 **둘째 단계에서는 머리말도 바뀐다**(2026-12-10 오후) — 같은 창 안에서 고르는 일이
   * 달라졌는데 머리에 「줄여서 …」가 그대로 있으면 **단계가 넘어간 것이 안 보인다.**
   */
  const heading = picking
    ? SHARE_DOC_FOLDER_PICKER_TITLE
    : purpose === "contact-folder"
      ? SHRINK_DIALOG_CONTACT_FOLDER_HEADING
      : SHRINK_DIALOG_DOWNLOAD_HEADING;

  /*
    🔴 **「저장 중」 알림**(2026-12-10 오후 쓰는 분). 꽂는 동안 **또렷한 팝업**이 이 창 위에
    선다 — 그 전에는 고르던 화면이 흐려진 채 맨 아래에 작은 글씨가 떴고, 누를 수 없는
    단추 둘이 그대로 남아 있었다.
     · 🔴 **저절로 닫히는 저장 팝업(0.5 초)을 쓰지 않는다** — 일이 끝나기도 전에 사라진다.
       BusyPopup 에는 타이머가 한 개도 없고 [닫기]도 `Esc` 도 없다.
     · 🔴 **끄는 자리는 두 `finally` 뿐**이다 — 성공이든 실패든 반드시 꺼진다.
     · 🔴 **멈추는 단추를 두지 않는다** — 멈출 길이 없고, 멈춰도 이미 들어간 장은 남는다
       (이 저장소는 공유폴더의 파일을 지우지 않는다). 까닭은 BusyPopup 머리말에 있다.
     · 🔵 **내려받기 길에는 안 뜬다** — 그 길의 화면은 한 글자도 안 바꿨다.
  */
  const busyLine = saveStage === null ? null : contactFolderSaveBusyText(saveStage, progress);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={heading}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
    >
      {busyLine !== null && <BusyPopup title={CONTACT_FOLDER_SAVE_BUSY_TITLE} line={busyLine} />}
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-t-2xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:rounded-2xl sm:pb-5 dark:bg-zinc-900">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">{heading}</h2>
            {/*
              🔴 둘째 단계에서는 **무엇을 넣는 중인지**를 적는다 — 그 단계에서 사람이 묻는
              것은 「얼마로 줄이나」가 아니라 「무엇이 어디에 들어가나」다. 혼자 뜨는 고르기
              창이 머리에 적는 그 줄과 **같은 조각**을 쓴다(말이 갈라지지 않게).
            */}
            {picking ? (
              <ShareDocFolderPickerSubjects subjects={pickerFileNames} />
            ) : (
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                사진 {items.length}장 · 원본 한 장 평균 {formatBytes(originalAverage)} (합계{" "}
                {formatBytes(originalTotal)})
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label="닫기"
            className="flex h-9 w-9 items-center justify-center rounded-full text-xl leading-none text-zinc-500 disabled:opacity-50 dark:text-zinc-400"
          >
            ×
          </button>
        </div>

        {/*
          🔴 **[다음]을 누르면 같은 창이 둘째 단계로 넘어간다**(2026-12-10 오후 쓰는 분 —
          「새 팝업이 겹쳐서 뜨는 게 아니라 폴더를 고르는 단계로 넘어가는 느낌으로」).
          창을 하나 더 띄우지 않고 **내용만 갈아 끼운다** — 그래서 뒤에 깔린 창의 글자가
          비쳐 보이지 않는다.
          🔴 [뒤로]면 **요청이 한 번도 안 나가고** 크기 고르는 단계로 돌아온다(아래 onCancel).
          🔵 그 판은 **혼자 뜨는 창에서도 쓴다** — 그 길이 깨지지 않게 가림막 · 머리말을
          판 바깥에 두었다(ShareDocFolderPickerDialog).
        */}
        {picking ? (
          <ShareDocFolderPickerPanel
            repairCaseId={repairCaseId}
            subjects={pickerFileNames}
            variant="step"
            onCancel={() => setPicking(false)}
            onSave={(place, fileName) => {
              setPicking(false);
              void saveToContactFolder(place, fileName);
            }}
          />
        ) : (
          <>
        {/*
          🔴 안내도 고른 갈래를 따라간다. 「원본 용량으로」를 골라 놓고 「줄입니다」가
          적혀 있으면, 받아 본 뒤에야 안 줄었다는 것을 알게 된다.

          🔴 **쓰임까지 따라간다**(2026-12-10) — 넷이 된 까닭이다. 안 내려받는 창에
          「내려받습니다」가 적혀 있으면 사람은 파일이 PC 로 올 줄 안다. 내려받기 쪽 두 줄은
          **한 글자도 안 바꿨다** — 더한 것이지 바꾼 것이 아니다.
        */}
        <p className="rounded-md bg-zinc-50 px-3 py-2 text-xs text-zinc-600 dark:bg-zinc-950 dark:text-zinc-400">
          {purpose === "contact-folder" ? (
            mode === "original" ? (
              <>
                원본을 <strong>그대로</strong> 넣습니다 — 다시 저장하지 않으므로 화질도 용량도 바뀌지 않습니다.
              </>
            ) : (
              <>
                서버의 원본은 그대로 두고 <strong>넣는 것만</strong> 줄입니다. 몇 번을 넣어도 원본은 상하지 않습니다.
              </>
            )
          ) : mode === "original" ? (
            <>
              원본을 <strong>그대로</strong> 내려받습니다 — 다시 저장하지 않으므로 화질도 용량도 바뀌지 않습니다.
            </>
          ) : (
            <>
              서버의 원본은 그대로 두고 <strong>내려받는 것만</strong> 줄입니다. 몇 번을 받아도 원본은 상하지 않습니다.
            </>
          )}
        </p>

        {/* 기준 고르기 — 🔴 갈래 목록은 계산 쪽이 갖는다(SHRINK_MODES). */}
        <div className="flex overflow-hidden rounded-md border border-zinc-300 dark:border-zinc-700">
          {SHRINK_MODES.map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => setMode(kind)}
              disabled={isBusy}
              aria-pressed={mode === kind}
              className={`flex-1 px-2 py-2 text-sm font-medium whitespace-nowrap disabled:opacity-50 ${
                mode === kind
                  ? "bg-primary-900 text-white dark:bg-primary-50 dark:text-zinc-900"
                  : "text-zinc-700 dark:text-zinc-300"
              }`}
            >
              {SHRINK_MODE_LABELS[kind]}
            </button>
          ))}
        </div>

        {mode === "ratio" ? (
          <div className="flex flex-col gap-2">
            {/*
              비율에는 "한 장당"이라는 말이 붙을 자리가 없어(목표 용량 쪽은 입력칸
              앞뒤에 "한 장당 … 이하"가 있다) 50%가 합계의 절반인지 장마다 절반인지
              화면만으로 알 수 없었다. 그 한 줄을 여기서 밝힌다.
            */}
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              사진 <strong>한 장마다</strong> 원본의 이 비율로 줄입니다 — 합계를 나누는 것이 아닙니다.
            </p>
            <div className="grid grid-cols-4 gap-2">
              {SHRINK_RATIO_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setRatio(preset)}
                  disabled={isBusy}
                  aria-pressed={ratio === preset}
                  className={`rounded-md border px-2 py-2 text-sm font-medium disabled:opacity-50 ${
                    ratio === preset
                      ? "border-primary-900 bg-primary-900 text-white dark:border-primary-50 dark:bg-primary-50 dark:text-zinc-900"
                      : "border-zinc-300 text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
                  }`}
                >
                  {Math.round(preset * 100)}%
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
              <span className="shrink-0 text-xs text-zinc-500 dark:text-zinc-400">직접 입력</span>
              <input
                type="range"
                min={10}
                max={95}
                step={5}
                value={Math.round(ratio * 100)}
                disabled={isBusy}
                onChange={(event) => setRatio(Number(event.target.value) / 100)}
                className="flex-1"
              />
              <span className="w-12 shrink-0 text-right tabular-nums">{Math.round(ratio * 100)}%</span>
            </label>
          </div>
        ) : mode === "original" ? (
          /*
            🔴 고를 것이 없는 갈래다 — 숫자 칸도 빠른 선택도 없다. 대신 **무엇이
            달라지는지**를 적는다: 화질과 파일 이름. 이름까지 적는 까닭은, 다른 두
            갈래는 파일 이름에 `_50pct` 같은 꼬리가 붙는데 이 갈래만 안 붙기 때문이다.
          */
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            사진 <strong>한 장마다</strong> 저장된 원본을 그대로 받습니다 — 다시 저장하지 않으므로 화질이 깎이지
            않고, 파일 이름도 원본 그대로입니다.
          </p>
        ) : (
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-xs text-zinc-500 dark:text-zinc-400">한 장당</span>
            <input
              type="number"
              inputMode="decimal"
              min={1}
              value={amount}
              disabled={isBusy}
              onChange={(event) => setAmount(event.target.value)}
              className="w-28 rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-950"
            />
            <div className="flex overflow-hidden rounded-md border border-zinc-300 dark:border-zinc-700">
              {(["KB", "MB"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setUnit(value)}
                  disabled={isBusy}
                  aria-pressed={unit === value}
                  className={`px-3 py-1.5 text-sm font-medium disabled:opacity-50 ${
                    unit === value
                      ? "bg-primary-900 text-white dark:bg-primary-50 dark:text-zinc-900"
                      : "text-zinc-700 dark:text-zinc-300"
                  }`}
                >
                  {value}
                </button>
              ))}
            </div>
            <span className="shrink-0 text-xs text-zinc-500 dark:text-zinc-400">이하</span>
          </div>
        )}

        {/* 예상 용량 */}
        <div className="rounded-md border border-zinc-200 px-3 py-2 dark:border-zinc-800">
          {target === null ? (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              1보다 큰 숫자를 적어 주세요.
            </p>
          ) : (
            <>
              <p className="text-sm text-zinc-900 dark:text-zinc-50">
                한 장당 <strong>{perImageTarget}</strong>
                <span className="text-zinc-500 dark:text-zinc-400">
                  {" "}
                  · 예상 {items.length}장 합계 {formatBytes(estimated ?? 0)} (원본 합계{" "}
                  {formatBytes(originalTotal)})
                </span>
              </p>
              {/*
                🔴 밑줄도 갈래를 따라간다. 「원본 용량으로」에서 「실제 결과는 이보다
                작거나 같습니다」가 적혀 있으면, 안 줄인 것을 줄었다고 읽게 된다.
              */}
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                {target.kind === "original"
                  ? "줄이지 않으므로 받는 용량이 곧 원본 용량입니다."
                  : "목표를 넘지 않게 맞추므로 실제 결과는 이보다 작거나 같습니다."}
              </p>
            </>
          )}
        </div>

        {/*
          🔴 진행 글자도 쓰임을 따라간다(2026-12-10) — 안 내려받는 창에서 「받는 중…」이
          돌고 있으면 사람이 내려받기 폴더를 열어 본다. 줄이는 동안은 두 쓰임이 같은 말을
          쓴다(그 일은 실제로 같다).
        */}
        {/*
          🔴 **꽂는 동안에는 이 작은 줄을 안 그린다**(2026-12-10 오후). 그때는 또렷한
          「저장 중」 팝업이 같은 말을 하고 있고, 여기에도 남겨 두면 **같은 사실이 두 곳에**
          적힌다(하나가 바뀌는 날 다른 하나가 옛말로 남는다). 🔵 내려받기 길은 팝업이 안
          뜨므로 이 줄이 그대로 그 일을 한다 — 그 길의 화면은 한 글자도 안 바꿨다.
        */}
        {progress && saveStage === null && (
          <p aria-live="polite" className="text-sm text-zinc-700 dark:text-zinc-300">
            {mode === "original"
              ? purpose === "contact-folder"
                ? "넣는 중…"
                : "받는 중…"
              : "줄이는 중…"}{" "}
            {progress.total}장 중 {progress.current}장째
          </p>
        )}

        {outcome && (
          <div className="rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-900 dark:bg-green-950 dark:text-green-400">
            <p>
              {outcome.savedCount}장을 받았습니다 · 실제 한 장 평균{" "}
              <strong>
                {formatBytes(averagePerImageBytes(outcome.totalBytes, outcome.savedCount))}
              </strong>{" "}
              (합계 {formatBytes(outcome.totalBytes)})
            </p>
            {outcome.missedTarget > 0 && (
              <p className="mt-1 text-xs">
                그중 {outcome.missedTarget}장은 목표까지 줄지 않아 줄일 수 있는 만큼만 줄였습니다.
              </p>
            )}
          </div>
        )}

        {/*
          🔴 `DATA` 에 꽂은 결과 — **화면에 남는다**(조각 12). 여럿이면 몇 건 되고 몇 건
          안 됐는지가 이 한 줄에 들어 있다. 위의 초록 상자는 「얼마나 줄었는가」이고,
          이 줄은 「공유폴더에 들어갔는가」다 — 다른 사실이라 자리를 나눈다.
        */}
        {dataSaveNotice && (
          <p
            role={dataSaveNotice.tone === "error" ? "alert" : "status"}
            aria-live="polite"
            data-contact-folder-data-save-notice=""
            className={
              dataSaveNotice.tone === "error"
                ? "rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-400"
                : "rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-900 dark:bg-green-950 dark:text-green-400"
            }
          >
            {dataSaveNotice.text}
          </p>
        )}

        {/* 🔴 「얼마나 줄었는가」는 「어디에 들어갔는가」와 다른 사실이라 줄을 나눈다. */}
        {dataShrinkSummary && (
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            줄인 결과 — 실제 한 장 평균{" "}
            <strong>
              {formatBytes(averagePerImageBytes(dataShrinkSummary.totalBytes, dataShrinkSummary.savedCount))}
            </strong>{" "}
            (합계 {formatBytes(dataShrinkSummary.totalBytes)})
            {dataShrinkSummary.missedTarget > 0
              ? ` · 그중 ${dataShrinkSummary.missedTarget}장은 목표까지 줄지 않아 줄일 수 있는 만큼만 줄였습니다.`
              : ""}
          </p>
        )}

        {error && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            {error}
          </p>
        )}

        {/*
          🔴 **꽂는 동안에는 단추 줄을 아예 안 그린다**(2026-12-10 오후 쓰는 분이 그 모양을
          짚었다 — 「단추 둘은 흐려졌지만 그대로 있고」). 🔴 **멈출 수 없기** 때문이다:
          한 건씩 차례로 보내는 고리에 끊는 길이 없고, 끊어도 **이미 들어간 장은 남는다**
          (이 저장소는 공유폴더의 파일을 지우지 않는다). 눌러도 안 되는 단추를 남겨 두면
          사람이 누르고 기다린다. 🔵 끝나면 다시 선다 — 못 들어간 것이 있으면 사람이 크기를
          다시 정하거나 [다음]을 다시 누를 수 있어야 한다.
          🔵 내려받기 길은 그대로다(거기는 팝업이 안 뜨고 `saveStage` 가 늘 `null` 이다).
        */}
        <div className={`flex flex-wrap justify-end gap-2 ${saveStage === null ? "" : "hidden"}`}>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className="rounded-md border border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-700 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300"
          >
            {/*
              🔴 할 일이 끝났으면 [취소]가 아니라 [닫기]다 — 끝난 일을 「취소」하는 단추로
              보이면 사람이 누르기를 망설인다. 2026-12-10 에 **꽂기도 끝난 일**로 센다
              (그전에는 내려받기만 셌다 — 그때는 이 창에서 꽂으면 단추가 [취소]로 남았다).
            */}
            {outcome !== null || dataSaveNotice !== null ? "닫기" : "취소"}
          </button>
          {/*
            🔴 **쓰임이 둘이라 오른쪽이 갈린다**(2026-12-10).
             · `contact-folder` — [다음] 하나뿐이다. 여기서 꽂지 않는다: 넣을 폴더를 고르는
               창을 열 뿐이고, 보내는 것은 그 창의 [저장]이다. 🔴 [줄여서 내려받기]를 함께
               내밀지 않는다 — [연락서에 저장]을 누른 사람이 바라는 것은 내려받기가 아니다.
             · `download` — 2026-09-29 · 조각 12 그대로다. 한 글자도 안 바꿨다.
          */}
          {purpose === "contact-folder" ? (
            <button
              type="button"
              onClick={() => setPicking(true)}
              disabled={isBusy || target === null || items.length === 0}
              title={SHRINK_DIALOG_NEXT_TITLE}
              data-shrink-download-next=""
              className="print:hidden rounded-md bg-primary-900 px-4 py-2 text-sm font-medium whitespace-nowrap text-white disabled:opacity-50 dark:bg-primary-50 dark:text-zinc-900"
            >
              {SHRINK_DIALOG_NEXT_TEXT}
            </button>
          ) : (
            <>
              {/*
                🔴 [줄여서 내려받기] **옆에** 선다 — 대신하지 않는다(조각 12). 공유폴더
                기능이 꺼져 있으면 아예 없다. 🔴 Windows 가 아니어도 보인다 — 꽂는 일은
                서버가 하므로 그 PC 의 도우미와 무관하다.

                🔵 2026-12-10 에 **그대로 남겼다.** 목록의 단추는 [연락서에 저장]이 되어
                자리를 고르게 됐지만, 이 단추는 **[줄여서 받기]로 연 창**의 것이라 그 길과
                무관하다 — 여기서 지우면 「줄여서 받다가 역시 `DATA` 에도 넣기」가 안 되게
                된다. 🔴 고를 자리가 없으므로 결과 문장도 그대로
                contactFolderDataSaveNotice 다(말할 자리 이름이 없다).
              */}
              {contactFolderEnabled && (
                <button
                  type="button"
                  onClick={() => void saveToDataFolder()}
                  disabled={isBusy || target === null || items.length === 0}
                  title="줄인 사진을 이 건의 연락서 공유폴더 DATA 에 넣습니다"
                  className="print:hidden rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium whitespace-nowrap text-zinc-700 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300"
                >
                  DATA에 저장
                </button>
              )}
              <button
                type="button"
                onClick={run}
                disabled={isBusy || target === null || items.length === 0}
                className="rounded-md bg-primary-900 px-4 py-2 text-sm font-medium whitespace-nowrap text-white disabled:opacity-50 dark:bg-primary-50 dark:text-zinc-900"
              >
                {/*
                  🔴 누르는 단추가 **하려는 일**을 말해야 한다. 「원본 용량으로」를 골라
                  놓고 단추에 [줄여서 내려받기]가 적혀 있으면 마지막 순간까지 줄이는 줄 안다.
                */}
                {mode === "original"
                  ? isBusy
                    ? "받는 중…"
                    : "원본으로 내려받기"
                  : isBusy
                    ? "줄이는 중…"
                    : "줄여서 내려받기"}
              </button>
            </>
          )}
        </div>
          </>
        )}
      </div>
    </div>
  );
}
