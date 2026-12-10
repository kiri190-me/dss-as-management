import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  DEFAULT_TARGET_AMOUNT,
  DEFAULT_TARGET_UNIT,
  SHRINK_MODES,
  SHRINK_MODE_LABELS,
  averagePerImageBytes,
  parseTargetBytes,
} from "../../../lib/domain/image-shrink";
import { SHRINK_DIALOG_DOWNLOAD_HEADING } from "./ShrinkDownloadDialog";

/**
 * ============================================================================
 * 「줄여서 내려받기」의 숫자는 **한 장 기준으로 읽혀야 한다**(2026-09-29)
 * ============================================================================
 * 이 시험이 지키는 것은 계산이 아니라 **읽히는 방식**이다. 줄이는 계산은 처음부터
 * 옳았다 — resolveTargetBytes(target, item.fileSize) 가 사진마다 따로 잰다. 그런데
 * 화면에 뜨는 숫자가 전부 합계였다: "한 장당 500KB"로 정하고 3장을 고르면 예상이
 * 1.46MB 로 떠서 "아 총합 기준이구나"로 읽힌다(실제로는 500KB×3 이다). 사용자가
 * "총합 기준을 한 장 기준으로 바꿔 달라"고 한 것이 이 오해였다.
 *
 * 그래서 네 자리를 **한 장 기준을 앞에, 합계를 뒤에**로 바꿨다.
 *
 * 🔴 **합계를 지우지는 않는다.** 메일에 붙일 때 전체가 얼마인지도 필요하다. 이
 * 시험이 순서만이 아니라 "합계가 아직 있는가"를 함께 보는 까닭이다 — 다음 사람이
 * "한 장 기준으로"를 읽고 합계를 걷어내면 다른 쪽이 망가진다.
 *
 * 🔴 **비율과 목표 용량은 서로 다른 말을 해야 한다.** 비율은 "한 장당 원본의
 * 50%"이고 목표 용량은 "한 장당 500.0 KB 이하"다. 한 문장으로 뭉뚱그리면 50%가
 * 합계의 절반인지 장마다 절반인지 다시 알 수 없어진다.
 *
 * 🔴 **나누기는 화면이 하지 않는다.** 자리마다 "0장인가"를 붙이면 한 곳이 반드시
 * 빠지고, 빠진 자리에는 NaN 이 뜬다. 그 판단은 averagePerImageBytes 한 곳이 갖는다.
 *
 * ── 왜 렌더하지 않고 원본을 읽는가 ──────────────────────────────────────
 * ShrinkDownloadDialog 는 캔버스·Blob·내려받기에 묶인 클라이언트 컴포넌트라
 * 인자만으로 "고른 사진이 실린 화면"을 만들 수 없다. 보려는 것이 글자의 순서이므로
 * 같은 폴더의 이웃(preview-object-fit.test.ts)과 같은 방법으로 원본을 읽는다.
 * ============================================================================
 */

const repoUrl = new URL("../../../../", import.meta.url);
/** CRLF 로 받아 둔 저장소에서도 표지가 맞도록 LF 로 맞춘다. */
const read = (relativePath: string) =>
  readFileSync(new URL(relativePath, repoUrl), "utf8").replace(/\r\n/g, "\n");
/** 줄바꿈·들여쓰기 차이로 시험이 깨지지 않도록 공백을 하나로 접는다. */
const flat = (source: string) => source.replace(/\s+/g, " ");
/**
 * 주석을 지운다. 이 화면은 "한 장당"이 왜 필요한지를 **주석에도** 길게 적어 두므로,
 * 글자를 그냥 세면 주석 한 줄에 시험이 거짓으로 통과한다.
 */
const code = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/.*$/gm, "$1");

const dialog = read("src/components/repair-cases/files/ShrinkDownloadDialog.tsx");
const domain = read("src/lib/domain/image-shrink.ts");
const screen = flat(code(dialog));

describe("🔴 네 자리가 한 장 기준을 앞에 세운다", () => {
  test("머리말 — 원본 한 장 평균이 먼저고 합계는 괄호 안이다", () => {
    assert.ok(
      screen.includes(
        "사진 {items.length}장 · 원본 한 장 평균 {formatBytes(originalAverage)} (합계"
      ),
      "합계만 보여 주면 「한 장당 500KB」로 정해도 총합 기준으로 읽힌다"
    );
  });

  test("예상 — 한 장당 목표가 먼저고 장수·합계가 뒤다", () => {
    assert.ok(
      screen.includes("한 장당 <strong>{perImageTarget}</strong>"),
      "이 줄의 앞머리는 「한 장에 무엇을 하는지」여야 한다"
    );
    assert.ok(
      screen.includes("· 예상 {items.length}장 합계 {formatBytes(estimated ?? 0)} (원본 합계"),
      "장수를 함께 적지 않으면 합계가 왜 그 값인지 알 수 없다"
    );
  });

  test("비율 모드 — 「장마다 적용된다」를 화면이 밝힌다", () => {
    assert.ok(
      screen.includes(
        "사진 <strong>한 장마다</strong> 원본의 이 비율로 줄입니다 — 합계를 나누는 것이 아닙니다."
      ),
      "🔴 목표 용량 쪽에는 입력칸 앞뒤에 「한 장당 … 이하」가 있지만 비율에는 그 말이 붙을 자리가 없다"
    );
  });

  test("결과 — 실제 한 장 평균이 먼저고 합계는 괄호 안이다", () => {
    assert.ok(
      screen.includes("{outcome.savedCount}장을 받았습니다 · 실제 한 장 평균"),
      "받고 난 뒤의 숫자도 같은 순서로 읽혀야 한다"
    );
    assert.ok(
      screen.includes(
        "{formatBytes(averagePerImageBytes(outcome.totalBytes, outcome.savedCount))}"
      ),
      "실제 평균은 받은 장수로 낸다 — 고른 장수가 아니다(중간에 실패하면 다르다)"
    );
    assert.ok(
      screen.includes("(합계 {formatBytes(outcome.totalBytes)})"),
      "실제 합계가 사라지면 메일에 붙일 때 전체를 알 수 없다"
    );
  });
});

describe("🔴 합계를 없애지 않았다", () => {
  test("원본 합계가 머리말과 예상 두 자리에 남아 있다", () => {
    assert.equal(
      code(dialog).match(/formatBytes\(originalTotal\)/g)?.length ?? 0,
      2,
      "🔴 「한 장 기준으로」를 읽고 합계를 걷어내면 메일에 붙일 전체 용량을 알 수 없다"
    );
  });

  test("예상 합계와 실제 합계가 그대로 있다", () => {
    assert.ok(screen.includes("{formatBytes(estimated ?? 0)}"), "예상 합계");
    assert.ok(screen.includes("{formatBytes(outcome.totalBytes)}"), "실제 합계");
  });

  test("옛 「예상 용량 …」 한 덩어리 표기로 되돌아가지 않았다", () => {
    assert.ok(
      !screen.includes("예상 용량 <strong>{formatBytes(estimated ?? 0)}</strong>"),
      "그 표기가 총합 기준으로 읽히는 원인이었다"
    );
  });
});

describe("🔴 비율과 목표 용량이 서로 다른 말을 한다", () => {
  test("비율은 「원본의 n%」다", () => {
    assert.ok(
      screen.includes("? `원본의 ${Math.round(target.ratio * 100)}%`"),
      "비율은 원본 대비라는 것이 글자에 남아야 한다"
    );
  });

  test("목표 용량은 「n KB 이하」다", () => {
    assert.ok(
      screen.includes(": `${formatBytes(target.bytes)} 이하`"),
      "🔴 목표 용량은 상한이다 — 「이하」가 빠지면 정확히 그 크기로 나오는 것처럼 읽힌다"
    );
  });

  test("「이하」는 목표 용량 쪽에만 붙는다", () => {
    assert.ok(
      !screen.includes("${Math.round(target.ratio * 100)}% 이하"),
      "비율에 「이하」를 붙이면 50%가 상한인지 목표인지 다시 흐려진다"
    );
  });

  test("두 갈래가 한 문장으로 합쳐지지 않았다", () => {
    assert.ok(
      screen.includes('target.kind === "ratio"') &&
        screen.includes("const perImageTarget ="),
      "한 문장으로 뭉뚱그리면 「50%가 합계의 절반인가」라는 오해가 그대로 돌아온다"
    );
  });
});

describe("🔴 나누기는 화면이 하지 않는다", () => {
  test("한 장 평균은 세 자리 모두 averagePerImageBytes 를 부른다", () => {
    // 🔴 2026-10-05(조각 12) — 자리가 둘에서 **셋**이 되었다. [DATA에 저장]이 「줄인 결과」
    //    한 줄을 더 내기 때문이고(받은 것과 보낸 것은 다른 일이라 줄을 나눴다), 그 줄도
    //    나누기를 화면에서 하지 않는다. 🔴 느슨해진 것이 없다 — 아래 「직접 나누는 곳이
    //    없다」가 그대로이고, 숫자가 늘면 여기서 다시 멈춘다.
    assert.equal(
      code(dialog).match(/averagePerImageBytes\(/g)?.length ?? 0,
      3,
      "머리말(원본 평균) · 내려받은 결과 · DATA 로 보낸 결과 세 자리다"
    );
  });

  test("화면 원본에 장수로 직접 나누는 곳이 없다", () => {
    assert.ok(
      !/\/\s*(items\.length|originalSizes\.length|outcome\.savedCount|savedCount)/.test(
        code(dialog)
      ),
      "🔴 자리마다 「0장인가」를 붙이면 한 곳이 반드시 빠지고, 빠진 자리에는 NaN 이 뜬다"
    );
  });

  test("0장을 막는 일은 함수가 한다 — 그래서 화면이 안 막아도 된다", () => {
    assert.equal(averagePerImageBytes(1234, 0), 0);
    assert.equal(averagePerImageBytes(0, 0), 0);
  });

  test("그 함수는 계산 쪽 파일에 있다", () => {
    assert.ok(
      domain.includes("export function averagePerImageBytes("),
      "화면이 아니라 src/lib/domain/image-shrink.ts 가 갖는다 — 시험할 수 있는 자리다"
    );
  });
});

describe("🔴 줄이는 계산은 건드리지 않았다", () => {
  /**
   * 🔴 2026-12-10 — 이 줄의 **글자가 바뀌었다**(약해진 것이 아니다).
   *
   * 「원본 용량으로」가 생기면서 화면이 묻는 것이 「목표가 몇 바이트냐」에서 「이 장을
   * 어떻게 할 거냐」로 바뀌었다 — resolveTargetBytes 를 직접 부르지 않고 planShrink 를
   * 부른다. 지키려던 것(**목표를 사진마다 따로 잰다**)은 그대로이고, 그것이 item.fileSize
   * 한 장씩 들어가는 데서 보인다. 재는 자리가 하나에서 셋으로 늘었다:
   *   ① 화면이 **한 장씩** 묻는다          ② 줄이는 쪽은 그 장의 목표로 분다
   *   ③ 그 목표를 내는 일은 여전히 resolveTargetBytes 가 한다(계산 쪽 파일)
   */
  test("목표는 여전히 사진마다 따로 잰다", () => {
    assert.ok(
      screen.includes("const plan = planShrink(target, item.fileSize);"),
      "🔴 이 줄이 「한 장 기준」의 본체다 — 표시를 고치다 여기를 건드리면 결과가 달라진다"
    );
    assert.ok(
      screen.includes("await shrinkImageBlob(source, plan.targetBytes)"),
      "🔴 줄일 때 쓰는 목표가 그 장의 목표여야 한다 — 합계나 고정값이 들어오면 안 된다"
    );
    assert.ok(
      flat(domain).includes(
        'return { kind: "encode", targetBytes: resolveTargetBytes(target, originalBytes) };'
      ),
      "🔴 사진마다 재는 일은 여전히 resolveTargetBytes 가 한다 — planShrink 가 제 셈을 따로 갖지 않는다"
    );
    // 🔴 화면이 몰래 옛 길로 돌아가지 않았다 — 두 길이 공존하면 어느 쪽이 도는지 모른다.
    assert.equal(
      code(dialog).includes("resolveTargetBytes("),
      false,
      "🔴 화면이 목표를 직접 내면 「원본 용량으로」가 그 길로 새어 다시 구워진다"
    );
  });

  test("예상은 여전히 장별 목표의 합이다", () => {
    assert.ok(
      screen.includes("const estimated = target ? estimateTotalBytes(target, originalSizes) : null;"),
      "합계를 장수로 나눠 목표를 내는 식으로 바뀌면 안 된다"
    );
  });
});

/**
 * ============================================================================
 * 🔴 갈래가 **셋**이고, 셋째는 **안 줄인다** (2026-12-10)
 * ============================================================================
 * 쓰는 분의 말: 「[비율로]/[목표 용량으로]/[원본 용량으로]를 선택하도록 해줘.
 * [목표 용량으로]를 선택했을 때, 기본 단위가 한 장당 40KB 이하로 설정되어 있도록.」
 *
 * 값으로 재는 쪽(갈래 수 · 40KB · as-is 와 encode 가 다른 길)은 계산 파일의 시험이
 * 갖는다(lib/domain/image-shrink.test.ts). 여기서는 **화면이 그 값을 쓰는가**를 본다 —
 * 계산 쪽에 40KB 를 적어 두고 화면이 제 손으로 500 을 들고 있으면 둘 다 초록이다.
 *
 * 🔴 「안 줄인다」가 화면에서 어떻게 보이는가도 함께 본다. 갈래 하나를 더하면서
 * 안내 · 진행 · 단추 · 묶음 이름을 그대로 두면 **안 줄이면서 줄였다고 적힌 화면**이
 * 되고, 그것은 받아 본 뒤에야 알게 된다.
 * ============================================================================
 */

describe("🔴 갈래 셋이 화면에 선다", () => {
  test("🔵 먼저 갈래가 셋이다 — 세는 것이 비면 아래가 전부 거저 통과한다", () => {
    assert.equal(SHRINK_MODES.length, 3);
    assert.deepEqual([...SHRINK_MODES], ["ratio", "bytes", "original"]);
  });

  test("화면이 갈래 목록을 **제 손으로 적지 않는다**", () => {
    assert.ok(screen.includes("{SHRINK_MODES.map((kind) => ("), "계산 쪽 목록을 돌려 단추를 그린다");
    assert.ok(screen.includes("{SHRINK_MODE_LABELS[kind]}"), "이름도 계산 쪽 것을 쓴다");
    // 🔴 옛 두 갈래짜리 목록이 남아 있으면 셋째가 영영 안 그려진다.
    assert.equal(
      screen.includes('(["ratio", "bytes"] as const).map'),
      false,
      "화면에 박힌 갈래 목록이 남아 있다"
    );
    assert.equal(
      screen.includes('{kind === "ratio" ? "비율로" : "목표 용량으로"}'),
      false,
      "두 갈래만 아는 이름표가 남아 있다"
    );
  });

  test("세 이름이 모두 쓰인다 — 「원본 용량으로」가 그중 하나다", () => {
    assert.equal(SHRINK_MODE_LABELS.original, "원본 용량으로");
    for (const mode of SHRINK_MODES) {
      assert.ok(SHRINK_MODE_LABELS[mode].trim().length > 0, `${mode} 의 이름이 비었다`);
    }
  });

  test("고를 수 없는 상태는 「목표 용량으로」 하나뿐이다", () => {
    // 🔴 「원본 용량으로」에는 적을 숫자가 없으므로 target 이 null 이 될 길이 없다.
    //    여기가 어긋나면 셋째 갈래에서 단추가 영영 눌리지 않는다(target === null 이면 disabled).
    assert.ok(
      screen.includes(
        'mode === "ratio" ? { kind: "ratio", ratio } : mode === "original" ? { kind: "original" } : parsedBytes === null ? null : { kind: "bytes", bytes: parsedBytes };'
      ),
      "갈래를 목표로 바꾸는 줄이 달라졌다"
    );
  });
});

describe("🔴 처음 들어 있는 목표가 한 장당 40KB 다", () => {
  test("🔵 먼저 그 상수가 40KB 다", () => {
    assert.equal(parseTargetBytes(DEFAULT_TARGET_AMOUNT, DEFAULT_TARGET_UNIT), 40 * 1024);
  });

  test("화면이 그 상수를 쓴다 — 제 손으로 숫자를 들고 있지 않다", () => {
    assert.ok(
      screen.includes("const [amount, setAmount] = useState(DEFAULT_TARGET_AMOUNT);"),
      "🔴 화면이 숫자를 직접 들면 계산 쪽 기본값을 고쳐도 칸은 안 바뀐다"
    );
    assert.ok(
      screen.includes('const [unit, setUnit] = useState<"KB" | "MB">(DEFAULT_TARGET_UNIT);'),
      "단위도 같은 자리에서 온다 — 숫자만 맞고 단위가 MB 면 40MB 다"
    );
  });

  test("옛 기본값 500KB 가 남아 있지 않다", () => {
    assert.equal(screen.includes('useState("500")'), false, "500 이 화면에 박혀 있다");
  });
});

describe("🔴 「원본 용량으로」는 **정말로 안 줄인다**", () => {
  test("★ 줄이는 함수로 아예 안 간다 — 목표를 원본 크기로 주는 식이 아니다", () => {
    assert.ok(
      screen.includes(
        'const result: ShrinkResult = plan.kind === "as-is" ? { blob: source, reachedTarget: true } : await shrinkImageBlob(source, plan.targetBytes);'
      ),
      "🔴 as-is 면 받아 온 바이트가 그대로 나간다 — shrinkImageBlob 을 부르지 않는다"
    );
  });

  test("★ 파일 이름도 원본 그대로다 — 꼬리를 붙이는 함수를 화면이 직접 부르지 않는다", () => {
    assert.ok(
      screen.includes("name: downloadFileName(item.originalFileName, label)"),
      "🔴 shrunkFileName 을 그대로 부르면 외관.png 가 외관_100pct.jpg 가 된다"
    );
    assert.equal(
      code(dialog).includes("shrunkFileName("),
      false,
      "꼬리를 붙일지 말지는 downloadFileName 한 곳이 정한다"
    );
  });

  test("★ 이름표가 **없음**으로 갈린다 — 빈 글자가 아니다", () => {
    assert.ok(
      screen.includes(
        'const shrinkLabel: string | null = target === null || target.kind === "original" ? null : target.kind === "ratio" ? ratioLabel(target.ratio) : `${amount}${unit}`;'
      ),
      "🔴 빈 글자로 두면 「꼬리가 없다」와 「아직 못 정했다」가 섞이고, 서버는 빈 글자를 막는다"
    );
  });

  test("★ [DATA에 저장]도 올릴 바이트가 없다 — 서버가 저장된 원본을 꽂는다", () => {
    /*
      🔴 2026-12-10 오후에 **글자가 한 줄 늘었다** — 그 갈래에서 「저장 중」 알림의 단계를
      곧바로 「넣는 중」으로 돌린다(줄일 것이 없으므로 「줄이는 중」을 안 지난다).
      🔴 **재는 것은 한 글자도 안 바뀌었다**: 그 갈래가 `shrunk` 를 **안 싣는다**는 사실이다.
    */
    assert.ok(
      screen.includes('if (plan.kind === "as-is" || label === null) { setSaveStage("put"); return { attachmentId: item.id }; }'),
      "🔴 원본을 받아서 그대로 되올리면 같은 바이트가 망을 두 번 오간다"
    );
  });

  test("묶음 이름이 갈린다 — 안 줄인 묶음에 「줄인사진」이 붙지 않는다", () => {
    assert.ok(
      screen.includes("saveBlobAs(createStoredZip(entries), `원본사진_${entries.length}건.zip`);"),
      "🔴 탐색기에서 본 사람이 줄인 것으로 알고 원본을 또 받는다"
    );
    assert.ok(
      screen.includes("saveBlobAs(createStoredZip(entries), `줄인사진_${entries.length}건.zip`);"),
      "줄인 쪽 이름은 그대로다 — 더한 것이지 바꾼 것이 아니다"
    );
  });
});

describe("🔴 화면 글자가 「줄인다」고 거짓말하지 않는다", () => {
  test("안내 한 줄이 갈래를 따라간다", () => {
    assert.ok(
      screen.includes("원본을 <strong>그대로</strong> 내려받습니다"),
      "🔴 「내려받는 것만 줄입니다」가 그대로 떠 있으면 받아 본 뒤에야 안 줄었다는 걸 안다"
    );
    assert.ok(
      screen.includes("서버의 원본은 그대로 두고 <strong>내려받는 것만</strong> 줄입니다."),
      "줄이는 두 갈래의 안내는 그대로다"
    );
  });

  test("고를 것이 없는 갈래에도 **무엇이 달라지는지**가 적혀 있다", () => {
    assert.ok(
      screen.includes("사진 <strong>한 장마다</strong> 저장된 원본을 그대로 받습니다"),
      "빈 자리만 두면 고른 것이 맞는지 알 수 없다"
    );
    assert.ok(
      screen.includes("파일 이름도 원본 그대로입니다."),
      "🔴 다른 두 갈래는 이름에 꼬리가 붙는데 이 갈래만 안 붙는다 — 그것을 적어 둔다"
    );
  });

  test("예상 줄이 「원본 그대로」라고 말하고 「이하」를 쓰지 않는다", () => {
    assert.ok(
      screen.includes('target.kind === "original" ? "원본 그대로"'),
      "상한이 아니라 원본 그 값이다"
    );
    assert.ok(
      screen.includes(
        '{target.kind === "original" ? "줄이지 않으므로 받는 용량이 곧 원본 용량입니다." : "목표를 넘지 않게 맞추므로 실제 결과는 이보다 작거나 같습니다."}'
      ),
      "🔴 「실제 결과는 이보다 작거나 같습니다」가 남아 있으면 안 줄인 것을 줄었다고 읽는다"
    );
  });

  test("진행과 실행 단추가 하려는 일을 말한다", () => {
    /*
      🔴 2026-12-10 — 이 두 줄의 **글자가 바뀌었다**(약해진 것이 아니다). 같은 창이
      두 가지로 쓰이게 되면서(내려받기 · 연락서 폴더에 넣기) 「받는다」가 **쓰임까지**
      따라가야 했다. 내려받기 쪽 글자는 **한 글자도 안 바뀌었고**, 그 사실을 아래
      ⑦ 블록이 **그려 보고** 다시 잰다(원본 글자가 아니라 markup 으로).
    */
    assert.ok(
      screen.includes('{mode === "original" ? purpose === "contact-folder" ? "넣는 중…" : "받는 중…" : "줄이는 중…"}'),
      "진행 글자가 쓰임을 안 따라간다"
    );
    assert.ok(
      screen.includes(
        '{mode === "original" ? isBusy ? "받는 중…" : "원본으로 내려받기" : isBusy ? "줄이는 중…" : "줄여서 내려받기"}'
      ),
      "🔴 누르는 단추가 [줄여서 내려받기]면 마지막 순간까지 줄이는 줄 안다"
    );
  });

  test("🔵 내려받기로 열면 창 이름이 그대로다 — 그 창을 여는 단추가 [줄여서 받기]다", () => {
    /*
      🔴 2026-12-10 — 「창 이름은 그대로다」를 **쓰임마다**로 뒤집었다. 이름을 바꾸면
      단추와 창이 서로 다른 이름이 되어 같은 창인지 알 수 없어진다 — 그 까닭은
      [줄여서 받기]로 여는 길에 그대로 살아 있다. 다만 [연락서에 저장]으로 열면
      **내려받지 않으므로** 「줄여서 내려받기」가 거짓말이 된다.
      🔴 그래서 글자를 원본에서 세지 않고 **그려 보고** 잰다(아래 ⑦).
    */
    assert.equal(SHRINK_DIALOG_DOWNLOAD_HEADING, "줄여서 내려받기");
    assert.ok(screen.includes("const heading ="), "머리말을 쓰임으로 가르는 자리가 없다");
    assert.ok(screen.includes("aria-label={heading}"), "창 이름과 제목이 같은 값이 아니다");
    assert.ok(screen.includes(">{heading}</h2>"), "제목이 그 값을 안 쓴다");
  });
});
