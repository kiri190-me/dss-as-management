import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../client";
import { domesticOrderDueDates, domesticOrders, repairCases } from "../schema";
import type { IntakeDeliveryRow } from "@/lib/api/intake-deliveries";

/**
 * ============================================================================
 * 인수번호 여럿 → **그 건의 내자 줄과 납품일** (2026-12-16)
 * ============================================================================
 * 판정(「하나로 정해지는가」)은 `lib/api/intake-deliveries.ts` 의
 * `foldIntakeDeliveries` 가 한다. 여기는 **재료만** 가져온다.
 *
 * ## 🔴 조인으로 가져와 코드에서 센다
 *
 * 상관 서브질의로 세지 않는다. 표가 하나뿐인 drizzle 질의에서 `sql` 템플릿 안의
 * 바깥 칼럼은 **표 이름 없이 구워져 안쪽 표로 풀리고**, 그러면 조건이 언제나
 * 거짓이라 **오류 없이 0 을 센다**(2026-12-14 에 운영 코드 두 자리가 그 꼴이었다).
 * 🔵 조인이 있는 질의는 drizzle 이 칼럼마다 표 이름을 붙여 준다.
 *
 * ## 🔴 휴지통은 빼고, 납품일이 **안 적힌 회차도** 가져온다
 *
 * · 지워진 수리 건·내자 줄은 없는 것과 같다(이웃 통로와 같은 규칙).
 * · 🔴 납품일이 **빈 회차까지** 가져오는 까닭: 접는 쪽이 「줄이 몇인가」를 세는데,
 *   납품일이 있는 회차만 가져오면 **납품일이 하나도 없는 줄이 통째로 사라져**
 *   분할 발주가 「줄 하나」로 읽힌다. 🔵 그래서 `leftJoin` 이고, 세는 쪽이
 *   `deliveredDate !== null` 로 거른다.
 */
export async function findIntakeDeliveries(
  intakeNumbers: readonly string[]
): Promise<IntakeDeliveryRow[]> {
  if (intakeNumbers.length === 0) return [];

  const rows = await db
    .select({
      intakeNumber: repairCases.intakeNumber,
      domesticOrderId: domesticOrders.id,
      completedAt: domesticOrders.completedAt,
      deliveredDate: domesticOrderDueDates.deliveredDate,
    })
    .from(repairCases)
    .innerJoin(
      domesticOrders,
      and(eq(domesticOrders.repairCaseId, repairCases.id), eq(domesticOrders.isDeleted, false))
    )
    .leftJoin(
      domesticOrderDueDates,
      eq(domesticOrderDueDates.domesticOrderId, domesticOrders.id)
    )
    .where(
      and(
        inArray(repairCases.intakeNumber, [...intakeNumbers]),
        eq(repairCases.isDeleted, false)
      )
    );

  return rows.map((row) => ({
    intakeNumber: row.intakeNumber,
    domesticOrderId: row.domesticOrderId,
    isOrderCompleted: row.completedAt !== null,
    deliveredDate: row.deliveredDate,
  }));
}

