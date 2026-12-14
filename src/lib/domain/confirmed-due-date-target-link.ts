import { foldBlankToNull } from "./domestic-order-list";
import { isNotEarlierThan } from "./local/validation";

/**
 * ============================================================================
 * 🔴 회차 [납기일 확정] → 수리 건 `사내 목표 완료일` (2026-12-14)
 * ============================================================================
 * 쓰는 분 요구 원문: 「내자정리에서 **납기일 확정**을 누르면 수리건 상세의 **[사내
 * 목표 완료일]**도 그 확정된 날짜가 되도록 해 줘.」
 *
 * DB 도 React 도 여기 들어오지 않는다. 이웃 둘(requested-due-date-link.ts ·
 * delivered-date-link.ts)과 **같은 자리의 같은 모양**인 파일이고, 같은 까닭으로 순수
 * 함수만 둔다 — 판정이 저장 통로 안에 들어가면 그 칸을 찍는 길이 하나 더 생기는 날
 * 규칙이 두 벌이 되고, 그때부터 **어느 단추로 눌렀느냐에 따라** 날짜가 들어가기도
 * 안 들어가기도 한다.
 *
 * 저장 구조는 각자 자기 자리다:
 *
 *   내자 정리 `납기일 확정`     ← domestic_order_due_dates.confirmed_at / _by
 *                                 (납기요청일 **행마다 하나**)
 *   수리 건  `사내 목표 완료일` ← repair_cases.internal_target_shipment_date (**하나**)
 *
 * 🔴 **칸 이름은 `internal_target_shipment_date` 인데 사람이 읽는 글자는 「사내 목표
 * 완료일」이다** — 2026-11-03 에 화면 글자만 바꿨고 열쇠는 그대로 두었다(바꾸면
 * 시스템끼리 같은 것을 맞대 볼 수가 없다. domain/customer-portal-target-date-note.ts 가
 * 같은 사실을 같은 까닭으로 적고 있다). 이 파일의 이름과 타입이 `target` 인 것도,
 * 글에 「사내 목표 완료일」이라 적는 것도 그 때문이다.
 *
 * ── 🔴 **이미 적힌 값을 덮는다 — 선례 둘과 일부러 다르다** ────────────────
 * 이웃의 「단추를 누르면 자동으로 날짜를 찍는」 갈래 둘은 **빈 칸에만** 쓴다:
 *
 *   · delivered-date-link.ts 의 `trigger === "SHIPMENT_COMPLETED"`(출하 완료 전이)
 *   · 같은 파일의 resolveDueDateRowCompletionDeliveredPlan(회차 [완료 처리] → 납품일)
 *
 * 둘의 까닭은 하나다 — 그 칸에 사람이 적어 둔 날짜는 「실제로 보낸 날」이라 **일어난
 * 사실의 기록**이고, 자동 처리가 덮으면 그 사실이 오류도 되돌릴 옛 값도 없이 사라진다.
 *
 * 🔴 **여기서는 그 규칙이 뒤집힌다. 어긋난 것이 아니라 2026-12-14 에 운영 숫자를 보고
 * 고른 것이다**: 그날 실측에서 **납기일이 확정된 수리 건 18건이 전부 이미 사내 목표
 * 완료일이 차 있었다.** 「비어 있을 때만 쓴다」로 두면 이 단추는 **한 건에서도 안
 * 돈다** — 오류도 알림도 없이 아무 일이 안 일어나고, 누른 사람만 「왜 안 바뀌지」
 * 하게 된다. 쓰는 분이 그 숫자를 보고 **덮어쓰기**를 골랐다.
 *
 * 🔴 **그래서 「이미 값이 있으면 NONE」 갈래가 이 파일에 없다. 빠뜨린 것이 아니다.**
 * 다음에 이 파일을 여는 사람이 이웃 둘을 보고 그 갈래를 **되살리지 마라** — 되살리는
 * 순간 이 단추는 운영의 모든 건에서 아무 일도 하지 않는다.
 *
 * 🔵 **덮어도 잃는 것이 적은 까닭**: 사내 목표 완료일은 「우리가 잡아 둔 날」이라
 * 납품일·출하일처럼 **일어난 사실**이 아니다. 다시 잡는 일이 정상이고, 그 다시 잡음을
 * 사람이 **직접 누른 단추**로 말한 자리가 바로 [납기일 확정]이다. 🔵 되돌리는 길도
 * 막히지 않는다 — 수리 건 상세의 그 칸은 여전히 사람이 손으로 고친다.
 *
 * ── 🔴 멈추는 자리 셋 ───────────────────────────────────────────────────
 *  ① 🔴 **확정을 푸는 쪽은 안 묶는다.** [확정 해제]를 눌러도 사내 목표 완료일은
 *     **그대로 둔다** — 지우면 사람이 원래 쓰던 값까지 함께 사라지고, 그 값은 확정과
 *     상관없이 그 건의 일정이었다. 그래서 부르는 쪽이 **확정을 찍을 때만** 이 함수를
 *     부른다(해제 갈래에서는 아예 묻지 않는다). 이웃의 「지우는 쪽은 안 묶는다」와
 *     같은 자리에 같은 까닭으로 선다(delivered-date-link.ts 머리말 ②).
 *     🔴 **그 결과 「확정은 풀렸는데 목표 완료일은 남은」 건이 생긴다 — 고장이 아니라
 *     정한 것이다.** 바꾸고 싶으면 수리 건 상세에서 사람이 고친다.
 *  ② 🔴 **어느 날짜인지 말할 수 없으면 멈추고 사람에게 알린다.** 한 수리 건에 **확정된
 *     회차가 여럿**이면(분할 발주로 줄이 여럿 · 분할 납품으로 한 줄에 회차가 여럿)
 *     어느 날짜가 목표인지는 사람만 안다. 조용히 건너뛰지 않는다 — 확정은 됐고 목표
 *     완료일만 안 바뀌었다는 사실을 글로 올려 보낸다.
 *  ③ 🔴 **인수일보다 이른 날짜는 밀어 넣지 않는다**(아래 잣대 절).
 *
 * ── 🔴 방향 하나에만 있는 잣대 ──────────────────────────────────────────
 * 수리 건의 사내 목표 완료일에는 **인수일보다 이를 수 없다**는 잣대가 걸려 있고
 * (mutations/repair-cases.ts 의 「사내 목표 완료일은 인수일보다 이전일 수 없습니다.」 —
 * 날짜 넷이 같이 쓴다), 내자 납기요청일에는 그런 잣대가 **없다**
 * (validation/domestic-order-input.ts 에 인수일이라는 말이 한 번도 안 나온다). 그래서
 * **확정한 날짜가 인수일보다 이른 줄이 실제로 있을 수 있다**(늦게 접수한 건·과거 건을
 * 옮겨 적은 줄). 🔴 우회하지 않는다 — 확정은 그대로 두고 수리 건 쪽만 안 바꾼 뒤
 * 사람에게 말한다. 우회하면 사람이 수리 건 상세에서는 적을 수 없는 날짜가 이 단추를
 * 거쳐 들어간다. 잣대 자체는 베껴 적지 않고 저쪽이 부르는 함수를 그대로 부른다
 * (isNotEarlierThan). 이웃 둘이 같은 자리에서 같은 선택을 했다.
 *
 * ── 🔵 **고객사에 나가는 줄이 늘 수 있다** ──────────────────────────────
 * 2026-12-14 에 배포된 「고객 안내 현황」은 네 상태(수리 대기·수리 중·수리 완료·
 * 출하대기)의 줄에 **사내 목표 완료일**을 비고로 함께 내보낸다
 * (domain/customer-portal-target-date-note.ts). 그 칸이 비어 있던 건에는 지금까지 그
 * 줄이 안 붙었는데, 이 단추가 칸을 채우면 **그 건부터 붙는다.** 🔵 그 코드는 한 글자도
 * 안 건드렸다 — 같은 칸을 읽을 뿐이고, 양식마다 끄고 켜는 스위치도 그대로다.
 *
 * 🔵 **종 둘도 같은 칸을 본다.** 「사내 목표 완료일을 등록해 주세요」는 칸이 차면
 * 빠지고(notifications.ts 의 needsInternalTargetShipmentDate), 「납기 역전」은 적힌
 * 날짜가 고객 요청 납기일보다 **늦으면** 새로 뜬다(due-date-inversion.ts). 둘 다 **그
 * 칸의 뜻 그대로**라 막지 않는다 — 막으면 칸은 찼는데 경보만 옛 상태로 남는다.
 * ============================================================================
 */

/**
 * 묶음이 **어느 날짜를 가리키는지 말할 수 있는 모양인가.**
 *
 * 보는 것은 **확정된 회차의 수**뿐이다 — 날짜 값도, 어느 줄의 것인지도 보지 않는다.
 * 「목표로 삼을 날짜가 꼭 하나인가」만이 물음이기 때문이다.
 *
 * 🔴 **세는 것이 이웃 둘과 또 다르다.** 납기요청일 쪽은 날짜 행 수를(resolve
 * RequestedDueDateLinkShape), 납품일 쪽은 납품 기록이 있는 행 수를
 * (resolveDeliveredLinkShape), 이쪽은 **확정된 행 수**를 센다. 한 줄에 납기요청일이
 * 셋인데 확정은 아직 하나뿐이면 그 하나는 가리킬 수 있다 — 적혀만 있고 확정되지 않은
 * 회차는 아무것도 주장하지 않는다. 숫자만 받는 함수라 돌려 쓸 수는 있지만 그러면
 * 타입 이름이 거짓말을 하게 되므로 따로 둔다(납품일 쪽이 같은 자리에서 같은 판단).
 */
export type ConfirmedDueDateTargetLine = { confirmedCount: number };

export type ConfirmedDueDateTargetShape =
  /** 확정된 회차가 하나도 없다. */
  | { kind: "NO_ROW" }
  /** 통틀어 확정이 하나. 가리킬 것이 분명하다. */
  | { kind: "SINGLE" }
  /** 줄이 여럿이거나 한 줄에 확정이 여럿이다. 사람만 안다. */
  | { kind: "AMBIGUOUS"; lineCount: number; confirmedCount: number };

export function resolveConfirmedDueDateTargetShape(
  lines: readonly ConfirmedDueDateTargetLine[]
): ConfirmedDueDateTargetShape {
  const confirmedCount = lines.reduce((sum, line) => sum + line.confirmedCount, 0);
  // 🔴 **확정 수를 줄 수보다 먼저 본다.** 줄이 여럿이어도 확정이 하나도 없으면 고를
  // 것이 없으니 「여럿이라 못 맞췄다」가 아니다 — 차례를 뒤집으면 아무 일도 없었던
  // 자리마다 알림이 떠, 진짜 경고가 그 소음에 묻힌다(이웃 둘과 같은 까닭).
  if (confirmedCount === 0) return { kind: "NO_ROW" };
  // 확정을 가진 줄이 둘 이상이면 그것만으로 모호하다. 줄 수가 아니라 **확정을 가진
  // 줄 수**를 세는 것이 요점이다 — 같은 건에 붙은 다른 줄이 확정 없이 있는 것은 아무
  // 문제도 아니다(분할 발주에서 한 줄만 확정한 모양이 실제로 운영에 있다).
  const linesWithConfirmed = lines.filter((line) => line.confirmedCount > 0).length;
  if (linesWithConfirmed > 1 || confirmedCount > 1) {
    return { kind: "AMBIGUOUS", lineCount: linesWithConfirmed, confirmedCount };
  }
  return { kind: "SINGLE" };
}

/**
 * 묶지 못한 까닭 — **화면에 그대로 뜨는 글이다.**
 *
 * 「안 됐다」만 말하고 무엇이 안 됐는지 안 말하면, 사람은 확정 자체가 실패한 줄 안다
 * (실제로는 확정은 찍혔다). 그래서 두 글 다 「납기일은 확정했습니다」로 시작한다 —
 * 이웃 둘의 거절 문장이 「…은 저장했습니다」로 여는 것과 같은 규율이다.
 */
const AMBIGUOUS_REASON =
  "이 수리 건에는 납기일을 확정한 회차가 여럿입니다. 어느 날짜를 사내 목표 완료일로 삼아야 하는지는 사람만 알 수 있습니다.";

/** 확정은 됐는데 **수리 건의 사내 목표 완료일이 못 따라갔다.** */
export const INTERNAL_TARGET_NOT_LINKED_MESSAGE =
  `납기일은 확정했습니다. 다만 ${AMBIGUOUS_REASON} ` +
  `수리 건의 사내 목표 완료일은 그대로 두었으니, 수리 건 상세에서 직접 맞춰 주세요.`;

/**
 * 확정한 날짜가 **인수일보다 일러** 수리 건에 넣지 못했다.
 *
 * 🔴 여기서만 쓰는 잣대가 아니라 수리 건 저장이 날짜 넷에 똑같이 거는 잣대다.
 * 우회하면 사람이 수리 건 상세에서는 적을 수 없는 날짜가 이 단추를 거쳐 들어간다.
 */
export const INTERNAL_TARGET_BLOCKED_BY_RECEIVED_AT_MESSAGE =
  "납기일은 확정했습니다. 다만 그 날짜가 수리 건의 인수일보다 일러 " +
  "사내 목표 완료일에는 반영하지 못했습니다(인수일보다 이른 날짜는 적을 수 없습니다).";

/**
 * 이번 확정이 **수리 건의 사내 목표 완료일까지 맞췄는가.** mutation 의 성공 결과에
 * 실려 서버 액션을 그대로 지나 화면까지 간다.
 *
 * 🔴 `linked: false` 를 **조용히 버리지 마라.** 그때 사람이 보고 있는 화면은
 * 「확정했습니다」만 떠 있고, 수리 건 쪽은 옛 날짜 그대로다.
 */
export type ConfirmedDueDateTargetOutcome =
  | { linked: true }
  | {
      linked: false;
      reason: "AMBIGUOUS" | "BLOCKED_BY_RECEIVED_AT";
      message: string;
    };

/** 무엇을 할 것인가 — 부르는 쪽(mutation)이 이 값만 보고 움직인다. */
export type ConfirmedDueDateTargetPlan =
  | { kind: "NONE" }
  | { kind: "WRITE"; date: string }
  | { kind: "NOT_LINKED"; outcome: Extract<ConfirmedDueDateTargetOutcome, { linked: false }> };

function notLinked(
  reason: "AMBIGUOUS" | "BLOCKED_BY_RECEIVED_AT",
  message: string
): ConfirmedDueDateTargetPlan {
  return { kind: "NOT_LINKED", outcome: { linked: false, reason, message } };
}

/**
 * **회차 [납기일 확정] → 수리 건의 사내 목표 완료일** — 그 확정이 저 칸에 무엇을
 * 쓰는가.
 *
 * 🔴 **해제는 이 함수에 오지 않는다**(머리말 ①). 부르는 쪽이 확정을 찍는 갈래에서만
 * 부르므로, 여기에 「푸는 중인가」를 받는 인자가 없다 — 받게 해 두면 언젠가 해제도
 * 이 길로 들어오고, 그날 사람이 쓰던 날짜가 단추 하나로 사라진다.
 *
 * 🔴 **`NONE` 은 「같은 날짜라서」 하나뿐이다. 「이미 값이 있어서」가 아니다**(머리말의
 * 덮어쓰기 절). 두 뜻을 섞어 읽지 마라 — 섞는 순간 이 기능은 운영에서 멈춘다.
 *
 * 차례가 뜻을 가진다:
 *  · **모양 먼저**(AMBIGUOUS) — 확정이 여럿인 건에서는 날짜를 견주기 전에 멈춘다.
 *    이웃 둘도 모양을 앞에 둔다.
 *  · **그다음이 「같은 날짜인가」** — 같으면 쓸 것이 없고, 그때는 **알리지도 않는다**.
 *    두 칸이 이미 같은데 「못 맞췄다」고 말하면 거짓말이다.
 *  · **마지막이 인수일 잣대** — 같은 날은 통과한다(isNotEarlierThan).
 */
export function resolveDueDateRowConfirmationTargetPlan(input: {
  /** 방금 확정한 그 회차의 납기일("YYYY-MM-DD"). */
  confirmedDueDate: string;
  /**
   * 그 수리 건에 **지금 적혀 있는** 사내 목표 완료일. 🔴 **값이 있다고 멈추지
   * 않는다** — 받는 까닭은 「같은 날짜인가」를 가르기 위해서다(위 NONE 절).
   */
  internalTargetShipmentDate: string | null;
  /** 그 수리 건의 인수일. 잣대는 저쪽 저장과 같은 함수로 잰다. */
  receivedAt: string;
  /**
   * 그 수리 건에 붙은 **살아 있는** 내자 줄 전부와, 줄마다 **확정된 회차의 수**.
   * 🔴 **이번 확정까지 센 뒤의 수**다 — 「확정하고 나면 이 건에 확정이 몇인가」가
   * 물음이기 때문이다.
   */
  lines: readonly ConfirmedDueDateTargetLine[];
}): ConfirmedDueDateTargetPlan {
  // 공백만 적힌 값은 없는 것으로 접는다 — 화면이 그렇게 읽기 때문이다(이웃 둘과 같은
  // 함수). 🔵 `due_date` 는 NOT NULL 인 `date` 칼럼이라 여기 걸릴 일이 거의 없지만,
  // 접는 자리를 빼 두면 그 가정이 깨지는 날 빈 날짜가 수리 건에 써진다.
  const date = foldBlankToNull(input.confirmedDueDate);
  if (date === null) return { kind: "NONE" };

  const shape = resolveConfirmedDueDateTargetShape(input.lines);
  // 🔴 여기 오는 것은 **확정을 찍은 직후**라 NO_ROW 일 수가 없다. 그래도 가지를 두는
  //    까닭은, 「셀 수 없었다」를 **AMBIGUOUS 로 읽으면 아무 일도 안 한 자리마다 알림이
  //    뜨기** 때문이다 — 조용히 아무것도 안 하는 쪽이 맞다.
  if (shape.kind === "NO_ROW") return { kind: "NONE" };
  if (shape.kind === "AMBIGUOUS") {
    return notLinked("AMBIGUOUS", INTERNAL_TARGET_NOT_LINKED_MESSAGE);
  }

  if (foldBlankToNull(input.internalTargetShipmentDate) === date) return { kind: "NONE" };
  if (!isNotEarlierThan(date, input.receivedAt)) {
    return notLinked("BLOCKED_BY_RECEIVED_AT", INTERNAL_TARGET_BLOCKED_BY_RECEIVED_AT_MESSAGE);
  }
  return { kind: "WRITE", date };
}
