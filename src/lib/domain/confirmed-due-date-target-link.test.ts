import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  INTERNAL_TARGET_BLOCKED_BY_RECEIVED_AT_MESSAGE,
  INTERNAL_TARGET_NOT_LINKED_MESSAGE,
  resolveConfirmedDueDateTargetShape,
  resolveDueDateRowConfirmationTargetPlan,
} from "./confirmed-due-date-target-link";

/**
 * ============================================================================
 * 🔴 회차 [납기일 확정] → 수리 건 `사내 목표 완료일` — **갈림을 값으로** (2026-12-14)
 * ============================================================================
 * 쓰는 분 요구 원문: 「내자정리에서 **납기일 확정**을 누르면 수리건 상세의 **[사내
 * 목표 완료일]**도 그 확정된 날짜가 되도록 해 줘.」
 *
 * DB 에 정말 그렇게 쓰이는가는 이웃이 진짜 DB 위에서 잰다
 * (db/mutations/confirmed-due-date-target-link.integration.test.ts). 여기서는 **규칙
 * 자체**만 본다 — 언제 쓰고, 언제 멈추고, 언제 사람에게 말하는가.
 *
 * ── 🔴 이 파일이 지키는 것 ──────────────────────────────────────────────
 *  ① 🔴 **이미 값이 있어도 쓴다.** 선례 둘(출하 완료 전이 · 회차 [완료 처리])은
 *     「빈 칸에만」인데 이 조각은 **일부러 다르다**(2026-12-14 운영 실측 18건이 근거 —
 *     그 파일 머리말). 🔴 **그 「없음」을 값으로 못 박는다** — 어떤 옛 값에서도 WRITE 가
 *     나오는지 여러 날짜로 재서, 다음 사람이 이웃을 보고 그 갈래를 되살리면 깨지게 한다.
 *  ② 🔴 **`NONE` 은 「같은 날짜라서」 하나뿐**이고, 그때는 **알림도 안 뜬다**(두 칸이
 *     이미 같은데 「못 맞췄다」고 말하면 거짓말이다).
 *  ③ 🔴 **확정이 여럿이면 멈추고 말한다** — 🔵 그 앞에 **짝**이 있다: 줄이 여럿이어도
 *     확정이 하나뿐이면 가리킬 수 있으니 쓴다. 짝이 없으면 「줄이 여럿이면 무조건
 *     안 쓴다」가 그대로 통과한다.
 *  ④ 🔴 **인수일보다 이르면 안 쓴다** — 🔵 **같은 날은 통과한다**(짝).
 *  ⑤ 🔴 **차례가 뜻을 가진다** — 모양(AMBIGUOUS)이 날짜 잣대보다 **먼저**다.
 *  ⑥ 🔴 두 거절 문장이 **「확정은 됐다」로 시작한다** — 안 그러면 사람은 단추가 실패한
 *     줄 알고 다시 누른다.
 *
 * 🔴 **[확정 해제]는 이 함수에 오지 않는다** — 부르는 쪽이 확정을 찍는 갈래에서만
 * 부르므로 여기에는 그 인자가 없다. 「해제가 지우지 않는가」는 DB 쪽 이웃이 잰다.
 * ============================================================================
 */

/** 인수일 — 아래 날짜들이 전부 이 하루를 기준으로 선다. */
const RECEIVED_AT = "2026-03-10";
/** 확정한 날짜(인수일보다 뒤). */
const CONFIRMED = "2026-04-20";
/** 이미 적혀 있던 사내 목표 완료일 — CONFIRMED 와 달라야 「덮었다」가 뜻을 가진다. */
const EXISTING = "2026-04-01";

function plan(overrides: {
  confirmedDueDate?: string;
  internalTargetShipmentDate?: string | null;
  receivedAt?: string;
  lines?: readonly { confirmedCount: number }[];
} = {}) {
  return resolveDueDateRowConfirmationTargetPlan({
    confirmedDueDate: overrides.confirmedDueDate ?? CONFIRMED,
    internalTargetShipmentDate:
      overrides.internalTargetShipmentDate === undefined
        ? null
        : overrides.internalTargetShipmentDate,
    receivedAt: overrides.receivedAt ?? RECEIVED_AT,
    // 아무것도 안 넘기면 **이번 확정 하나**가 있는 모양이다(부르는 쪽이 늘 확정을 쓴
    // 뒤에 세므로, 그것이 가장 흔한 입력이다).
    lines: overrides.lines ?? [{ confirmedCount: 1 }],
  });
}

test("🔴 밑자락 점검 — 세 날짜가 서로 다른 뜻을 가진다", () => {
  // 이 못이 없으면 아래 「덮었다」·「막혔다」가 날짜를 잘못 적은 채로 통과한다.
  assert.ok(RECEIVED_AT < EXISTING && EXISTING < CONFIRMED);
  assert.notEqual(EXISTING, CONFIRMED, "「덮었다」를 가를 수 없다 — 두 날짜가 같다");
});

describe("🔴 모양 판정 — 가리킬 확정이 꼭 하나인가", () => {
  test("확정이 하나도 없으면 NO_ROW — 줄이 여럿이어도 그렇다", () => {
    // 🔴 **확정 수를 줄 수보다 먼저 본다.** 뒤집으면 아무 일도 없었던 자리마다 알림이
    //    떠, 진짜 경고가 그 소음에 묻힌다.
    assert.deepEqual(resolveConfirmedDueDateTargetShape([]), { kind: "NO_ROW" });
    assert.deepEqual(resolveConfirmedDueDateTargetShape([{ confirmedCount: 0 }]), { kind: "NO_ROW" });
    assert.deepEqual(
      resolveConfirmedDueDateTargetShape([{ confirmedCount: 0 }, { confirmedCount: 0 }]),
      { kind: "NO_ROW" }
    );
  });

  test("🔵 **짝** — 줄이 여럿이어도 확정이 하나뿐이면 SINGLE 이다", () => {
    // 🔴 이 줄이 없으면 「줄이 여럿이면 무조건 모호」인 구현이 통과한다. 분할 발주 건에서
    //    한 줄만 확정하는 모양은 운영에 실제로 있다.
    assert.deepEqual(resolveConfirmedDueDateTargetShape([{ confirmedCount: 1 }]), { kind: "SINGLE" });
    assert.deepEqual(
      resolveConfirmedDueDateTargetShape([{ confirmedCount: 1 }, { confirmedCount: 0 }]),
      { kind: "SINGLE" }
    );
  });

  test("🔴 한 줄에 확정이 둘이어도, 두 줄에 하나씩이어도 AMBIGUOUS", () => {
    // 앞은 분할 납품(한 줄에 회차가 여럿), 뒤는 분할 발주(한 건에 줄이 여럿)다.
    assert.deepEqual(resolveConfirmedDueDateTargetShape([{ confirmedCount: 2 }]), {
      kind: "AMBIGUOUS",
      lineCount: 1,
      confirmedCount: 2,
    });
    assert.deepEqual(
      resolveConfirmedDueDateTargetShape([{ confirmedCount: 1 }, { confirmedCount: 1 }]),
      { kind: "AMBIGUOUS", lineCount: 2, confirmedCount: 2 }
    );
  });
});

describe("① 🔴 이미 값이 있어도 덮는다 — 「빈 칸에만」 갈래가 없다", () => {
  test("비어 있던 칸에는 그대로 쓴다", () => {
    assert.deepEqual(plan({ internalTargetShipmentDate: null }), {
      kind: "WRITE",
      date: CONFIRMED,
    });
  });

  test("🔴 **어떤 옛 값에서도** WRITE 다 — 이르든 늦든 상관없다", () => {
    // 🔴 이 시험이 이 파일의 핵심이다. 다음 사람이 이웃 둘(출하 완료 전이 · 회차
    //    [완료 처리])을 보고 「이미 있으면 NONE」 갈래를 되살리면 여기서 깨진다.
    //    그 갈래가 살아나면 이 단추는 운영의 **모든 건**에서 아무 일도 하지 않는다
    //    (2026-12-14 실측: 확정된 18건이 전부 이미 차 있었다).
    for (const existing of [EXISTING, "2026-12-31", RECEIVED_AT, "   "]) {
      assert.deepEqual(
        plan({ internalTargetShipmentDate: existing }),
        { kind: "WRITE", date: CONFIRMED },
        `이미 적힌 값(${JSON.stringify(existing)})에서 멈췄다 — 「빈 칸에만」 규칙이 되살아났다`
      );
    }
  });
});

describe("② 🔴 NONE 은 「같은 날짜라서」 하나뿐이다", () => {
  test("두 칸이 이미 같은 날짜면 아무것도 안 하고, **알리지도 않는다**", () => {
    const result = plan({ internalTargetShipmentDate: CONFIRMED });
    assert.deepEqual(result, { kind: "NONE" });
    // 🔴 「못 맞췄다」로 읽히면 안 된다 — 두 칸은 이미 같다.
    assert.notEqual(result.kind, "NOT_LINKED");
  });

  test("공백만 적힌 값은 양쪽 다 「없음」으로 접는다", () => {
    // 화면이 그렇게 읽는다(foldBlankToNull). 한쪽만 다르게 접으면 화면에는 빈칸인데
    // 저장에는 공백이 들어가는 건이 생긴다.
    assert.deepEqual(plan({ internalTargetShipmentDate: "  " }), {
      kind: "WRITE",
      date: CONFIRMED,
    });
    assert.deepEqual(plan({ confirmedDueDate: "   " }), { kind: "NONE" });
  });

  test("🔵 셀 확정이 하나도 없으면 조용히 아무것도 안 한다 — 알림이 아니다", () => {
    // 확정을 찍은 직후라 실제로는 올 수 없는 모양이다. 그래도 이 갈래가 **알림**이 되면
    // 아무 일도 안 한 자리마다 상자가 뜬다.
    assert.deepEqual(plan({ lines: [] }), { kind: "NONE" });
    assert.deepEqual(plan({ lines: [{ confirmedCount: 0 }] }), { kind: "NONE" });
  });
});

describe("③ 🔴 확정이 여럿이면 쓰지 않고 말한다", () => {
  test("🔵 **짝** — 다른 줄이 있어도 확정이 하나면 쓴다", () => {
    assert.deepEqual(plan({ lines: [{ confirmedCount: 1 }, { confirmedCount: 0 }] }), {
      kind: "WRITE",
      date: CONFIRMED,
    });
  });

  test("🔴 확정이 둘이면 NOT_LINKED — 까닭과 글이 함께 나온다", () => {
    assert.deepEqual(plan({ lines: [{ confirmedCount: 1 }, { confirmedCount: 1 }] }), {
      kind: "NOT_LINKED",
      outcome: {
        linked: false,
        reason: "AMBIGUOUS",
        message: INTERNAL_TARGET_NOT_LINKED_MESSAGE,
      },
    });
  });

  test("🔴 **이미 같은 날짜여도** 모양을 먼저 본다 — 차례가 뜻을 가진다", () => {
    // 🔵 이웃 둘도 모양을 앞에 둔다. 「같은 날짜면 조용히」를 앞에 두면 분할 발주 건에서
    //    **두 줄이 우연히 같은 날**일 때만 알림이 사라져, 왜 어떤 건만 조용한지 설명할
    //    길이 없어진다.
    const result = plan({
      internalTargetShipmentDate: CONFIRMED,
      lines: [{ confirmedCount: 2 }],
    });
    assert.equal(result.kind, "NOT_LINKED");
  });
});

describe("④ 🔴 인수일 잣대 — 우회하지 않는다", () => {
  test("🔴 인수일보다 이른 날짜는 안 쓰고 말한다", () => {
    // 내자 납기요청일에는 인수일 잣대가 없어 이 모양이 실제로 만들어진다. 우회하면
    // 사람이 수리 건 상세에서는 적을 수 없는 날짜가 이 단추로 들어간다.
    assert.deepEqual(plan({ confirmedDueDate: "2026-03-09" }), {
      kind: "NOT_LINKED",
      outcome: {
        linked: false,
        reason: "BLOCKED_BY_RECEIVED_AT",
        message: INTERNAL_TARGET_BLOCKED_BY_RECEIVED_AT_MESSAGE,
      },
    });
  });

  test("🔵 **인수일과 같은 날은 통과한다** — 잣대는 「이르지 않으면 된다」이다", () => {
    // 🔴 짝이 없으면 「인수일보다 뒤여야 한다」로 한 칸 좁힌 구현도 위 시험을 통과한다.
    assert.deepEqual(plan({ confirmedDueDate: RECEIVED_AT }), {
      kind: "WRITE",
      date: RECEIVED_AT,
    });
  });

  test("🔴 **모양이 날짜 잣대보다 먼저다** — 둘 다 걸리면 AMBIGUOUS 라고 말한다", () => {
    // 사람이 먼저 할 일은 「어느 회차를 쓸지 정하는 것」이지 날짜를 고치는 것이 아니다.
    const result = plan({
      confirmedDueDate: "2026-03-09",
      lines: [{ confirmedCount: 1 }, { confirmedCount: 1 }],
    });
    assert.equal(result.kind, "NOT_LINKED");
    if (result.kind !== "NOT_LINKED") return;
    assert.equal(result.outcome.reason, "AMBIGUOUS");
  });
});

describe("⑤ 🔴 거절 문장 — 사람이 「조작이 실패했다」로 읽으면 안 된다", () => {
  test("두 글 다 **「납기일은 확정했습니다」**로 시작하고, 무엇이 안 됐는지 말한다", () => {
    for (const message of [
      INTERNAL_TARGET_NOT_LINKED_MESSAGE,
      INTERNAL_TARGET_BLOCKED_BY_RECEIVED_AT_MESSAGE,
    ]) {
      assert.ok(
        message.startsWith("납기일은 확정했습니다."),
        `성공한 사실을 먼저 안 말한다: ${message}`
      );
      assert.ok(message.includes("사내 목표 완료일"), `어느 칸이 안 바뀌었는지 안 말한다: ${message}`);
    }
    // 🔴 모호해서 멈춘 쪽은 **어디서 맞출지**까지 말한다 — 「안 됐다」만 적으면 사람은
    //    내자 화면에서 없는 단추를 찾는다.
    assert.ok(INTERNAL_TARGET_NOT_LINKED_MESSAGE.includes("수리 건 상세"));
    // 🔴 잣대에 걸린 쪽은 **까닭**을 말한다 — 안 적으면 고장으로 읽힌다.
    assert.ok(INTERNAL_TARGET_BLOCKED_BY_RECEIVED_AT_MESSAGE.includes("인수일"));
  });
});
