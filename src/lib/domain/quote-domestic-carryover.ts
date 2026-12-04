/**
 * ============================================================================
 * O/H 견적서가 **내자 견적서에서 물려받는 부품 줄** (2026-12-04 사용자 요청)
 * ============================================================================
 * 사용자 원문: 「일반 견적서를 작성한 다음에 OH견적서를 작성하는데, OH견적서를
 * 만들 때 일반 견적서가 만들어진게 있다면 그 견적서에서 작성했던 부품 품목과
 * 숫자, 금액이 자동으로 채워져 있도록 해줘. 이 부품들은 OH부품은 아닌거야.」
 *
 * ── 🔴 왜 필요한가 — O/H 견적서의 `1) 부품 비용` 칸이 늘 비어 있었다 ────────
 * O/H 견적서 양식에는 부품 칸이 **둘**이다 — `1) 부품 비용` 과 `2) OH 부품 비용`.
 * 뒤엣것은 O/H 템플릿에서 채워지는데(quote-intake-parts.ts), 앞엣것을 채울 길이
 * **출고 부품 하나뿐**이었다. 그런데 그 목록은 O/H 견적서에서 거의 늘 비어 있다 —
 * 「O/H 견적은 부품을 출고하기 전에 내므로」(QuoteEditForm 의 usedParts 주석).
 * 그래서 사람이 같은 건의 내자 견적서를 **옆에 띄워 놓고 손으로 옮겨 적고** 있었다.
 *
 * ── 🔴 물려받은 줄은 **O/H 부품이 아니다** ─────────────────────────────────
 * 사용자가 못 박은 그대로다. 담긴 줄은 `isOverhaulPart: false` 로 들어가 양식의
 * `1) 부품 비용` 칸으로 간다. 이 파일이 그 값을 들고 있지는 않다 — 담는 일은
 * 화면이 하고, 여기는 **무엇을 물려받을 수 있는가**만 정한다.
 *
 * ── 🔴 금액을 다시 셈하지 않는다 ───────────────────────────────────────────
 * 단가는 그 내자 견적서에 **적혀 있던 값 그대로**다. 재고 관리의 견적가를 다시
 * 물어 오지 않는다 — 사용자가 「그 견적서에서 작성했던 … 금액」이라고 했고,
 * 그 사이에 마스터 값이 바뀌었더라도 **고객에게 이미 내민 값**이 기준이다.
 * (출고 부품 줄이 재고의 견적가를 쓰는 것과 **일부러 다르다.** 저쪽은 실제로
 * 나간 물건이고, 이쪽은 이미 내민 견적이다.)
 *
 * ── 🔵 출고 부품 목록과 **겹치는 것을 지우지 않는다** ──────────────────────
 * 같은 부품이 출고 목록과 이 목록에 함께 뜰 수 있다. 한쪽을 감추지 않는 것은
 * 출고 부품과 O/H 템플릿이 이미 그렇게 굴러온 규칙 그대로다 — 두 목록은 **서로
 * 다른 근거**(실제 출고 / 이미 내민 견적)이고, 어느 쪽 값으로 청구할지는 사람이
 * 안다. 담긴 줄이 목록에서 빠지는 것은 각 목록 제 열쇠(sourceKey)로만 한다.
 * ============================================================================
 */

/** 물려받을 수 있는 부품 한 줄. */
export type QuoteDomesticCarryoverPart = {
  /**
   * 담긴 줄을 목록에서 빼는 열쇠이자 React key. 🔴 **제 이름 공간을 쓴다**
   * (`domestic:`) — 출고 부품(`issued:`) · O/H 템플릿(`ohtpl:`)과 섞이면
   * 한쪽을 담았을 때 다른 쪽이 조용히 사라진다.
   */
  sourceKey: string;
  /** 그 견적서에 **적혀 있던 글자 그대로**. 다시 짓지 않는다. */
  partNameText: string;
  quantity: number;
  /**
   * 🔴 글자다 — `0`(무상)과 「안 적음」을 가른다. 견적서 폼의 단가 칸이 DB 의
   * numeric 을 다루는 그 길(`toPriceFieldValue`)과 같은 모양이라야 이 줄만
   * 따로 셈하는 자리가 안 생긴다.
   */
  unitPrice: string | null;
  /**
   * 그 줄이 기억하고 있던 재고 부품 번호. 있으면 담긴 줄도 그 부품을 기억해
   * 상세·단가 따라가기가 손으로 고른 줄과 같게 굴러간다. 없으면 null 이다 —
   * 손으로 적은 줄이 그렇다.
   */
  inventoryPartNo: number | null;
};

/** 어느 내자 견적서에서 왔는가 + 물려받을 수 있는 줄들. */
export type QuoteDomesticCarryover = {
  quoteId: string;
  /** 화면이 「어느 장에서 왔는지」를 적는 데 쓴다 — 사람이 그 장을 열어 볼 수 있어야 한다. */
  quoteNumber: string;
  /** 견적일(YYYY-MM-DD). 같은 건에 내자가 여럿일 때 어느 장인지 가리는 값이다. */
  quoteDate: string;
  parts: QuoteDomesticCarryoverPart[];
};

/** 질의가 읽어 오는 줄 한 개. 칸 이름·타입은 `quote_items` 그대로다. */
export type DomesticQuoteItemRow = {
  lineNo: number;
  kind: "ITEM" | "NOTE";
  partNameText: string;
  quantity: number | null;
  unitPrice: string | null;
  inventoryPartNo: number | null;
};

/**
 * 내자 견적서 한 장 → 물려받을 줄들.
 *
 * 🔴 **설명 줄(NOTE)은 안 가져온다.** 사용자가 말한 것은 「부품 품목과 숫자,
 * 금액」이고, 설명 줄에는 수량도 단가도 없다(DB 의 CHECK 가 NULL 을 강제한다).
 * 설명은 그 견적서의 문맥에 붙은 글이라 다른 장으로 옮기면 말이 안 맞는다.
 *
 * 🔴 **품명이 빈 줄과 수량이 없는 줄도 안 가져온다.** 적을 이름이 없거나 셀
 * 수가 없는 줄은 담아도 저장이 거절된다 — 목록에 띄워 봤자 사람이 담고 나서야
 * 막힌다(부품 고르개가 담을 수 없는 줄을 막아 두는 그 까닭).
 * 🔵 다만 **단가가 없는 줄은 가져온다.** 품목과 수량은 그대로 쓸모가 있고,
 * 금액은 사람이 채우면 된다 — 「0 원」과 「안 적음」을 가르는 그 규칙 그대로다.
 */
export function toQuoteDomesticCarryover(
  header: { quoteId: string; quoteNumber: string; quoteDate: string },
  rows: readonly DomesticQuoteItemRow[]
): QuoteDomesticCarryover {
  const parts: QuoteDomesticCarryoverPart[] = [];
  for (const row of rows) {
    if (row.kind !== "ITEM") continue;
    const partNameText = row.partNameText.trim();
    if (partNameText === "") continue;
    if (row.quantity === null) continue;
    parts.push({
      sourceKey: `domestic:${row.lineNo}`,
      partNameText,
      quantity: row.quantity,
      unitPrice: row.unitPrice,
      inventoryPartNo: row.inventoryPartNo,
    });
  }
  return { ...header, parts };
}
