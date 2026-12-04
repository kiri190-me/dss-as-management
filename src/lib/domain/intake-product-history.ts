/**
 * A/S 접수 화면에서 **「이 장비가 전에도 왔었는가」**를 언제 묻고 어떻게 간추리는가.
 * 순수 함수만 — DOM 도 React 도 DB 도 건드리지 않는다.
 *
 * 2026-12-04 사용자 요청 — 「A/S접수를 할 때, 품명, S/N, L/N를 기입하면 그 제품의
 * 과거 이력(인수번호, 접수일, 출하일)을 간략하게 확인할 수 있도록 해줘.」
 *
 * ──────────────────────────────────────────────────────────────────────
 * 🔴🔴 「같은 장비인가」는 **여기서 정하지 않는다**
 * ──────────────────────────────────────────────────────────────────────
 * 그 판정은 이미 product-relation.ts 의 classifyProductRelation 이 한다. 수리 건
 * 상세의 「이전 수리 이력」이 그 함수로 돌고 있고, 접수 알림 메일도 같은 것을
 * 쓴다(server/services/send-intake-mail.ts). 접수 화면만 제 기준을 새로 세우면
 * **같은 물음에 세 화면이 다른 답**을 하게 되고, 그중 어느 것이 맞는지 아무도
 * 모르게 된다.
 *
 * 🔴 그래서 **L/N 은 판정에 안 쓴다.** 사용자가 세 칸을 적었지만, 그 규칙이
 * 「로트번호가 고유하다는 업무 규칙은 확인된 적이 없다」는 까닭으로 L/N 만 같은
 * 것은 같은 장비로 올려 주지 않는다(product-relation.ts 의 계단 설명). 여기서
 * L/N 을 더하면 그 보수적인 판단을 접수 화면이 혼자 뒤집는 꼴이 된다.
 *
 * ──────────────────────────────────────────────────────────────────────
 * 그래서 **품명 · S/N 둘이 차면** 묻는다
 * ──────────────────────────────────────────────────────────────────────
 * 판정이 쓰는 칸이 그 둘뿐이라, L/N 을 기다릴 까닭이 없다. 기다리면 「이미 답을
 * 낼 수 있는데 안 내는」 시간이 생기고, 담당자는 그 사이에 접수를 끝내 버린다.
 * 🔵 L/N 은 접수폼의 필수 칸이라 어차피 곧 채워진다 — 판정이 달라지지 않을 뿐이다.
 */

import type { ProductIdentity } from "./product-relation";

/** 접수 화면이 들고 있는 세 칸. 폼의 draft 에서 글자 그대로 온다. */
export type IntakeProductFields = {
  modelName: string;
  serialNumber: string;
  lotNumber: string;
};

/**
 * 지금 서버에 물어도 되는가. 🔴 **묻지 말아야 할 때 묻지 않는 것이 이 함수의 일**이다 —
 * 빈 S/N 으로 물으면 그 모델의 장비가 통째로 후보가 되고, 조회는 「같은 장비 없음」을
 * 돌려주는데 그 답이 **아직 안 친 것**인지 **정말 없는 것**인지 화면이 구별하지 못한다.
 *
 * 돌려주는 것이 참·거짓이 아니라 **물을 값 자체**인 까닭: 부르는 쪽이 trim 을 다시
 * 하지 않아도 되게 하려는 것이다. 두 곳에서 trim 하면 한쪽만 고치는 날이 온다.
 */
export function productHistoryQuestionFor(fields: IntakeProductFields): ProductIdentity | null {
  const modelName = fields.modelName.trim();
  const serialNumber = fields.serialNumber.trim();
  if (modelName === "" || serialNumber === "") return null;

  // 🔵 lotNumber 는 담아 보내되 판정에는 안 쓰인다(머리말). 담는 까닭은
  //    classifyProductRelation 이 ProductIdentity 를 통째로 받기 때문이고,
  //    그 모양을 여기서 깎으면 규칙이 바뀌는 날 이 파일도 함께 고쳐야 한다.
  const lotNumber = fields.lotNumber.trim();
  return { modelName, serialNumber, lotNumber: lotNumber === "" ? null : lotNumber };
}

/**
 * 그 물음을 가리키는 **열쇠 글자**. 물을 값이 안 되면 null(= 묻지 않는다).
 *
 * 🔴 타이핑 중에는 **먼저 보낸 물음의 답이 나중에 올 수 있다**(인수번호
 * 미리보기가 같은 함정을 날짜로 막고 있다 — IntakeFormInner). 답에 이 열쇠를
 * 달아 두고 지금 칸의 열쇠와 맞대야, 품명을 고친 순간 **옛 장비의 이력이 새
 * 장비의 것인 양** 화면에 남는 일이 없다.
 *
 * 🔵 객체가 아니라 **글자**를 돌려주는 까닭: 화면이 이것을 그대로 useEffect 의
 * 의존성에 넣는다. 객체는 그릴 때마다 새로 만들어져 한 글자도 안 바뀌어도 효과가
 * 매번 다시 돌고, 그러면 400ms 쉬기가 영영 안 끝난다.
 *
 * 🔴 칸 안에 들어갈 수 없는 글자(NUL)로 잇는다 — 「AB」+「C」와 「A」+「BC」가
 * 같은 열쇠가 되면 다른 장비의 답을 같은 물음으로 본다.
 */
export function productHistoryKeyFor(fields: IntakeProductFields): string | null {
  const identity = productHistoryQuestionFor(fields);
  if (identity === null) return null;
  return [identity.modelName, identity.serialNumber ?? "", identity.lotNumber ?? ""].join(String.fromCharCode(0));
}

/** 「간략하게」 — 한 번에 보이는 줄 수. 넘는 것은 수로만 알린다. */
export const INTAKE_PRODUCT_HISTORY_VISIBLE_LIMIT = 5;

export type IntakeProductHistoryRow = {
  id: string;
  intakeNumber: string;
  receivedAt: string;
  actualShipmentDate: string | null;
};

export type IntakeProductHistorySummary = {
  /** 화면에 그리는 줄. 많으면 잘린다. */
  visible: IntakeProductHistoryRow[];
  /** 전체 건수 — 잘린 줄까지 센다. */
  total: number;
  /** 제목 줄 글자. 0 건이면 부르는 쪽이 구역을 안 그린다. */
  title: string;
  /** 잘렸으면 그 말, 아니면 null. */
  moreNote: string | null;
  /**
   * 🔴 **지금 우리 손에 있는 건수**(출하일이 안 찍힌 것). 0 이면 null.
   * 같은 장비가 **아직 나가지도 않았는데 또 접수되는** 것은 접수 담당자가
   * 그 자리에서 알아야 할 일이다 — 보통은 중복 접수이거나 재입고다.
   */
  openNote: string | null;
};

/**
 * 받은 줄을 **최근 접수일 순**으로 간추린다. 조회가 이미 그 차례로 주지만 여기서
 * 다시 세우는 까닭은, 이 함수가 **조회를 안 믿고도 맞는 답**을 내야 시험이 값으로
 * 설 수 있기 때문이다(목록 차례가 바뀌는 날 화면이 조용히 뒤집히지 않는다).
 */
export function summarizeIntakeProductHistory(
  rows: readonly IntakeProductHistoryRow[],
  limit: number = INTAKE_PRODUCT_HISTORY_VISIBLE_LIMIT
): IntakeProductHistorySummary {
  const sorted = [...rows].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  const safeLimit = Math.max(limit, 0);
  const visible = sorted.slice(0, safeLimit);
  const hidden = sorted.length - visible.length;
  const open = sorted.filter((row) => row.actualShipmentDate === null).length;

  return {
    visible,
    total: sorted.length,
    title: `이 장비의 과거 이력 (${sorted.length}건)`,
    moreNote: hidden > 0 ? `오래된 ${hidden}건은 접었습니다` : null,
    openNote: open > 0 ? `아직 출하 안 된 건 ${open}` : null,
  };
}

/**
 * 「출하」 꼬리표 **뒤에 붙는 값**. 🔴 빈칸으로 두지 않는다 — 빈칸은 「모름」으로
 * 읽히는데 사실은 「아직 안 나갔다」다.
 *
 * 🔵 「아직 출하 안 됨」이 아니라 「아직 안 됨」인 까닭: 화면이 앞에 「출하 」를
 * 붙여 그리므로, 여기에 또 적으면 **「출하 아직 출하 안 됨」**이 된다
 * (2026-12-04 눈으로 보고 고쳤다).
 */
export function shipmentDateText(actualShipmentDate: string | null): string {
  return actualShipmentDate ?? "아직 안 됨";
}
