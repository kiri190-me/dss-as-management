import "server-only";
import { eq } from "drizzle-orm";
import { db } from "../client";
import { customerPortalFormSettings, customers } from "../schema";
import {
  portalFormSettingsByFormId,
  resolvePortalFormSettings,
  DEFAULT_PORTAL_FORM_SETTINGS,
  type PortalFormSettings,
} from "../../domain/customer-portal-form-settings";
import { resolvePortalFormForCustomer } from "../../domain/customer-portal-forms";

/**
 * ============================================================================
 * 고객사 양식마다의 켬/끔 — 조회
 * ============================================================================
 * 표는 `customer_portal_form_settings` 하나이고, 지금 담는 것은 「사내 목표 완료일을
 * 비고에 함께 내보내는가」 하나다(쓰는 분 요청 2026-12-14).
 *
 * 🔴 **「행이 없으면 켬」을 여기서 적지 않는다.** 그 규칙은 domain 한 곳이 갖고
 * (domain/customer-portal-form-settings.ts), 이 파일은 읽어서 그 함수에 넘기기만
 * 한다 — 두 곳에 적으면 언젠가 한쪽만 고쳐지고, 그날 **오류 없이 날짜가 사라진다.**
 *
 * ── 읽는 길이 둘이다 ────────────────────────────────────────────────────
 *  listPortalFormSettings            화면이 쓴다 — 양식 **전부**의 켬/끔.
 *                                    🔴 줄이 하나도 없는 양식도 키가 서야 한다
 *                                    (그 양식의 스위치도 화면에 보이기 때문이다).
 *  portalFormSettingsForCustomer     줄 자료가 쓴다 — 그 고객사가 속한 양식 하나.
 * ============================================================================
 */

/** 표에 들어 있는 행 전부. 🔴 등록부에 없는 양식 id 의 행은 domain 이 버린다. */
async function selectAllRows() {
  return db
    .select({
      formId: customerPortalFormSettings.formId,
      showsInternalTargetDate: customerPortalFormSettings.showsInternalTargetDate,
    })
    .from(customerPortalFormSettings);
}

/**
 * 지금 코드가 아는 **양식 전부**의 켬/끔. 행이 없는 양식은 기본값(켬)이 선다.
 *
 * 화면(고객 안내 현황)의 스위치가 이 값을 그대로 읽는다 — 🔴 **줄이 하나도 없는
 * 양식까지 키가 서야 한다.** 줄에서 켬/끔을 긁어 모으면 빈 양식의 스위치가 사라지고,
 * 그러면 그 양식을 다시 켤 손잡이를 잃는다.
 */
export async function listPortalFormSettings(): Promise<
  Record<string, PortalFormSettings>
> {
  return portalFormSettingsByFormId(await selectAllRows());
}

/**
 * 그 **고객사가 속한 양식**의 켬/끔 — 줄 자료(queries/customer-portal.ts)가 줄마다
 * 싣는 값이다.
 *
 * 🔴 **어느 양식인가는 domain 한 곳이 정한다**(resolvePortalFormForCustomer — 칸이
 * 먼저, 비면 이름). 여기서 한 벌 더 적으면 표를 그리는 길과 켬/끔을 읽는 길이
 * 갈리고, 그때 생기는 모양이 **표에는 ICD 로 뜨는데 켬/끔은 남의 양식 것**이다.
 *
 * 🔴 **양식이 없는 고객사는 기본값(켬)**이다. 그 고객사의 줄은 어느 양식 표에도
 * 섞이지 않아 엑셀로 나갈 길이 없으므로 — 끈 것으로 읽어 두면, 나중에 그 고객사에
 * 양식을 붙이는 순간 **아무도 끈 적 없는데 꺼져 있는** 표가 생긴다.
 *
 * 🔴 **지워진 고객사도 그대로 본다**(`is_deleted` 를 안 본다). 접수는 남아 있고,
 * 이 조회가 답하는 것은 「어느 양식의 줄인가」뿐이다 — 이웃
 * getPortalFormCustomerForRepairCase 와 같은 판단이다.
 */
export async function portalFormSettingsForCustomer(
  customerId: string
): Promise<PortalFormSettings> {
  const [customer] = await db
    .select({
      id: customers.id,
      name: customers.name,
      portalFormId: customers.portalFormId,
    })
    .from(customers)
    .where(eq(customers.id, customerId))
    .limit(1);
  if (!customer) return DEFAULT_PORTAL_FORM_SETTINGS;

  const form = resolvePortalFormForCustomer(customer);
  if (form === null) return DEFAULT_PORTAL_FORM_SETTINGS;

  const [row] = await db
    .select({
      formId: customerPortalFormSettings.formId,
      showsInternalTargetDate: customerPortalFormSettings.showsInternalTargetDate,
    })
    .from(customerPortalFormSettings)
    .where(eq(customerPortalFormSettings.formId, form.id))
    .limit(1);

  // 🔴 행이 없으면 기본값 — 그 판단은 domain 함수가 한다(파일 머리말).
  return resolvePortalFormSettings(row ?? null);
}
