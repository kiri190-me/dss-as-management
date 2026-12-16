import { NextResponse, type NextRequest } from "next/server";

import {
  foldIntakeDeliveries,
  parseIntakeNumbers,
} from "@/lib/api/intake-deliveries";
import { NO_STORE, checkSharedApiToken } from "@/lib/api/shared-token";
import { findIntakeDeliveries } from "@/lib/db/queries/external-intake-deliveries";

/**
 * ============================================================================
 * GET /api/v1/intakes/deliveries?numbers=A,B,C — 인수번호 **여럿**의 내자 납품일
 * ============================================================================
 * 부르는 쪽: RF 이슈관리(`dss-trouble/tools/intake-deliveries.js`). [출장 일정]
 * 화면을 열 때 인수번호가 붙은 줄들을 **한 번에** 물어, 내자가 완료된 건은 출장
 * 날짜를 그 납품일로 맞춘다(사용자 결정 2026-12-16).
 *
 *   200  { items: [ { intakeNumber, isCompleted, deliveredDate } ] }
 *   401  { error: "unauthorized" }  토큰이 없거나 틀림
 *   503  { error: "api_closed" }    A/S 에 토큰이 설정되지 않음
 *
 * 🔴 **400 이 없다.** 모양이 아닌 번호는 거절하지 않고 **그냥 빠진다**
 * (`parseIntakeNumbers`). 받는 쪽은 옛 줄의 빈 칸이나 손으로 적은 글자를 섞어
 * 보낼 수 있는데, 그 한 줄 때문에 화면 전체가 못 맞춰지면 안 된다.
 *
 * 🔴 **못 찾은 번호도 줄이 온다** — `isCompleted: false, deliveredDate: null`.
 * 받는 쪽이 「답이 없다」와 「아직 안 끝났다」를 가르지 않아도 되게 한다.
 *
 * 🔵 **경로가 `[number]` 보다 먼저 잡힌다** — Next 는 고정 구간을 동적 구간보다
 * 앞에 둔다. 그래서 `deliveries` 가 인수번호로 읽히는 일은 없다.
 *
 * 설명서: `API_FOR_INTERNAL_SYSTEMS.md`.
 * ============================================================================
 */
export async function GET(request: NextRequest) {
  // 🔴 문지기가 맨 먼저다. 막히면 DB 를 두드리지 않는다.
  const denied = checkSharedApiToken(request);
  if (denied) return denied;

  const numbers = parseIntakeNumbers(request.nextUrl.searchParams.get("numbers"));
  if (numbers.length === 0) {
    return NextResponse.json({ items: [] }, { headers: NO_STORE });
  }

  const rows = await findIntakeDeliveries(numbers);
  return NextResponse.json(
    { items: foldIntakeDeliveries(numbers, rows) },
    { headers: NO_STORE }
  );
}

