/**
 * ============================================================================
 * 사진을 줄여서 내려받기 — 목표를 정하는 규칙과, 실제로 줄이는 일
 * ============================================================================
 * 현장 사진은 한 장에 3~5MB다. 보고서에 붙이거나 메일로 보낼 때는 그대로
 * 쓰기 어렵고, 그렇다고 원본을 지울 수도 없다(원본은 반영구 보관이다).
 * 그래서 **원본은 그대로 두고 내려받을 때만 줄인다.**
 *
 * ── 서버가 아니라 브라우저에서 줄인다 ────────────────────────────────────
 * 서버에서 줄이려면 이미지 처리 라이브러리(sharp 등)가 필요한데, 그것은
 * 네이티브 바이너리라 Docker 컨테이너로 옮길 때 OS별 빌드를 따라다녀야 한다.
 * 이 시스템은 NAS(Linux 컨테이너)로 옮기는 것이 정해져 있어 그 짐을 지지
 * 않기로 했다. 브라우저는 canvas로 같은 일을 할 수 있고 의존성이 0개다.
 *
 * ── 이 파일에서 계산만 떼어 둔 이유 ──────────────────────────────────────
 * 실제로 줄이는 부분은 canvas가 필요해 브라우저에서만 돌지만, **목표 용량을
 * 정하는 규칙**은 순수 계산이라 여기서 따로 검증할 수 있다. 목표를 잘못
 * 계산하면 "50%로 줄였는데 원본보다 크다" 같은 일이 조용히 생긴다.
 * ============================================================================
 */

/**
 * 줄이는 기준 — 원본 대비 비율이거나, 절대 용량이거나, **줄이지 않는 것**이다.
 *
 * 🔴 `original` 은 「줄이지 않는다」다. 비율 1.0 으로 흉내 내면 안 된다 — 그 길은
 * 아래 resolveTargetBytes 가 **DB 에 적힌 파일 크기**로 목표를 내고, 실제로 받아 온
 * 바이트가 그보다 한 바이트라도 크면(헤더가 다시 쓰였거나 DB 값이 묵었거나) 인코딩
 * 단계가 「목표를 넘었다」고 보고 **다시 구워 버린다.** 원본 그대로를 바라는 사람에게
 * 화질이 깎인 사진이 가는 것이고, 그 어긋남은 사진 몇 장에만 나타나 눈에 안 띈다.
 * 그래서 「원본 용량으로」는 아예 **인코딩 쪽으로 보내지 않는다**(planShrink).
 */
export type ShrinkTarget =
  | { kind: "ratio"; /** 0보다 크고 1보다 작거나 같다. 0.5면 원본의 절반. */ ratio: number }
  | { kind: "bytes"; /** 한 장당 목표 용량. */ bytes: number }
  | { kind: "original" };

/** 빠른 선택 버튼에 쓰는 비율. 100%는 "줄이지 않음"이라 넣지 않는다. */
export const SHRINK_RATIO_PRESETS = [0.25, 0.5, 0.75, 0.9] as const;

/**
 * 창이 고르게 하는 기준 — **셋**이다(2026-12-10).
 *
 * 화면이 이 목록을 그대로 돌려 단추를 그린다. 갈래를 늘릴 때 화면과 계산이 따로
 * 늘어나면 한쪽만 아는 갈래가 생기므로, 목록과 이름표를 여기 한 곳이 갖는다.
 */
export const SHRINK_MODES = ["ratio", "bytes", "original"] as const;
export type ShrinkMode = (typeof SHRINK_MODES)[number];

/** 단추에 적히는 말. 🔵 「원본 용량으로」는 **줄이지 않는다**는 뜻이다. */
export const SHRINK_MODE_LABELS: Record<ShrinkMode, string> = {
  ratio: "비율로",
  bytes: "목표 용량으로",
  original: "원본 용량으로",
};

/** 이 정도보다 작게는 목표를 잡지 않는다 — 사진이 알아볼 수 없게 된다. */
export const MIN_TARGET_BYTES = 20 * 1024;

/**
 * 「목표 용량으로」를 골랐을 때 칸에 들어 있는 값 — **한 장당 40KB**(2026-12-10).
 *
 * 쓰는 분이 「기본 단위가 한 장당 40KB 이하로 설정되어 있도록」이라고 못 박았다.
 * 메일로 여러 장을 보낼 때 한 장이 40KB 면 열 장이라야 400KB 라 어디로든 간다.
 * 🔵 MIN_TARGET_BYTES(20KB)보다 크므로 하한에 걸려 올라가지 않는다 — 적힌 값이
 * 그대로 목표가 된다. 그 관계가 깨지면(하한을 40KB 넘게 올리면) 칸에 40 이 적혀
 * 있는데 실제 목표는 다른 값이 되므로, 시험이 둘을 함께 잰다.
 */
export const DEFAULT_TARGET_AMOUNT = "40";
export const DEFAULT_TARGET_UNIT: "KB" | "MB" = "KB";

/**
 * 이 한 장의 목표 용량은 몇 바이트인가.
 *
 * 비율은 **원본 대비**다. 절대 용량은 원본과 무관하게 그 값이다. 다만 원본이
 * 이미 목표보다 작으면 목표를 원본 크기로 낮춘다 — 줄이랬는데 커지는 일이
 * 없어야 한다(JPEG를 다시 인코딩하면 화질만 잃고 커지는 경우가 실제로 있다).
 *
 * 🔴 「원본 용량으로」는 **원본 크기 그 값**이고 상한도 하한도 대지 않는다. 하한을
 * 대면 5KB 짜리 사진의 예상이 20KB 로 떠서, 줄이지도 않았는데 네 배로 불어난 것처럼
 * 읽힌다. 이 갈래에서 이 함수가 내는 값은 **예상 용량을 적는 데만** 쓰인다.
 */
export function resolveTargetBytes(target: ShrinkTarget, originalBytes: number): number {
  if (target.kind === "original") return originalBytes;
  const raw = target.kind === "ratio" ? Math.floor(originalBytes * target.ratio) : target.bytes;
  const capped = Math.min(raw, originalBytes);
  return Math.max(capped, MIN_TARGET_BYTES);
}

/**
 * 이 한 장을 **어떻게 할 것인가** — 다시 구울 것인가, 받은 바이트를 그대로 둘 것인가.
 *
 * 🔴 갈림길을 여기 한 곳이 갖는 까닭 ─────────────────────────────────────────
 * 「원본 용량으로」가 실제로 안 줄어드는지는 브라우저(canvas)에서만 드러나고, 거기는
 * 시험으로 재지 못한다. 그래서 **결정만 떼어** 여기서 값으로 잰다 — `as-is` 와
 * `encode` 는 돌아오는 모양부터 다르므로, 화면이 둘을 섞어 쓸 수 없다.
 *
 * 🔴 비율 1.0 은 `encode` 다. 「어차피 같은 값이 나오니 비율 100%로 두면 된다」는
 * 생각이 실제로 틀린 자리다 — 인코딩 단계는 **받아 온 바이트**와 목표를 견주는데
 * 목표는 **DB 에 적힌 크기**로 낸 값이라, 둘이 어긋나면 다시 굽는다.
 */
export type ShrinkPlan =
  | { kind: "as-is" }
  | { kind: "encode"; /** 이 한 장의 목표 용량. */ targetBytes: number };

export function planShrink(target: ShrinkTarget, originalBytes: number): ShrinkPlan {
  if (target.kind === "original") return { kind: "as-is" };
  return { kind: "encode", targetBytes: resolveTargetBytes(target, originalBytes) };
}

/**
 * 고른 것들을 줄이면 대략 얼마가 되는가 — 고르자마자 보여 주는 값이다.
 *
 * 실제로 인코딩해 보기 전의 **예상**이다. 비율은 그 비율만큼이라고 보고,
 * 절대 용량은 한 장당 그 값을 넘지 않는다고 본다(상한). 원본이 이미 목표보다
 * 작은 장은 줄지 않으므로 원본 크기로 센다 — 그래서 실제 결과는 이 값보다
 * 작거나 같다.
 */
export function estimateTotalBytes(target: ShrinkTarget, originalSizes: readonly number[]): number {
  return originalSizes.reduce((sum, size) => sum + resolveTargetBytes(target, size), 0);
}

/**
 * 합계를 한 장 평균으로 — 화면에 쓰는 값이다.
 *
 * 목표는 처음부터 **한 장 기준**인데(resolveTargetBytes 가 사진마다 따로 잰다)
 * 화면이 합계만 보여 주는 바람에 "총합 기준이구나"로 읽혔다. 500KB 를 고르고
 * 3장을 고르면 예상이 1.46MB 로 떠서 그렇게 보인다 — 실제로는 500KB×3 이다.
 * 그래서 화면이 평균을 앞에 세우는데, 그 나누기를 화면에서 직접 하면 **고른
 * 것이 0장인 순간**을 자리마다 따로 막아야 하고 한 곳이 반드시 빠진다. 빠진
 * 자리에는 NaN 이 떠서 "용량을 못 읽는다"로 보인다.
 *
 * 그 판단을 여기 한 곳이 갖는다 — **0장이면 0이다.**
 */
export function averagePerImageBytes(totalBytes: number, count: number): number {
  if (!Number.isFinite(count) || count <= 0) return 0;
  return Math.round(totalBytes / count);
}

/**
 * 줄인 파일의 이름.
 *
 * 원본 이름을 그대로 쓰면 원본과 줄인 것이 같은 이름으로 섞인다. PNG는 줄일 때
 * JPEG로 바꾸므로(투명 정보가 없어지고 확장자도 달라진다) 확장자까지 바꾼다.
 */
export function shrunkFileName(originalFileName: string, percentLabel: string): string {
  const lastDot = originalFileName.lastIndexOf(".");
  const base = lastDot > 0 ? originalFileName.slice(0, lastDot) : originalFileName;
  return `${base}_${percentLabel}.jpg`;
}

/**
 * 내려받는 파일에 붙일 이름 — 이름표가 없으면(`null`) **원본 이름 그대로**다.
 *
 * 🔴 「원본 용량으로」는 바이트를 한 개도 안 건드렸다. 그런데 이름을 위 shrunkFileName
 * 으로 지으면 `외관.png` 가 `외관_100pct.jpg` 가 된다 — **PNG 인데 확장자가 jpg** 라
 * 여는 프로그램이 틀린 것을 믿게 되고, `_100pct` 꼬리는 줄이지도 않은 사진에 줄였다는
 * 말을 붙인다. 안 건드린 바이트에는 안 건드린 이름을 준다.
 */
export function downloadFileName(originalFileName: string, shrinkLabel: string | null): string {
  return shrinkLabel === null ? originalFileName : shrunkFileName(originalFileName, shrinkLabel);
}

/** 비율을 사람이 읽는 이름으로 — 파일명에 들어간다. */
export function ratioLabel(ratio: number): string {
  return `${Math.round(ratio * 100)}pct`;
}

/**
 * ============================================================================
 * 🔴 줄임 이름표가 **서버로도 간다** — 그래서 모양을 못 박는다 (연락서 조각 12)
 * ============================================================================
 * [DATA에 저장]은 브라우저가 줄인 사진을 서버로 보내 공유폴더에 꽂게 한다. 그때 파일
 * 이름을 **서버가 짓는다** — 줄기는 DB 의 원본 파일명이고, 꼬리만 브라우저가 보낸 이
 * 이름표다(위 shrunkFileName 이 그대로 쓰인다 — 줄여받기와 한 글자도 다르지 않다).
 *
 * 🔴 **꼬리까지 사람이 보내는 값**이므로 모양을 좁혀 둔다. 이름 자체는 공유폴더 쪽에서
 * 한 번 더 다듬어지지만(sanitizeShareFolderNamePiece), 다듬기는 「못 쓸 글자를 없애는
 * 것」이지 「뜻 없는 꼬리를 막는 것」이 아니다. 여기서 막으면 공유폴더의 파일 이름이
 * 늘 `_50pct` · `_500KB` 같은 **읽을 수 있는 꼬리**로만 끝난다.
 *
 * 받는 모양은 지금 화면이 만드는 둘뿐이다:
 *   · 비율       `50pct`   (ratioLabel)
 *   · 목표 용량  `40KB` · `1.5MB`  (사람이 적은 숫자 + 고른 단위)
 *
 * 🔴 셋째 갈래 「원본 용량으로」는 **이름표를 안 만든다**(2026-12-10). 줄이지 않았으니
 * 붙일 꼬리가 없다 — 그 길은 `?shrunk=` 를 아예 안 붙여 부르고, 서버가 **저장된 원본**을
 * 그대로 꽂는다(통로가 처음부터 갖고 있던 길이다). 그래서 아래 모양에 「원본」 같은
 * 글자를 더할 일이 없고, 더하면 **줄이지 않은 파일에 줄였다는 꼬리**가 붙는다.
 * ============================================================================
 */
const SHRINK_LABEL_PATTERN = /^[0-9]{1,6}(?:\.[0-9]{1,3})?(?:pct|KB|MB)$/;

/** 그 이름표가 화면이 만드는 모양인가. 아니면 서버가 거절한다. */
export function isShrinkLabel(value: unknown): value is string {
  return typeof value === "string" && SHRINK_LABEL_PATTERN.test(value);
}

/** 용량을 사람이 읽는 문자열로. 화면과 이 파일이 같은 규칙을 쓴다. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * 사람이 적은 목표 용량을 바이트로. 빈 값이나 말이 안 되는 값은 null이다.
 *
 * 화면에서 숫자와 단위를 따로 받으므로 여기서는 곱하기만 한다. 0이나 음수를
 * 통과시키면 목표가 MIN_TARGET_BYTES로 올라가 사용자가 적은 것과 달라진다 —
 * 그 경우 아예 고르지 못하게 하는 편이 낫다.
 */
export function parseTargetBytes(value: string, unit: "KB" | "MB"): number | null {
  const parsed = Number(value.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  const bytes = Math.floor(parsed * (unit === "KB" ? 1024 : 1024 * 1024));
  return bytes > 0 ? bytes : null;
}
