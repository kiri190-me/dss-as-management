/**
 * ============================================================================
 * 출하 완료 → 내자 정리의 **[완료]** (2026-12-16)
 * ============================================================================
 *
 * ## 무엇을 고치는가
 *
 * 내자 정리에서 [완료 처리]를 누르면 붙어 있는 수리 건이 **출하 완료까지** 따라
 * 간다(2026-10-18, server/services/complete-domestic-order.ts). 그런데 **반대
 * 방향이 없었다** — 수리 건 상세에서 [출하 완료]를 눌러도 내자 줄은 그대로라,
 * 사람이 저쪽에 가서 한 번 더 눌러야 했다. 두 곳이 어긋나는 바로 그 모양이다
 * (2026-12-16 사용자 요구).
 *
 * ## 🔴 고리가 생기지 않는 까닭
 *
 * 저쪽 서비스에는 **「그 건이 이미 출하 완료 단계면 건너뛴다」** 갈래가 이미
 * 있다(그 파일의 갈래 2). 그래서 이쪽이 내자를 완료해도 저쪽이 다시 수리 건을
 * 밀지 않는다. 🔵 그래도 이 묶기는 **서비스를 거치지 않고** 전이와 **같은
 * 트랜잭션 안에서** 줄을 직접 고친다 — 고리를 돌 길 자체를 안 만든다.
 *
 * ## 🔴 줄이 여럿이면 손대지 않는다 (사용자 결정 2026-12-16)
 *
 * 한 수리 건에 내자 줄이 둘 이상이면(분할 발주) **어느 줄이 끝난 것인지 사람만
 * 안다.** 전부 완료로 찍으면 아직 안 나간 줄까지 끝난 것이 되고, 그 자료는
 * 되돌리기 전에는 아무도 틀렸다는 것을 모른다.
 *
 * 🔵 2026-12-15 운영 실측에서 **분할 발주는 0건**이었다 — 지금은 이 갈래를 탈
 * 건이 없고, **그런 건이 생기는 날** 비로소 갈린다.
 * 🔴 그때 사람에게 **읽어야 닫히는 알림**으로 알린다(어제 [납기일 확정]과 같은
 * 처신 — domain/confirmed-due-date-target-link.ts).
 */

/** 이 묶기가 손대지 못한 까닭. 화면이 사람에게 그대로 말한다. */
export type DomesticCompletionNotLinkedReason = "AMBIGUOUS";

export type DomesticCompletionLinkOutcome = {
  linked: false;
  reason: DomesticCompletionNotLinkedReason;
  message: string;
};

export type DomesticCompletionPlan =
  /** 할 일이 없다 — 붙은 줄이 없거나, 그 줄이 이미 완료다. */
  | { kind: "NONE" }
  /** 손댈 수 있었는데 **일부러 안 한다**. 사람에게 알린다. */
  | { kind: "NOT_LINKED"; outcome: DomesticCompletionLinkOutcome }
  /** 그 줄을 완료로 찍는다. */
  | { kind: "WRITE"; domesticOrderId: string };

export const DOMESTIC_COMPLETION_AMBIGUOUS_MESSAGE =
  "출하 완료했습니다. 다만 이 수리 건에는 내자 줄이 여럿이라 어느 줄이 끝난 것인지 알 수 없어, 내자 정리의 [완료]는 그대로 두었습니다 — 내자 정리에서 직접 완료해 주세요.";

/** 판정에 필요한 줄 하나의 모양. 🔵 삭제된 줄은 부르는 쪽이 이미 걸렀다. */
export type DomesticOrderLineForCompletion = {
  id: string;
  /** 이미 완료된 줄인가. `null` 이면 아직이다. */
  completedAt: Date | null;
};

/**
 * 출하 완료가 내자 줄에 **무엇을 할지** 정한다.
 *
 * 🔴 **「이미 완료」를 NONE 으로 본다** — 알릴 것이 없다. 저쪽에서 [완료 처리]를
 * 눌러 이쪽이 따라온 경우가 바로 그 모양이고(그 길이 수리 건을 먼저 민다),
 * 거기서 「못 했습니다」가 뜨면 사람이 한 일이 실패한 것처럼 보인다.
 */
export function resolveShipmentCompletionDomesticPlan(input: {
  lines: readonly DomesticOrderLineForCompletion[];
}): DomesticCompletionPlan {
  if (input.lines.length === 0) return { kind: "NONE" };

  // 🔴 **줄 수를 먼저 본다.** 「아직 안 끝난 줄이 하나뿐인가」로 세면, 둘 중
  //    하나가 이미 완료인 분할 발주에서 남은 하나를 **말없이** 완료로 찍는다 —
  //    그것이야말로 사람만 아는 자리다.
  if (input.lines.length > 1) {
    return {
      kind: "NOT_LINKED",
      outcome: {
        linked: false,
        reason: "AMBIGUOUS",
        message: DOMESTIC_COMPLETION_AMBIGUOUS_MESSAGE,
      },
    };
  }

  const only = input.lines[0];
  if (only.completedAt !== null) return { kind: "NONE" };
  return { kind: "WRITE", domesticOrderId: only.id };
}
