import "server-only";
import { db } from "../client";
import { insertAuditLog } from "./audit-logs";

/**
 * ============================================================================
 * 연락서 폴더를 **우리가 만들었다**는 기록 (연락서 조각 5)
 * ============================================================================
 * 사내 공유폴더의 연락서 폴더는 **사람의 서류함**이다 — DB 에 그 경로를 적지 않는다
 * (storage/quote-archive.ts 머리말의 「UUID 파일명 규칙의 의도된 예외」와 같은 자리).
 * 그래서 폴더가 하나 늘어나도 DB 에는 아무 흔적이 없다.
 *
 * 🔴 그러면 나중에 **「우리가 만든 폴더」와 「사람이 만든 폴더」를 구별할 수 없다.**
 * 접수할 때 자동으로 만드는 조각(조각 7)이 들어오면 더 그렇다 — 어느 날 폴더가
 * 갑자기 늘었을 때 「앱이 만든 것인가」를 물어볼 곳이 있어야 한다. 그 한 줄을 여기서
 * 남긴다.
 *
 * ── 🔴 새 감사 코드를 만들지 않았다 ──────────────────────────────────────
 * `audit_log_action_type` 은 **pgEnum** 이라 값을 하나 더하면 마이그레이션이다.
 * 기존 목록에 맞는 값이 있다 — `CREATE`(없던 것을 하나 만들었다)다.
 * `target_entity` 는 enum 이 아니라 **text** 이므로(schema/audit-logs.ts 머리말:
 * "auditing a new entity never requires a schema migration") 새 대상 이름은
 * 마이그레이션 없이 적을 수 있다. **스키마 변경이 0 이다.**
 *
 * ── 무엇을 적는가 ───────────────────────────────────────────────────────
 *  · `target_record_id` — 🔴 **수리 건 id**. 폴더에는 id 가 없고, 이 기록을 찾는
 *    사람은 늘 수리 건에서 출발한다.
 *  · `new_value` — 만든 **폴더 이름**뿐이다. 🔴 루트 · 절대 경로는 적지 않는다
 *    (그 값은 서버 구조를 알려 주고, 마운트 위치가 바뀌면 거짓이 된다).
 *  · `previous_value` — 없다. 없던 것이 생긴 것이라 적을 지난 값이 없다.
 *
 * 트랜잭션 하나에 이 줄만 들어간다 — 이 일의 본체는 DB 가 아니라 **파일시스템**이라
 * 함께 묶을 다른 쓰기가 없다. 그래도 insertAuditLog 의 약속(늘 트랜잭션 안에서 쓴다)은
 * 지킨다.
 * ============================================================================
 */

/** 감사 기록에서 이 폴더를 가리키는 이름. 🔴 테이블이 아니라 **사람의 서류함**이다. */
export const CONTACT_FOLDER_AUDIT_ENTITY = "repair_case_contact_folder";

export async function recordContactFolderCreated(input: {
  /** 누른 사람. 🔴 이 길에는 시스템이 혼자 만드는 경우가 없다 — 늘 사람이 있다. */
  actorUserId: string;
  repairCaseId: string;
  /** 디스크에 만들어진 **실제 폴더 이름**. */
  folderName: string;
}): Promise<void> {
  await db.transaction(async (tx) => {
    await insertAuditLog(tx, {
      actorUserId: input.actorUserId,
      actionType: "CREATE",
      targetEntity: CONTACT_FOLDER_AUDIT_ENTITY,
      targetRecordId: input.repairCaseId,
      newValue: { folderName: input.folderName },
    });
  });
}

/**
 * ============================================================================
 * 🔴 **연락서 폴더 안에 [새 폴더]를 만들었다**는 기록 (2026-12-10)
 * ============================================================================
 * 탐색기형 고르기 창에서 사람이 이름을 적어 폴더를 만든다. **이 저장소가 공유폴더에
 * 임의 이름 · 임의 자리로 폴더를 만드는 길은 그것이 처음**이라, 「어느 날 폴더가 갑자기
 * 늘었을 때 앱이 만든 것인가」를 물어볼 곳이 반드시 있어야 한다.
 *
 * 🔴 **바로 위 recordContactFolderCreated 와 같은 코드 · 같은 대상**이다(`CREATE` ·
 * `repair_case_contact_folder`). 「없던 폴더가 하나 생겼다」는 **같은 일**이고, 감사를
 * 훑는 사람이 「이 수리 건의 폴더가 어떻게 생겼나」를 **한 코드로** 볼 수 있어야 한다.
 * **스키마 변경 0** — 새 enum 값도 새 대상 이름도 쓰지 않았다.
 *
 * ── 🔴 무엇을 적고 **무엇을 일부러 안 적는가** ──────────────────────────
 *  · `target_record_id` — **수리 건 id**(이웃 셋과 같다. 폴더에는 id 가 없다).
 *  · `new_value.placePath` — 🔴 연락서 폴더 **안에서의** 자리와 만든 이름을 이어 적는다
 *    (`DATA/1차 측정`). 두 겹까지라 짧다.
 *  · 🔴 **연락서 폴더 이름을 적지 않는다.** 그 이름에는 **고객사명 · 모델 · L/N · S/N**
 *    이 들어 있다(domain/contact-folder-naming.ts). 어느 건인지는 `target_record_id` 가
 *    이미 가리키므로 폴더 이름을 적으면 고객 정보가 감사 로그에 한 벌 더 쌓일 뿐이다 —
 *    [DATA에 저장] 기록이 2026-10-05 부터 지켜 온 규율 그대로다.
 *  · 🔴 **루트 · 절대 경로도 적지 않는다**(서버 구조를 알려 주고, 마운트 위치가 바뀌면
 *    거짓이 된다 — 이웃 셋과 같다).
 *  · `previous_value` — 없다(없던 것이 생겼다).
 *
 * 🔴 **이번에 만들었을 때만 부른다**(`created`). 이미 있던 폴더를 그대로 쓴 경우
 * (`found`)에는 공유폴더에 새로 생긴 것이 없다 — 이웃 셋과 같은 규율이다.
 * ============================================================================
 */
export async function recordContactFolderSubfolderCreated(input: {
  /** 누른 사람. 🔴 이 길에는 시스템이 혼자 만드는 경우가 없다 — 늘 사람이 있다. */
  actorUserId: string;
  repairCaseId: string;
  /**
   * 🔴 연락서 폴더 **안에서의** 자리 + 만든 이름(`DATA/1차 측정`). 디스크에 실제로 선
   * 이름이다. 🔴 연락서 폴더 이름은 **들어오지 않는다**(위 머리말).
   */
  placePath: string;
}): Promise<void> {
  await db.transaction(async (tx) => {
    await insertAuditLog(tx, {
      actorUserId: input.actorUserId,
      actionType: "CREATE",
      targetEntity: CONTACT_FOLDER_AUDIT_ENTITY,
      targetRecordId: input.repairCaseId,
      newValue: { placePath: input.placePath },
    });
  });
}

/**
 * ============================================================================
 * 🔴 **[DATA에 저장]** — 저장된 파일의 사본이 공유폴더에 생겼다는 기록 (조각 12)
 * ============================================================================
 * 사내 폴더로 가는 것이라 「밖으로 나갔다」는 아니다. 그래도 **남긴다**: 그 순간
 * 시스템 창고(권한 · 휴지통 · 감사가 걸린 자리)의 파일이 **사람이 읽는 이름으로
 * 공유폴더에 한 벌 더 생긴다.** 그 사본에는 앱의 권한이 걸리지 않고, 앱은 그것을
 * 지우지도 않는다 — 나중에 「이 파일이 왜 공유폴더에 있나」를 물을 곳이 있어야 한다.
 *
 * ── 🔴 새 감사 코드를 만들지 않았다 (위 폴더 만들기와 같은 판단) ──────────
 * `audit_log_action_type` 은 pgEnum 이라 값을 더하면 마이그레이션이다. 기존 목록에서
 * 고른 것은 **`FILE_DOWNLOAD`** 다 — 「저장돼 있던 파일을 꺼내 간 일」이고, 감사를
 * 훑는 사람이 「이 첨부가 어디로 나갔나」를 **한 코드로** 볼 수 있어야 하기 때문이다.
 * (`CREATE` 도 말은 되지만, 그러면 내려받기만 훑는 점검에서 이 줄이 빠진다.)
 *
 * ── 🔴 내려받기 줄과 **섞이지 않는다** ──────────────────────────────────
 * `target_entity` 가 `attachments` 가 아니라 **`repair_case_contact_folder`** 다
 * (text 라 마이그레이션이 없다 — schema/audit-logs.ts 머리말). 섞어 적으면 「누가
 * 손에 들고 나갔는가」와 「누가 사내 폴더에 꽂았는가」를 가를 수 없다. 대신 `new_value`
 * 에 첨부 id 를 실어 두 줄을 이을 수 있게 한다.
 *
 *  · `target_record_id` — 🔴 **수리 건 id**(폴더 기록과 같다. 폴더에는 id 가 없고,
 *    이 기록을 찾는 사람은 늘 수리 건에서 출발한다).
 *  · `new_value` — 첨부 id · 공유폴더에 **실제로 쓴 파일 이름** · 바이트 수, 그리고
 *    줄여서 꽂았으면 그 이름표. 🔴 루트 · 절대 경로 · **연락서 폴더 이름**은 적지 않는다
 *    (그 이름에는 고객사명 · 모델 · S/N 이 들어 있다).
 *  · 🔴 2026-12-10 — `savedFolderName` 한 칸이 늘었다. **연락서 폴더 안의 하위 폴더**
 *    이름이고(`DATA` · `공통` · `견적서` …) 고객 정보가 섞이지 않는다. 꽂을 자리가
 *    하나(`DATA`)였을 때는 적을 것이 없었지만, [연락서에 저장]이 생기면서 **열둘로
 *    갈렸다** — 어디에 꽂혔는지를 안 적으면 「이 파일이 왜 거기 있나」에 답할 수 없다.
 *  · `previous_value` — 없다(없던 파일이 생긴 것이다).
 *
 * 🔴 **이번에 새로 꽂았을 때만 부른다.** 같은 내용이 이미 있어 쓰지 않은 경우
 * (`unchanged`)에는 공유폴더에 새로 생긴 것이 없다 — 폴더 기록이 `created` 일 때만
 * 남는 것과 같은 규율이다.
 * ============================================================================
 */
export async function recordContactFolderFileSaved(input: {
  /** 누른 사람. 🔴 이 길에도 시스템이 혼자 하는 경우가 없다. */
  actorUserId: string;
  repairCaseId: string;
  attachmentId: string;
  /** 공유폴더에 **실제로 쓴** 파일 이름(번호가 붙었을 수 있다). */
  fileName: string;
  fileSize: number;
  /** 줄여서 꽂았으면 그 이름표(`50pct` · `500KB`). 원본 그대로면 없다. */
  shrunkLabel?: string;
  /**
   * 🔴 연락서 폴더 **안의** 어느 자리에 섰는가(`DATA` · `공통` · `견적서` …).
   * 디스크에 **실제로 선** 이름이다 — 같은 이름의 파일이 그 자리를 막아 한 겹 위로 비켜
   * 갔으면 `null` 이 온다.
   *
   * 🔴 **두 겹일 수 있다**(2026-12-10 — 탐색기형 고르기 창). 그때는 마디를 `/` 로 이어
   * 적는다(`DATA/1차 측정`). 🔵 칸 이름이 `…Name` 인 것은 자리가 한 겹뿐이던 때에서
   * 왔다 — 이름을 바꾸면 통로 · 시험 · 지난 감사 줄의 열쇠가 함께 갈라지므로 그대로 둔다.
   * 🔴 **연락서 폴더 이름은 여전히 들어오지 않는다**(고객 정보가 들어 있다).
   *
   * 🔴 **사람이 폴더를 고른 길에서만 준다**(2026-12-10 [연락서에 저장]). 2026-10-05 의
   * [DATA에 저장]과 접수 자동 복사는 꽂을 자리가 `DATA` 하나로 정해져 있어 적을 것이
   * 없고, 그 길들의 기록 모양이 **한 글자도 달라지지 않아야** 한다.
   */
  savedFolderName?: string | null;
}): Promise<void> {
  await db.transaction(async (tx) => {
    await insertAuditLog(tx, {
      actorUserId: input.actorUserId,
      actionType: "FILE_DOWNLOAD",
      targetEntity: CONTACT_FOLDER_AUDIT_ENTITY,
      targetRecordId: input.repairCaseId,
      newValue: {
        attachmentId: input.attachmentId,
        // 원본 파일명과 같은 대접이다 — 무엇이 공유폴더에 생겼는지 알 수 없으면
        // 기록의 뜻이 없다(FILE_UPLOAD · FILE_DOWNLOAD 와 같은 판단).
        fileName: input.fileName,
        fileSize: input.fileSize,
        ...(input.shrunkLabel === undefined ? {} : { shrunkLabel: input.shrunkLabel }),
        // 🔴 칸을 안 준 길에는 **칸 자체가 붙지 않는다**(위 머리말). `null` 은 「막혀서
        //    한 겹 위로 비켜 갔다」는 뜻이라 undefined 와 섞으면 안 된다.
        ...(input.savedFolderName === undefined ? {} : { savedFolderName: input.savedFolderName }),
      },
    });
  });
}

/**
 * ============================================================================
 * 🔴 **가리킨 공유폴더 서류**를 이 건의 `공통` 폴더로 가져왔다는 기록 (2026-10-08)
 * ============================================================================
 * 수리 건 상세 「파일 관리」의 두 구역(그 종류의 공통 서류 · 이 제품 모델 전용 서류)에서
 * [연락서 폴더에 저장]을 누르면, 서버가 「1. 수리 관련」 서류함의 그 파일을 읽어 이 건의
 * 연락서 폴더 `공통` 에 사본을 꽂는다. **접수 자동 복사와 같은 자리**이고, 이 길은 그것을
 * 사람이 나중에 손으로도 하게 한 것이다.
 *
 * ── 바로 위 [DATA에 저장] 기록과 **다른 것 둘** ─────────────────────────
 *  · 🔴 `actionType` 이 **`CREATE`** 다. [DATA에 저장]이 `FILE_DOWNLOAD` 인 까닭은 **우리
 *    창고(권한 · 휴지통이 걸린 자리)의 파일이 꺼내져 나간 일**이기 때문이다. 이 길에서는
 *    창고의 파일이 움직이지 않는다 — 사내 서류함에서 사내 폴더로 **없던 사본이 하나
 *    생기는** 일이라 폴더 만들기 기록(바로 위 recordContactFolderCreated)과 같은 `CREATE`
 *    가 맞다. 내려받기만 훑는 점검에 이 줄이 섞이면 「누가 파일을 꺼내 갔는가」가 흐려진다.
 *  · 🔴 첨부 id 가 없다(창고의 파일이 아니다). 대신 **어느 가리킴에서 왔는지**를 적는다.
 *
 *  · `target_record_id` — 🔴 **수리 건 id**(이웃 둘과 같다).
 *  · `new_value` — 공유폴더 루트 **기준 상대 경로**(= 가리킴 한 줄 그대로) · 실제로 쓴
 *    파일 이름 · 바이트 수. 🔴 **루트 · 절대 경로는 적지 않는다**(마운트 위치가 바뀌면
 *    거짓이 되고, 서버 구조를 알려 준다). 상대 경로는 그 가리킴을 가리키는 유일한
 *    이름이라 이것이 빠지면 「어디서 가져온 것인가」를 영영 알 수 없다.
 *  · `previous_value` — 없다(없던 파일이 생긴 것이다).
 *
 * 🔴 **이번에 새로 꽂았을 때만 부른다**(`copied`). 같은 내용이 이미 있어 쓰지 않은
 * 경우에는 공유폴더에 새로 생긴 것이 없다 — 이웃 둘과 같은 규율이다.
 *
 * **스키마 변경 0** — 기존 enum 값(`CREATE`)과 기존 `target_entity` 글자를 쓴다.
 * ============================================================================
 */
export async function recordContactFolderShareDocSaved(input: {
  /** 누른 사람. 🔴 이 길에도 시스템이 혼자 하는 경우가 없다. */
  actorUserId: string;
  repairCaseId: string;
  /** 🔴 「1. 수리 관련」 루트 **기준 상대 경로** — 어느 가리킴에서 왔는가. */
  sourceRelativePath: string;
  /** 연락서 폴더에 **실제로 쓴** 파일 이름(번호가 붙었을 수 있다). */
  fileName: string;
  fileSize: number;
}): Promise<void> {
  await db.transaction(async (tx) => {
    await insertAuditLog(tx, {
      actorUserId: input.actorUserId,
      actionType: "CREATE",
      targetEntity: CONTACT_FOLDER_AUDIT_ENTITY,
      targetRecordId: input.repairCaseId,
      newValue: {
        sourceRelativePath: input.sourceRelativePath,
        fileName: input.fileName,
        fileSize: input.fileSize,
      },
    });
  });
}
