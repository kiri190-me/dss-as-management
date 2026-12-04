/**
 * 접수 화면이 묻는다 — **이 장비가 전에도 왔었는가.**
 *
 * 2026-12-04 사용자 요청. 돌려주는 것은 그 장비의 지난 수리 건 가운데 **인수번호 ·
 * 접수일 · 출하일** 셋뿐이다(요청한 그 셋이다).
 *
 * ──────────────────────────────────────────────────────────────────────
 * 🔴🔴 판정은 **도메인 한 곳**이 한다 — isSameUnitForIntake
 * ──────────────────────────────────────────────────────────────────────
 * 접수 화면은 **품명 · S/N · L/N 셋이 다 같아야** 같은 장비로 본다(2026-12-04
 * 사용자 결정). 그 판정은 lib/domain/intake-product-history.ts 가 가지고 있고,
 * 그것은 다시 수리 건 상세가 쓰는 classifyProductRelation 을 **바탕으로** 삼는다.
 * 여기서 SQL 로 다시 쓰면 두 벌이 되고, 바뀌는 날 한쪽만 고쳐진다.
 *
 * 🔵 그래서 SQL 은 **후보를 좁히기만 한다** — 품명이 다르면 그 판정이 어차피
 * 거짓이므로, 품명으로 거르는 것은 **판정을 흉내 내는 것이 아니라 판정이 버릴
 * 것을 미리 버리는 것**이다. 마지막 가름은 언제나 JS 쪽 그 함수다.
 *
 * 🔴 **S/N 과 L/N 은 SQL 에서 안 거른다.** 걸러도 결과는 같지만, 그 순간 「비어
 * 있지 않고 같아야 한다」는 조건이 SQL 에도 한 벌 적히게 된다 — 규칙이 바뀌는 날
 * 고칠 자리가 둘이 된다.
 *
 * ──────────────────────────────────────────────────────────────────────
 * 지운 건은 안 센다 · **지운 장비는 거르지 않는다**
 * ──────────────────────────────────────────────────────────────────────
 * `repair_cases.is_deleted = false` 만 본다. 🔵 getRelatedRepairHistory 와 **글자
 * 그대로 같은 조건**이다 — 거기는 거르지 않는 products.is_deleted 를 여기서만
 * 걸면, 같은 장비를 두고 접수 화면과 상세 화면의 건수가 어긋난다.
 */

import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../client";
import { products, repairCases } from "../schema";
import type { ProductIdentity } from "@/lib/domain/product-relation";
import {
  isSameUnitForIntake,
  type IntakeProductHistoryRow,
} from "@/lib/domain/intake-product-history";

/**
 * **그 장비 한 대**(품명 · S/N · L/N 이 다 같은 것)의 지난 수리 건. 최근 접수일 순.
 *
 * 🔴 **같은 모델의 남의 장비는 안 섞는다.** 사용자가 물은 것은 「그 제품의 과거
 * 이력」이고, 모델만 같은 것까지 섞으면 접수 담당자가 **이 물건이 전에 왔던
 * 것으로 잘못 읽는다.** 그런 참고 목록이 필요한 자리는 수리 건 상세이고 거기는
 * 이미 두 묶음을 갈라서 그린다(RelatedRepairHistoryPanel).
 */
export async function findSameProductRepairHistory(
  identity: ProductIdentity
): Promise<IntakeProductHistoryRow[]> {
  const modelName = identity.modelName.trim();
  if (modelName === "") return [];

  const candidates = await db
    .select({
      id: repairCases.id,
      intakeNumber: repairCases.intakeNumber,
      receivedAt: repairCases.receivedAt,
      actualShipmentDate: repairCases.actualShipmentDate,
      modelName: products.modelName,
      serialNumber: products.serialNumber,
      lotNumber: products.lotNumber,
    })
    .from(repairCases)
    .innerJoin(products, eq(repairCases.productId, products.id))
    .where(
      and(
        eq(repairCases.isDeleted, false),
        // 🔵 classifyProductRelation 의 normalize(= trim + 대문자)와 같은 눈금이다.
        //    products_model_name_idx 가 있어 모델 하나로 좁히면 후보가 작아진다.
        sql`upper(btrim(${products.modelName})) = upper(btrim(${modelName}))`
      )
    );

  return candidates
    .filter((candidate) => isSameUnitForIntake(identity, candidate))
    .map((candidate) => ({
      id: candidate.id,
      intakeNumber: candidate.intakeNumber,
      receivedAt: candidate.receivedAt,
      actualShipmentDate: candidate.actualShipmentDate,
    }))
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
}
