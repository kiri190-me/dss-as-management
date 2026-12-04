/**
 * ============================================================================
 * [새 견적서]의 발행번호 칸에 **다음 번호를 미리 적어 둔다** — 화면 쪽 (2026-10-06)
 * ============================================================================
 * 통로(GET /api/quotes/next-number)에 한 번 묻고, 쓸 수 있는 번호가 오면 그것을 돌려준다.
 * 폼(QuoteEditForm)은 그 값을 **빈 번호 칸의 처음 값**으로만 쓴다.
 *
 * ── 🔴 제안이지 채번이 아니다 ──────────────────────────────────────────────
 * 견적서 번호는 **사람이 손으로 적는 자유 텍스트**다(승인된 결정 —
 * vendor/dss-core/src/schema/quotes.ts 의 quoteNumber 주석 · lib/storage/quote-number-suggestion.ts
 * 머리말). 그래서 이 모듈이 돌려주는 값은 **제안**이고, 받는 쪽은 다음 셋을 지켜야 한다:
 *   · 칸을 읽기 전용으로 만들지 않는다 — 번호 칸은 여전히 자유 입력이다.
 *   · 사람이 적은 값을 덮지 않는다 — 채우는 것은 **빈 칸일 때뿐**이다(fillQuoteNumberIfEmpty).
 *   · 저장할 때 이 값과 견주어 거절하지 않는다 — 중복은 지금처럼 DB 의 부분 unique 인덱스가 막는다.
 *
 * ── 🔴 못 받아도 조용하다 ──────────────────────────────────────────────────
 * 공유폴더 설정이 없거나(`disabled`) · 느리거나 읽지 못했거나(`failed`) · 권한이 없거나 ·
 * 네트워크가 끊겼으면 **null** 이다. 던지지 않고, 사유도 돌려주지 않는다 — 부르는 쪽이 알릴
 * 것이 없기 때문이다. 번호를 못 받은 것은 사람이 할 일을 막지 않는다(손으로 적으면 된다).
 * 그래서 화면은 오류 상자를 띄우지 않고 지금까지처럼 **빈 칸**으로 둔다.
 *
 * ── 알려진 칸만 읽는다 ────────────────────────────────────────────────────
 * 응답에서 보는 것은 `status` 와 `quoteNumber` 둘뿐이다. 근거 숫자 넷(훑은 폴더 수 등)은
 * 읽지 않는다 — 화면에 쓸 데가 없다. 모양이 다르면 null 로 본다.
 *
 * 네트워크 없이 값으로 시험한다(quote-next-number.test.ts) — fetch 를 바꿔 끼울 수 있다.
 * ============================================================================
 */

/** 쓰는 것만 적은 응답 — 바꿔 끼운 fetch 도 이 셋만 주면 된다. */
type NextNumberResponse = {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
};

/** 부르는 쪽이 바꿔 끼울 수 있는 fetch(GET). */
export type QuoteNextNumberFetch = (url: string) => Promise<NextNumberResponse>;

/** 통로 — 견적서 id 가 없는 정적 주소다(아직 만들어지지 않은 장의 번호라 id 가 없다). */
export const QUOTE_NEXT_NUMBER_URL = "/api/quotes/next-number";

/**
 * 제안이 **어디서 왔는가**(2026-12-04). 곁말이 출처마다 달라야 해서 값과 함께 들고 다닌다 —
 * O/H 번호는 공유폴더가 아니라 **그 건의 내자 견적서**에서 오는데, 곁말이 하나뿐이면 화면이
 * 「공유폴더에서 읽었다」고 거짓말한다.
 */
export type QuoteNumberSuggestionSource = "SHARED_FOLDER" | "DOMESTIC_QUOTE";

export type QuoteNumberSuggestion = {
  value: string;
  source: QuoteNumberSuggestionSource;
};

/**
 * 채워 둔 번호 아래에 붙는 곁말. 🔴 **고쳐도 된다는 것을 드러내는 것이 이 줄의 일이다** —
 * 칸이 저절로 채워져 있으면 손대면 안 되는 값으로 보이기 쉽다.
 */
export const QUOTE_NUMBER_SUGGESTION_HINT_TEXT =
  "공유폴더에서 읽은 다음 번호입니다 — 그대로 쓰시거나 고치셔도 됩니다";

/** 내자 견적서 번호에서 이어 붙인 O/H 번호에 붙는 곁말(2026-12-04). */
export const OVERHAUL_QUOTE_NUMBER_HINT_TEXT =
  "이 건의 내자 견적서 번호에 -1 을 붙인 번호입니다 — 그대로 쓰시거나 고치셔도 됩니다";

/** 출처에 맞는 곁말. 🔴 화면이 if 로 가르지 않는다 — 출처가 느는 날 한 곳만 고친다. */
export function quoteNumberSuggestionHintText(source: QuoteNumberSuggestionSource): string {
  return source === "DOMESTIC_QUOTE" ? OVERHAUL_QUOTE_NUMBER_HINT_TEXT : QUOTE_NUMBER_SUGGESTION_HINT_TEXT;
}

/**
 * O/H 견적서의 발행번호 — **내자 견적서 번호에 `-1` 을 붙인다**(2026-12-04 사용자 요청:
 * 「OH견적서를 만들 때, 발행번호를 내자 견적서의 발행번호에 [-1]을 더한 발행번호로
 * 채워지도록 해줘」).
 *
 * 실제 쓰이던 번호가 그 모양이다(2026-12-04 실측) — 같은 접수 건에서
 * `DSS 2026-077` → `DSS 2026-077-1`, `DSS 2026-078` → `DSS 2026-078-1`,
 * `DSS 2026-102` → `DSS 2026-102-1`.
 *
 * 🔴 **글자를 붙일 뿐 해석하지 않는다.** 내자 번호가 이미 `-3` 으로 끝나 있어도
 * (실측 `DSS 2026-078-3` 이 그렇다) 끝자리를 올리거나 바꾸지 않고 `-1` 을 그대로
 * 붙인다 — 사용자가 말한 규칙이 그것이고, 번호는 **사람이 손으로 적는 자유 글자**라
 * (이 파일 머리말) 기계가 뜻을 짐작해 고치면 사람이 세운 체계를 덮는다. 칸은 여전히
 * 자유 입력이라 다른 번호를 쓰려면 그 자리에서 고치면 된다.
 *
 * 🔴 **중복은 여기서 막지 않는다.** 같은 번호가 이미 있으면 저장할 때 DB 의 부분 unique
 * 인덱스(quotes_quote_number_not_deleted_unique)가 거절한다 — 제안이 채번이 아니라는
 * 이 파일의 규약 그대로다.
 *
 * 앞뒤 공백을 걷어 비면 null 이다(붙일 바탕이 없다).
 */
export function overhaulQuoteNumberFrom(domesticQuoteNumber: string): string | null {
  const base = domesticQuoteNumber.trim();
  return base === "" ? null : `${base}-1`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 응답 본문에서 쓸 수 있는 번호만 꺼낸다. `ready` 가 아니거나 · 번호가 글자가 아니거나 ·
 * 앞뒤 공백을 걷어 비면 **null** 이다(그때는 칸을 비워 둔다).
 */
export function readSuggestedQuoteNumber(payload: unknown): string | null {
  if (!isRecord(payload)) return null;
  if (payload.status !== "ready") return null;
  if (typeof payload.quoteNumber !== "string") return null;
  const quoteNumber = payload.quoteNumber.trim();
  return quoteNumber === "" ? null : quoteNumber;
}

/**
 * 다음 번호를 **한 번** 묻는다. 🔴 **던지지 않는다** — 못 받으면 전부 null 이다(머리말).
 * 되풀이하지 않는다: 한 번 못 받았으면 사람이 적을 차례다.
 */
export async function fetchSuggestedQuoteNumber({
  fetchImpl = (url: string) => fetch(url),
}: { fetchImpl?: QuoteNextNumberFetch } = {}): Promise<string | null> {
  let response: NextNumberResponse;
  try {
    response = await fetchImpl(QUOTE_NEXT_NUMBER_URL);
  } catch {
    // 네트워크가 끊겼다 — 알리지 않는다(머리말).
    return null;
  }
  // 401 · 403(로그인 · 권한 · 저장 모드)도 조용히 지나간다 — 번호 칸은 비어 있으면 된다.
  if (!response.ok) return null;

  const payload = await response.json().catch(() => null);
  return readSuggestedQuoteNumber(payload);
}

/**
 * 제안을 칸에 넣을지 가른다. 넣을 값이면 새 제안을, 아니면 **지금 값 그대로**를 돌려준다.
 *
 * 🔴 **사람이 적은 값은 덮지 않는다** — 이 파일 머리말의 그 규약이다. 바꾸는 것은 둘뿐이다:
 *   · **빈 칸**(앞뒤 공백뿐인 칸도 빈 칸으로 본다 — 저장 검증·엑셀 자동 채우기와 같은 눈금)
 *   · **기계가 직전에 넣어 둔 값 그대로인 칸**(`previous`)
 *
 * 🔵 2026-12-04 에 둘째 갈래가 늘었다. 제안이 **바뀔 수 있게** 됐기 때문이다 — 종류를
 * O/H 로 바꾸거나 내자 견적서를 뒤늦게 불러오면 더 맞는 번호가 생기고, 그때 기계가 제
 * 손으로 넣어 둔 값을 제가 고치는 것은 사람의 글을 덮는 일이 아니다. 전에는 빈 칸만 보면
 * 됐다(제안이 한 번뿐이었다).
 *
 * 🔴 사람이 **우연히 옛 제안과 똑같이** 쳤다면 그 값도 바뀐다. 글자만으로는 기계가 넣은
 * 것과 사람이 친 것을 가릴 수 없고, 가리려고 「사람이 쳤는가」를 따로 들고 다니면 그 깃발이
 * 한 번 어긋나는 날 **사람의 번호가 조용히 덮인다** — 드문 쪽을 택한다.
 */
export function applyQuoteNumberSuggestion(input: {
  /** 지금 칸에 적힌 값. */
  current: string;
  /** 기계가 **직전에 넣어 둔** 제안. 아직 넣은 적이 없으면 null. */
  previous: string | null;
  /** 넣으려는 새 제안. */
  next: string;
}): string {
  if (input.current.trim() === "") return input.next;
  return input.current === input.previous ? input.next : input.current;
}
