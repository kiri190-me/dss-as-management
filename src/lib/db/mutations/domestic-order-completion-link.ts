import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../client";
import { domesticOrders } from "../schema";
import {
  resolveShipmentCompletionDomesticPlan,
  type DomesticCompletionLinkOutcome,
  type DomesticCompletionPlan,
} from "@/lib/domain/shipment-completion-domestic-link";

/**
 * ============================================================================
 * 출하 완료가 **내자 줄을 [완료]로 찍는** 자리 (2026-12-16)
 * ============================================================================
 * 판정은 `domain/shipment-completion-domestic-link.ts` 한 곳에 있고 여기는
 * **읽고 쓰는 일만** 한다 — 이웃 `domestic-order-delivered-link.ts` 와 같은 꼴이다.
 *
 * ## 🔴 잠금 차례
 *
 * `plan…` 은 **읽고 잠그기만** 하고, 부르는 쪽의 `repair_cases` UPDATE **전에**
 * 불러야 한다. `write…` 는 그 UPDATE 가 1행을 돌려준 **뒤**다. 이웃 묶기 셋이
 * 전부 같은 차례이고, 까닭은 그 파일 머리말에 있다(version 이 어긋나는 길에서는
 * 내자 줄이 한 글자도 안 바뀌어야 한다).
 *
 * ## 🔴 서비스를 거치지 않는다
 *
 * `setDomesticOrderCompletion` 은 **제 트랜잭션을 연다.** 전이 한가운데서 부르면
 * 두 트랜잭션이 되어, 전이가 뒤에 실패해도 내자 줄만 완료로 남는다. 그래서 여기서
 * 전이와 **같은 tx** 로 직접 쓴다.
 *
 * 🔵 그 mutation 의 관문 둘은 이 길에 걸리지 않는다:
 *  · 「완료 시 수정」 권한 — **완료 해제**에만 건다(완료 처리는 예전부터 안 막는다).
 *  · [기타건 최종 출하 승인] — **기타건**(수리 건이 안 붙은 줄)에만 건다. 이 묶기는
 *    수리 건에 붙은 줄만 찾으므로 기타건이 올 수 없다.
 * 🔴 그 둘 중 하나라도 완료 처리 쪽으로 넓어지는 날 **이 자리도 함께 고쳐야 한다** —
 *    안 고치면 화면에서는 막히는 완료가 이 길로는 통과한다.
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type DomesticOrderCompletionLinkWork = {
  plan: DomesticCompletionPlan;
};

/**
 * 무엇을 할지 정한다 — **읽고 잠그기만 한다.**
 *
 * 🔵 **삭제된 줄은 세지 않는다.** 휴지통에 간 줄까지 세면 살아 있는 줄이 하나뿐인
 * 건이 「여럿」으로 읽혀 **멀쩡한 묶기가 모호로 막힌다.**
 */
export async function planDomesticOrderCompletionLink(
  tx: Tx,
  repairCaseId: string,
): Promise<DomesticOrderCompletionLinkWork> {
  const lines = await tx
    .select({ id: domesticOrders.id, completedAt: domesticOrders.completedAt })
    .from(domesticOrders)
    .where(and(eq(domesticOrders.repairCaseId, repairCaseId), eq(domesticOrders.isDeleted, false)))
    .for("update");

  return { plan: resolveShipmentCompletionDomesticPlan({ lines }) };
}

/**
 * 정한 대로 쓴다. 🔴 부르는 쪽의 `repair_cases` UPDATE 가 **1행을 돌려준 뒤**다.
 *
 * 🔵 `version` 을 함께 올린다 — 안 올리면 **열려 있던 내자 정리 화면**이 낡은
 * version 으로 저장해도 통과하고, 그 저장이 방금 찍은 완료를 도로 지운다
 * (이웃 묶기 셋이 같은 한 줄을 같은 까닭으로 들고 있다).
 */
export async function writeDomesticOrderCompletionLink(
  tx: Tx,
  work: DomesticOrderCompletionLinkWork | null,
  actorUserId: string,
): Promise<void> {
  if (!work || work.plan.kind !== "WRITE") return;
  await tx
    .update(domesticOrders)
    .set({
      completedAt: sql`now()`,
      completedBy: actorUserId,
      version: sql`${domesticOrders.version} + 1`,
      updatedAt: new Date(),
      updatedBy: actorUserId,
    })
    .where(eq(domesticOrders.id, work.plan.domesticOrderId));
}

/** 묶기 결과를 성공 응답에 실을 모양으로. 할 일이 없었으면 아무것도 싣지 않는다. */
export function domesticCompletionLinkOutcomeOf(
  work: DomesticOrderCompletionLinkWork | null,
): DomesticCompletionLinkOutcome | { linked: true } | null {
  if (!work || work.plan.kind === "NONE") return null;
  return work.plan.kind === "WRITE" ? { linked: true } : work.plan.outcome;
}
