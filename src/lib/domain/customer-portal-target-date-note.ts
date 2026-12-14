/**
 * ============================================================================
 * 「고객 안내 현황」 — 네 상태의 줄은 **사내 목표 완료일**을 비고에 함께 내보낸다
 * ============================================================================
 * 쓰는 분 개선요청(2026-12-14): 「현 진행 상황이 [수리 대기 · 수리 중 · 수리 완료 ·
 * 출하대기]일 경우 그 건의 사내 목표 완료일을 비고란에 적어 줘」.
 *
 * ── 🔴 문구는 「목표 **완료**일」이다 ───────────────────────────────────────
 * 요청 원문은 「목표 출하일」이었고, 2026-12-14 에 **「목표 완료일」로 정했다**.
 * 같은 칸의 이름을 2026-11-03 에 사내 화면에서 「사내 목표 완료일」로 바꾼 결정과
 * 맞추기 위해서다(components/repair-cases/internal-target-completion-date-label.test.ts).
 * 🔴 **칸 이름(`internal_target_shipment_date` · `internalTargetShipmentDate`)은
 * 그대로다** — 사람이 읽는 글자만 바뀐 것이고, 열쇠까지 바꾸면 시스템끼리 같은 것을
 * 맞대 볼 수가 없다(db/queries/customer-portal.ts 의 그 칸 주석).
 *
 * ── 🔴 DB 에는 한 글자도 쓰지 않는다 ───────────────────────────────────────
 * 사람이 친 비고(`repair_case_customer_status.note`)는 **건드리지 않는다.** 합치는
 * 일은 내보낼 때(그리고 화면에 미리 보일 때) 이 함수가 한다. 저장해 두면 셋이 따라온다:
 *   · 사내 목표 완료일을 고친 뒤에도 비고에는 **옛 날짜**가 남는다.
 *   · 상태가 네 가지 밖으로 바뀌어도 꼬리표가 떨어지지 않는다.
 *   · 사람이 지워도 다음 저장이 **다시 써 넣는다** — 지운 사람은 영문을 모른다.
 *
 * ── 🔴 상태에는 안정된 열쇠가 없다 — 이 파일이 그 울타리의 한쪽이다 ─────────
 * 판정의 재료인 `customer_status_options.label` 은 설정 화면에서 **사람이 고치는 자유
 * 입력**이다(db/mutations/customer-status-options.ts). 누가 「수리 중」을 「수리
 * 진행중」으로 고치면 이 기능은 **오류 한 줄 없이 아무 건에도 안 붙는다.**
 *
 * 그래서 셋을 세워 둔다:
 *   1. **글자 비교는 공백을 지우고 한다**(foldStatusLabel). 운영 실측(2026-12-14)의
 *      네 글자는 `수리 대기` · `수리 중` · `수리 완료` · `출하대기` 로 **공백이
 *      들쑥날쑥하다** — 요청 원문은 `수리대기` 였다. 관리자가 공백을 넣거나 빼도
 *      안 깨져야 한다. 🔴 지우는 것은 **공백뿐**이다: 낱말 자체가 바뀐 것(「수리
 *      진행중」)까지 받아 주면 울타리가 뜻을 잃는다.
 *   2. **화면이 「함께 나갈 글자」를 미리 보여 준다** — 「고객 안내 현황」의 비고
 *      입력칸 **아래**에 붙을 줄이 그대로 뜬다(CustomerPortalScreen.tsx). 이름을
 *      고쳐 기능이 멈추면 그 줄이 **보이던 자리에서 사라져** 담당자 눈에 띈다.
 *      🔴 **그 화면과 내보내기가 이 함수 하나를 부른다.** 두 곳에 따로 적으면
 *      「화면에는 보이는데 파일에는 안 나가는」 날이 온다.
 *   3. **아래 네 글자를 설치 기본값과 맞대 본다** — 시험이 schema 의
 *      `DEFAULT_CUSTOMER_STATUS_LABELS`(설치할 때 넣는 일곱) 뒤 넷과 견준다
 *      (customer-portal-target-date-note.test.ts). 운영 DB 의 값까지 볼 수는 없지만
 *      **그 값의 출처**는 저장소 안에 있으므로, 거기서 글자가 바뀌면 먼저 걸린다.
 *
 * ── 🔵 다음 조각이 여기에 스위치를 단다 (2026-12-14) ───────────────────────
 * 쓰는 분이 같은 날 「비고에 붙일지 안 붙일지 **고를 수 있게** 해 달라」고 했다.
 * 고르는 단위(건마다인지 · 고객사마다인지 · 상태마다인지)는 아직 정하는 중이라 이
 * 조각에서는 만들지 않았다. 🔴 **「이 줄에 붙이나」를 답하는 자리는 아래
 * portalTargetDateNoteLine 하나뿐**이므로, 그 스위치는 그 함수 한 곳에 들어오면
 * 된다 — 부르는 쪽(엑셀 · 화면)은 한 줄도 안 고치고.
 *
 * ── 쓰는 분이 확정한 나머지 (2026-12-14) ───────────────────────────────────
 *   · 목표 완료일이 **비어 있으면 아무것도 안 붙인다.** 「-」 도 「미정」도 고객에게
 *     보내지 않는다 — 안 적힌 건이 흔해서(「사내 목표 완료일 미등록」 알림이 따로 있다)
 *     빈 꼬리표가 고객사 파일을 뒤덮는다.
 *   · 네 상태 **밖이면 안 붙는다.** 앞 셋(점검대기 · 점검중 · PO대기중)이 그렇다.
 *
 * ── 세 고객사 파일에 **모두** 나간다 ───────────────────────────────────────
 * 비고 열은 ICD · INVENIA · JUSUNG 세 양식에 다 있다(domain/customer-portal-forms.ts).
 * 한 곳만 켜는 길은 없다 — 켠다면 양식 쪽을 고쳐야 한다.
 * ============================================================================
 */

/** 비고에 붙는 줄의 머리말. 🔴 「목표 출하일」이 아니다(위 머리말). */
export const PORTAL_TARGET_DATE_NOTE_LABEL = "목표 완료일";

/**
 * 사람이 친 비고와 목표 완료일 줄을 잇는 글자 — **줄바꿈**이다.
 *
 * 🔴 엑셀 칸에서 두 줄로 **보인다**는 것까지 확인하고 고른 것이다. 통합문서 쪽이
 * 줄바꿈이 든 칸에 그 자리 서식의 사본을 만들어 「자동 줄 바꿈」을 켠다
 * (xlsx/customer-portal-export-workbook.ts 의 isMultiLineText → wrapText). 🔵 그 처리는
 * **견적서 번호 열 전용이 아니라 값에 줄바꿈이 있는 모든 칸**에 걸리므로 비고 칸도
 * 그대로 받는다. ` / ` 로 이으면 사람이 적은 말과 우리가 붙인 말이 한 줄에 섞여,
 * 비고가 길 때 어디까지가 담당자 말인지 읽히지 않는다.
 */
export const PORTAL_TARGET_DATE_NOTE_SEPARATOR = "\n";

/**
 * 목표 완료일이 함께 나가는 상태 **네 가지**(운영 실측 2026-12-14,
 * `customer_status_options`). 공백까지 운영에 적힌 그대로 적어 둔다 — 견주기 전에
 * 공백을 지우므로(foldStatusLabel) 이 글자의 공백이 판정을 좌우하지는 않지만,
 * **운영에 무엇이 적혀 있는지**를 여기서 읽을 수 있어야 한다.
 */
export const PORTAL_TARGET_DATE_NOTE_STATUS_LABELS = [
  "수리 대기",
  "수리 중",
  "수리 완료",
  "출하대기",
] as const;

/**
 * 견줄 수 있는 모양으로 — **공백만** 지운다. `\s` 는 전각 공백(`　`)과
 * 줄바꿈도 함께 걷는다(이 저장소의 normalizePortalExportHeader 와 같은 방식).
 */
function foldStatusLabel(label: string | null | undefined): string {
  return typeof label === "string" ? label.replace(/\s+/g, "") : "";
}

const FOLDED_STATUS_LABELS: ReadonlySet<string> = new Set(
  PORTAL_TARGET_DATE_NOTE_STATUS_LABELS.map(foldStatusLabel)
);

/**
 * 이 상태의 줄은 목표 완료일을 함께 내보내는가 — **상태 글자만** 보는 판정이다.
 *
 * 🔴 상태를 아직 안 정한 줄(`null`)은 당연히 거짓이다 — 고객 화면에 `-` 로 보이는
 * 줄이다. 🔵 「그래서 이 줄에 실제로 붙는가」는 날짜까지 함께 보는 아래
 * portalTargetDateNoteLine 이 답한다(파일 머리말 — 스위치가 들어올 자리도 거기다).
 */
export function portalStatusCarriesTargetDate(statusLabel: string | null | undefined): boolean {
  const folded = foldStatusLabel(statusLabel);
  return folded !== "" && FOLDED_STATUS_LABELS.has(folded);
}

/** 판정에 쓰는 줄 하나. 🔴 `CustomerPortalItem` · `PortalExportItem` 이 이 모양을 만족한다. */
export type PortalTargetDateNoteSource = {
  statusLabel: string | null;
  internalTargetShipmentDate: string | null;
};

/**
 * 비고에 **덧붙는 줄**. 안 붙으면 `null` 이다 — 네 상태 밖이거나 날짜가 비었을 때다.
 *
 * 🔴 **「이 줄에 붙이나」를 답하는 자리는 여기 하나다.** 엑셀도 화면도 이것만 부르고
 * 제 판단을 더하지 않는다 — 쓰는 분이 요청한 「붙일지 말지 고르는」 기능도 이 함수
 * 한 곳에 들어오면 된다(파일 머리말).
 *
 * 🔵 날짜의 모양은 보지 않고 **비었는지만** 본다. 들어오는 값은 drizzle `date()` 가
 * 주는 `"YYYY-MM-DD"` 그대로이고(queries/customer-portal.ts), 모양을 여기서 한 번 더
 * 못 박으면 언젠가 그 모양이 바뀐 날 **아무 말 없이 안 붙는** 쪽으로 고장 난다.
 */
export function portalTargetDateNoteLine(
  source: PortalTargetDateNoteSource
): string | null {
  if (!portalStatusCarriesTargetDate(source.statusLabel)) return null;
  const date =
    typeof source.internalTargetShipmentDate === "string"
      ? source.internalTargetShipmentDate.trim()
      : "";
  if (date === "") return null;
  return `${PORTAL_TARGET_DATE_NOTE_LABEL} : ${date}`;
}

/**
 * **고객에게 나가는 비고 전문** — 사람이 친 글 뒤에 목표 완료일 줄이 붙는다.
 * 붙을 것이 없으면 사람이 친 글 그대로이고, 사람이 친 글이 없으면 그 줄만이다.
 *
 * 🔴 **앞에 붙이지 않는다**(쓰는 분 결정 2026-12-14) — 앞에 붙이면 담당자가 쓴 말이
 * 아래로 밀려, 칸이 좁은 고객사 표에서 **사람 말이 안 보인다.**
 *
 * 🔵 비고에 이미 같은 줄이 적혀 있어도 **지우거나 접지 않는다.** 사람이 친 글은
 * 사람 것이고, 우리가 말없이 손대면 「내가 적은 게 왜 사라지지」가 된다. 저장되는
 * 값이 아니라 쌓이지도 않는다(머리말 — DB 에는 쓰지 않는다).
 */
export function portalNoteWithTargetDate(
  source: PortalTargetDateNoteSource & { statusNote: string | null }
): string {
  const note = typeof source.statusNote === "string" ? source.statusNote.trim() : "";
  const line = portalTargetDateNoteLine(source);
  if (line === null) return note;
  if (note === "") return line;
  return `${note}${PORTAL_TARGET_DATE_NOTE_SEPARATOR}${line}`;
}
