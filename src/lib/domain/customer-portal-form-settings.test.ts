import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  DEFAULT_PORTAL_FORM_SETTINGS,
  portalFormSettingsByFormId,
  resolvePortalFormSettings,
} from "./customer-portal-form-settings";
import { CUSTOMER_PORTAL_FORMS } from "./customer-portal-forms";

/**
 * ============================================================================
 * 고객사 양식마다의 켬/끔 — 🔴 **행이 없으면 「켬」이다**
 * ============================================================================
 * 쓰는 분 요청(2026-12-14): 「고객 안내 현황 창에서 **양식별로** 목표완료일을 넣을지
 * 뺄지 **선택**할 수 있었으면 좋겠어」.
 *
 * ── 🔴 이 시험이 지키는 것은 「껐다」가 아니라 「**안 껐는데 꺼지지 않는다**」다 ──
 * 끈 것은 쓰는 분이 직접 누른 일이라 화면에서 바로 보인다. 위험한 쪽은 반대다:
 *   · 설치 직후 — 표가 비어 있다.
 *   · 코드에 양식을 하나 더한 날 — 그 양식의 행만 없다.
 *   · 한 번도 안 건드린 양식 — 기본값인 채로 행이 없다.
 * 이때 꺼진 것으로 읽히면 **오류 한 줄 없이 고객사 파일에서 날짜가 사라진다.**
 * 「안 적힌 건이 흔한」 칸이라 사람 눈에는 그냥 빈 비고로 보여 아무도 신고하지 않는다.
 *
 * 🔴 그래서 마이그레이션에서 세 행을 **미리 넣지 않았다.** 그 결과 운영의 첫날부터
 * 이 「없으면 켬」 길로만 도는데, 그 길을 재는 자리가 여기다.
 *
 * 🔴 unit 에 적은 이유: 순수 함수라 DB 도 환경변수도 필요 없다. 격리 이름 없음(DB 안 씀).
 * ============================================================================
 */

describe("🔵 먼저 — 잴 것이 있는가", () => {
  test("지금 양식이 **셋**이고 id 가 그대로다", () => {
    assert.deepEqual(
      CUSTOMER_PORTAL_FORMS.map((form) => form.id),
      ["ICD", "INVENIA", "JUSUNG"],
      "양식 목록이 달라졌다 — 아래 단언들이 재는 대상이 바뀐다"
    );
  });

  test("🔴 기본값이 **켬**이다 — 이 한 줄이 뒤집히면 고객사 파일에서 날짜가 사라진다", () => {
    assert.deepEqual(DEFAULT_PORTAL_FORM_SETTINGS, { showsInternalTargetDate: true });
  });
});

describe("🔴 행 하나 → 설정 (resolvePortalFormSettings)", () => {
  test("🔴 행이 없으면(`null` · `undefined`) **켬**이다", () => {
    assert.deepEqual(resolvePortalFormSettings(null), { showsInternalTargetDate: true });
    assert.deepEqual(resolvePortalFormSettings(undefined), { showsInternalTargetDate: true });
  });

  test("행이 있으면 **그 값 그대로**다 — 켠 것도 끈 것도", () => {
    assert.deepEqual(
      resolvePortalFormSettings({ formId: "ICD", showsInternalTargetDate: false }),
      { showsInternalTargetDate: false }
    );
    assert.deepEqual(
      resolvePortalFormSettings({ formId: "ICD", showsInternalTargetDate: true }),
      { showsInternalTargetDate: true }
    );
  });

  test("🔴 **끈 행을 켬으로 되돌리지 않는다** — 「언제나 켬」이라서 위가 통과한 것이 아니다", () => {
    assert.equal(
      resolvePortalFormSettings({ formId: "JUSUNG", showsInternalTargetDate: false })
        .showsInternalTargetDate,
      false
    );
  });
});

describe("🔴 행들 → 양식 전부의 표 (portalFormSettingsByFormId)", () => {
  test("🔴 행이 **하나도 없어도** 양식 셋이 다 서고, 전부 켬이다", () => {
    const settings = portalFormSettingsByFormId([]);
    assert.deepEqual(Object.keys(settings).sort(), ["ICD", "INVENIA", "JUSUNG"]);
    for (const form of CUSTOMER_PORTAL_FORMS) {
      assert.equal(
        settings[form.id].showsInternalTargetDate,
        true,
        `${form.id} 가 행도 없이 꺼진 것으로 읽혔다`
      );
    }
  });

  test("🔴 **일부만** 행이 있어도 나머지가 빠지지 않는다 — 없는 쪽은 켬", () => {
    const settings = portalFormSettingsByFormId([
      { formId: "ICD", showsInternalTargetDate: false },
    ]);
    assert.deepEqual(Object.keys(settings).sort(), ["ICD", "INVENIA", "JUSUNG"]);
    assert.equal(settings.ICD.showsInternalTargetDate, false, "끈 양식이 안 꺼졌다");
    assert.equal(settings.INVENIA.showsInternalTargetDate, true);
    assert.equal(settings.JUSUNG.showsInternalTargetDate, true);
  });

  test("양식마다 **따로** 걸린다 — 하나를 꺼도 남은 둘은 켜져 있다", () => {
    const settings = portalFormSettingsByFormId([
      { formId: "ICD", showsInternalTargetDate: true },
      { formId: "INVENIA", showsInternalTargetDate: false },
      { formId: "JUSUNG", showsInternalTargetDate: true },
    ]);
    assert.deepEqual(
      Object.fromEntries(
        Object.entries(settings).map(([id, value]) => [id, value.showsInternalTargetDate])
      ),
      { ICD: true, INVENIA: false, JUSUNG: true }
    );
  });

  test("🔴 등록부에 **없는** 양식 id 의 행은 담기지 않는다 — 키가 늘지 않는다", () => {
    const settings = portalFormSettingsByFormId([
      { formId: "ICD2", showsInternalTargetDate: false },
      { formId: "", showsInternalTargetDate: false },
      { formId: "icd", showsInternalTargetDate: false },
    ]);
    assert.deepEqual(Object.keys(settings).sort(), ["ICD", "INVENIA", "JUSUNG"]);
    // 🔴 대소문자를 접지 않는다 — `icd` 행이 `ICD` 를 끄면 DB 에 두 표기가 쌓이면서
    //    어느 쪽이 이기는지가 읽는 차례로 정해진다(양식 id 는 코드가 정한 식별자다).
    assert.equal(settings.ICD.showsInternalTargetDate, true, "`icd` 행이 `ICD` 를 껐다");
  });

  test("🔴 같은 양식의 행이 둘이면 **뒤엣것**이 이긴다 — 조용히 섞이지 않는다", () => {
    // 🔵 DB 에는 유일 색인이 있어 이런 입력이 오지 않는다
    //    (customer_portal_form_settings_form_id_unique). 그래도 답이 정해져 있어야
    //    「둘이면 어떻게 되는가」가 읽는 사람마다 달라지지 않는다.
    const settings = portalFormSettingsByFormId([
      { formId: "ICD", showsInternalTargetDate: true },
      { formId: "ICD", showsInternalTargetDate: false },
    ]);
    assert.equal(settings.ICD.showsInternalTargetDate, false);
  });
});
