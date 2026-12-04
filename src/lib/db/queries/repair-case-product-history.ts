/**
 * 접수 화면이 묻는다 — **이 장비가 전에도 왔었는가.**
 *
 * 2026-12-04 사용자 요청. 돌려주는 것은 그 장비의 지난 수리 건 가운데 **인수번호 ·
 * 접수일 · 출하일** 셋뿐이다(요청한 그 셋이다).
 *
 * ──────────────────────────────────────────────────────────────────────
 * 🔴🔴 판정은 **빌려 쓴다** — classifyProductRelation
 * ──────────────────────────────────────────────────────────────────────
 * 「같은 장비인가」는 수리 건 상세의 「이전 수리 이력」이 쓰는 그 함수가 정한다
 * (lib/domain/product-relation.ts). 여기서 SQL 로 다시 쓰면 두 화면이 같은 물음에
 * 다른 답을 하게 되고, 바뀌는 날 한쪽만 고쳐진다.
 *
 * 🔵 그래서 SQL 은 **후보를 좁히기만 한다** — 품명이 다르면 그 함수가 어차피 NONE
 * 이므로(그 함수의 첫 줄), 품명으로 거르는 것은 **판정을 흉내 내는 것이 아니라
 * 판정이 버릴 것을 미리 버리는 것**이다. 마지막 가름은 언제나 JS 쪽 그 함수다.
 *
 * 🔴 **S/N 은 SQL 에서 안 거른다.** 걸러도 결과는 같지만, 그 순간 SAME_PRODUCT 의
 * 조건(양쪽 S/N 이 비어 있지 않고 같다)이 SQL 에도 한 벌 적히게 된다 — 계단이
 * 바뀌는 날 고칠 자리가 둘이 된다.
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
import { classifyProductRelation, type ProductIdentity } from "@/lib/domain/product-relation";
import type { IntakeProductHistoryRow } from "@/lib/domain/intake-product-history";

/**
 * 같은 장비(SAME_PRODUCT)의 지난 수리 건. 최근 접수일 순.
 *
 * 🔴 **SAME_MODEL_REFERENCE 는 안 돌려준다.** 사용자가 물은 것은 「그 제품의 과거
 * 이력」이고, 같은 모델의 남의 장비까지 섞으면 접수 담당자가 **이 물건이 전에 왔던
 * 것으로 잘못 읽는다.** 그 갈래가 필요한 자리는 수리 건 상세이고 거기는 이미
 * 두 묶음을 갈라서 그린다(RelatedRepairHistoryPanel).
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
    .filter((candidate) => classifyProductRelation(identity, candidate) === "SAME_PRODUCT")
    .map((candidate) => ({
      id: candidate.id,
      intakeNumber: candidate.intakeNumber,
      receivedAt: candidate.receivedAt,
      actualShipmentDate: candidate.actualShipmentDate,
    }))
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
}
