import { isValidIntakeNumber, normalizeIntakeNumber } from "./intake-lookup";

/**
 * ============================================================================
 * 인수번호 **여럿**의 내자 납품일 — 밖에서 읽어 가는 통로용 (2026-12-16)
 * ============================================================================
 *
 * ## 누가 쓰나
 *
 * RF 이슈관리의 [출장 일정]. 그 화면을 열 때 **인수번호가 붙은 줄들을 한 번에**
 * 물어, 내자가 완료된 건은 출장 날짜를 **그 납품일로 맞춘다**(사용자 결정
 * 2026-12-16).
 *
 * 🔴 **한 건씩 묻는 기존 통로(`/api/v1/intakes/{번호}`)로는 못 한다.** 그 화면은
 * 전체 목록을 읽으므로 줄 수만큼 왕복이 생긴다 — 수십 줄이면 수십 번이다.
 *
 * ## 🔴 「완료」와 「납품일」의 단위가 다르다
 *
 * 완료는 **내자 줄**(`domestic_orders.completed_at`)에 붙고, 납품일은 그 줄의
 * **납기요청일 회차**(`domestic_order_due_dates.delivered_date`)마다 따로 있다.
 * 그래서 「그 건의 납품일」이 하나로 정해지지 않을 수 있다:
 *
 *  · 수리 건에 살아 있는 내자 줄이 **여럿**(분할 발주)
 *  · 그 줄에 납품일이 적힌 회차가 **여럿**
 *
 * 🔴 **그럴 때는 날짜를 안 준다.** 어느 날짜가 그 출장의 날짜인지는 사람만 안다 —
 * 아무거나 주면 출장 일정이 **말없이 틀린 날로 옮겨간다**. 2026-12-15 에 내자 쪽
 * 묶기 둘이 같은 자리에서 같은 선택을 했다(domain/delivered-date-link.ts 의 AMBIGUOUS).
 */

/** 한 인수번호에 대한 답. */
export type IntakeDeliveryItem = {
  intakeNumber: string;
  /** 붙어 있는 내자 줄이 **완료**인가. 🔵 줄이 없거나 여럿이면 false 다. */
  isCompleted: boolean;
  /**
   * 그 건의 납품일 — `"YYYY-MM-DD"`. 🔴 **하나로 정해질 때만** 값이 있다.
   * 줄이 여럿이거나 납품일 회차가 여럿이면 `null` 이고, 받는 쪽은 **아무것도
   * 안 바꾼다.**
   */
  deliveredDate: string | null;
};

export type IntakeDeliveriesResponse = { items: IntakeDeliveryItem[] };

/**
 * 한 번에 물을 수 있는 번호의 수.
 *
 * 🔴 **상한을 두는 까닭**: 이 통로는 자격만 맞으면 누구나 부를 수 있고, 번호를
 * 수천 개 실어 보내면 그 한 번이 DB 를 길게 붙든다. 🔵 받는 쪽(출장 일정)은
 * 한 화면에 그만큼 띄우지 않으므로 실제로 걸릴 일이 없다 — 걸리면 **그쪽이
 * 나눠서 부르면 된다.**
 */
export const INTAKE_DELIVERIES_MAX = 200;

/**
 * 쿼리에 실려 온 글자를 **물어볼 번호 목록**으로.
 *
 * 🔵 쉼표로 가르고, 다듬고, **모양이 아닌 것과 중복을 턴다** — 받는 쪽이 빈 칸이나
 * 옛 글자를 섞어 보내도 통로가 깨지지 않는다.
 * 🔴 **모양 검사는 기존 통로와 같은 함수**를 쓴다. 여기서 따로 적으면 두 통로가
 * 다른 번호를 받아들이기 시작한다.
 */
export function parseIntakeNumbers(raw: string | null | undefined): string[] {
  const seen = new Set<string>();
  for (const piece of String(raw ?? "").split(",")) {
    const number = normalizeIntakeNumber(piece);
    if (!isValidIntakeNumber(number)) continue;
    seen.add(number);
    if (seen.size >= INTAKE_DELIVERIES_MAX) break;
  }
  return [...seen];
}

/** 질의가 돌려주는 줄 하나 — 내자 줄 하나와 그 줄의 납품일 하나. */
export type IntakeDeliveryRow = {
  intakeNumber: string;
  /** 살아 있는 내자 줄의 id. 줄이 몇인지 세는 데 쓴다. */
  domesticOrderId: string;
  /** 그 줄이 완료인가. */
  isOrderCompleted: boolean;
  /** 그 줄의 **납품일이 적힌 회차** 하나. 없으면 null 이다. */
  deliveredDate: string | null;
};

/**
 * 납작한 줄들을 인수번호마다 **한 답**으로 접는다.
 *
 * 🔴 **여기가 이 통로의 전부다.** 「하나로 정해지는가」를 판정하는 자리이고,
 * 질의는 재료만 가져온다 — 그래야 이 규칙을 DB 없이 시험할 수 있다.
 */
export function foldIntakeDeliveries(
  numbers: readonly string[],
  rows: readonly IntakeDeliveryRow[]
): IntakeDeliveryItem[] {
  const byNumber = new Map<string, IntakeDeliveryRow[]>();
  for (const row of rows) {
    const list = byNumber.get(row.intakeNumber) ?? [];
    list.push(row);
    byNumber.set(row.intakeNumber, list);
  }

  return numbers.map((intakeNumber) => {
    const list = byNumber.get(intakeNumber) ?? [];
    const orderIds = new Set(list.map((row) => row.domesticOrderId));

    // 🔴 붙은 줄이 없거나 **여럿**이면 아무 말도 안 한다 — 어느 줄이 이 출장인지
    //    사람만 안다(domain/shipment-completion-domestic-link.ts 와 같은 판단).
    if (orderIds.size !== 1) return { intakeNumber, isCompleted: false, deliveredDate: null };

    const isCompleted = list.some((row) => row.isOrderCompleted);
    // 🔴 **납품일이 적힌 회차**만 센다. 안 적힌 회차는 「아직 안 왔다」라서 세면 안 된다.
    const dates = new Set(list.map((row) => row.deliveredDate).filter((d): d is string => d !== null));
    const deliveredDate = dates.size === 1 ? [...dates][0] : null;

    return { intakeNumber, isCompleted, deliveredDate };
  });
}
