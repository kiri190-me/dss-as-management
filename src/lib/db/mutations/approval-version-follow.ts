import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "../client";
import { repairCaseApprovals, repairCases } from "../schema";

/**
 * 이웃 묶기 파일들과 같은 꼴이되 **`typeof db` 까지 받는다**
 * (po-issued-repair-waiting.ts 의 그 줄과 같다).
 *
 * 🔴 넓은 쪽으로 맞춘 것은 부르는 일곱 중 하나가 그 넓은 타입을 들고 있기
 * 때문이다. 🔵 이 함수가 쓰는 것은 `.update()` 하나뿐이라 둘 다에 있다.
 * 🔴 **그래도 넘길 것은 version 을 올린 그 트랜잭션이다** — 머리말의 「부르는
 * 차례」를 보라. 트랜잭션 밖에서 부르면 **그 사이의 값**을 읽는다.
 */
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

/**
 * ============================================================================
 * 아직 안 쓴 승인을 **따라 올린다** — 2026-12-16
 * ============================================================================
 *
 * ## 무엇을 고치는가
 *
 * 승인 행은 요청하던 순간의 `repair_cases.version` 을 들고 있고
 * (`repair_case_version_at_request`), 전이 게이트와 화면 판정이 **지금 version 과
 * 같은가**로 유효함을 잰다(`resolveApprovalState`). 뜻은 「승인 뒤에 건이 바뀌었으면
 * 다시 받아라」였다.
 *
 * 🔴 **그런데 `version` 은 건이 어떤 이유로 바뀌든 오른다.** 작업 단계를 진행해도,
 * 내자 정리에서 날짜가 따라 들어와도 오른다. 그래서 **사람이 이 건의 내용을 한 글자도
 * 안 고쳤는데** 승인이 무효가 됐다. 승인을 올려 두고 기다리는 사이 작업자가 단계를
 * 진행하면, 결재자가 승인한 **바로 그 순간 이미 무효**였다(2026-12-16 사용자 지적).
 *
 * 🔵 그래서 「승인을 깨면 안 되는 변경」에서는 version 을 올리되 **아직 안 쓴 승인의
 * version 도 함께 올려** 승인을 살려 둔다. 사용자가 고른 범위는 **단계가 움직이는 것과
 * 내자에서 날짜가 따라 들어오는 것**이고, **사람이 내용을 고치는 것**(접수 정보 수정 ·
 * 사용 부품 저장 · 연락서 가져오기)은 전과 같이 승인을 깬다.
 *
 * ## 🔴 재사용 방지는 여기가 아니라 `consumed_at` 이 맡는다
 *
 * 따라 올리기를 넣으면 **전이가 version 을 올려 같은 승인이 STALE 이 되던 곁다리
 * 효과가 사라진다.** 그 효과가 「같은 승인으로 두 번 전이하지 못하게」를 지키고
 * 있었으므로, 그것을 `repair_case_approvals.consumed_at` 으로 **먼저 떼어 냈다**
 * (조각 1 · `workflow-transitions.ts` 의 게이트).
 *
 * 🔴 **그래서 이 함수는 `consumed_at IS NULL` 인 행만 올린다.** 이미 쓴 승인을
 * 따라 올리면 그것으로 다시 전이할 수 있게 되어, 떼어 낸 보증이 도로 무너진다.
 *
 * ## 🔴 부르는 차례
 *
 * **`repair_cases.version` 을 올린 UPDATE 가 끝난 뒤**에 부른다 — 이 함수는 새 version 을
 * 인자로 받지 않고 **그 건에서 직접 읽어** 맞추기 때문이다. 먼저 부르면 옛 값을 쓴다.
 *
 * 🔵 인자로 안 받는 까닭: version 을 올리는 자리가 일곱인데 그중 `.returning()` 으로
 * 새 값을 받는 곳은 일부뿐이다. 값을 넘기게 하면 넘기는 쪽이 한 군데라도 틀렸을 때
 * **오류 없이 승인만 조용히 깨진다** — 그 종류의 결함은 아무도 신고하지 않는다.
 *
 * 🔴 전이(`transitionWorkflow`)에서는 **소비 표시를 찍은 뒤**에 부른다. 차례가 뒤집히면
 * 방금 쓴 승인까지 따라 올라간다.
 */

/**
 * 따라 올릴 승인의 상태 — 🔴 **반려는 올리지 않는다.**
 *
 * 반려된 행은 version 과 상관없이 유효하지 않으므로 올려도 결과가 같지만,
 * 올려 두면 「반려 뒤에 건이 안 바뀌었다」는 뜻 없는 사실이 자료에 남는다.
 * 뜻이 서는 것만 올린다.
 */
const FOLLOWABLE_STATUSES = ["REQUESTED", "APPROVED"] as const;

/**
 * 그 수리 건에서 **아직 안 쓴 승인**의 `repair_case_version_at_request` 를
 * 그 건의 **지금 version** 으로 맞춘다.
 *
 * 🔵 기타건(내자 줄) 결재는 **한 행도 안 걸린다** — 그 행들은 `repair_case_id` 가
 * 언제나 NULL 이고(스키마의 CHECK 둘이 그것을 묶는다) 이 조건은 그 칸으로만 찾는다.
 * 그래서 이 판의 변경이 기타건 결재에는 한 글자도 안 닿는다.
 *
 * @param tx version 을 올린 **그 트랜잭션**. 같은 트랜잭션이어야 방금 올린 값을 읽는다.
 */
export async function followRepairCaseVersionForOpenApprovals(
  tx: Tx,
  repairCaseId: string
): Promise<void> {
  await tx
    .update(repairCaseApprovals)
    .set({
      // 🔴 그 건에서 **직접 읽는다** — 머리말의 「인자로 안 받는 까닭」을 보라.
      repairCaseVersionAtRequest: sql`(select ${repairCases.version} from ${repairCases} where ${repairCases.id} = ${repairCaseId})`,
      updatedAt: sql`now()`,
    })
    .where(
      and(
        eq(repairCaseApprovals.repairCaseId, repairCaseId),
        isNull(repairCaseApprovals.consumedAt),
        inArray(repairCaseApprovals.status, [...FOLLOWABLE_STATUSES])
      )
    );
}
