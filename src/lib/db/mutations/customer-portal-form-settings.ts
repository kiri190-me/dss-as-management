import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "../client";
import { insertAuditLog } from "./audit-logs";
import { customerPortalFormSettings } from "../schema";
import { findPortalFormById } from "../../domain/customer-portal-forms";
import { resolvePortalFormSettings } from "../../domain/customer-portal-form-settings";

/**
 * ============================================================================
 * 고객사 양식마다의 켬/끔 — 쓰기
 * ============================================================================
 * 「고객 안내 현황」의 양식 표 위 스위치 하나가 이 길을 지난다(쓰는 분 요청
 * 2026-12-14: 「양식별로 목표완료일을 넣을지 뺄지 선택」).
 *
 * ── 🔴 행이 없을 수 있다 — 그래서 **upsert** 다 ────────────────────────────
 * 기본값(켬)으로 도는 양식은 행이 아예 없다(domain/customer-portal-form-settings.ts
 * 머리말 — 마이그레이션에서 미리 넣지 않았다). 처음 끄는 순간이 곧 그 양식의 첫
 * 행이므로, `update` 로 쓰면 **0행이 바뀌고 아무 일도 안 일어난다.** 화면은
 * 「저장했습니다」를 띄우는데 값은 그대로인 — 가장 나쁜 모양이다.
 *
 * ── 🔴 양식 id 를 **등록부로 막는다** ───────────────────────────────────────
 * 열쇠가 글자라 아무 글자나 행이 될 수 있다. 화면이 보낸 글자를 그대로 쓰면
 * 오타 하나로 **아무도 읽지 않는 행**이 쌓이고(읽는 쪽은 `CUSTOMER_PORTAL_FORMS` 를
 * 돌며 채운다), 사람은 「껐는데 왜 그대로지」를 겪는다. 그래서 표에 닿기 전에
 * 등록부에 있는 id 인지 본다 — 🔴 판정은 domain 의 `findPortalFormById` 하나다.
 *
 * ── 🔴 누가 언제 바꿨는지 남긴다 ───────────────────────────────────────────
 * 이 스위치 하나가 **고객사 파일에서 날짜 줄을 통째로 없앤다.** 고객사가 「전에는
 * 날짜가 있었는데」라고 물을 때 되짚을 길이 없으면 안 되므로, 이웃 설정
 * (mutations/customer-status-options.ts)과 같이 감사 로그를 남긴다.
 *
 * 🔴 그 감사 로그 때문에 이 표에 **uuid 기본키**가 따로 있다 —
 * `audit_logs.target_record_id` 가 `uuid NOT NULL` 이라 양식 id 글자를 넣으면
 * **tsc 는 통과하고 저장할 때 DB 가 거절한다**(타입이 `string` 이다). 그래서
 * 가리키는 것은 행의 uuid 이고, **어느 양식인지는 값 쪽에 적는다** —
 * mutations/ui-text-overrides.ts 가 같은 자리에서 내린 판단이다.
 * ============================================================================
 */

export type PortalFormSettingResult =
  | { ok: true; showsInternalTargetDate: boolean }
  | { ok: false; code: "NO_FORM"; message: string };

/**
 * 그 양식이 **사내 목표 완료일을 비고에 함께 내보내는가**를 정한다.
 *
 * 🔴 **바로 반영된다** — 화면의 [저장]과 묶지 않았다. 까닭은 화면 쪽 주석에
 * 적어 두었다(CustomerPortalScreen 의 TargetDateFormSwitch): [저장]은 **고친 줄**을
 * 낙관적 잠금으로 보내는 길이고, 이것은 줄이 아니라 양식 전체의 설정이라 그 셈에
 * 섞으면 「고친 줄 0개」인 채로 저장 단추가 꺼져 영영 저장되지 않는다.
 *
 * 🔴 **감사 로그의 이전 값도 「없으면 켬」으로 읽어 적는다.** 행이 없던 양식을 처음
 * 끄면 이전 값이 `null` 인데, 로그에 `null` 로 남기면 나중에 읽는 사람이 「켬이었나
 * 끔이었나」를 또 판단해야 한다 — 그 판단은 domain 한 곳에서 이미 했다.
 */
export async function setPortalFormTargetDateVisibility(params: {
  formId: string;
  showsInternalTargetDate: boolean;
  actorUserId: string;
}): Promise<PortalFormSettingResult> {
  const form = findPortalFormById(params.formId);
  if (form === null) {
    return {
      ok: false as const,
      code: "NO_FORM" as const,
      message: "그 고객사 양식을 찾지 못했습니다.",
    };
  }

  return db.transaction(async (tx) => {
    const [previousRow] = await tx
      .select({
        formId: customerPortalFormSettings.formId,
        showsInternalTargetDate: customerPortalFormSettings.showsInternalTargetDate,
      })
      .from(customerPortalFormSettings)
      .where(eq(customerPortalFormSettings.formId, form.id))
      .limit(1);
    const previous = resolvePortalFormSettings(previousRow ?? null);

    const [saved] = await tx
      .insert(customerPortalFormSettings)
      .values({
        formId: form.id,
        showsInternalTargetDate: params.showsInternalTargetDate,
        updatedBy: params.actorUserId,
      })
      .onConflictDoUpdate({
        target: customerPortalFormSettings.formId,
        set: {
          showsInternalTargetDate: params.showsInternalTargetDate,
          updatedBy: params.actorUserId,
          updatedAt: sql`now()`,
        },
      })
      .returning({ id: customerPortalFormSettings.id });

    await insertAuditLog(tx, {
      actorUserId: params.actorUserId,
      // 🔴 행이 처음 생기는 때에도 UPDATE 다 — 사람이 한 일은 「설정을 바꿨다」이고,
      //    행이 없던 것은 기본값으로 돌고 있었다는 뜻이다(머리말). CREATE 로 남기면
      //    로그를 읽는 사람이 「없던 설정이 생겼다」로 읽어 이전 값을 못 찾는다 —
      //    mutations/badge-visibility-settings.ts 가 같은 자리에서 한 판단이다.
      actionType: "UPDATE",
      targetEntity: "customer_portal_form_settings",
      // 🔴 uuid 를 가리킨다(머리말). 어느 양식인지는 값 쪽에 적는다.
      targetRecordId: saved.id,
      previousValue: {
        formId: form.id,
        showsInternalTargetDate: previous.showsInternalTargetDate,
      },
      newValue: {
        formId: form.id,
        showsInternalTargetDate: params.showsInternalTargetDate,
      },
    });

    return { ok: true as const, showsInternalTargetDate: params.showsInternalTargetDate };
  });
}
