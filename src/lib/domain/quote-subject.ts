import type { QuoteKind } from "@/lib/validation/quote-input";

/**
 * ============================================================================
 * 견적서 품명(건명)을 짓는다
 * ============================================================================
 * 양식의 `D13` 에 찍히고, 본문 첫 줄(`D23`)이 `=D13` 으로 그대로 받아 쓴다.
 * 사람이 매번 손으로 치던 값이라 **모델명과 물건 번호 둘로 지어 준다**.
 *
 *     RFK300FH-AD1 WU8042 1612027 수리 件
 *     RFK300FH-AD1 WU8042 1612027 수리 件 + OH      ← OH 견적서
 *
 * ── 🔴 신고증상이 아니라 L/N · S/N 이다(사용자 결정 2026-12-03) ──────────
 * 2026-08-28 부터 2026-12-03 까지는 `모델명 + 신고증상` 이었다. 신고증상은 사람이
 * 길게 적는 칸이라 품명이 건마다 들쭉날쭉했고, 같은 물건을 두 번 고쳐도 품명이
 * 달라져 **어느 물건에 대한 견적인지**를 번호로 짚을 수 없었다. 물건 번호 둘은
 * 그 자리를 고정으로 채운다.
 *
 * ── 🔴 라벨(`L/N:` `S/N:`)은 안 붙인다 ─────────────────────────────────
 * 값만 늘어놓는다. 손으로 적던 실물이 `MBK300-JS3 WN4040 1802127 수리 견적서` 꼴이고,
 * 라벨을 다는 줄은 **양식에 따로 있다** — `D24` 의 `MODEL: …, S/N:…, L/N:…`
 * (xlsx/quote-template.ts 의 `buildProductInfoLine`). 품명에까지 라벨을 달면 같은
 * 말을 한 장에 두 번 적는 꼴이다.
 *
 * ── 🔴 차례는 L/N 다음 S/N 이다 ────────────────────────────────────────
 * 🔵 `D24` 줄은 **S/N 이 먼저**다(원본 양식의 차례라 바꾸지 않는다). 여기만
 * 다른 것이 맞다 — 품명의 차례는 사용자 결정이다.
 * 🔴 **칸 이름 그대로 놓는다.** 값이 어느 꼴인지(문자냐 숫자냐) 보고 고르지
 * 않는다 — 운영 자료에 두 칸이 서로 뒤바뀌어 들어간 줄이 섞여 있어, 꼴로 고르면
 * 그 줄들만 조용히 다르게 나온다.
 *
 * ── `수리 件` 과 ` + OH` 는 지어낸 말이 아니다 ──────────────────────────
 * 실제 발행본이 `KYOSAN 30/60kW Source RFG 수리 件 + OH` 이고, OH 양식의
 * `D13` 수식이 `내자견적서!D13 & " + OH"` 다. 표기를 그대로 따른다.
 *
 * ── 🔴 지어 주기만 하고 덮지 않는다 ────────────────────────────────────
 * 이 함수는 문자열을 만들 뿐이고, **언제 쓸지는 화면이 정한다.** 화면은 칸이
 * 비어 있을 때만 채우고, 다시 짓고 싶으면 사람이 단추를 누른다 — 인수번호를
 * 고쳐 불러올 때마다 손으로 다듬어 둔 품명이 사라지면 안 된다.
 *
 * ── 없는 조각은 통째로 뺀다 ────────────────────────────────────────────
 * 셋이 다 없으면 **빈 문자열**이다. `수리 件` 만 남은 품명은 무엇에 대한
 * 견적인지 말해 주지 않으므로, 지어 주지 않고 사람에게 맡긴다.
 * ============================================================================
 */

/** 양식의 한 칸에 들어가는 값이라 길면 안 된다. validation 의 상한과 같다. */
const MAX_SUBJECT = 200;

const REPAIR_SUFFIX = "수리 件";
/** OH 양식의 `D13` 수식(`… & " + OH"`)과 글자까지 같아야 한다. */
export const OVERHAUL_SUFFIX = " + OH";

/** 사람이 치는 칸이라 줄바꿈이 섞일 수 있다. 품명은 한 줄이라 공백으로 편다. */
function oneLine(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

export function buildQuoteSubject(input: {
  modelName: string | null | undefined;
  lotNumber: string | null | undefined;
  serialNumber: string | null | undefined;
  kind: QuoteKind;
}): string {
  const modelName = oneLine(input.modelName);
  const lotNumber = oneLine(input.lotNumber);
  const serialNumber = oneLine(input.serialNumber);

  if (modelName === "" && lotNumber === "" && serialNumber === "") return "";

  const suffix = input.kind === "OVERHAUL" ? `${REPAIR_SUFFIX}${OVERHAUL_SUFFIX}` : REPAIR_SUFFIX;
  const head = [modelName, lotNumber, serialNumber].filter((piece) => piece !== "").join(" ");
  const full = `${head} ${suffix}`;
  if (full.length <= MAX_SUBJECT) return full;

  /**
   * 넘치면 **앞쪽을 줄이고 꼬리말은 남긴다.** 꼬리말은 이 값이 무엇에 대한
   * 견적인지 말해 주는 부분이고, 잘린 자리에 `…` 를 남겨 사람이 다듬을 곳을
   * 알아보게 한다.
   *
   * 🔵 세 조각이 다 짧아 실제로는 오지 않는다 — 모델명이 비정상으로 긴 자료가
   *    들어와도 상한을 넘기지 않으려고 남겨 둔 길이다.
   */
  const suffixPart = ` ${suffix}`;
  const room = MAX_SUBJECT - suffixPart.length - 1; // 1 = "…"
  if (room <= 0) return full.slice(0, MAX_SUBJECT);
  return `${head.slice(0, room)}…${suffixPart}`;
}
