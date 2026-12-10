import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_TARGET_AMOUNT,
  DEFAULT_TARGET_UNIT,
  MIN_TARGET_BYTES,
  SHRINK_MODES,
  SHRINK_MODE_LABELS,
  SHRINK_RATIO_PRESETS,
  averagePerImageBytes,
  downloadFileName,
  estimateTotalBytes,
  formatBytes,
  isShrinkLabel,
  parseTargetBytes,
  planShrink,
  ratioLabel,
  resolveTargetBytes,
  shrunkFileName,
} from "./image-shrink";

/**
 * ============================================================================
 * 이 파일이 지키려는 것 — "줄였는데 커졌다"
 * ============================================================================
 * 사진을 줄여서 내려받는 기능에서 사용자가 가장 먼저 알아채는 고장은 결과가
 * 목표와 다른 것이다. 특히 **줄이랬는데 커지는 것**은 JPEG를 다시 인코딩할 때
 * 실제로 일어난다 — 이미 많이 압축된 사진을 높은 품질로 다시 저장하면 커진다.
 *
 * 그래서 목표를 정하는 단계에서 원본 크기를 넘지 못하게 막는다. 이 규칙이
 * 깨지면 화면의 "예상 용량"부터 거짓말이 되므로 여기서 못박는다.
 * ============================================================================
 */

// ─────────────────────────────────────────── 목표 용량

test("비율은 원본 대비다 — 50%면 절반", () => {
  assert.equal(resolveTargetBytes({ kind: "ratio", ratio: 0.5 }, 4_000_000), 2_000_000);
  assert.equal(resolveTargetBytes({ kind: "ratio", ratio: 0.25 }, 4_000_000), 1_000_000);
});

test("절대 용량은 원본과 무관하게 그 값이다", () => {
  assert.equal(resolveTargetBytes({ kind: "bytes", bytes: 500 * 1024 }, 4_000_000), 500 * 1024);
});

test("★ 목표가 원본보다 클 수 없다 — 줄이랬는데 커지는 일을 막는다", () => {
  // 이미 400KB인 사진에 "1MB로 맞춰라"를 주면 목표는 400KB다. 그러지 않으면
  // 다시 인코딩해서 화질만 잃고 크기는 늘어난 파일이 나온다.
  const original = 400 * 1024;
  assert.equal(resolveTargetBytes({ kind: "bytes", bytes: 1024 * 1024 }, original), original);
});

test("목표가 너무 작아지지 않는다 — 알아볼 수 없는 사진을 만들지 않는다", () => {
  const target = resolveTargetBytes({ kind: "ratio", ratio: 0.25 }, 40 * 1024);
  assert.equal(target, MIN_TARGET_BYTES, "하한 아래로는 내려가지 않는다");
});

test("하한과 원본 상한이 부딪히면 하한이 이긴다", () => {
  // 원본이 하한보다도 작은 경우. 이때는 줄일 것이 없다는 뜻이고, 실제 인코딩
  // 단계가 원본을 그대로 쓰게 된다.
  const tiny = 5 * 1024;
  assert.equal(resolveTargetBytes({ kind: "ratio", ratio: 0.5 }, tiny), MIN_TARGET_BYTES);
});

// ─────────────────────────────────────────── 예상 합계

test("예상 합계는 장별 목표의 합이다", () => {
  const sizes = [4_000_000, 2_000_000];
  assert.equal(estimateTotalBytes({ kind: "ratio", ratio: 0.5 }, sizes), 3_000_000);
});

test("이미 작은 장은 줄지 않는 것으로 세어, 예상이 실제보다 커지지 않는다", () => {
  // 3MB + 300KB에 "한 장당 1MB" — 뒤 장은 이미 1MB보다 작으므로 그대로다.
  const sizes = [3 * 1024 * 1024, 300 * 1024];
  const estimate = estimateTotalBytes({ kind: "bytes", bytes: 1024 * 1024 }, sizes);
  assert.equal(estimate, 1024 * 1024 + 300 * 1024);
});

test("빈 목록의 예상은 0이다", () => {
  assert.equal(estimateTotalBytes({ kind: "ratio", ratio: 0.5 }, []), 0);
});

// ─────────────────────────────────────────── 한 장 평균(화면이 읽히는 방식)

/**
 * 여기부터는 **계산이 아니라 읽히는 방식**을 지킨다(2026-09-29).
 *
 * 목표는 처음부터 한 장 기준이었는데 화면이 합계만 보여 주어 "총합 기준"으로
 * 읽혔다. 화면이 평균을 앞세우게 바꿨고, 그 나누기는 여기 한 함수가 한다.
 */

test("한 장 평균은 합계를 장수로 나눈 값이다", () => {
  assert.equal(averagePerImageBytes(3 * 1024 * 1024, 3), 1024 * 1024);
  assert.equal(averagePerImageBytes(1_500_000, 2), 750_000);
});

test("★ 0장이면 0이다 — 0으로 나누기를 화면마다 따로 막지 않게 한다", () => {
  // 화면에서 직접 나누면 자리마다 "0장인가"를 붙여야 하고 한 곳이 반드시 빠진다.
  // 빠진 자리에는 NaN 이 떠서 사용자에게는 "용량을 못 읽는다"로 보인다.
  assert.equal(averagePerImageBytes(0, 0), 0);
  assert.equal(averagePerImageBytes(1234, 0), 0);
  assert.equal(averagePerImageBytes(1234, -1), 0, "음수 장수도 0이다");
  assert.equal(averagePerImageBytes(1234, Number.NaN), 0, "장수가 NaN 이어도 숫자를 돌려준다");
});

test("나누어떨어지지 않으면 반올림한다 — 바이트라 표시에만 쓴다", () => {
  assert.equal(averagePerImageBytes(1000, 3), 333);
  assert.equal(averagePerImageBytes(1001, 3), 334);
});

test("★ 장수가 늘어도 한 장당 목표는 그대로다 — 목표는 합계 기준이 아니다", () => {
  // 사용자가 "총합 기준 아니냐"고 읽은 자리가 바로 여기다. 한 장당 500KB 를
  // 고르고 3장을 고르면 예상이 1.46MB 로 뜨는데, 그것은 500KB×3 이지
  // "전부 합쳐 500KB"가 아니다. 평균으로 되돌리면 다시 500KB 가 나온다.
  const target = { kind: "bytes", bytes: 500 * 1024 } as const;
  const one = estimateTotalBytes(target, [4_000_000]);
  const three = estimateTotalBytes(target, [4_000_000, 4_000_000, 4_000_000]);

  assert.equal(one, 500 * 1024);
  assert.equal(three, 3 * 500 * 1024);
  assert.equal(averagePerImageBytes(three, 3), 500 * 1024, "한 장 평균이 곧 한 장당 목표다");
});

test("비율도 마찬가지다 — 한 장 평균은 원본 한 장 평균의 그 비율이다", () => {
  const sizes = [4_000_000, 2_000_000];
  const originalAverage = averagePerImageBytes(6_000_000, sizes.length);
  const estimate = estimateTotalBytes({ kind: "ratio", ratio: 0.5 }, sizes);

  assert.equal(originalAverage, 3_000_000);
  assert.equal(averagePerImageBytes(estimate, sizes.length), 1_500_000);
});

// ─────────────────────────────────────────── 파일 이름

test("줄인 파일은 이름이 달라 원본과 섞이지 않는다", () => {
  assert.equal(shrunkFileName("파형.jpg", "50pct"), "파형_50pct.jpg");
});

test("PNG도 확장자가 jpg가 된다 — 줄일 때 JPEG로 바꾸기 때문이다", () => {
  assert.equal(shrunkFileName("외관.png", "25pct"), "외관_25pct.jpg");
});

test("점이 여러 개거나 없는 이름도 다룬다", () => {
  assert.equal(shrunkFileName("2026.08.24 파형.jpg", "75pct"), "2026.08.24 파형_75pct.jpg");
  assert.equal(shrunkFileName("확장자없음", "50pct"), "확장자없음_50pct.jpg");
});

test("숨김 파일처럼 점으로 시작하는 이름을 통째로 날리지 않는다", () => {
  // lastIndexOf(".")가 0이면 확장자가 아니라 이름의 시작이다.
  assert.equal(shrunkFileName(".hidden", "50pct"), ".hidden_50pct.jpg");
});

test("비율 이름표는 퍼센트 정수다", () => {
  assert.equal(ratioLabel(0.25), "25pct");
  assert.equal(ratioLabel(0.9), "90pct");
});

// ─────────────────────────────────────────── 사람이 적은 값

test("적은 용량을 바이트로 바꾼다", () => {
  assert.equal(parseTargetBytes("500", "KB"), 500 * 1024);
  assert.equal(parseTargetBytes("1.5", "MB"), Math.floor(1.5 * 1024 * 1024));
});

test("빈 값·0·음수·글자는 고르지 못하게 null이다", () => {
  assert.equal(parseTargetBytes("", "KB"), null);
  assert.equal(parseTargetBytes("0", "KB"), null);
  assert.equal(parseTargetBytes("-3", "MB"), null);
  assert.equal(parseTargetBytes("오백", "KB"), null);
});

test("앞뒤 공백은 무시한다", () => {
  assert.equal(parseTargetBytes("  200  ", "KB"), 200 * 1024);
});

// ─────────────────────────────────────────── 화면 표시

test("용량 표시는 단위가 바뀌어도 읽을 수 있다", () => {
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(3 * 1024 * 1024), "3.00 MB");
});

test("빠른 선택 비율은 전부 0과 1 사이다 — 100%는 줄이지 않는 것이라 넣지 않는다", () => {
  for (const ratio of SHRINK_RATIO_PRESETS) {
    assert.ok(ratio > 0 && ratio < 1, `${ratio}는 범위 밖이다`);
  }
});

// ─────────────────────────── 줄임 이름표가 서버로 간다 (연락서 조각 12)

test("화면이 만드는 이름표는 전부 통과한다 — 비율 · 목표 용량", () => {
  for (const ratio of SHRINK_RATIO_PRESETS) {
    assert.ok(isShrinkLabel(ratioLabel(ratio)), `${ratioLabel(ratio)} 가 막혔다`);
  }
  // 목표 용량 쪽은 사람이 적은 숫자 + 고른 단위가 그대로 붙는다(ShrinkDownloadDialog).
  for (const label of ["500KB", "1MB", "1.5MB", "10pct", "95pct"]) {
    assert.ok(isShrinkLabel(label), `${label} 가 막혔다`);
  }
});

test("🔴 뜻 없는 꼬리는 막는다 — 파일 이름이 되는 값이다", () => {
  for (const label of [
    "",
    "   ",
    "pct",
    "50",
    "50%",
    "50pct ",
    "50pct.jpg",
    "../../etc",
    "50pct/..",
    String.raw`50pct\x`,
    "5e3KB",
    "-50pct",
    "50gb",
    "50KB50KB",
    "1234567pct",
  ]) {
    assert.equal(isShrinkLabel(label), false, `${JSON.stringify(label)} 가 통과했다`);
  }
  // 글자가 아닌 값도 막는다 — 쿼리 문자열 밖에서 불릴 수 있다.
  for (const value of [null, undefined, 50, {}, ["50pct"]]) {
    assert.equal(isShrinkLabel(value), false, `${JSON.stringify(value)} 가 통과했다`);
  }
});

test("통과한 이름표는 줄여받기와 **같은 이름**을 만든다", () => {
  const label = ratioLabel(0.5);
  assert.ok(isShrinkLabel(label));
  assert.equal(shrunkFileName("IMG_2847.jpg", label), "IMG_2847_50pct.jpg");
  // PNG 도 줄이면 JPEG 라 확장자가 바뀐다(줄여받기와 같다).
  assert.equal(shrunkFileName("파형.png", "500KB"), "파형_500KB.jpg");
});

/**
 * ============================================================================
 * 🔴 갈래가 **셋**이 되었다 — 그리고 셋째는 **안 줄인다** (2026-12-10)
 * ============================================================================
 * 쓰는 분의 말: 「[비율로]/[목표 용량으로]/[원본 용량으로]를 선택하도록 해줘.
 * [목표 용량으로]를 선택했을 때, 기본 단위가 한 장당 40KB 이하로 설정되어 있도록.」
 *
 * 이 묶음이 지키는 것 둘:
 *  · 🔴 「원본 용량으로」가 **비율 100%와 다른 길**이라는 것. 눈으로는 같아 보이고
 *    목표 바이트도 같지만, 비율 쪽은 **DB 에 적힌 크기**로 목표를 내므로 받아 온
 *    바이트가 그보다 크면 다시 구워 화질이 깎인다. 그 어긋남은 사진 몇 장에만
 *    나타나 눈으로는 영영 안 드러난다 — 그래서 **길 자체**를 값으로 잰다.
 *  · 🔴 처음 들어 있는 목표가 **한 장당 40KB** 라는 것. 그리고 그 값이 하한에
 *    걸려 조용히 올라가지 않는다는 것.
 * ============================================================================
 */

// ─────────────────────────────────────────── 갈래 셋

test("🔵 갈래는 **셋**이다 — 세는 것이 비어서 거저 통과하지 않게 먼저 못 박는다", () => {
  assert.equal(SHRINK_MODES.length, 3, "갈래 수가 달라졌다");
  assert.deepEqual([...SHRINK_MODES], ["ratio", "bytes", "original"], "갈래와 차례");
});

test("갈래마다 화면에 적을 이름이 있다 — 빠진 것도 빈 것도 없다", () => {
  assert.equal(Object.keys(SHRINK_MODE_LABELS).length, SHRINK_MODES.length);
  for (const mode of SHRINK_MODES) {
    const label = SHRINK_MODE_LABELS[mode];
    assert.equal(typeof label, "string");
    assert.ok(label.trim().length > 0, `${mode} 의 이름이 비었다`);
  }
  assert.equal(SHRINK_MODE_LABELS.ratio, "비율로");
  assert.equal(SHRINK_MODE_LABELS.bytes, "목표 용량으로");
  assert.equal(SHRINK_MODE_LABELS.original, "원본 용량으로");
});

// ─────────────────────────────────────────── 처음 들어 있는 목표 용량

test("★ 「목표 용량으로」의 기본값은 **한 장당 40KB** 다", () => {
  assert.equal(DEFAULT_TARGET_AMOUNT, "40");
  assert.equal(DEFAULT_TARGET_UNIT, "KB");
  // 🔴 칸에 적힌 값이 실제로 몇 바이트가 되는지까지 잰다 — 숫자만 맞고 단위가 MB 면
  //    40MB 가 되고, 그래도 「40」은 화면에 그대로 떠 있다.
  assert.equal(parseTargetBytes(DEFAULT_TARGET_AMOUNT, DEFAULT_TARGET_UNIT), 40 * 1024);
});

test("★ 그 기본값이 하한에 걸려 조용히 올라가지 않는다", () => {
  // 하한(20KB)을 40KB 넘게 올리면 칸에는 40 이 적혀 있는데 실제 목표는 다른 값이
  // 된다. 화면을 봐서는 모르는 어긋남이라 여기서 둘을 함께 잰다.
  const bytes = parseTargetBytes(DEFAULT_TARGET_AMOUNT, DEFAULT_TARGET_UNIT);
  assert.notEqual(bytes, null);
  assert.ok(bytes !== null && bytes > MIN_TARGET_BYTES, "기본값이 하한보다 커야 적힌 대로 쓰인다");
  // 큰 사진에 그 목표를 주면 목표가 그대로 40KB 다(원본 상한에도 안 걸린다).
  assert.equal(resolveTargetBytes({ kind: "bytes", bytes: bytes ?? 0 }, 4_000_000), 40 * 1024);
});

test("★ 40KB 는 **한 장당**이다 — 여러 장을 받아도 장마다 40KB 다", () => {
  const target = { kind: "bytes", bytes: 40 * 1024 } as const;
  const five = estimateTotalBytes(target, [4_000_000, 4_000_000, 4_000_000, 4_000_000, 4_000_000]);
  assert.equal(five, 5 * 40 * 1024, "합계 40KB 로 나눠 쓰는 것이 아니다");
  assert.equal(averagePerImageBytes(five, 5), 40 * 1024, "한 장 평균이 곧 40KB");
});

// ─────────────────────────────────────────── 「원본 용량으로」는 안 줄인다

test("「원본 용량으로」의 목표는 원본 그 값이다 — 상한도 하한도 안 댄다", () => {
  assert.equal(resolveTargetBytes({ kind: "original" }, 4_000_000), 4_000_000);
  // 🔴 하한(20KB)을 대면 5KB 짜리 사진의 예상이 20KB 로 떠서, 줄이지도 않았는데
  //    네 배로 불어난 것처럼 읽힌다.
  assert.equal(resolveTargetBytes({ kind: "original" }, 5 * 1024), 5 * 1024);
});

test("「원본 용량으로」의 예상 합계는 원본 합계와 한 바이트도 다르지 않다", () => {
  const sizes = [4_000_000, 300 * 1024, 5 * 1024];
  const total = sizes.reduce((sum, size) => sum + size, 0);
  assert.equal(estimateTotalBytes({ kind: "original" }, sizes), total);
});

test("★ 「원본 용량으로」는 **다시 굽지 않는 길**이다", () => {
  assert.deepEqual(planShrink({ kind: "original" }, 4_000_000), { kind: "as-is" });
  assert.deepEqual(planShrink({ kind: "original" }, 5 * 1024), { kind: "as-is" });
});

test("★ 비율 100%는 **다른 길**이다 — 흉내 내면 다시 굽는다", () => {
  const original = 4_000_000;
  const asIs = planShrink({ kind: "original" }, original);
  const emulated = planShrink({ kind: "ratio", ratio: 1 }, original);

  assert.equal(asIs.kind, "as-is", "원본 갈래는 굽는 쪽으로 가지 않는다");
  assert.equal(emulated.kind, "encode", "🔴 비율 100%는 굽는 쪽이다 — 같은 길이 아니다");
  assert.notDeepEqual(asIs, emulated);
  // 🔴 목표 바이트는 같다. 그래서 눈으로는 같아 보이고, 갈리는 것은 **길**뿐이다.
  if (emulated.kind !== "encode") throw new Error("unreachable");
  assert.equal(emulated.targetBytes, original);
});

test("★ DB 에 적힌 크기가 실제와 어긋나면 비율 100%는 **진짜로 줄인다**", () => {
  // 목표는 DB 의 파일 크기로 내고(resolveTargetBytes(target, item.fileSize)), 줄이는
  // 쪽은 **받아 온 바이트**와 그 목표를 견준다. 둘이 한 바이트라도 어긋나면 「목표를
  // 넘었다」가 되어 다시 굽는다 — 원본 그대로를 바란 사람에게 화질이 깎인 사진이 간다.
  const recorded = 3_000_000; // DB 에 적힌 크기
  const actual = 3_000_400; // 실제로 받아 온 바이트
  const emulated = planShrink({ kind: "ratio", ratio: 1 }, recorded);

  assert.equal(emulated.kind, "encode");
  if (emulated.kind !== "encode") throw new Error("unreachable");
  assert.ok(emulated.targetBytes < actual, "목표가 실제 바이트보다 작다 — 굽는 단계가 다시 굽는다");

  // 「원본 용량으로」에는 견줄 목표 자체가 없다 — 어긋날 자리가 없다.
  assert.deepEqual(planShrink({ kind: "original" }, recorded), { kind: "as-is" });
});

test("줄이는 두 갈래는 여전히 그 장의 목표를 들고 간다", () => {
  assert.deepEqual(planShrink({ kind: "ratio", ratio: 0.5 }, 4_000_000), {
    kind: "encode",
    targetBytes: 2_000_000,
  });
  assert.deepEqual(planShrink({ kind: "bytes", bytes: 40 * 1024 }, 4_000_000), {
    kind: "encode",
    targetBytes: 40 * 1024,
  });
  // 🔴 planShrink 가 제 셈을 따로 갖지 않는다 — 두 함수가 같은 값을 낸다.
  for (const size of [4_000_000, 300 * 1024, 5 * 1024]) {
    const plan = planShrink({ kind: "ratio", ratio: 0.25 }, size);
    assert.equal(plan.kind, "encode");
    if (plan.kind !== "encode") throw new Error("unreachable");
    assert.equal(plan.targetBytes, resolveTargetBytes({ kind: "ratio", ratio: 0.25 }, size));
  }
});

// ─────────────────────────────────────────── 안 줄인 사진은 이름도 안 바뀐다

test("★ 이름표가 없으면 파일 이름이 **원본 그대로**다", () => {
  assert.equal(downloadFileName("IMG_2847.jpg", null), "IMG_2847.jpg");
  // 🔴 PNG 가 가장 또렷한 자리다 — 줄였으면 jpg 가 되지만, 안 줄였으니 png 그대로다.
  assert.equal(downloadFileName("외관.png", null), "외관.png");
  assert.equal(downloadFileName("확장자없음", null), "확장자없음");
  assert.equal(downloadFileName("2026.08.24 파형.JPEG", null), "2026.08.24 파형.JPEG");
});

test("이름표가 있으면 종전 규칙 그대로다 — 꼬리가 붙고 확장자가 jpg 가 된다", () => {
  assert.equal(downloadFileName("IMG_2847.jpg", "50pct"), shrunkFileName("IMG_2847.jpg", "50pct"));
  assert.equal(downloadFileName("외관.png", "40KB"), "외관_40KB.jpg");
});

test("🔴 「원본 용량으로」가 만들 이름표는 없다 — 빈 글자를 보내면 서버가 막는다", () => {
  // 그 길은 `?shrunk=` 를 아예 안 붙여 부르고 서버가 저장된 원본을 꽂는다. 누군가
  // 빈 글자나 「원본」을 꼬리로 보내려 하면 통로에서 걸린다.
  assert.equal(isShrinkLabel(""), false);
  assert.equal(isShrinkLabel("원본"), false);
  assert.equal(isShrinkLabel("100pct"), true, "비율 100%는 모양으로는 멀쩡한 이름표다");
});
