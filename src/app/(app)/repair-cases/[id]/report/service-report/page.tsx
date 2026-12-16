import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import ServiceReportForm from "@/components/repair-cases/report/service-report/ServiceReportForm";
import { resolveActingUserForSession } from "@/lib/auth/acting-user";
import { getPermissionLevel } from "@/lib/auth/permission-resolver";
import { canOpenRepairCaseDetailTab } from "@/lib/auth/repair-case-detail-tab-access";
import {
  SERVICE_REPORT_PERMISSION_AREA,
  canDeleteServiceReports,
  canEditServiceReports,
} from "@/lib/auth/service-report-authorization";
import { readSession } from "@/lib/auth/session";
import {
  getServiceReportForEdit,
  listServiceReportsForRepairCase,
} from "@/lib/db/queries/service-reports";
import { toKstDateOnly } from "@/lib/domain/date-only";
import { repairCaseDetailHrefs } from "@/lib/domain/repair-case-detail-tabs";
import type { ServiceReportBodyMetrics } from "@/lib/domain/service-report-body-wrap";
import {
  createServiceReportFormValues,
  SERVICE_REPORT_DEFAULT_KIND,
} from "@/lib/domain/service-report-form";
import { serviceReportKindFromParam } from "@/lib/domain/service-report-kind-param";
import { resolveRepairCaseForServer } from "@/lib/server/repair-case-resolver";
import { readServiceReportTemplateForCase } from "@/lib/storage/service-report-template";
import {
  SERVICE_REPORT_BODY_ROW_LAYOUT,
  SERVICE_REPORT_MAX_REMARK_ROWS,
} from "@/lib/validation/service-report-input";
import { serviceReportFormValues } from "@/lib/validation/service-report-save-input";
import {
  readServiceReportChoices,
  type ServiceReportChoices,
} from "@/lib/xlsx/service-report-choices";
import {
  SERVICE_REPORT_ACTIONS_INTRO,
  SERVICE_REPORT_CAUSE_LABELS,
  SERVICE_REPORT_FINDINGS_INTRO,
  SERVICE_REPORT_MATCHER_INSPECTION_ACTIONS,
  SERVICE_REPORT_MATCHER_INSPECTION_FINDINGS,
  SERVICE_REPORT_MATCHER_REPAIR_SUMMARY,
  SERVICE_REPORT_MAX_BODY_ROWS,
  SERVICE_REPORT_SUMMARY_INTRO,
  readServiceReportBodyMetrics,
} from "@/lib/xlsx/service-report-template";

/**
 * ============================================================================
 * /repair-cases/{id}/report/service-report — 검사·수리 보고서를 채우는 화면
 * ============================================================================
 * 「보고서」 탭 **아래에 붙는 자식 주소**다. 탭 강조는 최장 일치로 정해지므로
 * (`domain/repair-case-detail-tabs.ts` 의 `resolveActiveTabHref`) 이 자식
 * 주소에서도 「보고서」 탭이 강조된 채로 남는다 — 진단 Flowchart 의
 * `/diagnosis/[flowchartId]` 와 같은 구조다.
 *
 * ── 🔴 드롭다운 목록은 양식에서 읽는다 ─────────────────────────────────
 * 「상황」과 「품명」의 목록을 화면 코드에 베껴 두면, 사람이 Excel 에서 항목을
 * 하나 더한 날 화면만 뒤처진다. 그 어긋남은 아무 오류도 내지 않는다 — 아무도
 * 못 고르는 항목이 될 뿐이라 몇 달이 지나도 모른다.
 *
 * 검사·수리 두 양식은 같은 통합문서라 목록이 같다. 한 번만 읽는다.
 *
 * ── 🔴 양식을 못 읽어도 화면은 살아 있어야 한다 ────────────────────────
 * 경로가 설정 안 됐거나 파일이 없으면 `readServiceReportTemplate` 이 던진다.
 * 서버 컴포넌트에서 던지면 **화면이 통째로 죽어** 사람은 빈 오류 페이지를 본다.
 * 그래서 여기서 잡아 목록 없이 그리고, 무슨 일인지 한 줄로 알려 준다. 내려받기
 * 버튼도 함께 잠근다 — 어차피 라우트가 503 을 준다.
 *
 * 🔴 **오류 메시지에 경로를 담지 않는다.** 오류가 디스크 구조를 알려 주는
 * 창구가 되면 안 된다(`storage/service-report-template.ts` 의 같은 판단).
 * 경로는 그쪽이 서버 로그에만 남긴다.
 *
 * ── 이 화면이 열리는 두 가지 ────────────────────────────────────────────
 *   · **새로 만들기** — `?kind=` 로 온다. 저장하면 새 장이 생긴다.
 *   · **고치기**     — `?id=` 로 온다. 저장하면 그 장이 갱신된다.
 *
 * ── 🔴 왜 자식 경로가 아니라 `?id=` 인가 ────────────────────────────────
 * `.../service-report/{보고서id}` 라는 자식 경로를 만들면 **거의 같은 서버
 * 컴포넌트가 두 벌**이 된다 — 양식 읽기, 드롭다운 목록, 상한, 원인 라벨, 인가,
 * 폼에 넘길 것들이 전부 같고 다른 것은 «초기값을 어디서 얻는가» 하나뿐이다. 두
 * 벌이 되면 한쪽만 고쳐지는 날이 오고, 그 증상은 오류가 아니라 **한쪽 길로 연
 * 폼만 상한이 낡은 것** 같은 조용한 어긋남이다(이 기능이 계속 경계하는 그
 * 실패다 — `validation/service-report-save-input.ts` 의 '왜 두 방향이 한 파일에
 * 있나').
 *
 * 게다가 「보고서」 탭에는 **이미 `?kind=` 라는 시작 조건**이 실려 온다. 「무엇을
 * 열 것인가」를 정하는 값 둘을 같은 자리에 두는 편이, 하나는 질의문자열이고
 * 하나는 경로 조각인 것보다 읽기 쉽다.
 *
 * 탭 강조는 어느 쪽이든 같다 — `resolveActiveTabHref` 는 **경로**의 최장 일치라
 * 질의문자열을 보지 않는다. 그러니 강조는 이 판단의 근거가 아니다.
 *
 * 🔴 `?id=` 와 `?kind=` 가 함께 오면 **`?id=` 가 이긴다.** 저장된 장의 종류는 그
 * 장에 적혀 있고, 주소의 값이 그것을 덮으면 다시 열 때마다 종류가 바뀐 폼이
 * 열린다.
 *
 * ── `?kind=` 는 **시작값만** 정한다 ─────────────────────────────────────
 * 「보고서」 탭의 갈림길 화면이 `?kind=INSPECTION` · `?kind=REPAIR` 를 붙여
 * 보낸다. 세 가지를 지킨다:
 *
 *   · 🔴 **주소를 그대로 믿지 않는다.** 손으로 고칠 수 있는 자리라 두 값 중
 *     하나일 때만 쓴다(`serviceReportKindFromParam`). 아니면 폼 씨앗의 기본값이다.
 *   · **화면 안에서 바꾸는 길은 그대로다.** 여기서 정하는 것은 처음 고를 값뿐이다.
 *   · ⚠️ **브라우저 임시보관이 이긴다.** 임시보관에 든 종류는 사람이 고른
 *     것이므로, 주소의 값은 임시보관이 없을 때만 쓰인다 — 폼이
 *     `edited ?? restoredDraft?.values ?? initialValues` 로 갈라 두었고, 주소는
 *     그중 **맨 마지막 칸**인 `initialValues` 에만 얹힌다.
 * ============================================================================
 */

export const metadata: Metadata = {
  title: "검사·수리 보고서 | DSS A/S 관리 시스템",
};

export const dynamic = "force-dynamic";

const TEMPLATE_UNAVAILABLE_MESSAGE =
  "양식을 읽을 수 없어 목록을 불러오지 못했습니다. 관리자에게 문의해 주세요.";

/**
 * 🔴 주소에 실려 온 보고서 id 를 **조회에 넣기 전에** 걸러 낸다. uuid 가 아닌
 * 글자가 그대로 조회로 들어가면 Postgres 가 22P02 로 던져 화면이 통째로 오류
 * 페이지가 된다 — 손으로 고칠 수 있는 자리라 실제로 일어난다.
 *
 * 같은 이름이 두 번 오면(`?id=a&id=b`) 어느 쪽을 열어야 하는지 알 수 없다. 하나를
 * 골라 여는 대신 **없는 것으로 본다** — 엉뚱한 장을 열어 그 위에 저장하게 하는
 * 것보다 낫다.
 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

function serviceReportIdFromParam(value: string | string[] | undefined): string | null {
  if (typeof value !== "string") return null;
  return UUID_PATTERN.test(value) ? value : null;
}

export default async function ServiceReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  /** 같은 이름이 두 번 올 수 있는 자리라 배열도 받는다 — 판단은 도메인 함수가 한다. */
  searchParams: Promise<{ kind?: string | string[]; id?: string | string[] }>;
}) {
  const { id } = await params;
  const { kind: kindParam, id: serviceReportIdParam } = await searchParams;

  // 상위 (app) 레이아웃이 이미 세션을 확인하지만, 이 화면은 고객사로 나가는
  // 문서를 짓는 자리라 방어적으로 한 번 더 본다. 살아 있는 계정을 다시 읽는
  // 것도 라우트와 같은 이유다 — 강등·정지된 계정이 예전 세션으로 남아 있는
  // 상태에서 폼을 다 채우고 나서 403 을 받는 것보다 낫다.
  const session = await readSession();
  if (!session) redirect("/login");
  const actingUser = await resolveActingUserForSession(session);
  if (!actingUser) redirect("/login");

  const resolved = await resolveRepairCaseForServer(id);
  if (!resolved) notFound();

  /**
   * 🔴 **「보고서」 탭에 못 들어가는 사람은 여기도 못 들어온다**(2026-11-12). 이 주소는
   * 그 탭의 자식이라, 탭만 막고 자식을 두면 주소를 직접 쳐서 그대로 들어와진다 —
   * 가린 것이 아니다. 레이아웃·탭 화면과 **같은 창구·같은 열쇠**를 부른다
   * (`auth/repair-case-detail-tab-access.ts`). 형제 화면(`print/page.tsx`)과 같은
   * 모양으로 404 를 낸다: 고객사로 나가는 문서를 짓는 자리라 존재 자체를 알리지 않는다.
   *
   * 🔴 아래 `level` 로 하는 판정들은 **그대로 둔다** — 「만들고 고칠 수 있는가」는
   * 종전대로 service-report-authorization.ts 가 답한다. 문턱이 둘이고 뜻이 다르다.
   */
  if (!(await canOpenRepairCaseDetailTab(actingUser, "report"))) notFound();

  /**
   * 저장된 장을 여는 길. 🔴 **주소에 `id` 가 있는데 읽을 수 없으면 404 다** —
   * 새 보고서 화면으로 슬쩍 떨어뜨리지 않는다. 고치러 온 사람에게 빈 폼을 주면
   * 그것을 저장하는 순간 **한 장 더 생긴다.**
   */
  const hasServiceReportIdParam = serviceReportIdParam !== undefined;
  const serviceReportId = serviceReportIdFromParam(serviceReportIdParam);
  if (hasServiceReportIdParam && serviceReportId === null) notFound();

  const saved = serviceReportId === null ? null : await getServiceReportForEdit(serviceReportId);
  // 지워진 장은 조회가 이미 `null` 로 답한다(`queries/service-reports.ts`).
  if (serviceReportId !== null && !saved) notFound();
  /**
   * 🔴 **이 접수 건의 보고서가 맞는가.** 아니면 남의 건의 보고서를 이 건의 주소로
   * 열어 고치는 길이 된다 — 저장은 접수 건을 옮기지 않으므로 겉보기에는 이 건에
   * 딸린 것처럼 보이는데 실제로는 다른 건의 문서가 고쳐진다.
   */
  if (saved && saved.repairCaseId !== resolved.id) notFound();

  const level = await getPermissionLevel(actingUser, SERVICE_REPORT_PERMISSION_AREA);

  /**
   * ══════════════════════════════════════════════════════════════════════
   * 🔴 **이 화면이 열고 있는 보고서 종류** — 양식을 고르는 데 쓴다 (2026-11-27)
   * ══════════════════════════════════════════════════════════════════════
   * 아래 양식 읽기가 2026-10-18 부터 **언제나 `"REPAIR"`** 였다. 지금은 네 양식의
   * `<cols>` 가 한 글자도 다르지 않아 결과가 같지만, 검사 양식만 폭이 달라지는 날
   * **작성 화면은 수리 양식 폭으로 그리고 채우개는 검사 양식으로 채운다** — 아무
   * 오류도 안 나고 미리보기만 거짓말이 된다.
   *
   * 차례는 폼 초기값을 만드는 차례와 **같아야 한다**(아래 `initialValues`):
   *   저장된 장의 종류 → 주소의 `?kind=` → 기본값
   * 기본값은 폼 씨앗이 쓰는 그 상수다 — 여기 `"REPAIR"` 를 다시 적으면 기본값이
   * 바뀌는 날 화면과 폼이 서로 다른 종류를 연다.
   *
   * ⚠️ **화면 안에서 종류를 바꾸면 이 값은 안 따라간다.** 「보고서 종류」 드롭다운은
   * 브라우저에서 도는데 폭은 서버가 한 번 읽어 내려보낸 것이기 때문이다. 지금
   * 양식 넷의 폭이 같아 눈에 보이는 차이는 없고, 갈라지는 날에는 **양식별 폭을 둘 다
   * 내려보내고 폼이 고르는** 모양이 되어야 한다(그때 고칠 자리는 이 한 줄이 아니라
   * `ServiceReportForm` 의 props 다).
   */
  const templateKind =
    saved?.values.kind ?? serviceReportKindFromParam(kindParam) ?? SERVICE_REPORT_DEFAULT_KIND;

  /**
   * 🔴 **수리보고서를 새로 만들 때, 같은 접수 건의 검사보고서를 베껴 온다**
   * (2026-12-03 사용자 결정 · 2026-12-16 에 장비 셋 다로 넓혔다).
   *
   * ── 🔴 언제 안 읽는가 ──────────────────────────────────────────────────
   * 조건 둘이 **다 맞을 때만** DB 를 친다. 하나라도 어긋나면 **조회를 아예 안
   * 한다** — 보고서를 여는 흔한 길(저장된 장 열기 · 검사보고서 만들기)에 쿼리를
   * 두 번 더 얹지 않는다.
   *
   *   · `saved === null`      — **새로 만드는 중**이어야 한다. 저장된 장을 열 때는
   *                             저장된 값이 이기고, 베낀 글이 그것을 덮으면 안 된다.
   *   · `templateKind` 가 REPAIR
   *
   * 🔴 **장비 종류는 더 이상 안 본다**(2026-12-16 사용자 결정 — 「제너레이터, T/C의
   * 경우도 같은 기능을 지원해줘」). 그래서 제너레이터·T/C 수리보고서를 새로 열 때도
   * 질의 둘이 늘었다 — 위 「안 읽는가」 목록에서 제너레이터가 빠진 까닭이다.
   *
   * ── 🔴 왜 기존 함수 둘을 잇는가 ────────────────────────────────────────
   * 본문은 `service_report_lines` 에 **줄 단위로** 저장돼 있고, 그것을 폼 값으로
   * 되돌리는 규칙(구역 차례 · **빈 줄도 한 번호를 차지한다**)이
   * `getServiceReportForEdit` 안에 있다. 여기서 질의를 새로 쓰면 그 규칙을 **두
   * 벌로** 적게 되고, 한쪽만 고쳐지는 날 사람이 띄워 둔 문단이 조용히 사라진다.
   *
   * 🔵 목록은 이미 **발행일 내림차순 → 만든 시각 내림차순**이라 첫 줄이 가장
   *    최근이다. 검사보고서가 여러 장이면 **마지막에 낸 것**을 베낀다.
   */
  const priorInspection =
    saved === null && templateKind === "REPAIR"
      ? await (async () => {
          const reports = await listServiceReportsForRepairCase(resolved.id);
          const latest = reports.find((report) => report.kind === "INSPECTION");
          if (!latest) return null;
          const detail = await getServiceReportForEdit(latest.id);
          if (!detail) return null;
          // 🔴 여기서는 **읽어 넘기기만** 한다 — 시제를 과거로 옮기는 일은 씨앗이
          //    한다(`createServiceReportFormValues`). 여기서 옮기면 시험이 안 닿는다.
          return { findings: detail.values.findings, actions: detail.values.actions };
        })()
      : null;

  let choices: ServiceReportChoices | null = null;
  let bodyMetrics: ServiceReportBodyMetrics | null = null;
  let templateError: string | null = null;
  try {
    /**
     * 🔴 **그 건이 쓸 바로 그 양식**을 읽는다 — 문서 종류(검사·수리) × 제품 종류
     * (매쳐·제너레이터). 드롭다운 목록 자체는 넷이 같지만(실측 — 네 양식의 칸
     * 구조는 같고 다른 것은 담당자 도장뿐이다), 여기서 아무 양식이나 읽으면 **이
     * 건과 무관한 파일이 설정됐는지 여부가 이 화면의 성패를 가르게 된다.** 이 건이
     * 쓸 파일이 없으면 문서를 만들 때가 아니라 **여기서 먼저** 알려 준다.
     */
    const template = await readServiceReportTemplateForCase(templateKind, resolved.workflowType);
    choices = readServiceReportChoices(template);
    /**
     * 🔴 **본문·비고·라벨 칸의 폭과 비고의 맞춤도 같은 파일에서 읽는다** (2026-10-18 ·
     * 맞춤은 2026-11-27).
     *
     * 미리보기는 브라우저에서 그려지는데 브라우저에는 양식이 없다. 그래서 폭을
     * 화면이 굳혀 들고 있었고, 사용자가 양식 넷에 **도장만 바꿔 저장**한 날 Excel 이
     * 열 너비를 다시 써서(1.875 → 1.90625) 그 값이 틀어졌다 — 채우개는 매번 읽으니
     * 따라갔고 **미리보기만 뒤처졌다.** 미리보기가 문서와 다르게 나누면 그 화면은
     * 없느니만 못하다.
     *
     * 🔴 **드롭다운 목록과 같은 버퍼·같은 try 다.** 양식을 못 읽는 사정은 하나인데
     * 두 군데서 따로 처리하면 한쪽만 살아 있는 반쪽 화면이 생긴다.
     *
     * ⚠️ `readServiceReportBodyMetrics` 는 칸이 말이 안 되게 좁거나 비고의 맞춤을
     * 그릴 수 없으면 던진다. 여기서 부르니 그 던짐도 아래 `catch` 로 들어가고, 화면은
     * 안내를 띄운 채 살아 있다 — 브라우저에서 던졌다면 화면이 통째로 죽었을 자리다.
     */
    bodyMetrics = readServiceReportBodyMetrics(template);
  } catch (err) {
    // 🔴 err.message 를 그대로 내보내지 않는다 — 양식이 바뀌었을 때 나오는 말은
    // 셀 주소가 섞인 개발자용 문장이다(UI_GUIDELINE 11). 자세한 것은 서버 로그다.
    console.error("[service-report-page] 양식의 드롭다운 목록·칸 폭을 읽지 못했다", {
      repairCaseId: resolved.id,
      error: err instanceof Error ? err.message : String(err),
    });
    // 🔴 반쪽으로 두지 않는다 — 목록은 읽혔는데 폭이 안 읽힌 경우도 **둘 다 없음**이다.
    choices = null;
    bodyMetrics = null;
    templateError = TEMPLATE_UNAVAILABLE_MESSAGE;
  }

  /**
   * 폼에 부을 값.
   *
   * 🔴 저장된 장을 열 때는 **이미 있는 변환 함수 하나로만** 푼다
   * (`serviceReportFormValues`). 그 함수가 `findingsIntro` 의 「안 줌(null)」과
   * 「일부러 비움('')」을 가르는 단 하나의 자리다 — 여기서 `?? ""` 같은 것을 새로
   * 적으면 사람이 지운 문장이 다음 문서에 되살아난다.
   */
  const initialValues = saved
    ? serviceReportFormValues(saved.values, SERVICE_REPORT_FINDINGS_INTRO)
    : createServiceReportFormValues({
        repairCase: resolved,
        // 발행일의 기본값. 서버에서 만들어 넘겨야 서버 렌더와 브라우저가 어긋나지 않는다.
        today: toKstDateOnly(new Date()),
        // 🔴 정형 문구 셋은 전부 채우개 옆의 상수에서 온다. 화면 컴포넌트에
        //    문장을 적어 두면 두 벌이 되고, 문구가 바뀐 날 한쪽만 고쳐진다.
        //    ⚠️ 조치·정리의 문구는 **본문의 첫 줄**일 뿐이라 서버는 모른다 —
        //    저장된 장을 열 때는 위의 `serviceReportFormValues` 로 저장된 값이
        //    그대로 오고, 사람이 지운 문구가 되살아나지 않는다.
        findingsIntro: SERVICE_REPORT_FINDINGS_INTRO,
        // 🔴 조치 문구는 **종류마다 다르다**(시제). 두 벌을 통째로 넘기고
        //    씨앗이 그중 하나를 고른다 — 고르는 규칙이 한 자리에만 있다.
        actionsIntro: SERVICE_REPORT_ACTIONS_INTRO,
        summaryIntro: SERVICE_REPORT_SUMMARY_INTRO,
        // 🔴 **매쳐 검사보고서의 기본 멘트 둘**(2026-12-03 사용자 결정). 여기서는
        //    **그냥 넘기기만** 한다 — 쓸지 말지는 씨앗이 정한다
        //    (`createServiceReportFormValues`: 매쳐이고 검사일 때만).
        //    🔴 판정을 여기 두면 「어느 때 쓰는가」가 두 자리가 되고, 종류를
        //       화면에서 바꿀 때의 셈과 어긋난다.
        matcherInspection: {
          findings: SERVICE_REPORT_MATCHER_INSPECTION_FINDINGS,
          actions: SERVICE_REPORT_MATCHER_INSPECTION_ACTIONS,
        },
        // 🔴 **매쳐 수리보고서의 「정리」 고정 멘트**(2026-12-03). 쓸지 말지는 여기서
        //    안 정한다 — 씨앗이 종류·장비로 가른다.
        //    🔴 **매쳐 전용이다.** 그 문구가 「정합 동작」을 말하기 때문이다(씨앗의
        //       `matcherRepair` 주석). 아래 `priorInspection` 과 **칸이 나뉜** 까닭이다.
        matcherRepair: { summary: SERVICE_REPORT_MATCHER_REPAIR_SUMMARY },
        // 🔴 **베껴 온 글**(2026-12-16 에 매쳐·제너레이터·T/C 셋 다로 넓혔다).
        //    🔵 위에서 **수리보고서를 새로 열 때만** 읽었다. 그 밖에는 null 이고,
        //       그러면 확인내용·조치가 지금까지와 똑같다.
        priorInspection,
        // 🔴 형식에서 뽑은 품명은 **이 목록 안에 있을 때만** 골라진다. 양식을 못
        //    읽었으면 빈 목록이 가고, 그러면 아무것도 안 고른다(사람이 고른다).
        productNames: choices?.productNames ?? [],
        // 🔴 갈림길 화면이 고른 종류 — **양식을 고를 때 쓴 바로 그 값**이다
        //    (`templateKind`). 여기서 따로 셈하면 화면은 한 양식으로 그리고 폼은
        //    다른 종류로 열리는 어긋남이 생긴다. 저장된 장을 열 때는 이 길로 오지
        //    않으므로(위 삼항) 저장된 종류가 덮이지도 않는다.
        kind: templateKind,
      });

  return (
    <ServiceReportForm
      repairCaseId={resolved.id}
      // 🔴 저장된 장이면 그 id 와 낙관적 잠금 토큰. 새로 만드는 중이면 null 이다 —
      //    폼은 이 하나로 「만들기」와 「고치기」를 가른다.
      savedReport={saved ? { id: saved.id, version: saved.version } : null}
      // 🔴 화면에서 단추를 감추는 것은 편의일 뿐이다. 실제 경계는 서버 액션 안에
      //    다시 있다(`server/actions/service-reports.ts`).
      canEdit={canEditServiceReports(level)}
      canDelete={canDeleteServiceReports(level)}
      // ⚠️ 2026-10-19 에 `actingUserId` 를 떼었다. 브라우저 임시보관 열쇠에 사람을
      //    가르려고 넘기던 것인데, 그 임시보관이 통째로 없어졌다
      //    (`domain/service-report-draft.ts` 머리말). 화면이 안 쓰는 것을
      //    클라이언트로 내려보내지 않는다.
      intakeNumber={resolved.intakeNumber}
      reportHref={repairCaseDetailHrefs(resolved.id).report}
      initialValues={initialValues}
      // 🔴 두 벌을 그대로 넘긴다 — 화면 안에서 종류를 바꿀 때, **바뀌기 전
      //    종류의 기본 문구**와 견줘 손대지 않은 것만 갈아 끼우기 위해서다
      //    (`serviceReportKindChangePatch`). 저장된 장을 열 때도 넘긴다:
      //    초기값은 저장된 값 그대로이므로 기본 문구와 다르고, 그래서 그 칸은
      //    종류를 바꿔도 그대로 남는다.
      actionsIntro={SERVICE_REPORT_ACTIONS_INTRO}
      // 🔴 상한은 상수에서 온다. 화면이 숫자를 들고 있으면 양식이 늘어난 날
      // 화면만 뒤처지고, 증상은 "왜 안 되는지 모르겠는 400"이 된다.
      limits={{
        maxBodyRows: SERVICE_REPORT_MAX_BODY_ROWS,
        maxRemarkRows: SERVICE_REPORT_MAX_REMARK_ROWS,
        // 🔴 여백·라벨 줄 수도 **같은 길**로 간다. 화면의 남은 줄 수 셈이
        //    문서와 어긋나면 "아직 여유가 있다"고 말해 놓고 내려받기가 실패한다.
        //    셈은 한 벌이고(`countServiceReportBodyRows`), 상수만 여기서 붙인다.
        bodyLayout: SERVICE_REPORT_BODY_ROW_LAYOUT,
      }}
      // 🔴 칸 폭도 **양식에서** 온다 — 화면이 숫자를 들고 있으면 사람이 양식을
      //    저장만 해도(Excel 이 열 너비를 다시 쓴다) 미리보기가 거짓말을 한다.
      //    못 읽었으면 null 이고, 그때 미리보기는 옛 숫자로 물러서지 않고 빠진다.
      bodyMetrics={bodyMetrics}
      choices={choices}
      // 🔴 원인 라벨도 채우개에서 온다. 화면이 사본을 들고 있으면 양식의 라벨이
      //    바뀐 날 화면과 문서가 서로 다른 이름을 부른다 — 오류가 안 나서
      //    아무도 모른다.
      causeLabels={SERVICE_REPORT_CAUSE_LABELS}
      templateError={templateError}
    />
  );
}
