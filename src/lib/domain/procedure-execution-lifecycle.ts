/**
 * 실행 하나를 **끝내거나 그만둘** 때의 판정. 순수 함수만 — DOM 도 React 도 DB 도
 * 건드리지 않는다(procedure-execution-focus.ts 와 같은 규약).
 *
 * ──────────────────────────────────────────────────────────────────────
 * 왜 이 파일이 생겼는가 — 들어온 절차를 **내보낼 길이 없었다**
 * ──────────────────────────────────────────────────────────────────────
 * 실행 화면의 단추는 노드마다 [시작][완료][건너뛰기][차단] 넷뿐이었다. 그래서
 *
 *  - 잘못 불러온 절차를 **치울 수 없었다.** 한 접수 건에 FULL_SERVICE 실행은
 *    하나뿐이라, 한 번 잘못 고르면 그 건에서는 바꿀 길이 아예 없었다. 그래서
 *    사람이 시험 삼아 눌러 보기를 무서워했다 — 화면을 못 믿게 만드는 종류의
 *    결핍이다.
 *  - 다 해도 **끝나지 않았다.** 노드를 전부 완료하면 100% 가 될 뿐, 「끝났다」는
 *    신호도 단추도 없이 화면이 영원히 그대로였다. procedure_case_executions 의
 *    completed_at 칸은 만들어 두고 한 번도 채운 적이 없었다(스키마 주석에
 *    「5A 에는 완료 기능이 없다」고 적혀 있다).
 *
 * ──────────────────────────────────────────────────────────────────────
 * 🔴 「남은 것이 있는데 끝낸다」를 **참·거짓 하나로 돌려주지 않는다**
 * ──────────────────────────────────────────────────────────────────────
 * 끝내기는 남은 노드가 있어도 할 수 있어야 한다 — 실측한 절차는 판단이 8할이라
 * 길이 갈리고, 안 가는 길의 노드는 **영원히 대기로 남는다**(22장 중 열 몇 장이
 * 그렇다). 그것들을 다 처리해야만 끝낼 수 있게 하면 아무도 못 끝낸다.
 *
 * 그래서 남은 것이 있으면 **묻고** 끝낸다. 그런데 「물었는가」를 화면만 알고
 * 있으면, 화면을 거치지 않는 호출(오래된 탭 · 직접 호출)이 아무것도 안 묻고
 * 끝내 버린다. 그래서 세는 자리를 여기 하나로 두고 **화면과 서버가 같은 함수를
 * 본다** — 화면은 이 글자를 그대로 확인 창에 띄우고, 서버는 「확인했다」를 받지
 * 못하면 같은 판정으로 거절한다.
 *
 * ──────────────────────────────────────────────────────────────────────
 * 무엇을 「남은 것」으로 세는가
 * ──────────────────────────────────────────────────────────────────────
 * 대기 · 진행 중 · 차단됨 — **아래 목록의 「전체 단계 보기」와 똑같은 셈**이다
 * (procedure-execution-list-fold.ts). 두 자리가 다른 잣대로 세면 「전체 단계
 * 보기 (17)」을 보면서 확인 창에서는 「15개 남았습니다」를 읽게 된다.
 *
 * 차단됨 수를 따로 적는 까닭: 차단은 사람이 사유를 적어 막아 둔 것이라 「아직
 * 안 한 일」과 뜻이 다르다. 끝내기 직전은 막아 둔 것이 아직 막혀 있다는 사실을
 * 마지막으로 알릴 자리다.
 */

import type { ProcedureCaseExecutionNodeStatus } from "./procedure-case-execution-types";
import type { ProcedureNodeType } from "./procedure-template-types";
import type { AutoAdvanceDecision } from "./procedure-execution-focus";

export type ExecutionFinishCandidate = { status: ProcedureCaseExecutionNodeStatus };

export type ExecutionFinishAssessment = {
  /** 아직 안 끝난 것 = 대기 + 진행 중 + 차단됨. */
  remainingCount: number;
  /** 그중 사람이 사유를 적어 막아 둔 것. 0 이면 확인 문구에 안 적는다. */
  blockedCount: number;
  /**
   * 끝내기 전에 사람에게 **물어야 하는가**. 남은 것이 하나라도 있으면 묻는다.
   *
   * 🔴 서버도 이 값을 본다 — 화면만 보면 묻지 않고 끝내는 길이 남는다.
   */
  needsConfirmation: boolean;
  /**
   * 확인 창에 **그대로** 뜨는 글자. 물을 것이 없으면 null —
   * 받는 쪽이 「이 경우를 처리하라」고 타입이 강제한다.
   */
  confirmationMessage: string | null;
};

/**
 * 지금 이 실행을 끝내면 무엇이 남는가.
 *
 * `nodes` 에는 화면이 네 구역을 만들 때 쓰는 **그 배열을 그대로** 준다
 * (executionDetail.nodes). 걸러서 주면 확인 창의 수가 화면과 어긋난다.
 */
export function assessExecutionFinish(nodes: readonly ExecutionFinishCandidate[]): ExecutionFinishAssessment {
  const countOf = (status: ProcedureCaseExecutionNodeStatus) => nodes.filter((n) => n.status === status).length;

  const blockedCount = countOf("BLOCKED");
  const remainingCount = countOf("PENDING") + countOf("IN_PROGRESS") + blockedCount;

  return {
    remainingCount,
    blockedCount,
    needsConfirmation: remainingCount > 0,
    confirmationMessage:
      remainingCount === 0
        ? null
        : `아직 끝내지 않은 작업이 ${remainingCount}개 있습니다` +
          (blockedCount > 0 ? `(그중 차단됨 ${blockedCount}개)` : "") +
          ". 그래도 이 절차를 끝낼까요?",
  };
}

/**
 * 방금 완료한 노드가 **이 길의 끝**인가 — 그렇다면 실행을 끝낸 것으로 본다
 * (2026-12-04 사용자 결정).
 *
 * ──────────────────────────────────────────────────────────────────────
 * 왜 이것이 생겼는가 — 「다 했는데 처음으로 돌아온다」
 * ──────────────────────────────────────────────────────────────────────
 * 전에는 종료(END) 노드를 완료해도 실행이 안 끝났다. completed_at 을 채우는
 * 곳이 finishProcedureExecution 하나뿐이라 **사람이 [절차 끝내기]를 눌러야만**
 * 끝났기 때문이다. 그런데 안 끝난 실행에서는 pickCurrentTask 가 「지금 할 일」을
 * 다시 고르고, 그 규칙은 **대기 중 절차 차례가 맨 앞인 것**이다. 판단이 열인
 * 절차를 전부 「정상」으로 밟으면 안 간 NG 가지의 조치가 전부 대기로 남으므로,
 * 끝에 닿는 순간 차례가 가장 앞선 조치(맨 위)가 「지금 할 일」로 섰다.
 *
 * 사람 눈에는 **끝까지 갔는데 맨 앞으로 되감기는 것**으로 보인다. 실측
 * (2026-12-04, D260887): 진척도가 그 한 번의 클릭에 **100% → 17%** 로 떨어졌다.
 *
 * ──────────────────────────────────────────────────────────────────────
 * 🔴 「종료 노드를 완료했다」만으로는 모자란다 — 나가는 간선을 본다
 * ──────────────────────────────────────────────────────────────────────
 * 종료인데 **나가는 간선이 있는** 노드가 실제로 있다(2026-12-04 실측:
 * 「RF Generator 전체 표준 절차 (1~12단계)」 초안의 종료 노드 둘이 각각 선을
 * 하나씩 더 갖고 있다 — 들여온 FULL_SERVICE 자료에서 END 가 「다른 절차로
 * 넘어간다」는 표식으로 쓰였다). 그런 노드에서 끝내 버리면 **아직 갈 길이
 * 남은 절차를 한가운데서 닫는다.**
 *
 * 그래서 나가는 간선이 없다는 사실을 **자동 전진의 판정으로** 받는다 —
 * resolveAutoAdvanceTarget 이 이미 그림 전체(템플릿 간선 + 이 건에서 그은 선)를
 * 걸어 보고 NO_OUTGOING_EDGE 를 돌려준다. 여기서 간선을 다시 세면 두 곳이
 * 서로 다른 그림을 볼 수 있고, 그러면 「전진은 안 하는데 끝나지도 않는」 자리가
 * 생긴다.
 *
 * 🔵 NO_OUTGOING_EDGE 는 종료가 아닌 노드에서도 나온다(그리다 만 가지, 아직
 * 아무 데도 안 이은 추가 작업). 그래서 **갈래가 END 라는 것과 함께** 봐야 한다 —
 * 둘 중 하나만으로는 거짓이 된다.
 *
 * 🔴 이미 끝낸 실행에서는 아무 일도 하지 않는다. 끝낸 실행에서도 노드는 계속
 * 고칠 수 있고(loadExecutionNodeOrFail 머리말), 그때 completed_at 을 다시 쓰면
 * **사람이 끝낸 시각이 덮인다.**
 *
 * 되돌릴 길은 이미 있다 — [절차 다시 잇기](resumeProcedureExecution)가
 * completed_at 만 비워 다시 돌게 한다.
 */
export function completingNodeEndsProcedure(input: {
  /** 방금 완료한 노드의 갈래. 추가 작업이면 extra_task_node_type 를 준다. */
  completedNodeType: ProcedureNodeType | null;
  /** 그 완료에 이어 돈 자동 전진의 판정(advanceToNextNode 가 돌려준 그대로). */
  autoAdvance: AutoAdvanceDecision;
  /** 이 실행의 completed_at 이 이미 차 있는가. */
  isExecutionFinished: boolean;
}): boolean {
  if (input.isExecutionFinished) return false;
  if (input.completedNodeType !== "END") return false;
  return input.autoAdvance.kind === "SKIP" && input.autoAdvance.reason === "NO_OUTGOING_EDGE";
}
