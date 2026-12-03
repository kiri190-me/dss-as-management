/**
 * 🔴 줄 나누기 규칙과 **문서의 모양**(라벨·맺음 표시·여백)은 **이 모듈에 없다.**
 * `domain/service-report-body-wrap.ts` 에 있고 작성 화면의 미리보기가 같은
 * 함수·같은 글자를 쓴다 — 두 벌이 되면 미리보기가 거짓말을 한다(그 파일
 * 머리말). 여기는 그것을 **부르기만** 하고, 부르던 곳이 그대로이게
 * **같은 이름으로 다시 내보낸다**(아래 `export { … }`).
 */
import { excelColumnRangePx } from "@/lib/domain/excel-column-width";
import {
  contentWrapWidth,
  SERVICE_REPORT_BODY_LABELS,
  SERVICE_REPORT_CLOSING_GAP_ROWS,
  SERVICE_REPORT_CLOSING_MARK,
  SERVICE_REPORT_CLOSING_MARK_COLUMN_SHIFT,
  SERVICE_REPORT_CLOSING_TRAILING_ROWS,
  SERVICE_REPORT_REMARK_LABEL,
  SERVICE_REPORT_SECTION_GAP_ROWS,
  serviceReportBodyMetrics,
  serviceReportFindingsLines,
  serviceReportSectionRowCount,
  splitBodyLine,
  type ServiceReportBodyMetrics,
  type ServiceReportColumnWidths,
  type ServiceReportHorizontalAlign,
} from "@/lib/domain/service-report-body-wrap";
import { koreanKyosanDocumentText } from "@/lib/kyosan/report-terms";

export {
  SERVICE_REPORT_BODY_LABELS,
  SERVICE_REPORT_CLOSING_GAP_ROWS,
  SERVICE_REPORT_CLOSING_MARK,
  SERVICE_REPORT_CLOSING_MARK_COLUMN_SHIFT,
  SERVICE_REPORT_CLOSING_TRAILING_ROWS,
  SERVICE_REPORT_REMARK_LABEL,
  SERVICE_REPORT_SECTION_GAP_ROWS,
};

import { ZipArchive } from "./zip-reader";
import { writeZip, type ZipEntryInput } from "./zip-writer";
import {
  clearCell,
  findCell,
  setCellStyle,
  setDate,
  setFormula,
  setInlineString,
  setIsoDate,
  setNumber,
} from "./sheet-patch";
import {
  cloneRowMergeCells,
  parseSheetRows,
  readRowHeightAttribute,
  removeRowMergeCells,
  replaceMergeCell,
  resizeRowBlock,
  setRowHeightAttribute,
  shiftMergeCellRows,
  shiftSqrefRows,
  syncDimension,
  writeSheetRows,
} from "./sheet-rows";
import { createCellTextReader } from "./sheet-text";
import {
  addAlignedCellXfs,
  CALC_CHAIN_PART,
  CONTENT_TYPES_PART,
  enableFullCalcOnLoad,
  removeCalcChainOverride,
  removeCalcChainRelationship,
  readHorizontalAlignment,
  readXfElements,
  resolveSheetDrawingPart,
  resolveSheetPart,
  SHARED_STRINGS_PART,
  shiftDrawingAnchorRows,
  shiftPrintArea,
  STYLES_PART,
  WORKBOOK_PART,
  WORKBOOK_RELS_PART,
} from "./workbook-parts";

/**
 * ============================================================================
 * 검사 보고서 · 수리 보고서 — 두 양식을 한 모듈에서 채운다
 * ============================================================================
 * 두 양식은 **같은 통합문서**다. 실측해 보면 다른 곳이 셋뿐이다:
 *
 *   1. `C11` 제목      — `검　사　보　고　서` / `수　리　보　고　서`
 *   2. `X28` 조치 완료 체크 — 수리에만
 *   3. `AF28` 조치 완료 날짜 — 수리에만(양식에는 `=AO8` 수식으로 들어 있다)
 *
 * 그리고 「정리」 구역이 수리 보고서에만 쓰인다. 나눠 두 벌을 만들면 나머지
 * 99% 가 두 곳에 적히고, 한쪽만 고쳐지는 날이 온다 — 그때 증상은 "검사
 * 보고서만 이상하다" 라서 그 종류를 쓰는 사람이 말해 주기 전에는 아무도
 * 모른다(견적서 채우개 셋을 나눠 두고 겪은 것과 같은 자리).
 *
 * ── 🔴 양식 파일이 '빈 양식'이 아니다 ───────────────────────────────────
 * 두 파일 모두 **실제로 발행된 보고서의 사본**이다. 고객사 이름·형식·L/N·
 * 접수일·인수 No.·원인 체크가 그대로 들어 있다. 그래서 이 채우개는 **자기가
 * 다루는 칸을 하나도 빠짐없이 쓰거나 지운다.** "값을 안 주면 양식 그대로
 * 둔다"는 견적서의 규칙(기본 문구를 살리려는 것)을 여기서는 쓸 수 없다 —
 * 그랬다가는 다른 고객사의 자료가 섞인 문서가 나간다.
 *
 * ── 🔴 양식의 글상자에 견본 글자가 남아 있다 ───────────────────────────
 * 본문 위에는 **투명한 글상자 두 개**가 떠 있다(`xl/drawings/drawing2.xml`).
 * 테두리도 배경도 없어서 눈으로는 셀처럼 보이지만 실제로는 도형이고, 그 안에
 * 견본 글자가 들어 있다:
 *
 *   · 본문 자리를 덮는 상자 — `인수품에 대하여 …` + `～이　상～`
 *   · 라벨 자리를 덮는 상자 — `확　내` / `인　용` / `조  치`(+ 수리는 `정  리`)
 *
 * 그대로 복사해 내보내면 **라벨이 두 번 보이고 본문 첫 줄이 견본 문장과
 * 겹친다.** 그리고 글상자는 크기가 고정이라 본문이 길어져도 늘어나지 않는다.
 *
 * 그래서 **글자만 비우고**(`clearDrawingTextInRows`) 라벨·본문·`～이　상～` 을
 * 전부 셀로 그린다. 🔴 도형 자체는 지우지 않는다 — 지우면 관계(rels)와 그림
 * 번호가 함께 흔들리고, 그 결과는 Excel 의 "복구할 수 없는 내용" 대화상자다.
 *
 * ── 🔴 자리를 어떻게 정했나 ─────────────────────────────────────────────
 * 견적서에서 배운 것은 "행을 코드에 박지 않는다" 였다. 여기서도 같다:
 *
 *   · **본문 29줄** — 양식의 `BC` 열에 글자수 도우미가 공유 수식으로 들어 있다:
 *       `<f t="shared" ref="BC31:BC59" si="0">LEN(H31)</f>`
 *     이 `ref` 가 곧 본문 줄의 범위이고, `LEN(...)` 안의 열이 곧 본문 내용
 *     열이다. 사람이 Excel 에서 본문 줄을 끼워 넣으면 Excel 이 이 `ref` 를
 *     함께 늘려 준다 — 그래서 이것을 읽으면 자리가 양식을 따라간다.
 *     `findBodyBlock` 이 그 일을 한다.
 *   · **라벨 열** — 본문 첫 줄의 병합 칸 중 **내용 열 바로 왼쪽에서 끝나는
 *     것**(`C31:G31`)의 시작 열. 라벨 칸의 너비가 바뀌어도 따라간다.
 *   · **비고 4줄** — 「비　고」 라벨의 병합 칸(`C60:G63`)이 줄 범위와 내용 열을
 *     둘 다 알려 준다. `findLabelledBlock` 이 그 일을 한다.
 *   · **나머지 머리·체크 칸** — 주소를 못 박는다. 대신 **쓰기 전에 그 옆의
 *     라벨 칸이 우리가 아는 글자인지 확인하고, 아니면 던진다**(`assertLayout`).
 *     양식이 바뀌면 엉뚱한 칸에 `○` 를 찍는 대신 멈춘다.
 *
 * ── 🔴 본문이 시작하는 줄은 **양식이 정한다** ───────────────────────────
 * 「확인내용」이 어느 행에서 시작하는지는 코드에 박지 않는다. 원본의 배치가 양식
 * 안에 남아 있다: 라벨 글상자(`Text Box 9`)의 문단이 그것이다. 「확　내」가
 * 1번째, 「조  치」가 14번째, 「정  리」가 27번째 문단이고, 사이는 빈 문단이다.
 * 문단마다 `<a:lnSpc><a:spcPts val="1100"/></a:lnSpc>`(=11.00pt) 로 줄간격이
 * 정확히 박혀 있고, `<a:bodyPr … tIns="18288">` 가 위쪽 안쪽여백을, 앵커의
 * `<xdr:from>` 이 상자가 어느 행 어디쯤에서 시작하는지를 알려 준다. 그래서
 *
 *     N번째 문단의 세로 위치 = rowOff + tIns + (앞 문단들의 줄간격 합)
 *
 * 를 본문 행 높이를 따라 훑어 내려가면 **몇 행에 해당하는지** 나온다
 * (`readSectionStartRows`). 단위는 EMU 이고 `1pt = 12700 EMU` 다.
 *
 * ⚠️ 줄간격은 **문단마다 따로** 읽는다. 두 양식이 같은 통합문서인데도 검사
 * 양식은 앞 14문단이 13pt(라벨 글꼴이 12pt)이고 수리 양식은 11pt(10pt)다.
 * 하나로 뭉뚱그리면 한쪽이 두 행 어긋난다.
 *
 * 양식이 바뀌어 라벨 글상자를 못 찾거나 줄간격을 못 읽으면 **짐작하지 않고
 * 던진다** — `assertLayout` 과 같은 판단이다. 엉뚱한 자리에 그린 문서를
 * 고객사로 내보내는 것보다 멈추는 편이 낫다.
 *
 * ── 🔴 2026-10-31 — 구역은 이제 **이어 붙는다**(설계가 뒤집힌 자리) ──────
 * 그 전까지는 **세 구역이 각자 제 문단 자리에서** 시작했다(수리 32/41/51 ·
 * 검사 32/43). 실제 발행본이 그 모양이었기 때문이고, 이어 붙이면 세 구역이
 * 문서 위쪽에 몰려 우리 문서만 달라 보인다는 것이 그때의 판단이었다 — **틀린
 * 말이 아니었다.** 대신 내용이 짧으면 구역 사이가 일곱 줄까지 벌어졌고, 그
 * 사이는 건마다 달랐다(실측 1~9행).
 *
 * 🔴 **사용자가 그 설계를 알고 뒤집었다**(2026-10-31): 「각각의 본문내용이 끝나고
 * 행을 한 칸만 띄운 다음에 다음 단락의 내용이 나오도록」. 지금은
 *
 *   · 본문의 **첫 줄**만 위 계산을 쓴다(「확인내용」의 자리 = 32행).
 *   · 그 아래로는 구역이 차례로 이어 붙고, 사이는 **언제나 빈 줄 하나**
 *     (`SERVICE_REPORT_SECTION_GAP_ROWS` · `planBodyLayout`).
 *   · 내용이 없는 구역은 통째로 빠진다 — 자리도 빈 줄도 안 먹는다.
 *
 * 「조치」·「정리」의 문단 자리는 이제 **배치에 쓰이지 않는다.** 그래도 계속
 * 읽는다 — 양식이 우리가 아는 모양인지 보는 검사로 남겨 둔 것이다(못 찾으면
 * 던진다).
 *
 * ── 🔴 맺음 표시의 위·아래 — 세 줄씩 (2026-10-31) ───────────────────────
 * 맺음 표시(`～이　상～`)는 **마지막 내용 줄에서 세 줄 띄운 자리**에 앉고, 그
 * 아래로 **세 줄**이 남는다(`SERVICE_REPORT_CLOSING_GAP_ROWS` ·
 * `SERVICE_REPORT_CLOSING_TRAILING_ROWS`). 2026-09-02 에는 한 줄·두 줄이었다.
 *
 * 🔴 아래 세 줄은 이제 **하한이 아니라 전부**다. 블록의 마지막 줄이 곧 세 줄째가
 * 되도록 **블록을 늘리거나 줄인다** — 모자라면 `growBodyBlock` 이 끼워 넣고,
 * 남으면 `shrinkBodyBlock` 이 걷어내 비고·담당·승인·문서번호가 그만큼 위로
 * 올라온다(사용자: 「양식 아래에 비는 줄이 있다면 3행 정도를 제외하고 없애도 될
 * 것 같아」 → 「그 칸을 위로 당기는 것이야」).
 *
 * ── 🔴 「확인내용」만 글상자보다 **한 줄 아래**다 ───────────────────────
 * 위 계산은 「확인내용」에 31행을 준다. 양식의 두 글상자(본문 상자·라벨 상자)가
 * 둘 다 31행을 가리키기 때문이고, 실측으로 확인한 것이다. **그런데 실제
 * 발행본은 32행에서 시작한다** — 2026-09-02 사용자 결정이고, 2026-10-31 에도
 * **그대로 살아 있다**(본문의 첫 줄이 곧 「확인내용」의 자리다).
 *
 * 🔴 그러니 나중에 이 자리를 보고 "글상자 계산이 31을 주는데 왜 32지? 버그인가?"
 * 하고 되돌리지 말 것. **계산은 옳고, 그 위에 규칙이 하나 얹혀 있는 것**이다
 * (`SERVICE_REPORT_FINDINGS_ROW_OFFSET`·`shiftFindingsSectionDown`).
 *
 * 결과적으로 31행은 비고, 본문은 32행에서 시작한다. 「조치」·「정리」는 앞
 * 구역이 끝난 다음 한 줄을 띄운 자리다.
 *
 * ── 🔴 46행의 높이는 **실수다** — 먼저 고르게 편다 ─────────────────────
 * 본문 행은 전부 14.1pt 인데 **수리 양식의 46행만 75.6pt** 다. 같은 통합문서인
 * 검사 양식의 46행은 13.9pt 다. 즉 설계가 아니라, 그 발행본을 만든 사람이 46행을
 * 손으로 잡아 늘린 것이 사본에 그대로 굳은 **손자국**이다.
 *
 * 그대로 두면 두 가지가 함께 깨진다. 본문이 그 행에 닿는 순간 문서 한가운데
 * 손가락만 한 구멍이 뚫리고, 위의 구역 자리 계산이 그 행에서 통째로 뒤틀린다
 * (실측: 「정리」가 51행이 아니라 47행으로 나온다). 그래서 **구역 자리를 셈하기
 * 전에** 본문 행 높이를 그 블록의 **최빈값**으로 통일한다
 * (`normalizeBodyRowHeights`). 🔴 값을 코드에 박지 않고 **세어서** 고른다 —
 * 사람이 양식의 본문 행 높이를 바꾸는 날 코드가 따라가야 한다.
 *
 * ── 🔴 체크칸은 라벨의 **왼쪽**이다 ─────────────────────────────────────
 * 눈으로는 헷갈리는 자리인데, 양식이 스스로 답을 갖고 있다. `○` 드롭다운이
 * 걸린 칸이 데이터 유효성 검사에 적혀 있다:
 *
 *   `sqref="P29:Q30 AF29:AG30 X27:Y30 H27:I30 AN29:AO30"`
 *
 * 즉 체크칸은 `H·P·X·AF·AN` 다섯 열이고, 라벨은 그 오른쪽의
 * `J·R·Z·AH·AP` 다섯 열이다. (지시서에 적힌 "AN30 = 재현 안됨의 체크칸"은
 * 실제로는 **기타**의 체크칸이다 — 재현 안됨은 `AF30`.)
 *
 * ── 날짜는 ISO 8601 로 적는다 ───────────────────────────────────────────
 * 이 통합문서는 `conformance="strict"` 에 `<workbookPr dateCompatibility="0">`
 * 이다. 일련번호를 쓰지 않겠다는 선언이므로 `t="d"` 로 적는다
 * (sheet-patch.ts 의 `setIsoDate`). 판단은 양식을 보고 한다 — 언젠가 양식이
 * 보통(transitional) 통합문서로 다시 저장되면 자동으로 일련번호로 돌아간다.
 *
 * ── 🔴 본문 줄 수에 상한이 없다 — 모자라면 끼워 넣고 남으면 걷어낸다 ────
 * 양식의 본문은 29줄이지만 그것이 상한도 하한도 아니다. 담을 것이 더 많으면
 * **행을 끼워 넣고**(`growBodyBlock`), 남으면 **걷어낸다**
 * (`shrinkBodyBlock`, 2026-10-31). 조용히 자르는 것은 「조치」의 마지막 줄이
 * 아무 표시 없이 사라진 문서를 고객사로 보내는 일이고, 남는 줄을 그대로 두면
 * 상자 안이 열 줄 넘게 빈 문서가 나간다.
 *
 * 끼워 넣고 걷어내는 자리는 둘 다 본문 **마지막 줄의 바로 위**다. 마지막 줄에는
 * 상자의 밑변(아래 테두리)이 붙어 있어서, 그 아래에 넣으면 테두리가 문서
 * 한가운데 남고 그 줄을 지우면 상자 바닥이 열린다. 본으로 복제하는 줄도 그래서
 * 마지막 줄이 아니라 그 위의 줄이다.
 *
 * 행이 밀리면 **함께 밀려야 하는 것이 여섯**이고, 하나만 빠뜨려도 문서가
 * 깨진다. 이 파일이 여섯을 전부 맡는다:
 *
 *   1. `<sheetData>` 의 행 번호와 셀 주소 — `resizeRowBlock`
 *   2. 병합 칸 — 아래쪽을 밀고(`shiftMergeCellRows`), 새 줄에 새로
 *      만든다(`cloneRowMergeCells`). 이 양식의 병합은 221개고 본문 아래에
 *      비고(`C60:G63`)·담당/승인(`AG60:AU63`)·문서번호(`C64:I64`)가 있다.
 *      🔴 **걷어낼 때는 지워질 줄의 병합을 먼저 없앤다**(`removeRowMergeCells`).
 *      안 그러면 아래에서 올라온 병합과 범위가 겹치고, 겹친 병합은 Excel 이
 *      파일 열기를 거부하는 사유다.
 *   3. **인쇄 영역** — `'Repair_Report (한글)'!$B$8:$AV$64`. 안 밀면 비고와
 *      도장이 인쇄에서 잘린다(견적서에서 실제로 겪었고 화면으로는 안 보인다).
 *   4. **공유 수식** — `<f t="shared" ref="BC31:BC59" si="0">LEN(H31)</f>`.
 *      줄이 늘면 `ref` 밖에 딸린 셀이 생기고, **어긋난 공유 수식은 Excel 이
 *      파일 열기를 거부하는 사유다.** `ref` 를 늘리는 대신 **보통 수식으로
 *      갈아 끼운다** — 새로 복제한 줄에는 수식이 아예 없어서 `ref` 만 늘리면
 *      "범위 안에 빈 칸이 섞인 공유 수식"이 되고, 그것이 맞는지는 Excel 판마다
 *      다르다. 보통 수식은 판을 안 탄다(견적서 채우개 셋과 같은 판단).
 *   5. **그림·도형의 고정 행** — `drawing2.xml` 의 앵커. 안 밀면 표만 내려가고
 *      도장과 글상자는 제자리에 남는다.
 *   6. 조건부 서식·유효성 검사의 `sqref` 와 `<dimension>`.
 *
 * ⚠️ ActiveX 단추 둘(`CommandButton1·2`)은 이 양식에서 3~7행이라 삽입 지점보다
 * 위다 — 밀 것이 없다. 아래로 내려오는 날을 대비해 **확인하고, 아니면 던진다**
 * (`assertControlsAreAboveBody`). 단추의 자리는 시트의 `<controls>` 와
 * `vmlDrawing2.vml` 두 곳에 적혀 있어서, 한쪽만 밀면 둘이 어긋난다.
 *
 * ── 🔴 「확인내용」의 첫 줄은 정형 문구다 ───────────────────────────────
 * 글상자를 비우면서 「인수품에 대하여 이하의 항목을 확인하였습니다.」 도 함께
 * 사라졌다. 이것은 그 건의 내용이 아니라 **늘 들어가는 정형 문구**이고, 실제
 * 발행본에서도 확인내용 맨 앞에 있다. 그래서 셀로 다시 넣는다.
 *
 * 🔴 **박아 두지 않는다.** 고객사에 따라 「인수품에 대해 이하의 항목을
 * 실시하였습니다.」 로 적힌 발행본이 있다. 그래서 세 갈래로 받는다
 * (`ServiceReportBody.findingsIntro`):
 *
 *   · 안 주면(`undefined`) → `SERVICE_REPORT_FINDINGS_INTRO` 가 들어간다
 *   · 다른 문장을 주면 → 그 문장이 들어간다
 *   · 빈 문자열(`""`)을 주면 → **안 들어간다**
 *
 * "안 줌"과 "비움"을 가르는 것이 요점이다 — 다음 단계의 화면은 이 기본값을
 * 미리 채운 채 고칠 수 있는 칸으로 내놓고, 사람이 그 칸을 지우면 정말로
 * 비워야 한다. 넣은 뒤에는 여느 본문 줄과 똑같이 폭에 맞춰 나뉜다.
 *
 * ── 🔴 본문 내용 줄은 왼쪽 맞춤이다 — 서식을 **더해서** 바꾼다 ──────────
 * 양식의 본문 칸 서식은 `horizontal="center"` 다. 「종단 AMP 입력 보호 휴즈
 * 교환 : 8개」 같은 줄이 가운데 찍히면 보고서로 읽히지 않는다(발행본은 글상자에
 * 썼기 때문에 왼쪽 맞춤이었다).
 *
 * 🔴 **기존 `xf` 를 고치지 않는다.** 이 양식은 본문 **내용 칸과 라벨 칸이 같은
 * `xf` 번호**를 쓴다(실측: 수리 31행 472 · 가운뎃줄 363 · 마지막 줄 366,
 * 검사 31행 381 · 가운뎃줄 354 · 마지막 줄 357 — 검사와 수리가 서로 다르다).
 * 그 하나를 고치면 라벨까지 왼쪽으로 따라간다. 그래서 `addAlignedCellXfs` 로
 * **사본을 만들어 `cellXfs` 맨 뒤에 더하고**, 본문 **내용 칸만** 새 번호를
 * 가리키게 한다. 번호는 코드에 박지 않고 **그 양식의 칸이 실제로 쓰는 번호를
 * 읽어서** 복제한다 — 그래야 검사·수리 두 양식과 늘어난 줄에 함께 통한다.
 *
 * 바꾸지 않는 것: 맺음 표시(`～이　상～`)·라벨·머리 정보·체크칸·비고. 특히
 * 맺음 표시는 본문 **마지막 줄**에 앉는데 그 줄의 서식에 상자의 아래 테두리가
 * 걸려 있다 — 원본 번호를 그대로 두어야 테두리와 가운데 맞춤이 함께 산다.
 *
 * ── 🔴 한 줄이 칸의 가로폭을 넘지 않게 나눈다 ───────────────────────────
 * 본문 칸은 `H`~`AU` 병합이고 폭은 **양식의 `<cols>` 에서 읽는다**(40열 ×
 * 1.875 = 75칸). 값을 코드에 박지 않는다 — 사람이 양식의 열 너비를 고치는 날
 * 코드가 따라가야 한다. 나누는 규칙은 `domain/text-wrap.ts` 의 순수 함수다.
 *
 * ── 재계산은 Excel 에 맡긴다 ────────────────────────────────────────────
 * 값을 넣으면 `BC14`(=YEAR(AK14))·`BC24`(S/N 자릿수 판정) 같은 도우미 수식의
 * 캐시값이 낡는다. `calcChain.xml` 을 파트째 들어내고 `fullCalcOnLoad` 를 켠다.
 *
 * ── 손대지 않는 것 ──────────────────────────────────────────────────────
 * 직인 그림(`image3.png`·`image4.jpeg`)·인쇄 설정·발행처 정보(AF9·AF10)·
 * 담당/승인 서명칸·숨은 도우미 열은 그대로 나간다. `styles.xml` 도 **더하기만**
 * 한다 — 본문 왼쪽 맞춤용 `xf` 가 맨 뒤에 붙을 뿐, 원본의 `xf` 는 하나도
 * 바뀌지 않는다.
 * ============================================================================
 */

/** 값을 채우는 시트. 통합문서에는 `List`(숨김)·`Repair_Record`·`oh 참고` 도 있다. */
export const SERVICE_REPORT_SHEET_NAME = "Repair_Report (한글)";

export type ServiceReportKind = "INSPECTION" | "REPAIR";

/**
 * `C11` 제목. **공백은 전각(U+3000)** 이다 — 양식의 `BK10`·`BK11` 에 드롭다운
 * 원본으로 들어 있는 글자를 그대로 옮겼다. 보통 공백으로 적으면 자간이 달라져
 * 다른 문서처럼 보인다.
 */
export const SERVICE_REPORT_TITLES: Record<ServiceReportKind, string> = {
  INSPECTION: "검　사　보　고　서",
  REPAIR: "수　리　보　고　서",
};

/** 체크 표시. 양식의 드롭다운 원본(`AY30`)에 든 글자와 같은 U+25CB 다. */
export const SERVICE_REPORT_CHECK_MARK = "○";

/**
 * 🔴 「발생 년월일」(`AK17`)이 비었을 때 그 칸에 **남겨 두는** 글자.
 *
 * ── 왜 이 글자인가 — 양식이 쓰던 그대로다 (2026-10-18 실측) ──────────────
 * 검사·수리 양식 두 파일의 `AK17` 이 똑같이 `<c r="AK17" … t="str">
 * <f>"―――"</f><v>―――</v></c>` 다. 즉 양식 스스로 `="―――"` 를 적어 두었고,
 * 그 글자는 **U+2015(HORIZONTAL BAR) 세 자**다(U+2014 EM DASH 도, 빼기표
 * U+002D 도 아니다 — 눈으로는 구별이 안 되니 코드포인트로 적어 둔다).
 * 날짜를 모르는 건이 흔해서 양식이 그렇게 비워 둔 것이고, 우리도 같은 모양을
 * 쓴다.
 *
 * ── 왜 필요한가 ─────────────────────────────────────────────────────────
 * 값이 없으면 채우개가 `clearCell` 로 **양식에 있던 그 글자까지 지워서**,
 * 발생 년월일을 안 적은 보고서는 그 자리가 **아무것도 없이** 나갔다
 * (2026-10-18 사용자 지적: 「발생 년월일이 비면 `-` 가 들어가도록」).
 *
 * 🔴 이 예외는 **이 한 칸뿐이다.** `clearCell` 자체는 그대로 둔다 — 다른 칸은
 * 비면 비는 것이 맞고(양식 견본에 박힌 남의 값이 새 문서로 새면 안 된다),
 * 공용 함수를 고치면 그 칸들까지 함께 바뀐다.
 */
export const SERVICE_REPORT_OCCURRED_ON_PLACEHOLDER = "―――";

/**
 * 「확인내용」 첫 줄의 정형 문구 — **안 주면 이것이 들어간다.**
 *
 * 🔴 **양식의 글상자에 있던 글자를 코드 포인트째 옮긴 것**이다. 검사·수리 두
 * 양식에 글자 하나까지 똑같이 들어 있었고, 실제 발행본 PDF 에서도 확인내용 맨
 * 앞에 있다:
 *
 *   `C778 C218 D488 C5D0 0020 B300 D558 C5EC 0020 C774 D558 C758 0020`
 *   `D56D BAA9 C744 0020 D655 C778 D558 C600 C2B5 B2C8 B2E4 002E`
 *
 * 공백은 전부 **보통 공백(U+0020)** 이고 끝은 마침표(U+002E)다 — 라벨·제목과
 * 달리 전각 문자가 하나도 없다. 눈으로 베끼면 전각 공백이 섞여도 아무도 못
 * 잡으므로 시험이 코드 포인트로 못 박는다.
 *
 * 🔴 **이것은 기본값이지 고정값이 아니다.** 다른 고객사의 발행본에는 「인수품에
 * 대해 이하의 항목을 **실시**하였습니다.」 로 적힌 것이 있다. 바꾸는 방법은
 * `ServiceReportBody.findingsIntro` 를 보라.
 */
export const SERVICE_REPORT_FINDINGS_INTRO = "인수품에 대하여 이하의 항목을 확인하였습니다.";

/**
 * 「조치」·「정리」의 첫 줄에 **화면이 미리 채워 두는** 정형 문구.
 *
 * ── 🔴 채우개는 이 둘을 쓰지 않는다 ────────────────────────────────────
 * 위의 `SERVICE_REPORT_FINDINGS_INTRO` 와 생김새는 같지만 **자리가 다르다.**
 * 확인내용의 문구는 **양식의 글상자에 실제로 들어 있던 글자**라, 글상자를 비우면서
 * 사라지는 것을 채우개가 셀로 되돌려 놓는 것이다(`findingsLines`). 조치·정리에는
 * 양식에 그런 것이 없다.
 *
 * 그리고 실제 발행본을 보면 **같은 모양의 문장이 한 구역 안에 두 번 나온다**:
 *
 *   조 치 | 수리로써 이하의 작업을 실시하였습니다.
 *         | • 종단 AMP 입력 보호 휴즈 교환 : 8개
 *         | 예방교환으로써 이하의 작업을 실시하였습니다.   ← 가운데에 또 하나
 *         | • 스플릿터 기판 교환 : 1매
 *
 * 즉 이것은 **구조가 아니라 본문의 한 줄**이고, 사람이 필요하면 여러 번 쓴다.
 * 그래서 채우개도 검증도 저장도 이 상수를 모른다 — 그냥 본문 줄로 들어온다.
 * 여기 두는 것은 **문구가 사는 자리를 하나로 모으기 위해서**다: 화면은 브라우저
 * 번들이라 이 모듈을 가져올 수 없고(`zip-reader.ts` → `node:fs`), 그래서 서버
 * 페이지가 읽어 props 로 넘긴다 — 정형 문구·줄 수 상한·원인 라벨이 이미 가는
 * 길이다. 화면 컴포넌트에 문장을 적어 두면 두 벌이 되고, 문구가 바뀐 날 한쪽만
 * 고쳐진다.
 *
 * ── 🔴 조치 문구는 **보고서 종류에 따라 시제가 다르다** ─────────────────
 * 2026-09-02 사용자 결정이다. 까닭은 **시제**다:
 *
 *   · **검사** 보고서는 «앞으로 할 일»을 적는다 → `…실시합니다.`
 *   · **수리** 보고서는 «이미 한 일»을 적는다   → `…실시하였습니다.`
 *
 * 그래서 위의 `SERVICE_REPORT_TITLES` 와 같은 모양(`Record<ServiceReportKind,
 * string>`)으로 갈라 둔다 — 종류가 늘면 tsc 가 빠진 칸을 잡아 준다.
 *
 * ⚠️ 「정리」는 갈리지 않는다. 그 구역 자체가 **수리 보고서에만** 있다.
 */
export const SERVICE_REPORT_ACTIONS_INTRO: Record<ServiceReportKind, string> = {
  INSPECTION: "수리로써 이하의 작업을 실시합니다.",
  REPAIR: "수리로써 이하의 작업을 실시하였습니다.",
};

/** 🔴 「정리」는 **수리 보고서에만** 있다 — 검사에서는 이 문구를 쓰지 않는다. */
export const SERVICE_REPORT_SUMMARY_INTRO = "조치후, 이하의 항목을 확인하였습니다.";

/**
 * 🔴 **매쳐 검사보고서의 기본 멘트 둘** (2026-12-03 사용자 결정).
 *
 * ── 어디에 들어가는가 ──────────────────────────────────────────────────
 * 위의 세 문구와 달리 **한 줄이 아니라 본문 여러 줄**이고, 들어가는 자리도 다르다:
 *
 *   확인내용 = `findingsIntro`(위 상수 · 별도 칸) + **`findings` 본문** ← 아래 FINDINGS
 *   조치     = **`actions` 본문** ← 아래 ACTIONS (그 첫 줄이 곧 ACTIONS_INTRO.INSPECTION)
 *
 * 🔵 그래서 확인내용 쪽은 **첫 줄을 안 품는다** — 양식의 글상자에 원래 있던 그
 * 문장이 `findingsIntro` 로 따로 가고, 여기 것은 그 **아래**에 붙는다.
 * 🔴 조치 쪽은 반대로 **첫 줄을 품는다** — 그 칸에는 intro 칸이 따로 없고 본문
 * 첫 줄이 곧 그 문구이기 때문이다(`SERVICE_REPORT_ACTIONS_INTRO` 머리말).
 *
 * ── 🔴 **매쳐 + 검사보고서일 때만** ────────────────────────────────────
 * 제너레이터·토탈컨트롤러와 **수리보고서**는 지금 문구 그대로다(2026-12-03 결정).
 * 고르는 규칙은 `domain/service-report-form.ts` 한 자리에 있다.
 *
 * ── 🔴 **기본값이지 고정값이 아니다** ──────────────────────────────────
 * 숫자(RPI·VVC·토크)는 **건마다 다르다.** 사람이 재서 고쳐 적는 자리이고, 여기
 * 적힌 값은 **그 자리에 무엇이 들어가는지 보여 주는 틀**이다. 규격 괄호는 그대로
 * 둔다 — 그것이 판정 기준이라 매번 같다.
 *
 * ⚠️ 줄바꿈을 손으로 넣지 않는다. 양식 폭에 맞추는 것은 채우개가 한다
 * (`domain/service-report-body-wrap.ts`). 여기서 접어 두면 폭이 바뀐 날 두 번
 * 접힌다.
 *
 * 🔴 **전각 글자가 섞여 있다**(`・` `Ω` `±`). 눈으로 베끼면 비슷하게 생긴 다른
 * 코드 포인트가 들어가도 아무도 못 잡으므로, 시험이 코드 포인트로 못 박는다.
 */
export const SERVICE_REPORT_MATCHER_INSPECTION_FINDINGS = [
  "1. 인수 시의 외관과 내부 확인 후 이상이 없는 것을 확인하였습니다.",
  "2. PARAMETER설정을 확인 후 이상이 없는 것을 확인하였습니다.",
  "3. RF_OFF 시의 RPI값이 R=0, P=3968, I=2060으로 정상 OFF인식하고 있는 것을 확인하였습니다. (규격: R=3이하, P=3700이상, I=2060±3)",
  "4. 인수 시의 VVC상태를 확인하였습니다.",
  "- VVC의 포지션 MATCH:49%, TUNE:57%",
  "- VVC의 용량 MATCH:301pF, TUNE:847pF",
  "- VVC의 토크 MATCH:52N・cm, TUNE:50N・cm (규격:56.0N・cm이하)",
  "- VVC의 절연저항시험 MATCH:정상, TUNE:정상 (규격:1000MΩ이상)",
  "- VVC의 내압시험 MATCH:정상, TUNE:정상",
  "5. 유량, 차압 확인에서 정상임을 확인하였습니다.",
].join("\n");

/**
 * 🔴 **첫 줄이 `SERVICE_REPORT_ACTIONS_INTRO.INSPECTION` 과 글자까지 같아야 한다.**
 * 같은 문장을 두 벌로 적는 것이 아니라, 저 상수를 **그대로 끌어다 쓴다** — 시제가
 * 바뀌는 날 한쪽만 고쳐지는 것을 막는다(시험이 그 동일성을 못 박는다).
 *
 * 🔵 「OH로써 …」 줄은 **구조가 아니라 본문의 한 줄**이다. 실제 발행본이 한 구역
 * 안에 같은 모양의 문장을 두 번 쓰는 그 꼴이다(위 ACTIONS_INTRO 머리말의 예).
 */
export const SERVICE_REPORT_MATCHER_INSPECTION_ACTIONS = [
  SERVICE_REPORT_ACTIONS_INTRO.INSPECTION,
  "- MATCH바리콘 교환: 1개",
  "- TUNE바리콘 교환: 1개",
  "OH로써 이하의 작업을 권장드립니다.",
  "- 스위칭 전원의 교환: 1매",
  "- 입력 휴즈의 교환: 2개",
].join("\n");

/**
 * 🔴 **매쳐 수리보고서의 「정리」 기본 멘트** (2026-12-03 사용자 결정).
 *
 * ── 🔴 위의 `SERVICE_REPORT_SUMMARY_INTRO` 를 **품지 않는다** ───────────
 * 조치 쪽(`…_INSPECTION_ACTIONS`)과 다른 점이다. 저 상수는
 * 「조치후, 이하의 항목을 확인하였습니다.」인데 매쳐 수리보고서의 발행본은
 * **「상기 조치 후 통전검사를 실시하여 …」** 로 시작한다 — 같은 자리에 들어가는
 * **다른 문장**이라 품는 것이 아니라 **대신 들어간다.**
 * 🔵 매쳐가 아닌 수리보고서는 여전히 저 상수 한 줄이다.
 *
 * ⚠️ 「정리」 구역 자체가 **수리 보고서에만** 있다 — 검사에서는 쓰지 않는다.
 */
export const SERVICE_REPORT_MATCHER_REPAIR_SUMMARY = [
  "상기 조치 후 통전검사를 실시하여 이하의 항목을 확인하였습니다.",
  "- 자동 및 수동모드에서 정상적으로 정합 동작하는 것을 확인하였습니다.",
  "- VPP보호기능이 정상적으로 기능하는 것을 확인하였습니다.",
].join("\n");

/**
 * 본문이 차지할 수 있는 줄 수의 마지막 방어선.
 *
 * 상한이 아니라 **폭주 방지**다. 화면이나 API 가 실수로 수만 줄을 넘겼을 때
 * 수백 페이지짜리 파일을 만들다 서버가 멎는 대신 여기서 멈춘다. 사람이 손으로
 * 쓰는 보고서가 이 줄 수를 넘는 일은 없다.
 */
export const SERVICE_REPORT_MAX_BODY_ROWS = 300;

/**
 * 주소를 못 박은 칸들. 옆의 라벨 칸으로 확인한 뒤에만 쓴다(`assertLayout`).
 * 다음 단계(화면·DB)가 어느 칸에 무엇이 들어가는지 볼 수 있게 내보낸다.
 */
export const SERVICE_REPORT_CELLS = {
  /** 고객사명. 오른쪽 `U8` 의 「님」은 양식의 글자라 손대지 않는다. */
  customerName: "C8",
  issuedOn: "AO8",
  title: "C11",
  /** `No. {앞} - ` 통째로 쓴다. 양식에는 실제 고객사 코드가 박혀 있다. */
  reportNumberPrefix: "AF13",
  reportNumberMiddle: "AM13",
  reportNumberTail: "AQ13",
  customer: "H13",
  receivedOn: "AK14",
  occurrencePlace: "H17",
  occurrencePlaceDetail: "X17",
  occurredOn: "AK17",
  productName: "H19",
  productCategory: "H20",
  modelName: "V19",
  manufacturedYear: "AK19",
  manufacturedMonth: "AP19",
  /** 「상　황」 윗칸(H21:AE22). 양식이 세 문구짜리 드롭다운을 걸어 두었다. */
  situationRequest: "H21",
  /** 「상　황」 아랫칸(H23:AE26). 자유 기술. */
  situationDetail: "H23",
  lotNumber: "AO21",
  serialNumber: "AO23",
  usedYears: "AK25",
  usedMonths: "AP25",
  goodsReceivedOn: "AF27",
  goodsReceiptNumber: "AQ27",
  completedOn: "AF28",
  /** 조치 완료 줄의 번호칸(AO28:AU28). 양식의 숨은 도우미가 R번호로 쓴다. */
  repairNumber: "AO28",
} as const;

/** 조치 네 가지 — 라벨 칸과 그 **왼쪽** 체크칸. 위 '체크칸은 라벨의 왼쪽' 참조. */
const DISPOSITION_CELLS = {
  onSiteRepair: { label: "현지수리", labelCell: "J27", checkCell: "H27" },
  replacementDelivery: { label: "대품납입", labelCell: "J28", checkCell: "H28" },
  goodsReceipt: { label: "현품 인수", labelCell: "Z27", checkCell: "X27" },
  completion: { label: "조치 완료", labelCell: "Z28", checkCell: "X28" },
} as const;

export const SERVICE_REPORT_CAUSES = [
  "MANUFACTURING_DEFECT",
  "PART_DEFECT",
  "AGING",
  "TRANSPORT_DAMAGE",
  "STORAGE_DAMAGE",
  "SPEC_SHORTFALL",
  "INSPECTION_MISS",
  "MISHANDLING",
  "NOT_REPRODUCED",
  "OTHER",
] as const;

export type ServiceReportCause = (typeof SERVICE_REPORT_CAUSES)[number];

/** 원인 열 가지 — 29·30행에 다섯씩. 라벨은 `J·R·Z·AH·AP`, 체크는 그 왼쪽. */
const CAUSE_CELLS: Record<
  ServiceReportCause,
  { label: string; labelCell: string; checkCell: string }
> = {
  MANUFACTURING_DEFECT: { label: "제작불량", labelCell: "J29", checkCell: "H29" },
  PART_DEFECT: { label: "부품불량", labelCell: "R29", checkCell: "P29" },
  // 양식의 글자는 `노후화 `(뒤에 공백). 앞부분만 견준다 — assertLayout 참조.
  AGING: { label: "노후화", labelCell: "Z29", checkCell: "X29" },
  TRANSPORT_DAMAGE: { label: "운송불량", labelCell: "AH29", checkCell: "AF29" },
  STORAGE_DAMAGE: { label: "보관불량", labelCell: "AP29", checkCell: "AN29" },
  SPEC_SHORTFALL: { label: "사양미비", labelCell: "J30", checkCell: "H30" },
  INSPECTION_MISS: { label: "검사 미스", labelCell: "R30", checkCell: "P30" },
  MISHANDLING: { label: "취급불비", labelCell: "Z30", checkCell: "X30" },
  NOT_REPRODUCED: { label: "재현 안됨", labelCell: "AH30", checkCell: "AF30" },
  OTHER: { label: "기타", labelCell: "AP30", checkCell: "AN30" },
};

/**
 * 원인 열 가지의 한글 이름 — **화면이 체크박스에 쓰는 것도 이것 하나뿐이다.**
 *
 * 🔴 `CAUSE_CELLS` 에서 **뽑아낸다.** 베껴 적지 않는다. 위의 표는 문서에 찍히고
 * 양식 확인(`assertLayout`)에 쓰이는 글자이고, 화면 체크박스는 그것과 같은
 * 이름을 불러야 한다. 두 곳에 따로 적어 두면 양식의 라벨이 바뀐 날 채우개만
 * 고쳐지고, 그때 증상은 **화면과 문서가 서로 다른 이름을 부르는 것**이다 —
 * 아무 오류도 나지 않아서 아무도 모른다.
 *
 * ⚠️ 이 모듈은 브라우저 번들에 들어갈 수 없다(`zip-reader.ts` → `node:fs`).
 * 그래서 화면은 이것을 직접 가져오지 못하고 **서버 페이지가 읽어 props 로**
 * 넘긴다 — 정형 문구·줄 수 상한·드롭다운 목록이 이미 가는 길이다.
 */
export const SERVICE_REPORT_CAUSE_LABELS: Record<ServiceReportCause, string> =
  Object.fromEntries(
    SERVICE_REPORT_CAUSES.map((cause) => [cause, CAUSE_CELLS[cause].label])
  ) as Record<ServiceReportCause, string>;

/**
 * 조치 네 가지의 한글 이름 — 위 `SERVICE_REPORT_CAUSE_LABELS` 와 **같은 까닭**으로
 * `DISPOSITION_CELLS` 에서 뽑아낸다(베껴 적지 않는다).
 *
 * 쓰는 곳은 지금 시험 하나뿐이다 — `kyosan/report-terms.test.ts` 가 교산 연락서의
 * `処置` 보기 넷(`現地修理`·`現品引取`·`代品納入`·`処置完了`)을 한글로 옮긴 사전이
 * **우리 양식의 이름과 어긋나지 않는지** 여기에 대 본다. 두 곳에 따로 적어 두면
 * 양식의 라벨이 바뀐 날 한쪽만 고쳐지고, 그때 증상은 아무 오류 없이 화면과
 * 문서가 서로 다른 이름을 부르는 것이다(위 머리말과 같은 사고).
 */
export const SERVICE_REPORT_DISPOSITION_LABELS: Record<
  keyof typeof DISPOSITION_CELLS,
  string
> = Object.fromEntries(
  Object.entries(DISPOSITION_CELLS).map(([key, cell]) => [key, cell.label])
) as Record<keyof typeof DISPOSITION_CELLS, string>;

/**
 * 「비　고」 라벨 칸. 이 칸의 병합 범위(`C60:G63`)가 비고가 몇 줄이고 내용이
 * 어느 열에서 시작하는지를 알려 준다(`findLabelledBlock`).
 */
const REMARK_LABEL_CELL = "C60";

/**
 * 쓰기 전에 확인하는 라벨들. 주소를 못 박은 근거가 이 표다 — 여기가 어긋나면
 * 양식이 바뀐 것이고, 그때는 엉뚱한 칸을 채운 보고서를 만드는 대신 던진다.
 *
 * ⚠️ **`startsWith` 로 견준다.** 이 양식의 공유문자열에는 일본어 후리가나가
 * `rPh` 로 딸려 있어서(`고　객` 뒤에 `キャクサキ`), 글자를 통째로 읽으면 화면에
 * 없는 글자가 뒤에 붙어 온다. 앞부분만 보면 그 구조를 건드리지 않고 확인할 수
 * 있다. 뒤에 공백이 붙은 라벨(`노후화 `)도 같은 이유로 여기서 걸러진다.
 */
const LAYOUT_GUARDS: readonly (readonly [ref: string, expected: string])[] = [
  ["AF8", "발　행"],
  ["C13", "고　객"],
  ["AF14", "접  수"],
  ["C21", "상　황"],
  ["AK21", "L/N"],
  ["AK23", "S/N"],
  ["C27", "조　치"],
  ["AO27", "No."],
  ["C29", "원  인"],
  /**
   * 🔴 글자를 여기 적어 두지 않는다 — **작성 화면의 비고 미리보기가 그 라벨 칸을
   * 그린다**(2026-11-27). 화면이 글자를 따로 적으면 두 벌이 되고, 전각 공백은 눈으로
   * 구별되지 않아 어긋나도 아무도 못 잡는다(본문 라벨과 같은 판단).
   */
  [REMARK_LABEL_CELL, SERVICE_REPORT_REMARK_LABEL],
];

/** 「현품 인수」 — 값이 있으면 체크된 것이다(없으면 체크칸이 빈다). */
export type ServiceReportGoodsReceipt = {
  /**
   * `AF27`. 🔴 양식에는 **접수일을 받아 오는 `=AK14` 수식**이 들어 있었다
   * (`AK14` = `SERVICE_REPORT_CELLS.receivedOn`). 즉 «현품 인수 날짜 = 접수일»이
   * 원본 설계다 — 화면이 「현품 인수」를 체크할 때 접수일을 미리 채우는 근거가
   * 여기다(`domain/service-report-form.ts` 의 `serviceReportGoodsReceiptPatch`).
   *
   * ⚠️ 그렇다고 채우개가 수식을 되살리지는 않는다. 이 문서는 발행본 사본이라
   * 「값을 안 주면 양식 그대로」가 통하지 않는다 — 받은 날짜를 값으로 적는다.
   */
  on?: Date;
  /** `AQ27`. 접수 건의 **인수번호**가 들어가는 자리다(위와 같은 자동 채움). */
  number?: string;
};

/** 「조치 완료」 — 🔴 수리 보고서에만 있다. */
export type ServiceReportCompletion = {
  /** `AF28`. 양식에는 발행일을 받아 오는 `=AO8` 수식이 들어 있었다. */
  on?: Date;
};

export type ServiceReportDisposition = {
  onSiteRepair?: boolean;
  replacementDelivery?: boolean;
  goodsReceipt?: ServiceReportGoodsReceipt;
};

export type ServiceReportRepairDisposition = ServiceReportDisposition & {
  completion?: ServiceReportCompletion;
};

/**
 * 본문. **구역마다 라벨 하나 + 줄 목록**이고, 라벨은 그 구역이 시작하는
 * 줄에만 적힌다. 줄 사이를 띄우고 싶으면 빈 문자열을 한 줄 넣는다 — 우리가
 * 임의로 빈 줄을 끼워 넣지 않는다.
 *
 * 줄 수에 상한은 없다. 양식보다 길면 행을 끼워 넣는다. 한 줄이 칸의 가로폭을
 * 넘으면 **낱말을 자르지 않고** 다음 줄로 넘긴다 — 그래서 여기 준 줄 수와
 * 문서에 찍히는 줄 수가 다를 수 있다.
 */
export type ServiceReportBody = {
  /** 「확인내용」 */
  findings: readonly string[];
  /**
   * 「확인내용」 **첫 줄**의 정형 문구. 아래로 `findings` 가 이어진다.
   *
   *   · `undefined`(안 줌) → `SERVICE_REPORT_FINDINGS_INTRO`
   *   · 다른 문장 → 그 문장
   *   · `""`(명시적으로 비움) → 안 들어간다
   *
   * 🔴 "안 줌"과 "비움"은 다르다 — 화면이 이 값을 미리 채워 놓고 사람이 지울 수
   * 있어야 하기 때문이다. 넣은 줄은 여느 본문 줄과 같은 규칙으로 폭에 맞춰
   * 나뉘고, 같은 왼쪽 맞춤 서식을 받는다.
   *
   * ⚠️ `findings` 가 비어 있으면 「확인내용」 구역 자체가 없으므로 이 문구도 안
   * 들어간다 — 소개할 항목이 없는데 「이하의 항목을 확인하였습니다」 만 찍힌
   * 문서가 나가는 것을 막는다.
   */
  findingsIntro?: string;
  /** 「조치」 */
  actions: readonly string[];
};

export type ServiceReportRepairBody = ServiceReportBody & {
  /** 「정리」 — 🔴 수리 보고서에만. 없으면 빈 배열. */
  summary: readonly string[];
};

type ServiceReportCommon = {
  /** `C8`. 비어 있으면 던진다. */
  customerName: string;
  /** `AO8`. */
  issuedOn: Date;
  reportNumber: {
    /**
     * `AF13` 에 `No. {prefix} - ` 로 적힌다. 안 주면 `No. ` 만 남는다.
     * 🔴 안 주더라도 **양식에 박힌 값을 그대로 두지는 않는다** — 그 자리에는
     * 실제 고객사의 코드가 들어 있다.
     */
    prefix?: string;
    /** `AM13`. */
    middle: string;
    /** `AQ13`. */
    tail: string;
  };
  /** `H13`. */
  customer?: string;
  /** `AK14`. */
  receivedOn?: Date;
  /** `H17`. */
  occurrencePlace?: string;
  /** `X17`. 양식의 견본은 「공장」이었다. */
  occurrencePlaceDetail?: string;
  /**
   * `AK17`. 날짜를 모르는 건이 흔해서 양식이 `="―――"` 를 적어 두었다 —
   * 그래서 날짜 말고 글자도 받는다.
   *
   * 🔴 **안 주면 칸이 비는 것이 아니라** 그 자리표시가 남는다
   * (`SERVICE_REPORT_OCCURRED_ON_PLACEHOLDER`). 다른 칸과 다른 하나다.
   */
  occurredOn?: Date | string;
  /** `H19`. 양식이 주파수·출력 목록(`13.56MHz 30kW` …) 드롭다운을 걸어 두었다. */
  productName?: string;
  /** `H20`. 품명 둘째 줄(견본은 「RF제네레이터」). */
  productCategory?: string;
  /** `V19`. */
  modelName?: string;
  /** `AK19` / `AP19`. */
  manufacturedYear?: number;
  manufacturedMonth?: number;
  /** `AO21` / `AO23`. ⚠️ 양식은 S/N 을 7자리로 본다(`BC24`) — 막지는 않는다. */
  lotNumber?: string;
  serialNumber?: string;
  /** `AK25` / `AP25`. */
  usedYears?: number;
  usedMonths?: number;
  /** `H21` / `H23`. 앞 공백이 글머리표라 **다듬지 않고 그대로** 적는다. */
  situation?: { request?: string; detail?: string };
  causes?: readonly ServiceReportCause[];
  /** `AO28`. 양식의 견본은 `---` 였다. */
  repairNumber?: string;
  /** `H60`~`H63`. 4줄이 상한이다. */
  remark?: readonly string[];
};

export type ServiceReportInput =
  | (ServiceReportCommon & {
      kind: "INSPECTION";
      disposition?: ServiceReportDisposition;
      body: ServiceReportBody;
    })
  | (ServiceReportCommon & {
      kind: "REPAIR";
      disposition?: ServiceReportRepairDisposition;
      body: ServiceReportRepairBody;
    });

/**
 * ============================================================================
 * 🔴 연락서에서 온 일본어를 **문서에 찍기 전에** 한글로 (2026-09-22)
 * ============================================================================
 * 「한글만, 병기하지 않는다」는 사용자 결정이고 그 셈은 사전 쪽에 있다
 * (`kyosan/report-terms.ts` 의 `koreanKyosanDocumentText`). 여기서는 **어느 칸이
 * 그 문을 지나는가**만 정한다.
 *
 * ── 🔴 왜 채우개인가 (세 갈래 중 이것을 골랐다) ─────────────────────
 * 문서가 밖으로 나가는 길이 셋인데 **셋이 모두 이 함수를 지난다**:
 *
 *   작성 화면의 내려받기   POST  api/repair-cases/[id]/service-report/xlsx
 *   저장된 장의 내려받기   GET   같은 라우트
 *   미리보기 · PDF         .../report/service-report/print  ← 채운 통합문서를
 *                          **다시 읽어** 화면에 그린다(그 화면 머리말 참조)
 *
 * 그래서 한 곳만 고치면 **미리보기와 파일이 같은 말을 한다.** 한 단계 앞
 * (`domain/service-report-form.ts` 의 `buildServiceReportRequestBody`)에 걸 수도
 * 있지만 그것은 **브라우저에서도 돌아서**, 번역된 글자가 그물을 타고 서버 검증까지
 * 흘러간다 — 「무엇을 검증했나」와 「무엇을 찍었나」가 갈라진다.
 *
 * 🔴 한 단계 더 앞(폼 씨앗 `createServiceReportFormValues`)은 **안 된다.** 그
 * 값은 저장 액션으로 그대로 흘러 `service_reports` 에 **저장된다** — 저장되는
 * 글자를 바꾸지 않는다는 규율이 거기서 깨진다. 이 함수는 DB 를 모르고, 돌려주는
 * 것은 버퍼 하나뿐이라 저장될 자리가 구조적으로 없다.
 *
 * ── 🔴 이중 번역이 없다 ─────────────────────────────────────────────
 * 화면 셋(`KyosanText`·`KyosanMemoText`)은 **DB 에서 읽은 작업 기록·미리보기
 * 줄**을 그린다. 이 함수가 받는 것은 **보고서 폼의 값**이다. 한 글자가 두 층을
 * 함께 지나가는 길이 없다 — 보고서 폼에는 번역을 걸지 않는다(사람이 고치는 자리라
 * 화면과 다른 글자를 보여 주면 무엇을 고치는지 모르게 된다 — `KyosanText.tsx` 의
 * '사람이 고치는 자리에는 쓰지 않는다').
 *
 * ── 🔴 지나가는 칸 — **여러 줄 자유 기술만** ────────────────────────
 * 확인내용 · 조치 · 정리 · 비고 · 「상황」 아랫칸. 사람이 문장을 적는 자리이고,
 * 연락서 글자가 실제로 흘러드는 자리다(신고 증상 → 폼의 `situationDetail`).
 *
 * 머리 칸(고객사명 · 담당자 · 품명 · 형식 · LOT · S/N · 번호들)은 **지나가지
 * 않는다.** 이름과 번호라 옮길 짝이 없고, 사전은 완전일치라 걸릴 일도 없지만
 * — 「어느 칸이 번역되는가」를 좁게 못 박아 두는 편이 낫다. 「상황」 윗칸
 * (`situationRequest`)도 빠진다: 그것은 **우리 양식의 드롭다운에서 고른 한글**이라
 * 애초에 연락서 글자가 아니다.
 * ============================================================================
 */
function koreanServiceReportInput(input: ServiceReportInput): ServiceReportInput {
  const line = koreanKyosanDocumentText;

  const situation =
    input.situation === undefined
      ? undefined
      : {
          // 🔴 윗칸은 우리 양식의 드롭다운 값이다 — 위 '지나가는 칸' 참조.
          request: input.situation.request,
          detail: input.situation.detail === undefined ? undefined : line(input.situation.detail),
        };
  const remark = input.remark?.map(line);

  // 🔴 「안 줌(`undefined`)」과 「비움(`''`)」을 가르는 값이다. `undefined` 를
  //    빈 글자로 눌러 버리면 사람이 지운 정형 문구가 되살아난다(`findingsLines`).
  const findingsIntro =
    input.body.findingsIntro === undefined ? undefined : line(input.body.findingsIntro);
  const findings = input.body.findings.map(line);
  const actions = input.body.actions.map(line);

  return input.kind === "REPAIR"
    ? {
        ...input,
        situation,
        remark,
        body: { findingsIntro, findings, actions, summary: input.body.summary.map(line) },
      }
    : { ...input, situation, remark, body: { findingsIntro, findings, actions } };
}

/**
 * 값을 채운 통합문서를 **새 버퍼로** 돌려준다. 원본은 읽기만 한다.
 */
export function fillServiceReportWorkbook(
  templateXlsx: Buffer,
  rawInput: ServiceReportInput
): Buffer {
  /**
   * 🔴 **이 아래로는 한글만 흐른다.** 줄 수를 세기도 전에 옮겨 적는다 — 줄 폭에
   * 맞춰 다시 나누는 셈(`splitBodyLine`)과 본문 줄 수 상한 검사가 **문서에 실제로
   * 찍히는 글자**를 봐야 하기 때문이다. 줄 수 자체는 달라지지 않는다(줄 통째로
   * 바꾸므로)
   */
  const input = koreanServiceReportInput(rawInput);

  // 파일을 열기 전에 던진다 — 반쯤 채워진 문서가 만들어질 자리를 아예 없앤다.
  validateServiceReportInput(input);

  const archive = ZipArchive.fromBuffer(templateXlsx);
  const sheetPart = resolveSheetPart(archive, SERVICE_REPORT_SHEET_NAME);
  const drawingPart = resolveSheetDrawingPart(archive, sheetPart);
  const hasCalcChain = archive.has(CALC_CHAIN_PART);
  const workbookXml = archive.readText(WORKBOOK_PART);

  // 🔴 본문 왼쪽 맞춤은 서식을 하나 더해야 한다. 없는 양식이면 짐작하지 않고 던진다.
  const stylesXml = archive.readTextOrNull(STYLES_PART);
  if (stylesXml === null) {
    throw new Error(`양식에 ${STYLES_PART} 가 없습니다. 본문 서식을 정할 수 없습니다.`);
  }

  /**
   * 🔴 구역이 어느 행에서 시작하는지는 **그림 파트의 라벨 글상자**가 알고 있다
   * (머리말 '세 구역은 각자 정해진 자리에서'). 글자를 비우기 **전의** 그림을
   * 넘긴다 — 비운 뒤에는 문단이 사라져 자리를 물어볼 곳이 없다.
   */
  const filled = fillSheet(
    archive.readText(sheetPart),
    archive.readTextOrNull(SHARED_STRINGS_PART),
    stylesXml,
    drawingPart === null ? null : archive.readText(drawingPart),
    input,
    usesIsoDates(workbookXml)
  );

  const entries: ZipEntryInput[] = [];
  for (const name of archive.list()) {
    // 값이 바뀌었으니 계산 사슬은 낡았다. Excel 이 열 때 다시 만든다.
    if (name === CALC_CHAIN_PART) continue;

    const bytes = archive.readEntry(name);
    if (!bytes) throw new Error(`양식에서 파트를 읽지 못했습니다: "${name}"`);

    if (name === sheetPart) {
      entries.push({ name, data: toUtf8(filled.xml) });
    } else if (name === STYLES_PART) {
      // 🔴 **더하기만 한 것**이다 — 본문 왼쪽 맞춤 xf 가 맨 뒤에 붙었을 뿐,
      //    원본의 xf 는 하나도 안 바뀐다(addAlignedCellXfs 참조).
      entries.push({ name, data: toUtf8(filled.stylesXml) });
    } else if (name === WORKBOOK_PART) {
      // 🔴 인쇄 영역도 밀어야 한다. 안 밀면 비고와 도장이 인쇄에서 잘린다.
      entries.push({
        name,
        data: toUtf8(
          shiftPrintArea(
            enableFullCalcOnLoad(bytes.toString("utf8")),
            SERVICE_REPORT_SHEET_NAME,
            filled.rowShift
          )
        ),
      });
    } else if (drawingPart !== null && name === drawingPart) {
      entries.push({ name, data: toUtf8(rewriteDrawing(bytes.toString("utf8"), filled)) });
    } else if (hasCalcChain && name === CONTENT_TYPES_PART) {
      entries.push({ name, data: toUtf8(removeCalcChainOverride(bytes.toString("utf8"))) });
    } else if (hasCalcChain && name === WORKBOOK_RELS_PART) {
      entries.push({ name, data: toUtf8(removeCalcChainRelationship(bytes.toString("utf8"))) });
    } else {
      // 직인 그림·서식·인쇄 설정은 읽은 그대로 다시 담는다.
      entries.push({ name, data: bytes });
    }
  }

  return writeZip(entries);
}

/**
 * 그림 파트를 다시 쓴다 — **글상자의 글자를 비우고**, 늘어난 줄만큼 앵커를 민다.
 *
 * 순서가 중요하다. 비우기는 **원래 행 번호**로 어느 도형이 본문 위에 떠 있는지
 * 가리므로, 밀기보다 먼저 해야 한다.
 */
function rewriteDrawing(drawingXml: string, filled: FilledSheet): string {
  const cleared = clearDrawingTextInRows(
    drawingXml,
    filled.bodyFirstRow,
    filled.bodyLastRowBeforeShift
  );
  // 앵커의 행은 0부터 센다 — 1부터 세는 삽입 지점에서 하나 뺀다.
  return shiftDrawingAnchorRows(cleared, filled.insertRow - 1, filled.rowShift);
}

/**
 * 이 통합문서가 날짜를 ISO 8601(`t="d"`)로 담는가.
 *
 * `dateCompatibility="0"` 은 "1900 일련번호 체계를 쓰지 않는다"는 선언이다.
 * 그 선언이 있는 파일에 일련번호를 적으면 날짜가 아니라 숫자가 된다.
 */
export function usesIsoDates(workbookXml: string): boolean {
  return /<workbookPr[^>]*\sdateCompatibility="0"/.test(workbookXml);
}

export function validateServiceReportInput(input: ServiceReportInput): void {
  // 타입이 없는 곳에서도 불릴 수 있다 — 종류를 못 알아보면 여기서 멈춘다.
  const kind: string = input.kind;
  if (kind !== "INSPECTION" && kind !== "REPAIR") {
    throw new Error(`보고서 종류가 잘못됐습니다: ${kind}`);
  }
  if (input.customerName.trim() === "") throw new Error("고객사명이 비어 있습니다.");
  assertDate(input.issuedOn, "발행일");

  // ── 🔴 여기에 「보고서 번호」 검사가 없다 — 빠뜨린 것이 아니라 없앤 것이다 ──
  //
  // **보고서 번호는 비어 있어도 된다**(2026-09-21 사용자 결정). 예전에는 중간·뒤
  // 두 칸이 비면 여기서 던졌다. 그런데 **교산 연락서에서 만든 보고서**는 그 칸을
  // 일부러 비워 둔다 — 교산 쪽 번호를 우리 발행번호 자리에 넣으면 우리가 발행한
  // 척이 되기 때문이다(`kyosan/report-save-values.ts`). 아직 우리가 발행한 문서가
  // 아니니 **빈 칸이 사실에 맞다.** 아래 채우개가 빈 글자를 받으면 그 칸을 비운다
  // (`setInlineString` 의 빈 글자 → `clearCell`).
  //
  // 번호를 여기서 지어내지 않는다. 사람이 나중에 적는다.
  //
  // 🔴 도로 넣지 마라 — 넣으면 교산에서 들어온 보고서가 미리보기·인쇄·엑셀에서
  // 통째로 막힌다. 시험 둘이 이 자리를 지킨다(`service-report-template.test.ts`
  // 의 「보고서 번호가 비어 있어도 던지지 않는다」·「빈 채로 찍힌다」).
  // ───────────────────────────────────────────────────────────────────────

  if (input.receivedOn !== undefined) assertDate(input.receivedOn, "접수일");
  if (input.occurredOn !== undefined && typeof input.occurredOn !== "string") {
    assertDate(input.occurredOn, "발생 년월일");
  }
  assertWholeNumber(input.manufacturedYear, "제조 년");
  assertWholeNumber(input.manufacturedMonth, "제조 월");
  assertWholeNumber(input.usedYears, "사용 년수");
  assertWholeNumber(input.usedMonths, "사용 개월수");

  for (const cause of input.causes ?? []) {
    if (!(cause in CAUSE_CELLS)) throw new Error(`알 수 없는 원인 항목입니다: ${String(cause)}`);
  }

  const disposition: ServiceReportRepairDisposition = input.disposition ?? {};
  if (disposition.goodsReceipt?.on !== undefined) {
    assertDate(disposition.goodsReceipt.on, "현품 인수 날짜");
  }

  /**
   * 🔴 「조치 완료」와 「정리」는 수리 보고서의 것이다. 검사 보고서에 넘어오면
   * 조용히 버리지 않고 던진다 — 넘긴 쪽은 그것이 문서에 실린다고 믿고 있다.
   * (타입으로도 막히지만, 타입이 없는 곳에서 불릴 수 있다.)
   */
  const summary = (input.body as Partial<ServiceReportRepairBody>).summary;
  if (input.kind === "INSPECTION") {
    if (disposition.completion !== undefined) {
      throw new Error("검사 보고서에는 「조치 완료」를 적을 수 없습니다. 수리 보고서로 만들어야 합니다.");
    }
    if (summary !== undefined) {
      throw new Error("검사 보고서에는 「정리」 구역이 없습니다. 수리 보고서로 만들어야 합니다.");
    }
  } else {
    if (summary === undefined) throw new Error("수리 보고서에는 「정리」 줄 목록이 있어야 합니다(비어 있어도 됩니다).");
    if (disposition.completion?.on !== undefined) assertDate(disposition.completion.on, "조치 완료 날짜");
  }

  if (bodySections(input).every((section) => section.lines.length === 0)) {
    throw new Error("본문이 한 줄도 없습니다.");
  }
}

type BodySection = { labelLines: readonly string[]; lines: readonly string[] };

/**
 * 「확인내용」에 실제로 찍히는 줄 — 정형 문구가 첫 줄이다.
 *
 * 🔴 `findings` 가 비면 통째로 빈다. 그래야 "본문이 한 줄도 없습니다" 검사가
 * 정형 문구 때문에 통과해 버리는 일이 없고, 소개할 항목 없이 소개 문장만 찍힌
 * 문서도 안 나간다.
 *
 * 🔴 **붙이는 셈 자체는 여기 없다** — 작성 화면의 미리보기가 같은 줄을 그려야
 * 해서 `domain/service-report-body-wrap.ts` 로 옮겼다. 여기 남은 것은 「안
 * 줌」을 기본 문구로 푸는 **이 모듈의 몫**뿐이다(그 문구는 양식 쪽 상수다).
 */
function findingsLines(body: ServiceReportBody): readonly string[] {
  // `?? 기본값` — 🔴 `||` 로 쓰면 빈 문자열이 기본값으로 되살아난다.
  const intro = body.findingsIntro ?? SERVICE_REPORT_FINDINGS_INTRO;
  return serviceReportFindingsLines(body.findings, intro);
}

function bodySections(input: ServiceReportInput): BodySection[] {
  const sections: BodySection[] = [
    { labelLines: SERVICE_REPORT_BODY_LABELS.findings, lines: findingsLines(input.body) },
    { labelLines: SERVICE_REPORT_BODY_LABELS.actions, lines: input.body.actions },
  ];
  if (input.kind === "REPAIR") {
    sections.push({ labelLines: SERVICE_REPORT_BODY_LABELS.summary, lines: input.body.summary });
  }
  return sections;
}

/**
 * 그 구역이 차지하는 줄 수.
 *
 * 🔴 **셈은 여기 없다** — 미리보기가 같은 규칙으로 그려야 해서
 * `domain/service-report-body-wrap.ts` 의 `serviceReportSectionRowCount` 로
 * 옮겼다(라벨이 내용보다 길면 라벨 쪽이 이기는 까닭도 거기 적혀 있다).
 */
function sectionRowCount(section: BodySection): number {
  return serviceReportSectionRowCount(section.lines.length, section.labelLines.length);
}

// ── 구역이 어느 행에서 시작하는가 ────────────────────────────────────────

/** OOXML 의 길이 단위. `1pt = 12700 EMU`. */
const EMU_PER_POINT = 12700;

/**
 * `<a:bodyPr>` 에 `tIns` 가 없을 때 쓰는 **규격 기본값**(0.05인치 = 45720 EMU).
 * 두 양식은 둘 다 적어 두었지만, 안 적힌 판이 와도 규격대로 셈한다.
 */
const DEFAULT_TEXT_TOP_INSET = 45720;

/**
 * 🔴 구역 사이의 빈 줄(`SERVICE_REPORT_SECTION_GAP_ROWS`) · 맺음 표시 위의
 * 여백(`…CLOSING_GAP_ROWS`) · 맺음 표시 아래로 남기는 줄
 * (`…CLOSING_TRAILING_ROWS`)은 **이 모듈에 없다** — 미리보기가 같은 여백으로
 * 그려야 해서 `domain/service-report-body-wrap.ts` 로 옮겼고(머리말의 import),
 * 세 상수의 까닭도 거기 그대로 있다. 이 모듈은 같은 이름으로 다시 내보낸다.
 */

/** 한 구역이 실제로 앉는 자리. */
type SectionPlacement = { section: BodySection; startRow: number; rowCount: number };

/** 본문 배치 한 벌. `closingRow` 에 「～이　상～」 이 앉는다. */
type BodyLayout = { placements: SectionPlacement[]; closingRow: number };

/**
 * 🔴 본문 블록의 행 높이를 그 블록의 **최빈값**으로 통일한다.
 *
 * 수리 양식의 46행만 75.6pt 다(나머지 14.1pt, 검사 양식의 같은 행은 13.9pt).
 * 두 양식은 같은 통합문서이므로 이 한 행은 설계가 아니라 **그 발행본을 만든
 * 사람이 손으로 잡아 늘린 자국**이다. 그대로 두면 본문이 그 행에 닿는 순간
 * 문서 한가운데 손가락만 한 구멍이 뚫리고, 구역 자리 계산도 그 행에서 뒤틀린다
 * (실측: 「정리」가 51행이 아니라 47행이 된다).
 *
 * 🔴 **값을 코드에 박지 않는다.** 그 블록에서 가장 많이 쓰인 높이를 세어서
 * 고른다 — 사람이 양식의 본문 행 높이를 바꾸는 날 코드가 따라가야 한다.
 */
export function normalizeBodyRowHeights(
  sheetXml: string,
  block: { firstRow: number; lastRow: number }
): string {
  const rows = parseSheetRows(sheetXml);
  const inBody = (row: number): boolean => row >= block.firstRow && row <= block.lastRow;

  // 높이는 **글자 그대로** 센다 — 숫자로 바꾸면 `75.599999999999994` 같은 값이
  // 반올림되어 원본과 미묘하게 달라진다(sheet-rows.ts 의 같은 판단).
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!inBody(row.rowNumber)) continue;
    const height = readRowHeightAttribute(row);
    if (height === null) continue;
    counts.set(height, (counts.get(height) ?? 0) + 1);
  }
  if (counts.size === 0) {
    throw new Error(
      `양식의 본문(${block.firstRow}~${block.lastRow}행)에 행 높이가 적혀 있지 않습니다.`
    );
  }

  // 같은 수면 양식에서 먼저 나온 쪽. Map 은 넣은 순서를 지킨다.
  let mode = "";
  let most = -1;
  for (const [height, count] of counts) {
    if (count > most) {
      mode = height;
      most = count;
    }
  }

  return writeSheetRows(
    sheetXml,
    rows.map((row) => (inBody(row.rowNumber) ? setRowHeightAttribute(row, mode) : row))
  );
}

/**
 * 🔴 구역마다 **시작 행**을 라벨 글상자에서 계산한다 — 코드에 박지 않는다.
 *
 * 머리말 '본문이 시작하는 줄은 양식이 정한다' 참조. 라벨 글상자의 N번째 문단이
 * 몇 행에 앉는지를 앵커(`<xdr:from>`)·안쪽여백(`tIns`)·줄간격(`lnSpc`)과 본문
 * 행 높이로 훑어 내려가 구한다. 라벨 글자가 든 문단만 구역의 시작이고 빈 문단은
 * 건너뛴다.
 *
 * ⚠️ **2026-10-31 부터 배치에 쓰이는 것은 첫 값 하나뿐이다**(「확인내용」의 자리).
 * 그 아래 구역은 이어 붙으므로(`planBodyLayout`) 「조치」·「정리」의 값은 쓰이지
 * 않는다. 그래도 **계속 읽는다** — 못 찾거나 순서가 뒤집히면 던지는 이 검사가,
 * 양식이 우리가 아는 모양인지 보는 자리로 남는다. 지우면 라벨 글상자가 통째로
 * 바뀐 양식을 아무 말 없이 받아들이게 된다.
 *
 * ⚠️ **행 높이를 고르게 편 시트를 넘겨야 한다**(`normalizeBodyRowHeights`).
 * 75.6pt 짜리 손자국이 살아 있으면 그 아래 구역이 통째로 어긋난다.
 */
export function readSectionStartRows(
  drawingXml: string | null,
  sheetXml: string,
  block: { firstRow: number; lastRow: number },
  sections: readonly BodySection[]
): number[] {
  if (drawingXml === null) {
    throw new Error("양식에 그림 파트가 없어 본문 구역의 자리를 읽지 못했습니다.");
  }

  const shape = findBodyLabelShape(drawingXml);
  const anchor = readShapeAnchorTop(shape);
  const paragraphs = readParagraphTops(shape);
  const heightOf = createRowHeightReader(sheetXml);

  /** 앵커 행의 위쪽에서 `offset` EMU 만큼 내려간 자리가 어느 행인가. */
  const rowAt = (offset: number, label: string): number => {
    let row = anchor.row;
    let rest = offset;
    while (row <= block.lastRow) {
      const height = Math.round(heightOf(row) * EMU_PER_POINT);
      if (rest < height) return row;
      rest -= height;
      row += 1;
    }
    throw new Error(
      `양식의 라벨 「${label}」 이(가) 본문(${block.firstRow}~${block.lastRow}행) 밖을 가리킵니다.`
    );
  };

  const startRows: number[] = [];
  for (const section of sections) {
    const label = section.labelLines[0];
    const index = paragraphs.findIndex((paragraph) => paragraph.text.includes(label));
    if (index < 0) {
      throw new Error(
        `양식의 라벨 글상자에 「${label}」 이(가) 없습니다. 그 구역의 자리를 정할 수 없습니다.`
      );
    }

    const row = rowAt(anchor.rowOff + paragraphs[index].topEmu, label);
    if (row < block.firstRow) {
      throw new Error(`양식의 라벨 「${label}」 이(가) 본문 첫 줄(${block.firstRow}행) 위에 있습니다.`);
    }
    const previous = startRows[startRows.length - 1];
    if (previous !== undefined && row <= previous) {
      throw new Error(`양식의 구역 순서가 뒤집혀 있습니다: 「${label}」 이(가) ${row}행입니다.`);
    }
    startRows.push(row);
  }
  return startRows;
}

/**
 * 라벨 글상자. **이름으로 고르지 않는다** — 이름은 사람이 양식을 다시 저장할
 * 때마다 바뀔 수 있다. 라벨 글자가 든 도형이 대상이고, 하나가 아니면 던진다.
 */
function findBodyLabelShape(drawingXml: string): string {
  const labels = Object.values(SERVICE_REPORT_BODY_LABELS).map((lines) => lines[0]);

  const found: string[] = [];
  for (const anchor of drawingXml.matchAll(
    /<xdr:(twoCellAnchor|oneCellAnchor)[\s\S]*?<\/xdr:\1>/g
  )) {
    const xml = anchor[0];
    if (!xml.includes("<xdr:txBody>")) continue;
    const text = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((match) => match[1]).join("\n");
    if (labels.some((label) => text.includes(label))) found.push(xml);
  }
  if (found.length !== 1) {
    throw new Error(
      `양식에서 본문 라벨 글상자를 ${found.length}개 찾았습니다. 하나여야 합니다.`
    );
  }
  return found[0];
}

/** 도형이 어느 행 어디쯤에서 시작하는가. 앵커의 행은 0부터 센다. */
function readShapeAnchorTop(shapeXml: string): { row: number; rowOff: number } {
  const from = /<xdr:from>([\s\S]*?)<\/xdr:from>/.exec(shapeXml)?.[1];
  const row = from === undefined ? undefined : /<xdr:row>(\d+)<\/xdr:row>/.exec(from)?.[1];
  const rowOff = from === undefined ? undefined : /<xdr:rowOff>(-?\d+)<\/xdr:rowOff>/.exec(from)?.[1];
  if (row === undefined || rowOff === undefined) {
    throw new Error("라벨 글상자의 앵커(<xdr:from> 의 row·rowOff)를 읽지 못했습니다.");
  }
  return { row: Number(row) + 1, rowOff: Number(rowOff) };
}

/**
 * 문단마다 **상자 위쪽에서 얼마나 내려온 자리인가**(EMU)와 그 글자.
 *
 * 🔴 줄간격은 **문단마다 따로** 읽는다. 검사 양식은 앞 14문단이 13pt 이고 수리
 * 양식은 11pt 라, 하나로 뭉뚱그리면 한쪽이 두 행 어긋난다.
 *
 * `<a:spcPts val="1100"/>` 는 **11.00pt** 다(100분의 1 포인트 단위). 비율
 * 줄간격(`<a:spcPct>`)은 글꼴 치수를 알아야 재므로 **짐작하지 않고 던진다** —
 * 엉뚱한 자리에 그린 문서를 내보내는 것보다 멈추는 편이 낫다.
 */
function readParagraphTops(shapeXml: string): { text: string; topEmu: number }[] {
  const txBody = /<xdr:txBody>[\s\S]*?<\/xdr:txBody>/.exec(shapeXml)?.[0];
  if (txBody === undefined) throw new Error("라벨 글상자의 글자(<xdr:txBody>)를 읽지 못했습니다.");

  const inset = /<a:bodyPr[^>]*\stIns="(-?\d+)"/.exec(txBody)?.[1];
  let top = inset === undefined ? DEFAULT_TEXT_TOP_INSET : Number(inset);

  const paragraphs = [...txBody.matchAll(/<a:p\s*\/>|<a:p(?:\s[^>]*)?>[\s\S]*?<\/a:p>/g)];
  if (paragraphs.length === 0) throw new Error("라벨 글상자에 문단이 하나도 없습니다.");

  const tops: { text: string; topEmu: number }[] = [];
  for (const [index, match] of paragraphs.entries()) {
    const paragraph = match[0];
    const spacing = /<a:lnSpc>\s*<a:spcPts\s+val="(\d+)"\s*\/>\s*<\/a:lnSpc>/.exec(paragraph)?.[1];
    if (spacing === undefined) {
      throw new Error(
        `라벨 글상자의 ${index + 1}번째 문단에서 줄간격(<a:lnSpc><a:spcPts>)을 읽지 못했습니다.`
      );
    }

    const text = [...paragraph.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)]
      .map((run) => run[1])
      .join("");
    tops.push({ text, topEmu: top });
    top += Math.round((Number(spacing) / 100) * EMU_PER_POINT);
  }
  return tops;
}

/** 행 높이(pt)를 읽어 주는 함수. 안 적힌 행은 시트의 기본 높이를 쓴다. */
function createRowHeightReader(sheetXml: string): (row: number) => number {
  const heights = new Map<number, number>();
  for (const row of parseSheetRows(sheetXml)) {
    const height = Number(readRowHeightAttribute(row));
    if (Number.isFinite(height) && height > 0) heights.set(row.rowNumber, height);
  }

  const declared = Number(/<sheetFormatPr[^>]*\sdefaultRowHeight="([\d.]+)"/.exec(sheetXml)?.[1]);
  const fallback = Number.isFinite(declared) && declared > 0 ? declared : 15;
  return (row) => heights.get(row) ?? fallback;
}

/**
 * 🔴 「확인내용」 구역만 글상자가 가리키는 자리보다 **한 줄 아래**에서 시작한다.
 *
 * ⚠️ **이 한 줄은 양식에서 나오는 값이 아니다.** 양식의 두 글상자(본문 상자와
 * 라벨 상자)는 **둘 다 31행**을 가리킨다 — 실측으로 확인했다. 그런데 실제
 * 발행본의 「확인내용」은 32행에서 시작한다. **2026-09-02 사용자 결정**이다.
 *
 * 🔴 그래서 나중에 이 값을 보고 "글상자 계산이 31을 주는데 왜 32지? 버그인가?"
 * 하고 0 으로 되돌리지 말 것. `readSectionStartRows` 는 **옳은 값을 내놓고
 * 있고**, 그 위에 발행본의 관례가 한 줄 얹혀 있는 것이다.
 *
 * 🔴 **2026-10-31 의 설계 반전에도 이 한 줄은 살아 있다.** 구역을 이어 붙이게
 * 되면서 「조치」·「정리」의 글상자 자리는 안 쓰게 됐지만, 「확인내용」의 자리는
 * 곧 **본문이 시작하는 줄**이고 발행본이 32행이라는 사실은 그대로다. 그래서
 * 값도 함수도 그대로 둔다 — 다만 「조치」·「정리」를 그대로 둔다는 아래 문장은
 * 이제 "그 둘은 애초에 밀 자리가 없다"는 뜻이다.
 */
export const SERVICE_REPORT_FINDINGS_ROW_OFFSET = 1;

/**
 * 위 규칙을 **시작 행 목록에만** 얹는다. 계산(`readSectionStartRows`)은 손대지
 * 않는다 — 왜곡하면 양식의 글상자를 따라간다는 성질이 통째로 죽는다.
 *
 * 구역은 라벨 글자로 가린다. 자리(index)로 가리면 「확인내용」이 없는 문서에서
 * 엉뚱한 구역이 밀린다. ⚠️ 2026-10-31 부터 쓰이는 값은 첫 자리 하나뿐이지만
 * (`planBodyLayout`), 가리는 방식은 그대로 둔다 — 목록 전체를 올바르게 유지하는
 * 쪽이, 「첫 자리면 무조건 민다」로 바꿔 두고 구역 차례가 바뀌는 날 틀리는 것보다
 * 낫다.
 */
export function shiftFindingsSectionDown(
  sections: readonly { labelLines: readonly string[] }[],
  startRows: readonly number[]
): number[] {
  const findingsLabel = SERVICE_REPORT_BODY_LABELS.findings[0];
  return startRows.map((row, index) =>
    sections[index]?.labelLines[0] === findingsLabel
      ? row + SERVICE_REPORT_FINDINGS_ROW_OFFSET
      : row
  );
}

/**
 * 🔴 구역을 **이어 붙인다** — 이 작업의 본체 (2026-10-31 로 뒤집힌 자리).
 *
 *   · 본문이 시작하는 줄은 여전히 **양식이 정한다** — `startRows` 의 **첫 값**
 *     하나다(「확인내용」의 자리 = 32행. `readSectionStartRows` ·
 *     `shiftFindingsSectionDown`). 그 아래로는 양식의 자리를 쓰지 않는다.
 *   · 한 구역이 차지하는 줄 수 = `max(내용 줄 수, 라벨 줄 수)`
 *     (`sectionRowCount` — 「확인내용」 라벨이 두 줄이라 한 줄짜리도 두 줄을 먹는다).
 *   · 구역과 구역 사이는 **언제나 빈 줄 하나**(`SERVICE_REPORT_SECTION_GAP_ROWS`).
 *     본문이 길든 짧든 같다.
 *   · 내용이 없는 구역은 **통째로 빠진다** — 자리도 빈 줄도 차지하지 않는다.
 *     건너뛴 자리에 빈 줄이 둘로 보이면 안 된다.
 *
 * ── 🔴 예전 설계와, 그것이 틀린 말이 아니었다는 것 ──────────────────────
 * 2026-10-31 전에는 구역마다 **양식의 라벨 글상자가 정한 시작 행**(수리
 * 32/41/51 · 검사 32/43)이 있었고, 내용이 짧으면 다음 구역이 제자리에서 시작할
 * 때까지 사이가 비었다(실측 7~9행). **버그가 아니라 설계였다** — 실제 발행본의
 * 세 구역이 그 자리에 앉아 있어서, 이어 붙이면 우리 문서만 위쪽에 몰린 모양이
 * 되기 때문이다. 그 판단은 지금도 틀린 말이 아니다.
 *
 * 🔴 **사용자가 그것을 알고 뒤집었다**(2026-10-31): 「각각의 본문내용이 끝나고
 * 행을 한 칸만 띄운 다음에 다음 단락의 내용이 나오도록」. 발행본의 모양보다
 * **읽기**를 고른 것이다 — 들쭉날쭉한 사이(건마다 1~9행)가 같은 양식으로 만든
 * 문서를 건마다 다르게 보이게 했다. 되돌리지 말 것.
 *
 * 덤으로 작성 화면의 미리보기와 문서의 줄 차례가 **같아졌다**. 예전에는
 * 미리보기가 「사이 한 줄」을 하한으로만 그릴 수 있었다
 * (`domain/service-report-body-wrap.ts` 머리말의 '여기 없는 것').
 */
function planBodyLayout(
  sections: readonly BodySection[],
  startRows: readonly number[],
  block: { firstRow: number; lastRow: number }
): BodyLayout {
  const drawn = sections.filter((section) => section.lines.length > 0);
  // 입력 검사가 이미 막지만, 타입이 없는 곳에서 불릴 수 있다.
  if (drawn.length === 0) throw new Error("본문이 한 줄도 없습니다.");

  /**
   * 🔴 본문의 **첫 줄**. 구역 목록의 첫 자리(「확인내용」)가 받은 행이고, 그
   * 구역에 내용이 없어도 같다 — 「조치」부터 시작하는 보고서가 문서 한가운데서
   * 시작하면 위가 통째로 빈다.
   */
  const bodyStartRow = Math.max(startRows[0] ?? block.firstRow, block.firstRow);

  const placements: SectionPlacement[] = [];
  let cursor = bodyStartRow;
  for (const section of drawn) {
    // 첫 구역 앞에는 안 붙인다 — 사이가 아니라 본문의 시작이다.
    if (placements.length > 0) cursor += SERVICE_REPORT_SECTION_GAP_ROWS;

    const rowCount = sectionRowCount(section);
    placements.push({ section, startRow: cursor, rowCount });
    cursor += rowCount;
  }

  /**
   * 🔴 맺음 표시는 마지막 내용 줄에서 **세 줄 띄운** 자리다
   * (`SERVICE_REPORT_CLOSING_GAP_ROWS`, 2026-10-31). `cursor` 는 마지막 내용
   * 줄의 바로 다음이므로 거기에 여백을 더한 줄이 맺음 표시의 자리다.
   *
   * ⚠️ 아래로 남겨 둘 세 줄(`SERVICE_REPORT_CLOSING_TRAILING_ROWS`)은 여기서
   * 세지 않는다. 그것은 «무엇을 어디에 그리는가»가 아니라 «블록이 얼마나 커야
   * 하는가»의 문제라, 자리를 셈하는 `fillSheet` 가 맡는다.
   */
  return { placements, closingRow: cursor + SERVICE_REPORT_CLOSING_GAP_ROWS };
}

function assertDate(value: Date, what: string): void {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new Error(`${what}이(가) 유효한 날짜가 아닙니다.`);
  }
}

function assertWholeNumber(value: number | undefined, what: string): void {
  if (value === undefined) return;
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${what}은(는) 0 이상의 정수여야 합니다: ${String(value)}`);
  }
}

function toUtf8(value: string): Buffer {
  return Buffer.from(value, "utf8");
}

// ── 시트 채우기 ──────────────────────────────────────────────────────────

/** 채운 시트와, **그 밖의 파트가 따라가야 하는 자리**들. */
type FilledSheet = {
  xml: string;
  /** 본문 왼쪽 맞춤 `xf` 가 뒤에 더해진 `styles.xml`. 원본의 `xf` 는 그대로다. */
  stylesXml: string;
  /** 끼워 넣은 줄 수. 0이면 이 파일은 예전과 똑같이 동작한다. */
  rowShift: number;
  /** 끼워 넣기 시작한 줄(1부터). 이 줄 이상이 `rowShift` 만큼 내려갔다. */
  insertRow: number;
  bodyFirstRow: number;
  /** 줄을 끼워 넣기 **전**의 본문 마지막 줄. 그림 앵커를 가릴 때 쓴다. */
  bodyLastRowBeforeShift: number;
};

function fillSheet(
  sheetXml: string,
  sharedStringsXml: string | null,
  stylesXml: string,
  drawingXml: string | null,
  input: ServiceReportInput,
  isoDates: boolean
): FilledSheet {
  const read = createCellTextReader(sheetXml, sharedStringsXml);
  assertLayout(read);

  const block = findBodyBlock(sheetXml);
  const remarkBlock = findLabelledBlock(sheetXml, REMARK_LABEL_CELL);

  /**
   * 🔴 **구역 자리를 셈하기 전에** 본문 행 높이를 고르게 편다. 수리 양식의
   * 46행에는 발행본을 만든 사람의 손자국(75.6pt)이 남아 있어서, 그대로 두면
   * 「정리」가 51행이 아니라 47행으로 나온다(머리말 '46행의 높이는 실수다').
   */
  const evened = normalizeBodyRowHeights(sheetXml, block);

  /**
   * 🔴 한 줄이 칸의 가로폭을 넘지 않게 먼저 나눈다. **줄 수를 셈하기 전에**
   * 해야 한다 — 나눈 뒤의 줄 수가 곧 필요한 행 수다.
   *
   * 🔴 재는 것은 칸의 **픽셀 폭**이다(`readColumnRangePx`). 열 너비 합을 쓰면 안
   * 된다 — Excel 은 열을 하나씩 환산하고 버리므로 둘이 다르고, 그 차이로 2026-11-27
   * 까지 **한 줄에 86칸이 들어간다고 믿으며 600px(84칸)짜리 칸에 쓰고 있었다**
   * (`domain/excel-column-width.ts` 머리말).
   *
   * 🔴 픽셀을 그대로 쓰지도 않는다. 본문 칸에 박힌 글꼴(맑은 고딕 9pt)이 통합문서
   * 기본 글꼴보다 작아 같은 자리에 더 들어간다 — `contentWrapWidth` 가 그 환산이다.
   */
  const lineWidth = contentWrapWidth(
    readColumnRangePx(evened, block.contentColumn, block.contentEndColumn)
  );
  const sections = bodySections(input).map((section) => ({
    labelLines: section.labelLines,
    lines: section.lines.flatMap((line) => splitBodyLine(line, lineWidth)),
  }));

  const layout = planBodyLayout(
    sections,
    // 🔴 「확인내용」만 한 줄 아래에서 시작한다 — 발행본이 그렇다.
    //    계산은 그대로 두고 규칙만 얹는다(`SERVICE_REPORT_FINDINGS_ROW_OFFSET`).
    shiftFindingsSectionDown(sections, readSectionStartRows(drawingXml, evened, block, sections)),
    block
  );
  /**
   * 블록이 **얼마여야 하는가**. `closingRow` 에는 맺음 표시 **위**의 여백이 이미
   * 들어 있고(`planBodyLayout`), 여기에 맺음 표시 **아래** 세 줄을 더한다 —
   * 그 세 줄이 블록 밖으로 밀려나면 여백이 아니라 잘린 문서가 된다.
   */
  const neededRows =
    layout.closingRow + SERVICE_REPORT_CLOSING_TRAILING_ROWS - block.firstRow + 1;
  if (neededRows > SERVICE_REPORT_MAX_BODY_ROWS) {
    throw new Error(
      `본문이 ${neededRows}줄입니다. 한 보고서에 ${SERVICE_REPORT_MAX_BODY_ROWS}줄까지만 담을 수 있습니다.`
    );
  }
  const capacity = block.lastRow - block.firstRow + 1;
  /**
   * 🔴 **음수가 될 수 있다 — 그러면 블록을 당긴다**(2026-10-31 사용자 결정:
   * 「양식 아래에 비는 줄이 있다면 3행 정도를 제외하고 없애도 될 것 같아」 →
   * 되묻자 「[그 칸을 위로 당기는 것]이야」). 예전에는 `Math.max(0, …)` 라
   * 모자랄 때만 늘렸고, 남는 줄은 상자 안에 열 줄 넘게 비어 있었다.
   *
   * 당기면 비고·담당·승인·문서번호와 그 위에 얹힌 도장 그림이 **통째로** 그만큼
   * 올라온다(`shrinkBodyBlock` · `rewriteDrawing` · `shiftPrintArea`). 늘리는
   * 쪽과 같은 것들이 같은 수만큼, 부호만 반대로 따라간다.
   */
  const rowShift = neededRows - capacity;

  let xml =
    rowShift === 0
      ? evened
      : rowShift > 0
        ? growBodyBlock(evened, block, rowShift)
        : shrinkBodyBlock(evened, block, -rowShift);

  const insertRow = block.lastRow;
  const shifted = (row: number): number => (row >= insertRow ? row + rowShift : row);
  const remark = {
    firstRow: shifted(remarkBlock.firstRow),
    lastRow: shifted(remarkBlock.lastRow),
    contentColumn: remarkBlock.contentColumn,
  };

  const writeDate = (xml: string, ref: string, value: Date | undefined): string =>
    value === undefined
      ? clearCell(xml, ref)
      : isoDates
        ? setIsoDate(xml, ref, value)
        : setDate(xml, ref, value);

  // ── 머리 ──────────────────────────────────────────────────────────
  xml = setInlineString(xml, SERVICE_REPORT_CELLS.customerName, input.customerName.trim());
  xml = writeDate(xml, SERVICE_REPORT_CELLS.issuedOn, input.issuedOn);
  xml = setInlineString(xml, SERVICE_REPORT_CELLS.title, SERVICE_REPORT_TITLES[input.kind]);

  const prefix = input.reportNumber.prefix?.trim() ?? "";
  xml = setInlineString(
    xml,
    SERVICE_REPORT_CELLS.reportNumberPrefix,
    prefix === "" ? "No. " : `No. ${prefix} - `
  );
  xml = setInlineString(xml, SERVICE_REPORT_CELLS.reportNumberMiddle, input.reportNumber.middle.trim());
  xml = setInlineString(xml, SERVICE_REPORT_CELLS.reportNumberTail, input.reportNumber.tail.trim());

  xml = writeText(xml, SERVICE_REPORT_CELLS.customer, input.customer?.trim());
  xml = writeDate(xml, SERVICE_REPORT_CELLS.receivedOn, input.receivedOn);
  xml = writeText(xml, SERVICE_REPORT_CELLS.occurrencePlace, input.occurrencePlace?.trim());
  xml = writeText(xml, SERVICE_REPORT_CELLS.occurrencePlaceDetail, input.occurrencePlaceDetail?.trim());

  /**
   * 🔴 발생 년월일은 **비어도 지우지 않는다** — 양식이 쓰던 자리표시를 남긴다
   * (`SERVICE_REPORT_OCCURRED_ON_PLACEHOLDER`). 빈 글자도 같다: 화면은 안 적은
   * 칸을 `""` 로 보내고 검증이 그것을 `undefined` 로 떨어뜨리지만
   * (`validation/service-report-input.ts` 의 `normalizeOccurredOn`), 다른 길로
   * `""` 가 들어와도 결과가 같아야 한다(`setInlineString` 은 빈 글자를 받으면
   * `clearCell` 이다).
   */
  xml =
    input.occurredOn === undefined || input.occurredOn === ""
      ? setInlineString(
          xml,
          SERVICE_REPORT_CELLS.occurredOn,
          SERVICE_REPORT_OCCURRED_ON_PLACEHOLDER
        )
      : typeof input.occurredOn === "string"
        ? setInlineString(xml, SERVICE_REPORT_CELLS.occurredOn, input.occurredOn)
        : writeDate(xml, SERVICE_REPORT_CELLS.occurredOn, input.occurredOn);

  xml = writeText(xml, SERVICE_REPORT_CELLS.productName, input.productName?.trim());
  xml = writeText(xml, SERVICE_REPORT_CELLS.productCategory, input.productCategory?.trim());
  xml = writeText(xml, SERVICE_REPORT_CELLS.modelName, input.modelName?.trim());
  xml = writeNumber(xml, SERVICE_REPORT_CELLS.manufacturedYear, input.manufacturedYear);
  xml = writeNumber(xml, SERVICE_REPORT_CELLS.manufacturedMonth, input.manufacturedMonth);

  // 상황·본문·비고는 다듬지 않는다 — 양식의 글머리표가 앞 공백이다(` ・수리의뢰`).
  xml = writeText(xml, SERVICE_REPORT_CELLS.situationRequest, input.situation?.request);
  xml = writeText(xml, SERVICE_REPORT_CELLS.situationDetail, input.situation?.detail);

  xml = writeText(xml, SERVICE_REPORT_CELLS.lotNumber, input.lotNumber?.trim());
  xml = writeText(xml, SERVICE_REPORT_CELLS.serialNumber, input.serialNumber?.trim());
  xml = writeNumber(xml, SERVICE_REPORT_CELLS.usedYears, input.usedYears);
  xml = writeNumber(xml, SERVICE_REPORT_CELLS.usedMonths, input.usedMonths);
  xml = writeText(xml, SERVICE_REPORT_CELLS.repairNumber, input.repairNumber?.trim());

  // ── 조치 ──────────────────────────────────────────────────────────
  const disposition: ServiceReportRepairDisposition = input.disposition ?? {};
  xml = writeCheck(xml, DISPOSITION_CELLS.onSiteRepair.checkCell, disposition.onSiteRepair === true);
  xml = writeCheck(
    xml,
    DISPOSITION_CELLS.replacementDelivery.checkCell,
    disposition.replacementDelivery === true
  );

  const goodsReceipt = disposition.goodsReceipt;
  xml = writeCheck(xml, DISPOSITION_CELLS.goodsReceipt.checkCell, goodsReceipt !== undefined);
  xml = writeDate(xml, SERVICE_REPORT_CELLS.goodsReceivedOn, goodsReceipt?.on);
  xml = writeText(xml, SERVICE_REPORT_CELLS.goodsReceiptNumber, goodsReceipt?.number?.trim());

  // 🔴 검사 보고서면 여기가 반드시 빈다. 양식(수리 보고서 사본)에는 `○` 와
  //    `=AO8` 수식이 남아 있으므로, 안 지우면 검사 보고서에 조치 완료가 찍힌다.
  const completion = input.kind === "REPAIR" ? disposition.completion : undefined;
  xml = writeCheck(xml, DISPOSITION_CELLS.completion.checkCell, completion !== undefined);
  xml = writeDate(xml, SERVICE_REPORT_CELLS.completedOn, completion?.on);

  // ── 원인 ──────────────────────────────────────────────────────────
  const chosen = new Set(input.causes ?? []);
  for (const cause of SERVICE_REPORT_CAUSES) {
    xml = writeCheck(xml, CAUSE_CELLS[cause].checkCell, chosen.has(cause));
  }

  // ── 본문 ──────────────────────────────────────────────────────────
  xml = fillBody(xml, { ...block, lastRow: block.lastRow + rowShift }, layout);

  /**
   * 🔴 본문 **내용 줄만** 왼쪽으로. 맺음 표시가 앉는 줄 바로 위까지가 내용
   * 자리다(구역 사이의 빈 줄도, 맺음 표시 **위**의 빈 줄도 여기 든다 — 언제
   * 글자가 들어와도 모양이 같아야 한다). 맺음 표시가 앉는 줄과 그 **아래** 세
   * 줄은 건드리지 않는다 — 맺음 표시는 제 자리에서 가운데 맞춤이어야 하고,
   * 블록의 마지막 줄에는 상자의 아래 테두리가 서식에 걸려 있다.
   */
  const aligned = alignBodyContentLeft(xml, stylesXml, {
    column: block.contentColumn,
    firstRow: block.firstRow,
    lastRow: layout.closingRow - 1,
  });
  xml = aligned.sheetXml;

  /**
   * 🔴 맺음 표시는 **본문 줄을 다 쓴 다음에** 앉힌다. 그 줄의 병합을 줄이고
   * 서식 사본을 하나 더하므로, 위의 왼쪽 맞춤·본문 쓰기와 섞이면 어느 쪽이
   * 어느 칸을 보는지 흐려진다.
   */
  const closing = placeClosingMark(xml, aligned.stylesXml, block, layout.closingRow);
  xml = closing.sheetXml;

  // ── 비고 ──────────────────────────────────────────────────────────
  const remarkLines = input.remark ?? [];
  const remarkCapacity = remark.lastRow - remark.firstRow + 1;
  if (remarkLines.length > remarkCapacity) {
    throw new Error(
      `비고가 ${remarkLines.length}줄인데 양식에는 ${remarkCapacity}줄만 들어갑니다. 줄을 줄여 주세요.`
    );
  }
  for (let index = 0; index < remarkCapacity; index += 1) {
    const ref = `${remark.contentColumn}${remark.firstRow + index}`;
    xml = writeText(xml, ref, remarkLines[index]);
  }

  return {
    xml,
    stylesXml: closing.stylesXml,
    rowShift,
    insertRow,
    bodyFirstRow: block.firstRow,
    bodyLastRowBeforeShift: block.lastRow,
  };
}

/**
 * 🔴 본문 **내용 칸**을 왼쪽 맞춤으로 바꾼다 — 서식을 **더해서**.
 *
 * 양식의 본문 칸은 `horizontal="center"` 다. 그 `xf` 를 고치면 **같은 번호를
 * 쓰는 라벨 칸까지** 왼쪽으로 따라가므로(이 양식은 실제로 그렇다), `xf` 를
 * 복제해 뒤에 붙이고 내용 칸만 새 번호를 가리키게 한다. 번호는 코드에 박지
 * 않고 **그 칸이 지금 쓰고 있는 번호를 읽어서** 뜬다 — 검사·수리 두 양식이
 * 다른 번호를 쓰고, 첫 줄·가운뎃줄·마지막 줄도 서로 다르기 때문이다.
 */
function alignBodyContentLeft(
  sheetXml: string,
  stylesXml: string,
  body: { column: string; firstRow: number; lastRow: number }
): { sheetXml: string; stylesXml: string } {
  if (body.lastRow < body.firstRow) return { sheetXml, stylesXml };

  const sourceByRef = new Map<string, number>();
  for (let row = body.firstRow; row <= body.lastRow; row += 1) {
    const ref = `${body.column}${row}`;
    // 서식이 아예 없는 칸은 0번(기본 서식)을 쓰는 것이다.
    const style = findCell(sheetXml, ref).style;
    const index = style === null ? 0 : Number(style);
    if (!Number.isInteger(index) || index < 0) {
      throw new Error(`${ref} 의 서식 번호를 읽지 못했습니다: "${String(style)}"`);
    }
    sourceByRef.set(ref, index);
  }

  const aligned = addAlignedCellXfs(stylesXml, [...sourceByRef.values()], "left");

  let xml = sheetXml;
  for (const [ref, source] of sourceByRef) {
    const target = aligned.indexBySource.get(source);
    if (target === undefined) {
      throw new Error(`${ref} 의 왼쪽 맞춤 서식을 만들지 못했습니다(원본 ${source}번).`);
    }
    if (target !== source) xml = setCellStyle(xml, ref, target);
  }
  return { sheetXml: xml, stylesXml: aligned.xml };
}

function fillBody(sheetXml: string, block: BodyBlock, layout: BodyLayout): string {
  const capacity = block.lastRow - block.firstRow + 1;
  // 🔴 맺음 표시 **아래 세 줄까지** 블록 안이어야 한다 — 위의 여백은 이미
  //    `closingRow` 에 들어 있다.
  const needed = layout.closingRow + SERVICE_REPORT_CLOSING_TRAILING_ROWS - block.firstRow + 1;
  if (needed > capacity) {
    /**
     * 🔴 여기까지 오면 줄을 늘리는 쪽(`growBodyBlock`)이 셈을 틀린 것이다.
     * 조용히 자르지 않는다 — 잘린 줄은 아무 표시 없이 사라지고, 그것이
     * 「조치」의 마지막 줄이면 우리가 한 일이 문서에서 사라진 채 나간다.
     */
    throw new Error(
      `본문이 맺음 표시와 여백까지 ${needed}줄인데 양식에는 ${capacity}줄만 들어갑니다(${block.firstRow}~${block.lastRow}행).`
    );
  }

  let xml = sheetXml;
  // 양식이 발행본 사본이라 먼저 통째로 비운다. 위 '양식 파일이 빈 양식이 아니다'.
  for (let row = block.firstRow; row <= block.lastRow; row += 1) {
    xml = clearCell(xml, `${block.labelColumn}${row}`);
    xml = clearCell(xml, `${block.contentColumn}${row}`);
  }

  for (const placement of layout.placements) {
    /**
     * 라벨과 내용은 **다른 열**이라 서로 밀지 않는다. 둘 다 구역이 시작하는
     * 줄부터 각자 내려간다 — 「확인내용」의 라벨 둘째 줄(`인　용`)은 내용
     * 둘째 줄과 같은 행에 앉는다.
     */
    placement.section.labelLines.forEach((text, index) => {
      xml = setInlineString(xml, `${block.labelColumn}${placement.startRow + index}`, text);
    });
    placement.section.lines.forEach((line, index) => {
      xml = writeText(xml, `${block.contentColumn}${placement.startRow + index}`, line);
    });
  }

  /**
   * 🔴 맺음 표시는 여기서 **안 쓴다** — `placeClosingMark` 가 쓴다(2026-10-31).
   * 그 줄은 글자뿐 아니라 **병합과 서식까지** 함께 손봐야 하는 유일한 줄이라
   * 따로 떼어 두었다. 위에서 통째로 비웠으므로 그 줄의 내용 칸(`H`)은 지금
   * 비어 있고, **비어 있는 것이 맞다**(글자는 오른쪽 `N` 칸으로 간다).
   */
  return xml;
}

/**
 * ════════════════════════════════════════════════════════════════════════
 * 🔴 맺음 표시를 **가운데 기준으로 세 열 오른쪽**에 앉힌다 (2026-10-31 사용자 결정)
 * ════════════════════════════════════════════════════════════════════════
 * 사용자: 「~이상~을 지금 위치보다 3열정도 우측에 위치하게 해줘.」
 *
 * ── 🔴 왜 열 수를 **두 배**로 미는가 ────────────────────────────────────
 * 맺음 표시는 그 줄의 병합(`H:AU`, 40열) 안에서 **가운데 맞춤**이다. 그래서 눈에
 * 보이는 자리는 병합의 **한가운데**이고, 병합의 왼쪽 끝을 `n` 열 오른쪽으로
 * 당기면 한가운데는 **`n/2` 열**만 오른쪽으로 간다. 세 열을 옮기려면 왼쪽 끝을
 * **여섯 열** 당겨야 한다 — `H`(8열) + 6 = `N`(14열), 한가운데가
 * `(8+47)/2 = 27.5` 열에서 `(14+47)/2 = 30.5` 열로 간다.
 *
 * 🔴 그러니 이 곱하기 2 를 "버그 같다"며 지우지 말 것. 지우면 1.5열만 간다.
 *
 * ── 🔴 글자만 옮기면 **사라진다** ───────────────────────────────────────
 * 병합 안에서 글자를 그리는 칸은 **왼쪽 위 칸 하나뿐**이다. 병합을 그대로 두고
 * `N` 에만 쓰면 Excel 은 그 글자를 **화면에도 인쇄에도 안 그린다**(파일에는
 * 남는다). 그래서 병합을 `N:AU` 로 갈아 끼우고(`replaceMergeCell` — 개수는
 * 그대로), 그 칸에 쓴다. **둘은 같은 `column` 변수에서 나오고**, 끝나고 나서
 * 「글자가 앉은 칸이 정말 그 병합의 왼쪽 위인가」를 다시 확인한다.
 *
 * ── 🔴 서식은 **가운데 맞춤만 더한다** ──────────────────────────────────
 * `N` 칸이 양식에서 쓰던 서식은 글꼴이 본문과 같고(맑은 고딕 9pt · fontId 46)
 * **테두리가 없다**(borderId 0 — 실측 2026-10-31). 가로 맞춤만 안 적혀 있어서
 * 그대로 쓰면 글자가 왼쪽에 붙는다. 그래서 `addAlignedCellXfs` 로 **그 칸의
 * 서식을 복제해 가운데 맞춤만 얹는다**:
 *
 *   · `H` 칸의 서식을 가져다 쓰면 안 된다 — 거기엔 상자의 **왼쪽 변**이 걸려
 *     있어서(borderId 58 = `start thin`) 문서 한가운데 세로줄이 생긴다.
 *   · 기존 `xf` 는 고치지 않는다 — 같은 번호를 쓰는 칸이 수십 개다.
 *
 * ⚠️ 병합에서 빠지는 `H`~`M` 여섯 칸은 **손대지 않는다.** `H` 는 상자의 왼쪽
 * 변을 들고 있어야 하고(안 그러면 그 줄만 상자가 열린다), `I`~`M` 은 테두리가
 * 아예 없어 그릴 것이 없다.
 *
 * ── 🔴 몇 열인가는 **화면과 한 벌**이다 ─────────────────────────────────
 * `SERVICE_REPORT_CLOSING_MARK_COLUMN_SHIFT` 는 `domain/service-report-body-wrap.ts`
 * 에 있고 이 모듈은 같은 이름으로 **다시 내보낸다**(라벨·맺음 표시·여백과 같은
 * 길이다). 작성 화면의 미리보기가 맺음 표시 줄에 주는 왼쪽 여백이 **그 상수에서
 * 나오기 때문**이다 — 여기 따로 적어 두면 양쪽이 갈라지고, 그때 미리보기는
 * 거짓말이 된다(2026-10-31 둘째 조각).
 * ════════════════════════════════════════════════════════════════════════
 */

/**
 * 맺음 표시가 앉는 **열** — 글자와 병합이 이 한 값을 함께 쓴다.
 *
 * 🔴 열 글자를 코드에 박지 않는다(`N` 이라고 적지 않는다). 양식이 본문 칸을
 * 옮기거나 넓히면 따라가야 한다 — 양식에서 읽은 `contentColumn`·
 * `contentEndColumn` 에서 셈한다.
 */
export function serviceReportClosingMarkColumn(block: {
  contentColumn: string;
  contentEndColumn: string;
}): string {
  const first = columnIndex(block.contentColumn);
  const last = columnIndex(block.contentEndColumn);
  // 가운데를 세 열 옮기려면 왼쪽 끝을 여섯 열 — 위 머리말의 '두 배'.
  const start = first + SERVICE_REPORT_CLOSING_MARK_COLUMN_SHIFT * 2;
  if (start >= last) {
    throw new Error(
      `맺음 표시를 ${SERVICE_REPORT_CLOSING_MARK_COLUMN_SHIFT}열 옮길 자리가 없습니다: ` +
        `본문 칸이 ${block.contentColumn}:${block.contentEndColumn} 뿐입니다.`
    );
  }
  return indexToColumn(start);
}

/**
 * 맺음 표시를 그 줄에 앉힌다 — **병합을 줄이고 · 가운데 맞춤 서식을 더하고 ·
 * 글자를 쓴다.** 셋이 같은 열을 가리키는지까지 여기서 확인한다.
 */
function placeClosingMark(
  sheetXml: string,
  stylesXml: string,
  block: BodyBlock,
  closingRow: number
): { sheetXml: string; stylesXml: string } {
  const column = serviceReportClosingMarkColumn(block);
  const ref = `${column}${closingRow}`;
  const narrowedMerge = `${ref}:${block.contentEndColumn}${closingRow}`;

  // ① 병합을 글자가 앉을 칸에서 시작하게 갈아 끼운다(개수는 그대로).
  let xml = replaceMergeCell(
    sheetXml,
    `${block.contentColumn}${closingRow}:${block.contentEndColumn}${closingRow}`,
    narrowedMerge
  );

  // ② 그 칸의 서식을 복제해 **가운데 맞춤만** 얹는다.
  const style = findCell(xml, ref).style;
  const source = style === null ? 0 : Number(style);
  if (!Number.isInteger(source) || source < 0) {
    throw new Error(`${ref} 의 서식 번호를 읽지 못했습니다: "${String(style)}"`);
  }
  const aligned = addAlignedCellXfs(stylesXml, [source], "center");
  const target = aligned.indexBySource.get(source);
  if (target === undefined) {
    throw new Error(`${ref} 의 가운데 맞춤 서식을 만들지 못했습니다(원본 ${source}번).`);
  }
  if (target !== source) xml = setCellStyle(xml, ref, target);

  // ③ 글자.
  xml = setInlineString(xml, ref, SERVICE_REPORT_CLOSING_MARK);

  /**
   * 🔴 ①과 ③이 **같은 칸을 가리키는지** 다시 확인한다. 어긋나면 글자가 병합
   * 밖(= Excel 이 안 그리는 칸)에 떨어지는데, 그 상태는 **파일에는 글자가 있고
   * 화면·인쇄에만 없어서** 아무 오류도 안 난다.
   */
  if (!new RegExp(`<mergeCell ref="${narrowedMerge}"`).test(xml)) {
    throw new Error(`맺음 표시의 병합(${narrowedMerge})을 만들지 못했습니다.`);
  }
  return { sheetXml: xml, stylesXml: aligned.xml };
}

function writeText(sheetXml: string, ref: string, value: string | undefined): string {
  // setInlineString 은 빈 문자열을 받으면 칸을 비운다(서식은 남긴다).
  return setInlineString(sheetXml, ref, value ?? "");
}

function writeNumber(sheetXml: string, ref: string, value: number | undefined): string {
  return value === undefined ? clearCell(sheetXml, ref) : setNumber(sheetXml, ref, value);
}

function writeCheck(sheetXml: string, ref: string, checked: boolean): string {
  return checked
    ? setInlineString(sheetXml, ref, SERVICE_REPORT_CHECK_MARK)
    : clearCell(sheetXml, ref);
}

// ── 줄을 끼워 넣는다 ─────────────────────────────────────────────────────

/**
 * 본문 구역에 `delta` 줄을 끼워 넣는다. 파일 머리말의 '함께 밀려야 하는 것이
 * 여섯' 을 전부 여기서 한다.
 *
 * 🔴 **끼워 넣는 자리는 본문 마지막 줄의 바로 위**다. 마지막 줄에는 상자의
 * 밑변이 붙어 있어서(`border` 의 `bottom="thin"`), 그 아래에 넣으면 테두리가
 * 문서 한가운데 남고 상자의 바닥이 열린 채로 나간다. 복제할 본도 같은 이유로
 * 마지막 줄이 아니라 **그 위의 줄**이다 — 그 줄이 가운뎃줄의 서식을 갖고 있다.
 */
function growBodyBlock(sheetXml: string, block: BodyBlock, delta: number): string {
  const insertRow = block.lastRow;
  const modelRow = Math.max(block.firstRow, block.lastRow - 1);
  const middleCount = block.lastRow - block.firstRow;

  assertControlsAreAboveBody(sheetXml, insertRow);

  const rows = parseSheetRows(sheetXml);
  const grown = resizeRowBlock(rows, {
    firstRow: block.firstRow,
    currentCount: middleCount,
    targetCount: middleCount + delta,
    modelRow,
  });

  let xml = writeSheetRows(sheetXml, grown.rows);
  xml = shiftMergeCellRows(xml, insertRow, delta);
  xml = shiftSqrefRows(xml, insertRow, delta);

  const newRows = Array.from({ length: delta }, (_value, index) => insertRow + index);
  xml = cloneRowMergeCells(xml, modelRow, newRows);
  xml = syncDimension(xml, grown.rows);
  return replaceSharedHelperFormulas(xml, block, delta);
}

/**
 * 본문 구역에서 `delta` 줄을 **걷어낸다** — `growBodyBlock` 의 거울이다
 * (2026-10-31. 왜 걷어내는지는 `fillSheet` 의 `rowShift` 머리말).
 *
 * 🔴 **걷어내는 자리는 본문 마지막 줄의 바로 위**다. 늘릴 때 끼워 넣는 그 자리와
 * 같고, 까닭도 같다 — 마지막 줄에는 상자의 밑변이 붙어 있어서 그것까지 지우면
 * 상자 바닥이 열린 채로 나간다. 지워지는 것은 맺음 표시 아래의 **빈 줄들**이다
 * (`planBodyLayout` 이 블록 끝에 세 줄만 남기므로 그 위는 늘 비어 있다).
 *
 * ── 함께 따라와야 하는 것은 늘리는 쪽과 **같은 여섯**이다 ───────────────
 * 다만 한 가지가 더 있다: 🔴 **지워질 줄의 병합을 먼저 걷어낸다**
 * (`removeRowMergeCells`). 안 걷어내면 아래에서 올라온 병합과 범위가 겹치고,
 * 겹친 병합은 Excel 이 파일 열기를 거부하는 사유다. 미는 것만으로 되는 늘리기와
 * 다른 유일한 자리다.
 *
 * ⚠️ 그림·도형 앵커와 인쇄 영역은 여기서 안 민다 — 부호만 반대일 뿐 늘릴 때와
 * 같은 자리(`rewriteDrawing` · `shiftPrintArea`)가 `rowShift` 를 그대로 받는다.
 */
function shrinkBodyBlock(sheetXml: string, block: BodyBlock, delta: number): string {
  if (!(delta > 0)) throw new Error(`줄일 줄 수가 잘못됐습니다: ${delta}`);

  const insertRow = block.lastRow;
  const middleCount = block.lastRow - block.firstRow;
  if (delta > middleCount) {
    throw new Error(
      `본문을 ${delta}줄 줄일 수 없습니다 — 양식의 본문 가운뎃줄이 ${middleCount}줄뿐입니다.`
    );
  }

  // 늘릴 때와 같은 이유로 본다 — 단추가 아래로 내려온 양식이면 짐작하지 않는다.
  assertControlsAreAboveBody(sheetXml, insertRow);

  const rows = parseSheetRows(sheetXml);
  const shrunk = resizeRowBlock(rows, {
    firstRow: block.firstRow,
    currentCount: middleCount,
    targetCount: middleCount - delta,
  });

  let xml = writeSheetRows(sheetXml, shrunk.rows);
  // 🔴 **먼저** 걷어내고 **그다음** 민다. 순서를 바꾸면 어느 병합이 지워진 줄의
  //    것인지 가릴 수 없다(둘 다 같은 범위가 되어 있다).
  xml = removeRowMergeCells(xml, block.lastRow - delta, block.lastRow - 1);
  xml = shiftMergeCellRows(xml, insertRow, -delta);
  xml = shiftSqrefRows(xml, insertRow, -delta);
  xml = syncDimension(xml, shrunk.rows);
  return replaceSharedHelperFormulas(xml, block, -delta);
}

/**
 * 🔴 **어긋난 공유 수식은 Excel 이 파일 열기를 거부하는 사유다.**
 *
 * 글자수 도우미는 `<f t="shared" ref="BC31:BC59" si="0">LEN(H31)</f>` 한 덩이와
 * 그 아래 `<f t="shared" si="0"/>` 스물여덟이다. 줄을 끼워 넣으면 마지막 딸림
 * 칸이 `ref` **밖으로** 밀려난다.
 *
 * ⚠️ `delta` 는 **음수일 수도 있다**(`shrinkBodyBlock`). 줄을 걷어내면 `ref` 가
 * 가리키는 범위 안이 비는데, 그 역시 어긋난 공유 수식이다. 양쪽 다 **남은 본문
 * 줄 전부**를 보통 수식으로 갈아 끼워 해결한다 — 덩이도 딸림 칸도 남지 않는다.
 *
 * `ref` 만 늘리는 길도 있지만 택하지 않았다. 복제한 줄에는 수식이 아예 없어서
 * (복제하면서 값을 비운다) "범위 안에 빈 칸이 섞인 공유 수식"이 되고, 그것을
 * Excel 판마다 똑같이 받아 주는지는 우리가 확인할 수 없다. **보통 수식은 판을
 * 안 탄다** — 견적서 채우개 셋이 같은 자리에서 내린 판단이다.
 *
 * 캐시값(`<v>`)은 남기지 않는다. `fullCalcOnLoad` 가 켜져 있어 Excel 이 연다.
 */
function replaceSharedHelperFormulas(
  sheetXml: string,
  block: BodyBlock,
  delta: number
): string {
  let xml = sheetXml;
  for (let row = block.firstRow; row <= block.lastRow + delta; row += 1) {
    const ref = `${block.helperColumn}${row}`;
    // 양식에 그 칸이 없을 수도 있다(도우미 열이 짧은 판). 없으면 건너뛴다.
    if (!new RegExp(`<c r="${ref}"[\\s/>]`).test(xml)) continue;
    xml = setFormula(xml, ref, `LEN(${block.contentColumn}${row})`);
  }
  return xml;
}

/**
 * ActiveX 단추가 삽입 지점보다 **위**에 있는지 확인한다.
 *
 * 이 양식의 단추 둘은 3~7행이라 밀 것이 없다. 그런데 단추의 자리는 시트의
 * `<controls>` 와 `vmlDrawing2.vml` **두 곳**에 따로 적혀 있어서, 언젠가
 * 단추가 본문 아래로 내려온 양식이 오면 한쪽만 밀어 둘이 어긋나게 된다.
 * 그 상태는 Excel 이 파일을 복구 모드로 여는 사유다. 짐작해서 미는 대신
 * **멈추고 알린다.**
 */
function assertControlsAreAboveBody(sheetXml: string, insertRow: number): void {
  const controls = /<controls[^>]*>([\s\S]*?)<\/controls>/.exec(sheetXml)?.[1];
  if (controls === undefined) return;

  for (const anchor of controls.matchAll(/<(?:\w+:)?row>(\d+)<\/(?:\w+:)?row>/g)) {
    // 앵커의 행은 0부터 센다.
    if (Number(anchor[1]) + 1 < insertRow) continue;
    throw new Error(
      `양식의 단추(ActiveX)가 본문 아래(${Number(anchor[1]) + 1}행)에 있습니다. ` +
        `줄을 늘리면 자리가 어긋나므로 이 양식으로는 본문을 늘릴 수 없습니다.`
    );
  }
}

// ── 글상자의 견본 글자를 비운다 ─────────────────────────────────────────

/**
 * `firstRow`~`lastRow` 위에 떠 있는 **글상자의 글자만** 비운다.
 *
 * 도형 자체(테두리·위치·크기)와 그림(직인)은 그대로 둔다 — 지우면 관계와
 * 그림 번호가 함께 흔들린다. 이름(`Text Box 7`)으로 고르지 않고 **자리로**
 * 고른다: 본문 줄과 겹치면서 글자를 담고 있는 도형이 대상이다. 이름은 사람이
 * 양식을 다시 저장할 때마다 바뀔 수 있지만 자리는 안 바뀐다.
 */
export function clearDrawingTextInRows(
  drawingXml: string,
  firstRow: number,
  lastRow: number
): string {
  return drawingXml.replace(
    /<xdr:(twoCellAnchor|oneCellAnchor)[\s\S]*?<\/xdr:\1>/g,
    (anchor) => {
      if (!anchor.includes("<xdr:txBody>")) return anchor;

      const rows = [...anchor.matchAll(/<xdr:row>(\d+)<\/xdr:row>/g)].map((m) => Number(m[1]) + 1);
      if (rows.length === 0) return anchor;
      const anchorFirst = rows[0];
      const anchorLast = rows[rows.length - 1];
      if (anchorLast < firstRow || anchorFirst > lastRow) return anchor;

      return anchor.replace(/<xdr:txBody>[\s\S]*?<\/xdr:txBody>/g, (txBody) => {
        // 글자 모양(bodyPr·lstStyle)은 남기고 문단만 없앤다.
        const bodyPr = /<a:bodyPr[^>]*\/>|<a:bodyPr[^>]*>[\s\S]*?<\/a:bodyPr>/.exec(txBody)?.[0];
        const lstStyle = /<a:lstStyle[^>]*\/>|<a:lstStyle[^>]*>[\s\S]*?<\/a:lstStyle>/.exec(
          txBody
        )?.[0];
        return `<xdr:txBody>${bodyPr ?? "<a:bodyPr/>"}${lstStyle ?? "<a:lstStyle/>"}<a:p/></xdr:txBody>`;
      });
    }
  );
}

// ── 양식에서 자리를 읽는다 ───────────────────────────────────────────────

function assertLayout(read: (ref: string) => string | null): void {
  const guards = [
    ...LAYOUT_GUARDS,
    ...Object.values(DISPOSITION_CELLS).map(
      (item) => [item.labelCell, item.label] as readonly [string, string]
    ),
    ...Object.values(CAUSE_CELLS).map(
      (item) => [item.labelCell, item.label] as readonly [string, string]
    ),
  ];

  for (const [ref, expected] of guards) {
    const actual = read(ref);
    // 위 '`startsWith` 로 견준다' 참조 — 후리가나가 뒤에 붙어 온다.
    if (actual === null || !actual.startsWith(expected)) {
      throw new Error(
        `양식이 바뀐 것 같습니다: ${ref} 에 "${expected}" 이(가) 있어야 하는데 ${
          actual === null ? "비어 있습니다" : `"${actual}" 입니다`
        }.`
      );
    }
  }
}

type BodyBlock = {
  firstRow: number;
  lastRow: number;
  labelColumn: string;
  contentColumn: string;
  /** 내용 칸 병합의 오른쪽 끝(`H31:AU31` 의 `AU`). 줄 폭을 셈할 때 쓴다. */
  contentEndColumn: string;
  /** 글자수 도우미가 든 열(`BC`). 줄이 늘면 이 열의 공유 수식을 갈아 끼운다. */
  helperColumn: string;
};

/**
 * 본문 줄의 범위를 **양식이 스스로 적어 둔 곳**에서 읽는다.
 *
 *   `<f t="shared" ref="BC31:BC59" si="0">LEN(H31)</f>`
 *
 * `ref` 가 줄 범위, `LEN(...)` 안의 열이 본문 내용 열이다. 사람이 Excel 에서
 * 본문 줄을 끼워 넣으면 Excel 이 이 `ref` 를 함께 늘려 주므로, 여기를 읽으면
 * 코드가 양식을 따라간다.
 */
export function findBodyBlock(sheetXml: string): BodyBlock {
  const found = [
    ...sheetXml.matchAll(
      /<f[^>]*\st="shared"[^>]*\sref="([A-Z]+)(\d+):([A-Z]+)(\d+)"[^>]*>LEN\(([A-Z]+)(\d+)\)<\/f>/g
    ),
  ];
  if (found.length !== 1) {
    throw new Error(
      `양식에서 본문 글자수 도우미(LEN 공유 수식)를 ${found.length}개 찾았습니다. 하나여야 합니다.`
    );
  }

  const [, startColumn, startRow, endColumn, endRow, contentColumn, contentRow] = found[0];
  if (startColumn !== endColumn) {
    throw new Error(`본문 도우미가 한 열이 아닙니다: ${startColumn}${startRow}:${endColumn}${endRow}`);
  }
  if (contentRow !== startRow) {
    throw new Error(
      `본문 도우미가 자기 줄을 세지 않습니다: ${startColumn}${startRow} 이 ${contentColumn}${contentRow} 을 봅니다.`
    );
  }

  const firstRow = Number(startRow);
  const lastRow = Number(endRow);
  if (lastRow < firstRow) throw new Error(`본문 줄 범위가 뒤집혀 있습니다: ${firstRow}~${lastRow}`);

  return {
    firstRow,
    lastRow,
    labelColumn: findLabelColumn(sheetXml, firstRow, contentColumn),
    contentColumn,
    contentEndColumn: findContentEndColumn(sheetXml, firstRow, contentColumn),
    helperColumn: startColumn,
  };
}

/**
 * 본문 라벨 열. 본문 첫 줄의 병합 칸 중 **내용 열 바로 왼쪽에서 끝나는 것**
 * (`C31:G31`)의 시작 열이다. 라벨 칸 너비가 바뀌어도 따라간다.
 */
function findLabelColumn(sheetXml: string, row: number, contentColumn: string): string {
  const wanted = columnIndex(contentColumn) - 1;
  for (const ref of readMergeRefs(sheetXml)) {
    const parsed = parseMergeRef(ref);
    if (!parsed) continue;
    if (parsed.firstRow !== row || parsed.lastRow !== row) continue;
    if (columnIndex(parsed.endColumn) === wanted) return parsed.startColumn;
  }
  throw new Error(`${row}행에서 본문 라벨 칸(${contentColumn} 왼쪽)을 찾지 못했습니다.`);
}

/**
 * 본문 내용 칸의 오른쪽 끝. 첫 줄의 병합(`H31:AU31`)이 알려 준다. 이 값이
 * 있어야 한 줄에 몇 칸이 들어가는지 셈할 수 있다.
 */
function findContentEndColumn(sheetXml: string, row: number, contentColumn: string): string {
  for (const ref of readMergeRefs(sheetXml)) {
    const parsed = parseMergeRef(ref);
    if (!parsed) continue;
    if (parsed.firstRow !== row || parsed.lastRow !== row) continue;
    if (parsed.startColumn === contentColumn) return parsed.endColumn;
  }
  throw new Error(`${row}행에서 본문 내용 칸(${contentColumn} 로 시작하는 병합)을 찾지 못했습니다.`);
}

/**
 * 🔴 **열 너비 → 줄 폭 환산(`contentWrapWidth`)은 이 파일에서 나갔다.**
 * 양식에 박힌 글꼴을 재서 굳힌 값과 셈은 `domain/service-report-body-wrap.ts`
 * 에 있다 — 작성 화면의 미리보기가 **같은 함수**로 나눠야 하기 때문이다(그
 * 파일 머리말). 동작은 한 글자도 바뀌지 않았고, 여기서 다시 내보내므로 부르던
 * 쪽은 그대로다.
 */
export { contentWrapWidth };

/**
 * 🔴 `startColumn` ~ `endColumn` 의 **열 너비 목록** — 양식의 `<cols>` 에서 읽는다.
 *
 * 이 양식은 `<col min="8" max="47" width="1.9296875"/>` 라 `H`~`AU` 40열이 전부
 * 같은 너비다. 그 값을 코드에 박으면 사람이 양식의 열 너비를 고치는 날 줄이
 * 어긋나고, 그때 증상은 "어떤 보고서만 글자가 칸 밖으로 흘러나온다" 라서 아무도
 * 못 잡는다.
 *
 * 🔴 **합을 내지 않고 열마다 돌려준다.** 픽셀 환산은 열마다 버림이 들어가므로
 * (`domain/excel-column-width.ts`) 더한 뒤 환산하면 문서와 달라진다.
 */
function readColumnRangeWidths(
  sheetXml: string,
  startColumn: string,
  endColumn: string
): number[] {
  const first = columnIndex(startColumn);
  const last = columnIndex(endColumn);
  if (last < first) throw new Error(`열 범위가 뒤집혀 있습니다: ${startColumn}:${endColumn}`);

  const fallback = Number(/<sheetFormatPr[^>]*\sdefaultColWidth="([\d.]+)"/.exec(sheetXml)?.[1]);
  const defaultWidth = Number.isFinite(fallback) && fallback > 0 ? fallback : 8.43;

  const cols = /<cols[^>]*>([\s\S]*?)<\/cols>/.exec(sheetXml)?.[1] ?? "";
  const ranges = [...cols.matchAll(/<col\s[^>]*\/>/g)].map((match) => ({
    min: Number(/\smin="(\d+)"/.exec(match[0])?.[1] ?? "0"),
    max: Number(/\smax="(\d+)"/.exec(match[0])?.[1] ?? "0"),
    width: Number(/\swidth="([\d.]+)"/.exec(match[0])?.[1] ?? "0"),
  }));

  const widths: number[] = [];
  for (let index = first; index <= last; index += 1) {
    const found = ranges.find((range) => index >= range.min && index <= range.max);
    widths.push(
      found && Number.isFinite(found.width) && found.width > 0 ? found.width : defaultWidth
    );
  }
  return widths;
}

/**
 * 🔴 `startColumn` ~ `endColumn` 이 몇 칸인가(**기본 글꼴 문자 단위의 합**).
 *
 * ⚠️ **이 값으로 줄을 나누지 마라**(2026-11-27). 「열 너비 합 × 8」은 Excel 이 칸을
 * 그리는 폭이 아니다 — Excel 은 열을 하나씩 환산하고 버린다. 줄을 나눌 때도 상자를
 * 그릴 때도 쓸 것은 `readColumnRangePx` 다. 이 함수는 양식의 `<cols>` 를 사람이
 * 읽기 좋은 단위로 들여다볼 때(그리고 그것을 보는 시험에서) 남겨 둔 것이다.
 */
export function readColumnRangeWidth(
  sheetXml: string,
  startColumn: string,
  endColumn: string
): number {
  const total = readColumnRangeWidths(sheetXml, startColumn, endColumn).reduce(
    (sum, width) => sum + width,
    0
  );
  if (!(total >= 2)) {
    throw new Error(`본문 칸의 폭을 읽지 못했습니다: ${startColumn}:${endColumn} → ${total}`);
  }
  return total;
}

/**
 * 🔴 `startColumn` ~ `endColumn` 의 **픽셀 폭** — 문서가 실제로 그리는 그 폭이다.
 *
 * 미리보기 상자도 줄 나누기도 전부 이 값에서 나온다. 환산은 문서 미리보기
 * (`sheet-print-grid.ts`)가 쓰는 **바로 그 함수**다 — 베껴 적으면 또 갈라진다
 * (`domain/excel-column-width.ts` 머리말의 사고).
 */
export function readColumnRangePx(
  sheetXml: string,
  startColumn: string,
  endColumn: string
): number {
  const px = excelColumnRangePx(readColumnRangeWidths(sheetXml, startColumn, endColumn));
  // 🔴 「읽었는데 0 이다」를 폭으로 쓰지 않는다 — 숨긴 열이거나 `<cols>` 가 깨진
  //    것이고, 그 상태로 그리면 칸이 없는 미리보기가 문서처럼 보인다.
  if (!(px > 0)) {
    throw new Error(`칸의 폭을 읽지 못했습니다: ${startColumn}:${endColumn} → ${px}px`);
  }
  return px;
}

/**
 * ============================================================================
 * 🔴 **작성 화면에 넘길 칸 폭** — 채우개가 쓰는 바로 그 셈으로 읽는다 (2026-10-18)
 * ============================================================================
 * 미리보기는 브라우저에서 그려지는데 브라우저에는 양식 파일이 없다. 그래서
 * 화면이 폭 숫자를 **굳혀 들고 있었고**, 사용자가 양식 넷에 도장만 바꿔 저장한
 * 날 Excel 이 열 너비를 다시 써서(1.875 → 1.90625) 그 숫자가 틀어졌다. 틀어진
 * 미리보기는 거짓말이라 없느니만 못하다.
 *
 * 그래서 **서버가 읽어 넘긴다.** 읽는 셈은 `fillSheet` 이 줄을 나누기 전에 하는
 * 것과 **같은 함수·같은 범위**다:
 *
 *   본문  `findBodyBlock` 의 `contentColumn`~`contentEndColumn`  ← 채우개가 쓰는 그것
 *   라벨  같은 블록의 `labelColumn` ~ 내용 열 **바로 왼쪽**
 *   비고  「비　고」 라벨 병합이 알려 주는 내용 열 ~ 첫 줄 병합의 오른쪽 끝
 *
 * 🔴 **주소를 못 박지 않는다.** `H:AU`·`C:G`·`H:AF` 는 지금 양식이 그럴 뿐이고,
 * 셋 다 양식 안에서 찾아낸다 — 사람이 칸을 병합하거나 옮겨도 따라간다.
 *
 * 🔴 단위는 **픽셀**이다(2026-11-27). 열 너비 합을 넘기고 화면이 `× 8` 하던 길은
 * 문서와 3% 어긋나 있었다 — `domain/excel-column-width.ts` 머리말.
 *
 * ⚠️ 행 높이를 고르게 펴기(`normalizeBodyRowHeights`) **전의** XML 로 읽어도
 * 같은 값이다 — 그 함수는 행 높이만 건드리고 `<cols>` 는 손대지 않는다.
 * ============================================================================
 */
export function readServiceReportColumnWidths(templateXlsx: Buffer): ServiceReportColumnWidths {
  const archive = ZipArchive.fromBuffer(templateXlsx);
  const sheetXml = archive.readText(resolveSheetPart(archive, SERVICE_REPORT_SHEET_NAME));
  return serviceReportColumnWidthsFromSheet(sheetXml);
}

/**
 * 같은 일을 시트 XML 하나로. 🔴 시험이 **양식 없이도** 「범위를 어디서 찾는가」를
 * 볼 수 있게 갈라 두었다(`SYNTHETIC_SHEET`).
 */
export function serviceReportColumnWidthsFromSheet(sheetXml: string): ServiceReportColumnWidths {
  const block = findBodyBlock(sheetXml);
  const remarkBlock = findLabelledBlock(sheetXml, REMARK_LABEL_CELL);

  return {
    bodyPx: readColumnRangePx(sheetXml, block.contentColumn, block.contentEndColumn),
    /**
     * 🔴 **몇 열인가**도 함께 넘긴다(2026-10-31). 미리보기가 맺음 표시 줄에 줄
     * 왼쪽 여백이 「여섯 열」이라 — 길이로 바꾸려면 한 열이 얼마인지 알아야 하고,
     * 브라우저에는 양식 파일이 없다(`serviceReportClosingMarkIndentPx`).
     */
    bodyColumns: columnIndex(block.contentEndColumn) - columnIndex(block.contentColumn) + 1,
    // 라벨 칸은 내용 열 **바로 왼쪽**에서 끝난다 — 블록을 찾을 때 쓴 그 규칙이다.
    labelPx: readColumnRangePx(
      sheetXml,
      block.labelColumn,
      indexToColumn(columnIndex(block.contentColumn) - 1)
    ),
    // 비고는 채우개가 나누지 않아 폭을 읽는 자리가 없었다 — 본문과 같은 규칙으로
    // 첫 줄의 병합(`H60:AF60`)에서 오른쪽 끝을 얻는다.
    remarkPx: readColumnRangePx(
      sheetXml,
      remarkBlock.contentColumn,
      findContentEndColumn(sheetXml, remarkBlock.firstRow, remarkBlock.contentColumn)
    ),
  };
}

/**
 * ============================================================================
 * 🔴 **비고 칸의 가로 맞춤도 양식에서 읽는다** (2026-11-27)
 * ============================================================================
 * 미리보기가 `text-center` 를 박아 두고 있었다. 2026-10-18 에 실측했을 때는 양식이
 * 정말 `center` 였지만, 지금 양식 넷은 `H60`~`H63` 이 전부 **`left`** 다 — 화면만
 * 가운데로 그리며 **이미 거짓말을 하고 있었다.** 폭과 똑같은 종류의 사고라 똑같이
 * 고친다: 코드에 박지 않고 그 건이 쓸 양식에서 읽는다.
 *
 * ── 🔴 이름 있는 서식의 상속까지 따라간다 ──────────────────────────────
 * `<xf>` 에 `<alignment>` 가 없는 칸은 `xfId` 가 가리키는 `cellStyleXfs` 에서
 * 물려받는다. 안 따라가면 `null` 이 나오고 「못 읽었다」로 오해한다 — 문서
 * 미리보기(`sheet-print-grid.ts` 의 `alignSource`)가 이미 같은 규칙을 쓴다.
 * 한 칸만 올라가는 것도 그쪽과 같다.
 *
 * 🔴 **못 읽으면 던진다.** 기본값으로 물러서면 미리보기가 조용히 거짓말을 하고,
 * 그 거짓말은 문서를 열어 보기 전까지 안 보인다. 던지면 작성 화면의 「양식을 읽을
 * 수 없습니다」 길로 그대로 들어간다(`page.tsx`).
 * ============================================================================
 */
export function serviceReportRemarkAlignFromParts(
  sheetXml: string,
  stylesXml: string | null
): ServiceReportHorizontalAlign {
  const remarkBlock = findLabelledBlock(sheetXml, REMARK_LABEL_CELL);
  const ref = `${remarkBlock.contentColumn}${remarkBlock.firstRow}`;
  const styleIndex = Number(findCell(sheetXml, ref).style ?? "NaN");
  if (!Number.isInteger(styleIndex)) {
    throw new Error(`비고 칸 ${ref} 에 서식이 없어 가로 맞춤을 읽지 못했습니다.`);
  }

  const cellXfs = readXfElements(stylesXml, "cellXfs");
  const styleXfs = readXfElements(stylesXml, "cellStyleXfs");
  const xf = cellXfs[styleIndex];
  if (xf === undefined) {
    throw new Error(`비고 칸 ${ref} 의 서식 ${styleIndex} 번을 styles.xml 에서 찾지 못했습니다.`);
  }

  // 자기 `<alignment>` 가 먼저고, 없으면 이름 있는 서식(xfId)에서 한 칸 물려받는다.
  const parentXfId = Number(/\sxfId="(\d+)"/.exec(xf)?.[1] ?? "NaN");
  const own = readHorizontalAlignment(xf);
  const align =
    own ??
    (Number.isInteger(parentXfId) ? readHorizontalAlignment(styleXfs[parentXfId] ?? "") : null);

  if (align === "left" || align === "center" || align === "right") return align;
  throw new Error(
    `비고 칸 ${ref} 의 가로 맞춤을 그릴 수 없습니다: ${align === null ? "적혀 있지 않습니다" : align}`
  );
}

/**
 * 🔴 **작성 화면이 받는 치수 한 벌** — 칸 폭(px)과 비고 맞춤을 양식 하나에서 읽는다.
 *
 * 둘을 따로 읽으면 zip 을 두 번 열어야 하고, 무엇보다 **한쪽만 읽힌 반쪽 화면**이
 * 생길 길이 열린다. 양식을 못 읽는 사정은 하나다(`page.tsx` 의 같은 판단).
 */
export function readServiceReportBodyMetrics(templateXlsx: Buffer): ServiceReportBodyMetrics {
  const archive = ZipArchive.fromBuffer(templateXlsx);
  const sheetXml = archive.readText(resolveSheetPart(archive, SERVICE_REPORT_SHEET_NAME));
  const stylesXml = archive.readTextOrNull(STYLES_PART);
  return serviceReportBodyMetrics(
    serviceReportColumnWidthsFromSheet(sheetXml),
    serviceReportRemarkAlignFromParts(sheetXml, stylesXml)
  );
}

type LabelledBlock = { firstRow: number; lastRow: number; contentColumn: string };

/**
 * 「비　고」처럼 **라벨이 여러 줄을 세로로 차지하는** 구역. 라벨 칸의 병합
 * 범위(`C60:G63`)가 줄 수와 내용 열(`G` 의 다음인 `H`)을 함께 알려 준다.
 */
export function findLabelledBlock(sheetXml: string, labelCell: string): LabelledBlock {
  const anchor = /^([A-Z]+)(\d+)$/.exec(labelCell);
  if (!anchor) throw new Error(`셀 주소가 아닙니다: ${labelCell}`);

  for (const ref of readMergeRefs(sheetXml)) {
    const parsed = parseMergeRef(ref);
    if (!parsed) continue;
    if (parsed.startColumn !== anchor[1] || parsed.firstRow !== Number(anchor[2])) continue;
    return {
      firstRow: parsed.firstRow,
      lastRow: parsed.lastRow,
      contentColumn: indexToColumn(columnIndex(parsed.endColumn) + 1),
    };
  }
  throw new Error(`양식에서 ${labelCell} 로 시작하는 병합 칸을 찾지 못했습니다.`);
}

function readMergeRefs(sheetXml: string): string[] {
  const block = /<mergeCells[^>]*>([\s\S]*?)<\/mergeCells>/.exec(sheetXml);
  if (!block) return [];
  return [...block[1].matchAll(/<mergeCell[^>]*\sref="([^"]+)"/g)].map((match) => match[1]);
}

function parseMergeRef(
  ref: string
): { startColumn: string; firstRow: number; endColumn: string; lastRow: number } | null {
  const found = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref);
  if (!found) return null;
  return {
    startColumn: found[1],
    firstRow: Number(found[2]),
    endColumn: found[3],
    lastRow: Number(found[4]),
  };
}

/** `A` → 1, `Z` → 26, `AA` → 27. */
function columnIndex(name: string): number {
  let index = 0;
  for (const letter of name) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index;
}

function indexToColumn(index: number): string {
  let rest = index;
  let name = "";
  while (rest > 0) {
    const remainder = (rest - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    rest = Math.floor((rest - 1) / 26);
  }
  return name;
}
