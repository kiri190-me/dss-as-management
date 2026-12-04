"use server";

import { readSession } from "@/lib/auth/session";
import { resolveActingUserForSession } from "@/lib/auth/acting-user";
import { hasAreaAccess } from "@/lib/auth/area-guard";
import { getRepairCaseReadSource } from "@/lib/config/read-source";
import { findSameProductRepairHistory } from "@/lib/db/queries/repair-case-product-history";
import {
  productHistoryQuestionFor,
  type IntakeProductFields,
  type IntakeProductHistoryRow,
} from "@/lib/domain/intake-product-history";

/**
 * Server Action: 접수 화면에서 **이 장비가 전에도 왔었는지** 묻는다 (2026-12-04).
 *
 * 돌려주는 것은 그 장비의 지난 수리 건 — 인수번호 · 접수일 · 출하일 셋이다.
 * 읽기 전용이다 — 쓰지 않는다.
 *
 * ── 게이트는 `product-by-serial.ts` 와 **같은 순서·같은 기준**이다 ──
 * 읽기 소스 → 세션 → 승인 상태 → `repairCaseNew` 영역 접근. 그 파일을 본보기로
 * 삼은 까닭은 **쓰임새가 같기 때문**이다: 둘 다 접수 화면(`/repair-cases/new`)
 * 안에서만 불리는 읽기 전용 보조 조회이고, 그 화면은
 * `requireAreaAccessForCurrentUser("repairCaseNew")` 로 막혀 있다. 화면을 막아
 * 놓고 액션을 열어 두면 **가드를 우회해 같은 자료를 긁어 갈 수 있다.**
 *
 * 🔴 여기서 새는 것은 **「어느 고객 장비가 언제 들어왔다 언제 나갔는가」**다 —
 * S/N 을 넣어 가며 훑으면 특정 장비의 수리 주기가 그대로 드러난다. 저쪽
 * (product-by-serial)보다 더 민감하면 더 민감했지 덜하지 않다.
 *
 * 🔴 **실패를 사용자에게 알리지 않고 빈 배열로 돌려준다.** 이 조회가 안 돼도
 * 접수는 지금까지처럼 그대로 된다 — 오류 문구를 띄우면 아무 문제 없는 접수를
 * 담당자가 고장으로 오해한다. 🔵 다만 「없음」과 「못 물음」이 화면에서 같아
 * 보이면 안 되므로, **부르는 쪽이 그 둘을 구별해 그린다**(ProductRepairHistoryPanel).
 */
export async function findRepairHistoryByProductAction(
  fields: IntakeProductFields
): Promise<IntakeProductHistoryRow[] | null> {
  // 🔴 물을 값이 안 되면 **묻지 않는다** — 빈 S/N 으로 물으면 그 모델의 장비가
  //    통째로 후보가 된다. 판정 자체는 도메인이 한다(한 벌만 있다).
  const identity = productHistoryQuestionFor(fields);
  if (identity === null) return [];

  // 🔵 못 물은 것은 **null** 이다 — 빈 배열(「전에 온 적 없다」)과 다른 사실이다.
  if (getRepairCaseReadSource() !== "database") return null;

  const session = await readSession();
  if (!session) return null;

  const actingUser = await resolveActingUserForSession(session);
  if (!actingUser || actingUser.approvalStatus !== "APPROVED") return null;

  if (!(await hasAreaAccess("repairCaseNew", actingUser))) return null;

  try {
    return await findSameProductRepairHistory(identity);
  } catch {
    // 조회가 실패해도 접수는 그대로 되어야 한다.
    return null;
  }
}
