import { CUSTOMER_PORTAL_FORMS } from "./customer-portal-forms";

/**
 * ============================================================================
 * 고객사 양식마다의 켬/끔 — 🔴 **행이 없으면 「켬」이다**
 * ============================================================================
 * 쓰는 분 요청(2026-12-14): 「고객 안내 현황 창에서 **양식별로** 목표완료일을 넣을지
 * 뺄지 **선택**할 수 있었으면 좋겠어」.
 *
 * 양식(`ICD` · `INVENIA` · `JUSUNG`)은 코드 상수라 DB 행이 없다
 * (customer-portal-forms.ts 의 `CUSTOMER_PORTAL_FORMS`). 그래서 켬/끔만 담는 표를
 * 따로 두었고(schema/customer-portal.ts 의 `customer_portal_form_settings`), 이
 * 파일은 **그 표에서 읽은 행을 화면·엑셀이 쓰는 모양으로 바꾸는 한 곳**이다.
 *
 * ── 🔴 「없으면 켬」이 지켜지는 자리가 여기 하나다 ─────────────────────────
 * 행이 없는 때가 셋이다:
 *   · 설치 직후 — 표가 비어 있다.
 *   · 코드에 양식을 하나 더한 날 — 그 양식의 행만 없다.
 *   · 쓰는 분이 한 번도 안 건드린 양식 — 기본값인 채로 행을 만들지 않았다.
 *
 * 🔴 그때 **꺼진 것으로 읽히면 안 된다.** 이 기능은 2026-12-14 에 세 양식 모두에
 * 켜진 채로 들어갔고, 행이 없는 상태는 곧 그때와 같은 상태다. 꺼진 것으로 읽으면
 * **오류 한 줄 없이 고객사 파일에서 날짜가 사라지고**, 「안 적힌 건이 흔한」 칸이라
 * 사람 눈에는 그냥 빈 비고로 보인다.
 *
 * 🔴 그래서 **마이그레이션에서 세 행을 미리 넣지 않았다.** 미리 넣으면 이 기본값이
 * 실제로는 한 번도 안 쓰여서, 양식이 늘어난 날 처음 돌다가 틀린다 — 그런 기본값은
 * 「있지만 안 재어 본 길」이다. 넣지 않으면 **첫날부터 이 길로만 돈다.**
 *
 * ── 🔴 등록부에 없는 양식의 행은 **아무도 읽지 않는다** ────────────────────
 * DB 에 `ICD2` 같은 글자가 들어 있어도(양식을 코드에서 걷어낸 뒤에나 남는다) 아래
 * `portalFormSettingsByFormId` 는 **`CUSTOMER_PORTAL_FORMS` 를 돌며** 채우므로 그
 * 행은 어느 화면에도 닿지 않는다. 지우지도 않는다 — 양식을 되살리면 그 값이 그대로
 * 돌아오는 편이 맞다.
 * ============================================================================
 */

/** 양식 하나의 켬/끔. 칸이 늘면 여기에 늘어난다. */
export type PortalFormSettings = {
  /**
   * 이 양식의 비고 칸에 **사내 목표 완료일**을 함께 내보내는가.
   *
   * 🔴 끄면 그 양식의 **모든 줄**에서 화면 미리보기와 고객사 엑셀의 그 줄이 **함께**
   * 사라진다. 판정은 customer-portal-target-date-note.ts 한 곳이 한다.
   */
  showsInternalTargetDate: boolean;
};

/**
 * 🔴 **행이 없을 때의 값.** 「켬」이다 — 까닭은 파일 머리말.
 *
 * 🔵 상수로 빼 두는 까닭: 「없으면 켬」이 코드 여러 곳에 `true` 글자로 흩어지면,
 * 언젠가 한 곳이 `false` 로 바뀌어도 아무도 못 본다.
 */
export const DEFAULT_PORTAL_FORM_SETTINGS: PortalFormSettings = {
  showsInternalTargetDate: true,
};

/** DB 에서 읽은 행의 꼴 — 이 파일은 DB 를 모른다(순수 함수라 단위 시험이 붙는다). */
export type PortalFormSettingsRow = {
  formId: string;
  showsInternalTargetDate: boolean;
};

/**
 * 행 하나를 설정으로. 🔴 **행이 없으면(`null` · `undefined`) 기본값**이다.
 *
 * 🔵 행이 있는데 칸이 `boolean` 이 아닌 경우는 보지 않는다 — drizzle 의
 * `boolean()` 이 주는 값이고, 여기서 한 번 더 의심하면 「값이 이상하면 켬」이라는
 * 셋째 규칙이 생겨 끈 사람의 뜻이 조용히 뒤집힌다.
 */
export function resolvePortalFormSettings(
  row: PortalFormSettingsRow | null | undefined
): PortalFormSettings {
  if (!row) return DEFAULT_PORTAL_FORM_SETTINGS;
  return { showsInternalTargetDate: row.showsInternalTargetDate };
}

/**
 * 읽어 온 행들을 **지금 코드가 아는 양식 전부**에 대한 표로 펼친다.
 *
 * 🔴 **빠진 양식이 없다.** 행이 없는 양식도 키가 서고 값은 기본값(켬)이다 — 화면이
 * `settings[form.id]` 를 그냥 읽을 수 있어야 하고, 없는 키를 만날 때마다 부르는
 * 쪽이 제 기본값을 적으면 「없으면 켬」이 저장소 안에 여러 벌이 된다.
 *
 * 🔴 등록부에 없는 양식 id 의 행은 **담기지 않는다**(파일 머리말).
 */
export function portalFormSettingsByFormId(
  rows: readonly PortalFormSettingsRow[]
): Record<string, PortalFormSettings> {
  const byFormId = new Map(rows.map((row) => [row.formId, row]));
  const settings: Record<string, PortalFormSettings> = {};
  for (const form of CUSTOMER_PORTAL_FORMS) {
    settings[form.id] = resolvePortalFormSettings(byFormId.get(form.id));
  }
  return settings;
}
