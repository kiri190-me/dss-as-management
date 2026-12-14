import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { DEFAULT_CUSTOMER_STATUS_LABELS } from "@/lib/db/schema";

import {
  PORTAL_TARGET_DATE_NOTE_LABEL,
  PORTAL_TARGET_DATE_NOTE_SEPARATOR,
  PORTAL_TARGET_DATE_NOTE_STATUS_LABELS,
  portalNoteWithTargetDate,
  portalStatusCarriesTargetDate,
  portalTargetDateNoteLine,
} from "./customer-portal-target-date-note";

/**
 * ============================================================================
 * 「고객 안내 현황」 — 네 상태의 줄만 **사내 목표 완료일**을 비고에 함께 내보낸다
 * ============================================================================
 * 쓰는 분 개선요청(2026-12-14). 이 시험이 지키는 것은 「붙는가」보다 🔴 **「안 붙어야
 * 할 때 안 붙는가」**다 — 붙는 것은 사람이 파일을 열면 보이지만, 앞 셋(점검대기 ·
 * 점검중 · PO대기중)에 잘못 붙은 날짜나 **날짜 없는 꼬리표**는 그대로 고객사에
 * 나가고, 나간 뒤에는 되돌릴 방법이 없다.
 *
 * ── 여기서 못 박는 다섯 ─────────────────────────────────────────────────
 *  ① 🔴 **네 상태에서만** 참이다. 앞 셋과 모르는 글자 · 빈 값은 거짓이다.
 *  ② 🔴 **공백은 지우고 견준다** — 운영 글자는 `수리 대기`(공백 있음)인데 요청
 *     원문은 `수리대기` 였다. 관리자가 공백을 넣거나 빼도 안 깨져야 한다.
 *     🔴 다만 **낱말이 바뀐 것은 거짓**이다(「수리 진행중」). 여기서 「수리」가 든
 *     글자를 다 받아 주면 판정이 무엇이든 참이 되어, 「고객에게 안 나가야 할 줄에
 *     날짜가 나간다」를 막을 길이 사라진다.
 *  ③ 🔴 **날짜가 비면 아무것도 안 붙는다.** 「-」 도 「미정」도 고객에게 안 보낸다.
 *  ④ 🔴 **사람이 친 비고가 밀리거나 사라지지 않는다** — 우리 줄은 언제나 **뒤**에
 *     붙고, 첫 줄은 사람이 친 글 그대로다.
 *  ⑤ 문구는 「목표 **완료**일」이다(2026-12-14 결정). 「목표 출하일」이 아니다.
 *  ⑥ 🔴 **그 양식을 꺼 두면 아무것도 안 붙는다**(같은 날 다음 조각 — 쓰는 분이
 *     「양식별로 넣을지 뺄지 선택」을 요청했다). 스위치는 상태 · 날짜보다 **먼저**
 *     본다: 「껐는데 어떤 상태에서는 나가더라」가 생길 자리를 아예 없앤다.
 *
 * 🔴 unit 에 적은 이유: 순수 함수라 DB 도 환경변수도 필요 없다. 격리 이름 없음(DB 안 씀).
 * ============================================================================
 */

/** 운영 실측(2026-12-14, `customer_status_options`) — 켜져 있는 일곱 가운데 앞 셋. */
const STATUSES_WITHOUT_TARGET_DATE = ["점검대기", "점검중", "PO대기중"] as const;

const TARGET_DATE = "2026-12-20";

/**
 * 🔴 **켠 양식**(2026-12-14 스위치). 아래 ①~⑤ 는 전부 「켜져 있을 때」의 이야기라
 * 이 값을 쓴다 — 🔵 기본을 끔으로 두면 그 단언들이 **꺼져 있어서** 통과한다.
 * 끄는 쪽은 ⑥ 묶음이 따로 잰다.
 */
const ON = { showsInternalTargetDate: true } as const;

describe("🔵 먼저 — 잴 것이 있는가", () => {
  test("목표 완료일이 함께 나가는 상태가 **넷**이고 운영 글자 그대로다", () => {
    assert.deepEqual(
      [...PORTAL_TARGET_DATE_NOTE_STATUS_LABELS],
      ["수리 대기", "수리 중", "수리 완료", "출하대기"]
    );
  });

  /*
   * 🔴 **이 기능이 조용히 멈추는 자리의 울타리다.**
   *
   * 상태 글자(`customer_status_options.label`)에는 안정된 열쇠가 없다 — 설정 화면에서
   * 사람이 고치는 자유 입력이라, 「수리 중」이 「수리 진행중」이 되면 오류 한 줄 없이
   * 아무 건에도 안 붙는다. 운영 DB 의 값까지 시험이 볼 수는 없지만, **그 값의 출처인
   * 기본 목록**(schema 의 DEFAULT_CUSTOMER_STATUS_LABELS — 설치할 때 넣는 일곱)은
   * 저장소 안에 있다. 거기서 글자가 바뀌면 여기서 먼저 걸린다.
   *
   * 🔵 일곱 가운데 **뒤 넷**이 우리 넷이고 앞 셋은 아니다 — 차례까지 같은지 본다.
   */
  test("🔴 네 글자가 기본 상태 목록(schema)의 **뒤 넷과 글자까지 같다**", () => {
    assert.equal(DEFAULT_CUSTOMER_STATUS_LABELS.length, 7, "기본 상태의 수가 달라졌다");
    assert.deepEqual(
      DEFAULT_CUSTOMER_STATUS_LABELS.slice(3),
      [...PORTAL_TARGET_DATE_NOTE_STATUS_LABELS],
      "기본 상태 목록과 어긋났다 — 한쪽 글자가 바뀌면 그 상태의 건에 날짜가 안 나간다"
    );
    assert.deepEqual(
      DEFAULT_CUSTOMER_STATUS_LABELS.slice(0, 3),
      [...STATUSES_WITHOUT_TARGET_DATE],
      "앞 셋이 달라졌다 — 아래 「안 붙는다」 단언들이 운영과 다른 글자를 재게 된다"
    );
  });

  test("🔴 네 상태와 앞 셋이 겹치지 않는다 — 겹치면 아래 단언들이 서로를 지운다", () => {
    for (const label of STATUSES_WITHOUT_TARGET_DATE) {
      assert.equal(
        PORTAL_TARGET_DATE_NOTE_STATUS_LABELS.includes(
          label as (typeof PORTAL_TARGET_DATE_NOTE_STATUS_LABELS)[number]
        ),
        false,
        `${label} 이 양쪽 목록에 다 있다`
      );
    }
  });
});

describe("🔴 ① 네 상태에서만 함께 나간다", () => {
  test("네 상태는 전부 참이다", () => {
    for (const label of PORTAL_TARGET_DATE_NOTE_STATUS_LABELS) {
      assert.equal(portalStatusCarriesTargetDate(label), true, `${label} 이 빠졌다`);
    }
  });

  test("🔴 앞 셋(점검대기 · 점검중 · PO대기중)에는 안 붙는다", () => {
    for (const label of STATUSES_WITHOUT_TARGET_DATE) {
      assert.equal(portalStatusCarriesTargetDate(label), false, `${label} 에 붙는다`);
    }
  });

  test("상태를 아직 안 정한 줄 · 빈 글자 · 공백뿐인 글자는 거짓이다", () => {
    assert.equal(portalStatusCarriesTargetDate(null), false);
    assert.equal(portalStatusCarriesTargetDate(undefined), false);
    assert.equal(portalStatusCarriesTargetDate(""), false);
    assert.equal(portalStatusCarriesTargetDate("   "), false);
  });
});

describe("🔴 ② 공백은 지우고 견주되, 낱말이 바뀌면 거짓이다", () => {
  test("공백을 넣든 빼든 같은 상태로 본다 — 요청 원문의 `수리대기` 도 걸린다", () => {
    for (const label of ["수리 대기", "수리대기", " 수리  대기 ", "수리　대기"]) {
      assert.equal(portalStatusCarriesTargetDate(label), true, `${JSON.stringify(label)} 이 빠졌다`);
    }
    assert.equal(portalStatusCarriesTargetDate("수리중"), true);
    assert.equal(portalStatusCarriesTargetDate("출하 대기"), true);
  });

  test("🔴 낱말이 바뀐 글자는 거짓이다 — 비슷하다고 받아 주지 않는다", () => {
    for (const label of ["수리 진행중", "수리 대기중", "수리완료됨", "출하", "대기"]) {
      assert.equal(portalStatusCarriesTargetDate(label), false, `${label} 에 붙는다`);
    }
  });
});

describe("🔴 ③ 붙는 줄 — 문구와 날짜", () => {
  test("⑤ 머리말은 「목표 완료일」이다 — 「목표 출하일」이 아니다", () => {
    assert.equal(PORTAL_TARGET_DATE_NOTE_LABEL, "목표 완료일");
    assert.equal(PORTAL_TARGET_DATE_NOTE_LABEL.includes("출하"), false);
  });

  test("네 상태 + 날짜 → 「목표 완료일 : 2026-12-20」", () => {
    assert.equal(
      portalTargetDateNoteLine({
        ...ON,
        statusLabel: "수리 중",
        internalTargetShipmentDate: TARGET_DATE,
      }),
      `목표 완료일 : ${TARGET_DATE}`
    );
  });

  test("🔴 날짜가 없으면 **null** — 꼬리표만 붙는 일이 없다", () => {
    for (const date of [null, undefined, "", "   "]) {
      assert.equal(
        portalTargetDateNoteLine({
          ...ON,
          statusLabel: "수리 완료",
          internalTargetShipmentDate: date as string | null,
        }),
        null,
        `${JSON.stringify(date)} 인데 줄이 생겼다`
      );
    }
    // 🔵 짝 — 「언제나 null」이라서 통과한 것이 아니다.
    assert.notEqual(
      portalTargetDateNoteLine({
        ...ON,
        statusLabel: "수리 완료",
        internalTargetShipmentDate: TARGET_DATE,
      }),
      null
    );
  });

  test("🔴 네 상태 밖이면 날짜가 있어도 null 이다", () => {
    for (const label of STATUSES_WITHOUT_TARGET_DATE) {
      assert.equal(
        portalTargetDateNoteLine({
          ...ON,
          statusLabel: label,
          internalTargetShipmentDate: TARGET_DATE,
        }),
        null,
        `${label} 에 줄이 생겼다`
      );
    }
    assert.equal(
      portalTargetDateNoteLine({
        ...ON,
        statusLabel: null,
        internalTargetShipmentDate: TARGET_DATE,
      }),
      null
    );
  });
});

/*
 * ⑥ 🔴 **양식마다의 스위치** (2026-12-14, 같은 날 다음 조각)
 *
 * 쓰는 분: 「고객 안내 현황 창에서 **양식별로** 목표완료일을 넣을지 뺄지 **선택**할
 * 수 있었으면 좋겠어」. 켬/끔은 DB 에 있고(`customer_portal_form_settings`), 줄에
 * 실려 이 함수까지 온다. 🔴 **행이 없으면 켬**이라는 규칙은 이 함수가 아니라
 * domain/customer-portal-form-settings.ts 가 갖는다 — 그쪽 시험이 따로 문다.
 *
 * 🔴 여기서 재는 것은 「끄면 **아무것도** 안 붙는가」 하나다. 끄는 것이 뜻을 갖는
 * 자리가 **붙을 조건이 다 맞은 줄**이라, 상태 넷 × 비고 있음/없음을 다 돌린다.
 */
describe("🔴 ⑥ 꺼 둔 양식 — 붙을 조건이 다 맞아도 안 붙는다", () => {
  test("🔵 먼저 — 같은 줄을 켜면 붙는다(아래가 「조건이 안 맞아서」 통과하는 것이 아니다)", () => {
    for (const label of PORTAL_TARGET_DATE_NOTE_STATUS_LABELS) {
      assert.equal(
        portalTargetDateNoteLine({
          showsInternalTargetDate: true,
          statusLabel: label,
          internalTargetShipmentDate: TARGET_DATE,
        }),
        `목표 완료일 : ${TARGET_DATE}`,
        `켠 양식의 「${label}」 줄에 안 붙는다`
      );
    }
  });

  test("🔴 끄면 네 상태 **전부**에서 null 이다", () => {
    for (const label of PORTAL_TARGET_DATE_NOTE_STATUS_LABELS) {
      assert.equal(
        portalTargetDateNoteLine({
          showsInternalTargetDate: false,
          statusLabel: label,
          internalTargetShipmentDate: TARGET_DATE,
        }),
        null,
        `껐는데 「${label}」 줄에 붙었다`
      );
    }
  });

  test("🔴 끄면 비고가 **사람이 친 글 그대로**다 — 있든 없든", () => {
    assert.equal(
      portalNoteWithTargetDate({
        showsInternalTargetDate: false,
        statusLabel: "수리 중",
        statusNote: "부품 입고 대기 중",
        internalTargetShipmentDate: TARGET_DATE,
      }),
      "부품 입고 대기 중"
    );
    assert.equal(
      portalNoteWithTargetDate({
        showsInternalTargetDate: false,
        statusLabel: "수리 중",
        statusNote: null,
        internalTargetShipmentDate: TARGET_DATE,
      }),
      ""
    );
  });

  test("🔴 `portalStatusCarriesTargetDate` 는 스위치를 **안 본다** — 상태만 보는 판정이다", () => {
    // 🔵 이 함수는 인자가 상태 글자 하나뿐이라 끌 길이 없다. 설정 화면 쪽에서
    //    「이 상태는 함께 나가는 쪽인가」를 묻는 데 쓰므로 그것이 맞다 — 켬/끔까지
    //    섞으면 「어느 양식 기준인가」를 되물어야 한다. 붙는가의 최종 답은 언제나
    //    portalTargetDateNoteLine 이다.
    assert.equal(portalStatusCarriesTargetDate("수리 중"), true);
    assert.equal(
      portalTargetDateNoteLine({
        showsInternalTargetDate: false,
        statusLabel: "수리 중",
        internalTargetShipmentDate: TARGET_DATE,
      }),
      null,
      "최종 판정이 스위치를 안 본다"
    );
  });
});

describe("🔴 ④ 사람이 친 비고와 합치기", () => {
  const source = (overrides: Partial<Parameters<typeof portalNoteWithTargetDate>[0]> = {}) => ({
    ...ON,
    statusLabel: "수리 중",
    statusNote: "부품 입고 대기 중",
    internalTargetShipmentDate: TARGET_DATE,
    ...overrides,
  });

  test("비고가 있으면 **사람 글 뒤에** 붙는다 — 밀지 않는다", () => {
    const text = portalNoteWithTargetDate(source());
    assert.equal(text, `부품 입고 대기 중\n목표 완료일 : ${TARGET_DATE}`);
    // 🔴 첫 줄이 사람이 친 글 그대로다.
    assert.equal(text.split("\n")[0], "부품 입고 대기 중");
    assert.ok(text.startsWith("부품 입고 대기 중"), "사람이 친 글이 뒤로 밀렸다");
  });

  test("잇는 글자는 **줄바꿈**이다 — 엑셀이 「자동 줄 바꿈」으로 두 줄로 보여 준다", () => {
    assert.equal(PORTAL_TARGET_DATE_NOTE_SEPARATOR, "\n");
    assert.equal(portalNoteWithTargetDate(source()).split("\n").length, 2);
  });

  test("비고가 비었으면 목표 완료일 줄만 — 앞에 빈 줄이 생기지 않는다", () => {
    for (const note of [null, "", "   "]) {
      const text = portalNoteWithTargetDate(source({ statusNote: note }));
      assert.equal(text, `목표 완료일 : ${TARGET_DATE}`, `${JSON.stringify(note)} 에서 어긋났다`);
    }
  });

  test("🔴 안 붙는 줄의 비고는 **한 글자도 안 바뀐다**", () => {
    // 네 상태 밖.
    assert.equal(
      portalNoteWithTargetDate(source({ statusLabel: "점검중" })),
      "부품 입고 대기 중"
    );
    // 날짜가 없다.
    assert.equal(
      portalNoteWithTargetDate(source({ internalTargetShipmentDate: null })),
      "부품 입고 대기 중"
    );
    // 상태를 안 정했다.
    assert.equal(portalNoteWithTargetDate(source({ statusLabel: null })), "부품 입고 대기 중");
  });

  test("비고도 날짜도 없으면 빈 글자다 — 엑셀에서 빈 칸이 된다", () => {
    assert.equal(
      portalNoteWithTargetDate(
        source({ statusNote: null, internalTargetShipmentDate: null })
      ),
      ""
    );
  });

  test("🔴 비고 가운데 줄바꿈은 그대로 둔다 — 우리 줄은 맨 뒤에 하나만 더 붙는다", () => {
    const text = portalNoteWithTargetDate(source({ statusNote: "첫 줄\n둘째 줄" }));
    assert.equal(text, `첫 줄\n둘째 줄\n목표 완료일 : ${TARGET_DATE}`);
    assert.equal(text.split("\n").length, 3);
  });
});
