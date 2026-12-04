"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  PRIORITY_CODES,
  billingTypeLabels,
  MANUAL_INTAKE_BILLING_TYPE_CODES,
  type BillingType,
} from "@/lib/domain/types";
import { useUiText } from "@/components/providers/UiTextProvider";
import { showSavePopup } from "@/components/common/SavePopup";
import { DATE_INPUT_MAX } from "@/components/common/date-input-limits";
import {
  ATTACHMENT_EXTENSION_RULES,
  MAX_ATTACHMENT_SIZE_BYTES,
  isExtensionAllowedForCategory,
  normalizeFileExtension,
} from "@/lib/domain/attachment-allowlist";
import { INTAKE_REPAIR_REQUEST_CATEGORY } from "@/lib/domain/intake-repair-request";
import { normalizeEntityName, rankSimilarNames } from "@/lib/domain/entity-name-match";
import {
  deriveWorkflowType,
  workflowKindLabels,
  workflowKindOf,
  type WorkflowKind,
} from "@/lib/domain/workflow-kind";
import { useIntakeDraft } from "@/lib/domain/local/use-intake-draft";
import type { IntakeDraftData } from "@/lib/domain/local/draft-storage";
import { isValidIntakeNumberFormat } from "@/lib/domain/local/intake-number";
import type { IntakeSubmissionInput } from "@/lib/domain/local/submit-intake";
import { isValidDateString, isNotEarlierThan } from "@/lib/domain/local/validation";
import { nextTargetInspectionCompletionDate } from "@/lib/domain/local/draft-storage";
import { createRepairCaseAction } from "@/lib/server/actions/create-repair-case";
import { previewNextIntakeNumberAction } from "@/lib/server/actions/intake-number-preview";
import { previewNextReportNumberAction } from "@/lib/server/actions/report-number-preview";
import { findProductBySerialAction } from "@/lib/server/actions/product-by-serial";
import { findRepairHistoryByProductAction } from "@/lib/server/actions/repair-history-by-product";
import {
  productHistoryKeyFor,
  type IntakeProductHistoryRow,
} from "@/lib/domain/intake-product-history";
import type { CreateRepairCaseResultCode } from "@/lib/validation/repair-case-input";
import type { IntakeReferenceData } from "@/lib/db/queries/repair-case-references";
import type { NameplateFields } from "@/lib/qr/nameplate-code";
import DerivedProductFields from "./DerivedProductFields";
import ProductRepairHistoryPanel from "./ProductRepairHistoryPanel";
import ClearDraftDialog from "./ClearDraftDialog";
import DraftStatusLine from "./DraftStatusLine";
import NameplateQrPicker from "./NameplateQrPicker";

type FieldKey =
  | "customerId"
  | "endUserId"
  | "assignedEngineerId"
  | "billingType"
  | "receivedAt"
  | "internalTargetInspectionCompletionDate"
  | "internalTargetShipmentDate"
  | "customerRequestedDueDate"
  | "modelName"
  | "lotNumber"
  | "serialNumber"
  | "intakeNumber"
  | "legacyReportNumber";

const inputClass =
  "w-full rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50";
const labelClass = "text-xs text-zinc-500 dark:text-zinc-400";
const errorClass = "mt-1 text-xs text-red-600 dark:text-red-400";

function validateDraft(
  draft: IntakeDraftData,
  ctx: { canRegisterProductModel: boolean }
): Partial<Record<FieldKey, string>> {
  const errors: Partial<Record<FieldKey, string>> = {};

  if (!draft.customerId && !draft.customerCreateNew) {
    errors.customerId = draft.customerName.trim()
      ? "등록된 고객사를 선택하거나 '새 고객사로 등록'을 눌러주세요."
      : "고객사를 입력해 주세요.";
  }
  if (!draft.endUserId && !draft.endUserCreateNew && draft.endUserName.trim()) {
    errors.endUserId = "등록된 End-User를 선택하거나 '새 End-User로 등록'을 눌러주세요.";
  }

  if (!draft.billingType) {
    errors.billingType = "유상/무상을 선택해 주세요.";
  }

  if (!isValidDateString(draft.receivedAt)) {
    errors.receivedAt = "인수일을 올바른 날짜로 입력해 주세요.";
  }

  if (draft.internalTargetInspectionCompletionDate) {
    if (!isValidDateString(draft.internalTargetInspectionCompletionDate)) {
      errors.internalTargetInspectionCompletionDate = "사내 목표 검수 완료일을 올바른 날짜로 입력해 주세요.";
    } else if (
      isValidDateString(draft.receivedAt) &&
      !isNotEarlierThan(draft.internalTargetInspectionCompletionDate, draft.receivedAt)
    ) {
      errors.internalTargetInspectionCompletionDate = "사내 목표 검수 완료일은 인수일보다 이전일 수 없습니다.";
    }
  }

  if (draft.internalTargetShipmentDate) {
    if (!isValidDateString(draft.internalTargetShipmentDate)) {
      errors.internalTargetShipmentDate = "사내 목표 완료일을 올바른 날짜로 입력해 주세요.";
    } else if (
      isValidDateString(draft.receivedAt) &&
      !isNotEarlierThan(draft.internalTargetShipmentDate, draft.receivedAt)
    ) {
      errors.internalTargetShipmentDate = "사내 목표 완료일은 인수일보다 이전일 수 없습니다.";
    }
  }

  if (draft.customerRequestedDueDate) {
    if (!isValidDateString(draft.customerRequestedDueDate)) {
      errors.customerRequestedDueDate = "고객 요청 납기일을 올바른 날짜로 입력해 주세요.";
    } else if (
      isValidDateString(draft.receivedAt) &&
      !isNotEarlierThan(draft.customerRequestedDueDate, draft.receivedAt)
    ) {
      errors.customerRequestedDueDate = "고객 요청 납기일은 인수일보다 이전일 수 없습니다.";
    }
  }

  if (!draft.modelName.trim()) {
    errors.modelName = "Model을 입력해 주세요.";
  } else if (!draft.productModelId && !draft.productModelCreateNew) {
    errors.modelName = ctx.canRegisterProductModel
      ? "등록된 Model을 선택하거나 '새 모델로 등록'을 눌러주세요."
      : "등록된 Model을 선택해 주세요.";
  }
  if (!draft.lotNumber.trim()) errors.lotNumber = "L/N을 입력해 주세요.";
  if (!draft.serialNumber.trim()) errors.serialNumber = "S/N을 입력해 주세요.";

  return errors;
}

const FIELD_ORDER: FieldKey[] = [
  "customerId",
  "endUserId",
  "assignedEngineerId",
  "billingType",
  "receivedAt",
  "internalTargetInspectionCompletionDate",
  "internalTargetShipmentDate",
  "customerRequestedDueDate",
  "intakeNumber",
  "legacyReportNumber",
  "modelName",
  "lotNumber",
  "serialNumber",
];

/**
 * ============================================================================
 * 🔴 수리 의뢰서 — 접수와 **함께** 붙이는 파일 한 장 (2026-10-19, 선택)
 * ============================================================================
 * 붙이면 그 건의 **연락서 폴더 안 「수리 의뢰서」 폴더**에 저장되고, **접수 알림
 * 메일에 첨부**되어 함께 나간다.
 *
 * 🔴 **[파일 관리] 목록에는 올라가지 않는다.** 서버 디스크에 남기지 않기로 한
 * 파일이라, 목록에 줄만 생기면 눌러도 안 열린다(사용자에게 알린 판단이다).
 *
 * 🔴 **작성 내용(초안)에 담지 않는다.** 초안은 localStorage 에 저장되는데 파일
 * 바이트를 거기 넣을 수 없고, 넣는 흉내를 내면 새로고침한 뒤 「붙어 있는 줄
 * 알았는데 안 간」 파일이 생긴다. 이 칸만 화면 state 로 들고, 새로고침하면 비워진다.
 *
 * 🔴 **여기서 보는 것은 이름과 크기뿐**이다. 진짜 판정(앞머리 바이트 대조)은
 * 서버가 하고(domain/intake-repair-request.ts), 그래서 **브라우저가 보낸 형식을
 * 서버가 믿지 않는다.** 여기 검사는 20MB 를 올려 보내고 나서 거절당하는 일을
 * 줄이려는 것이지 울타리가 아니다.
 * ============================================================================
 */
const REPAIR_REQUEST_EXTENSIONS = ATTACHMENT_EXTENSION_RULES.map((rule) => rule.extension).filter(
  (extension) => isExtensionAllowedForCategory(extension, INTAKE_REPAIR_REQUEST_CATEGORY)
);

/** 고르는 창이 먼저 보여 줄 형식. 🔴 서버 판정과 같은 목록에서 뽑는다. */
const REPAIR_REQUEST_ACCEPT = REPAIR_REQUEST_EXTENSIONS.map((extension) => `.${extension}`).join(",");

/** 사람이 읽는 크기 상한(`20MB`) — 안내문과 거절 문구가 같은 자리에서 나온다. */
const REPAIR_REQUEST_SIZE_LABEL = `${Math.round(MAX_ATTACHMENT_SIZE_BYTES / (1024 * 1024))}MB`;

type IntakeFormInnerProps = {
  /** 실제 데이터베이스의 고객사/End-User/엔지니어/Product Model 목록. 접수는
   * 데이터베이스에만 등록되므로 항상 존재한다(new/page.tsx가 매 요청 조회). */
  referenceData: IntakeReferenceData;
  /** Product Model Master 연결 체크포인트 — SUPER_ADMIN/ADMIN만 true. */
  canRegisterProductModel: boolean;
};

// 사용자는 workflowType을 직접 고르지 않는다 — "종류"와 유상/무상
// + "유상/무상" 두 값의 조합으로부터 내부적으로 유도한다(workflow-kind.ts —
// 접수/상세 편집 양쪽이 재사용하는 단일 매핑 규칙). workflowType 자체는
// 워크플로 템플릿/버전/단계 선택을 위해 그대로 저장/사용된다(변경 없음) —
// 조합으로 신규 생성 가능한 6종 중 하나를 결정한다.

// Server Action result codes → Korean message. Field-attributable codes
// also populate `errors` via fieldErrors so the existing inline per-field
// error UI (and focusFirstInvalid) works unchanged for server-detected
// problems too, not just client-side validateDraft() failures.
const RESULT_CODE_MESSAGES: Record<CreateRepairCaseResultCode, string> = {
  VALIDATION_ERROR: "입력값을 확인해 주세요.",
  UNAUTHORIZED: "로그인이 필요합니다. 다시 로그인해 주세요.",
  FORBIDDEN: "A/S 접수 등록 권한이 없습니다.",
  REFERENCE_NOT_FOUND: "선택한 값을 확인할 수 없습니다. 다시 선택해 주세요.",
  REFERENCE_MISMATCH: "선택한 End-User가 고객사와 일치하지 않습니다. 다시 선택해 주세요.",
  ENGINEER_NOT_ALLOWED: "선택한 담당 엔지니어는 배정할 수 없습니다. 다시 선택해 주세요.",
  WORKFLOW_NOT_ALLOWED: "선택한 워크플로를 사용할 수 없습니다.",
  INTAKE_SEQUENCE_EXHAUSTED:
    "선택한 달의 인수번호를 모두 사용했습니다(99건 초과). 다른 인수일을 선택해 주세요.",
  INTAKE_NUMBER_DUPLICATE: "이미 사용 중인 인수번호입니다. 다른 번호를 입력해 주세요.",
  CONFLICT: "저장 중 충돌이 발생했습니다. 다시 시도해 주세요.",
  DATABASE_UNAVAILABLE: "일시적으로 저장할 수 없습니다. 잠시 후 다시 시도해 주세요.",
  SUBMISSION_IN_PROGRESS: "이전 제출이 아직 처리 중입니다. 잠시 후 다시 시도해 주세요.",
};

export default function IntakeFormInner({ referenceData, canRegisterProductModel }: IntakeFormInnerProps) {
  // 워크플로 종류·우선순위 이름표만 저장된 문구를 따른다 — 유·무상 구분
  // (billingTypeLabels)은 접수 알림 메일 본문에도 나가므로 코드 표를 그대로 읽는다.
  const uiText = useUiText();
  const { draft, updateDraft, isEmpty, clear, idempotencyKey } = useIntakeDraft();

  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  // 인수번호는 제출 시점에만 최종 확정되므로 초안(useIntakeDraft)에는 절대
  // 저장하지 않는다 — 이 override는 컴포넌트 로컬 state로만 존재한다.
  const [intakeNumberOverride, setIntakeNumberOverride] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isClearDialogOpen, setIsClearDialogOpen] = useState(false);
  const fieldRefs = useRef<Partial<Record<FieldKey, HTMLElement | null>>>({});

  /**
   * 🔴 수리 의뢰서 — **초안(updateDraft)에 넣지 않는다**(위 머리말). 화면 state 로만
   * 들고, 새로고침하면 비워진다.
   */
  const [repairRequestFile, setRepairRequestFile] = useState<File | null>(null);
  const [repairRequestError, setRepairRequestError] = useState<string | null>(null);
  const repairRequestInputRef = useRef<HTMLInputElement | null>(null);

  /** 고른 파일을 뺀다 — 칸의 값까지 비워야 같은 파일을 다시 고를 수 있다. */
  function clearRepairRequestFile() {
    setRepairRequestFile(null);
    setRepairRequestError(null);
    if (repairRequestInputRef.current) repairRequestInputRef.current.value = "";
  }

  function handleRepairRequestPick(file: File | null) {
    if (!file) {
      clearRepairRequestFile();
      return;
    }
    const extension = normalizeFileExtension(file.name);
    if (!extension || !isExtensionAllowedForCategory(extension, INTAKE_REPAIR_REQUEST_CATEGORY)) {
      setRepairRequestFile(null);
      setRepairRequestError(
        `수리 의뢰서로 붙일 수 없는 형식입니다. (${REPAIR_REQUEST_EXTENSIONS.join(", ")})`
      );
      if (repairRequestInputRef.current) repairRequestInputRef.current.value = "";
      return;
    }
    if (file.size === 0) {
      setRepairRequestFile(null);
      setRepairRequestError("빈 파일은 붙일 수 없습니다.");
      if (repairRequestInputRef.current) repairRequestInputRef.current.value = "";
      return;
    }
    if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
      setRepairRequestFile(null);
      setRepairRequestError(`수리 의뢰서는 ${REPAIR_REQUEST_SIZE_LABEL} 이하만 붙일 수 있습니다.`);
      if (repairRequestInputRef.current) repairRequestInputRef.current.value = "";
      return;
    }
    setRepairRequestError(null);
    setRepairRequestFile(file);
  }

  // 접수는 데이터베이스에만 등록되므로 선택 후보도 실제 데이터베이스 행
  // (UUID 키)만 쓴다 — mock 문자열 ID("c-001" 같은 값)는 Postgres에 아예
  // 존재하지 않는다.
  const customerOptions = useMemo(() => referenceData.customers, [referenceData]);
  const allEndUserOptions = useMemo(() => referenceData.endUsers, [referenceData]);
  const eligibleEngineers = useMemo(() => referenceData.engineers, [referenceData]);
  const availableEndUsers = useMemo(
    () => allEndUserOptions.filter((e) => e.customerId === draft.customerId),
    [allEndUserOptions, draft.customerId]
  );
  const MAX_SUGGESTIONS = 8;
  const customerSuggestions = useMemo(
    () => rankSimilarNames(draft.customerName, customerOptions).slice(0, MAX_SUGGESTIONS),
    [draft.customerName, customerOptions]
  );
  const endUserSuggestions = useMemo(
    () => rankSimilarNames(draft.endUserName, availableEndUsers).slice(0, MAX_SUGGESTIONS),
    [draft.endUserName, availableEndUsers]
  );

  // Product Model Master — 접수 폼은 항상 이 목록에서 고른다.
  const productModelOptions = useMemo(() => referenceData.productModels, [referenceData]);
  const productModelSuggestions = useMemo(
    () => rankSimilarNames(draft.modelName, productModelOptions).slice(0, MAX_SUGGESTIONS),
    [draft.modelName, productModelOptions]
  );
  /**
   * 명판을 **글자로** 읽을 때 대조할 등록 Model 이름들 — 🔴 **전부** 넘긴다.
   *
   * 위 `productModelSuggestions` 는 이미 적힌 글자와 닮은 여덟 개만 추린
   * 것이라 여기 쓸 수 없다. 글자 인식은 칸이 **비어 있을 때** 돌고, 그때
   * 닮은 이름을 고를 기준 자체가 없다.
   */
  const productModelNames = useMemo(
    () => productModelOptions.map((m) => m.name),
    [productModelOptions]
  );

  /**
   * "예상 인수번호" — 서버가 읽어 준 값만 흐리게 보여 준다.
   *
   * 예전에는 이 미리보기를 아예 뺐었다. 브라우저가 채번 시퀀스를 볼 수 없어
   * 그달 내내 같은 고정값만 내놓았고, 서버가 실제로 주는 번호와 어긋났기
   * 때문이다. 지금은 서버가 repair_case_intake_sequences 를 **읽어서만**
   * 후보를 내려준다(queries/intake-number-preview.ts) — 되살리려면 그래야
   * 한다고 적어 둔 방식 그대로다.
   *
   * 그래도 이 값은 단언이 아니다. 읽은 뒤 다른 사람이 먼저 접수하면 한 칸
   * 뒤가 되므로, 칸에도 도움말에도 "(예상)"이라고 적는다. 실제 확정은 지금도
   * 제출 시점의 서버 채번뿐이다.
   *
   * 받아 온 값에 **어느 인수일의 답인지를 함께 담는다.** 인수일을 바꾸면 새
   * 답이 오기 전까지 이전 달 번호가 남는데, 그 짧은 순간에 담당자가 보는 것은
   * 지금 고른 달의 번호가 아니다 — 날짜가 어긋나면 아예 감춘다(아래 파생값).
   */
  const [intakeNumberPreview, setIntakeNumberPreview] = useState<{
    receivedAt: string;
    value: string | null;
  } | null>(null);

  useEffect(() => {
    // 날짜를 타이핑하는 중간 상태(2026-0 같은 값)까지 서버에 묻지 않는다.
    const receivedAt = draft.receivedAt;
    if (!isValidDateString(receivedAt)) return;
    // 응답이 보낸 순서대로 오지 않을 수 있고, 폼을 떠난 뒤 도착할 수도 있다.
    let cancelled = false;
    void previewNextIntakeNumberAction(receivedAt).then((value) => {
      if (!cancelled) setIntakeNumberPreview({ receivedAt, value });
    });
    return () => {
      cancelled = true;
    };
  }, [draft.receivedAt]);

  /** 지금 고른 인수일에 대한 답일 때만 쓴다 — 그 외에는 칸을 비워 둔다. */
  const previewedIntakeNumber =
    intakeNumberPreview && intakeNumberPreview.receivedAt === draft.receivedAt
      ? intakeNumberPreview.value
      : null;

  /**
   * "예상 보고서번호" — 위 인수번호와 **같은 방식**이다. 서버가 이미 쓰인
   * 번호들을 읽어서만 후보를 내려주고(queries/report-number-preview.ts),
   * 브라우저는 셈하지 않는다. 서버가 실제 채번과 **같은 함수**를 부르므로
   * 예상값과 실제 번호가 어긋나지 않는다.
   *
   * 🔴 인수번호와 달리 **인수일을 따라다니지 않는다.** 보고서번호의 기준은
   * 등록한 날(오늘)이라 어느 날짜의 답인지 담아 두고 대조할 일이 없다 — 폼을
   * 열 때 한 번 받으면 끝이다. 없는 문제를 푸는 장치를 흉내 내지 않는다.
   *
   * null 이면 흐린 글씨를 아예 보이지 않는다. 번호를 매길 수 없는 때
   * (2030년 이후 · 올해 999건 초과)가 거기 포함되므로 지어낸 번호를 약속하는
   * 일이 없다 — 그 경우의 안내는 칸 아래 도움말 마지막 문장이 한다.
   */
  const [previewedReportNumber, setPreviewedReportNumber] = useState<string | null>(null);

  useEffect(() => {
    // 폼을 떠난 뒤 도착할 수 있다.
    let cancelled = false;
    void previewNextReportNumberAction().then((value) => {
      if (!cancelled) setPreviewedReportNumber(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * "이 장비의 과거 이력" — 품명 · S/N 을 적으면 그 장비가 전에도 왔었는지
   * 보여 준다 (2026-12-04 사용자 요청).
   *
   * 🔴 **인수번호 미리보기와 같은 꼴**이다 — 답에 「어느 물음이었는지」를 달아
   * 두고 지금 칸과 맞댄다. 타이핑 중에는 먼저 보낸 물음의 답이 나중에 올 수
   * 있어서, 그 대조가 없으면 품명을 고친 순간 **옛 장비의 이력이 새 장비의
   * 것인 양** 화면에 남는다. 맞대는 규칙은 도메인이 가지고 있다.
   *
   * 🔵 세 칸을 다 담아 보내지만 판정에 쓰이는 것은 품명 · S/N 뿐이다
   * (lib/domain/intake-product-history.ts 머리말). 그래서 L/N 만 고치면 답이
   * 그대로다 — 그런데도 다시 묻는 까닭은, 「무엇으로 물었나」를 L/N 까지 포함해
   * 적어 두어야 대조가 **한 벌**로 끝나기 때문이다.
   *
   * 🔴 한 글자마다 서버를 부르지 않는다 — 400ms 쉬고 묻는다. 쉬는 사이에 칸이
   * 또 바뀌면 cleanup 이 그 예약을 지운다.
   */
  const [productHistory, setProductHistory] = useState<{
    key: string;
    rows: IntakeProductHistoryRow[] | null;
  } | null>(null);

  /** 🔴 **서버에는 칸의 글자를 그대로 보낸다** — 고르고 다듬는 일은 서버가 다시 한다. */
  const productHistoryFields = {
    modelName: draft.modelName,
    serialNumber: draft.serialNumber,
    lotNumber: draft.lotNumber,
  };
  const productHistoryKey = productHistoryKeyFor(productHistoryFields);

  useEffect(() => {
    // 🔵 칸이 비면 **아무것도 안 한다** — 옛 답을 지울 까닭이 없다. 그리는 쪽이
    //    열쇠를 맞대 보므로(아래 productHistoryAnswered), 열쇠가 다른 답은
    //    화면에 못 올라온다. 여기서 비우면 효과 안에서 상태를 바꾸는 꼴이 되고,
    //    그것은 이 저장소가 린트로 막아 둔 자리다.
    if (productHistoryKey === null) return;
    const asked = productHistoryKey;
    let cancelled = false;
    const timer = setTimeout(() => {
      void findRepairHistoryByProductAction({
        modelName: draft.modelName,
        serialNumber: draft.serialNumber,
        lotNumber: draft.lotNumber,
      }).then((rows) => {
        if (!cancelled) setProductHistory({ key: asked, rows });
      });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // 🔵 열쇠만 본다 — draft 의 세 칸은 그 열쇠가 다듬어 담고 있는 값이다.
    //    draft 를 의존성에 넣으면 앞뒤 공백만 쳐도 400ms 가 다시 시작된다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productHistoryKey]);

  /** 지금 칸에 대한 답일 때만 그린다 — 아니면 「묻는 중」으로 본다. */
  const productHistoryAnswered =
    productHistory !== null && productHistoryKey !== null && productHistory.key === productHistoryKey;

  function setField<K extends keyof IntakeDraftData>(key: K, value: IntakeDraftData[K]) {
    updateDraft({ [key]: value } as Partial<IntakeDraftData>);
  }

  // 고객사/End-User는 편집 가능한 콤보박스다: 자유 입력 + 기존 등록 값
  // 제안(rankSimilarNames로 정렬됨). 제출에 쓰이는 실제 값은 customerId/
  // endUserId(해석된 ID)이거나, 사용자가 명시적으로 "새로 등록"을 눌렀을
  // 때만 채워지는 customerCreateNew/endUserCreateNew다 — 입력한 문자열이
  // 기존 이름과 정규화 기준(trim + 공백 축약 + 대소문자 무시) 정확히
  // 일치할 때만 자동으로 연결된다. 일치하지 않으면 매 키 입력마다 새로
  // 만들지 않고, validateDraft()가 이를 "선택하거나 새로 등록" 오류로
  // 표시한다 — 명시적으로 등록 버튼을 눌러야만 새 레코드로 확정된다.
  function handleCustomerNameChange(text: string) {
    const match = customerOptions.find((c) => normalizeEntityName(c.name) === normalizeEntityName(text));
    const resolvedCustomerId = match?.id ?? "";
    // 새로 매칭된 고객사가 이전과 동일한 기존 고객사가 아니면(신규 등록으로
    // 전환되거나, 다른 고객사로 바뀌거나, 매칭이 풀리는 모든 경우) End-User
    // 선택/등록 의사를 전부 초기화한다 — 엉뚱한 고객사에 조용히 붙는 것을
    // 막는다.
    const customerUnchanged = resolvedCustomerId !== "" && resolvedCustomerId === draft.customerId;
    updateDraft({
      customerName: text,
      customerId: resolvedCustomerId,
      customerCreateNew: false,
      ...(customerUnchanged ? {} : { endUserId: null, endUserName: "", endUserCreateNew: false }),
    });
  }

  function handleCreateNewCustomer() {
    updateDraft({ customerCreateNew: true });
  }

  function handleEndUserNameChange(text: string) {
    if (!text.trim()) {
      updateDraft({ endUserName: "", endUserId: null, endUserCreateNew: false });
      return;
    }
    const match = availableEndUsers.find((e) => normalizeEntityName(e.name) === normalizeEntityName(text));
    updateDraft({ endUserName: text, endUserId: match?.id ?? null, endUserCreateNew: false });
  }

  function handleCreateNewEndUser() {
    updateDraft({ endUserCreateNew: true });
  }

  // 고객사/End-User와 같은 원칙 — 텍스트가 기존 Model과 정확히(정규화 기준)
  // 일치할 때만 productModelId가 채워지고, 그 외에는 SUPER_ADMIN/ADMIN만
  // "새 모델로 등록"을 눌러 명시적으로 확정한다.
  function handleModelNameChange(text: string) {
    const match = productModelOptions.find((m) => normalizeEntityName(m.name) === normalizeEntityName(text));
    updateDraft({ modelName: text, productModelId: match?.id ?? "", productModelCreateNew: false });
  }

  function handleCreateNewProductModel() {
    updateDraft({ productModelCreateNew: true });
  }

  /**
   * 명판 QR 로 읽은 값을 **빈칸에만** 넣는다(어느 칸을 채울지는
   * `planNameplateFill` 이 이미 골라 두었다 — 여기 오는 조각에는 채울 칸만 있다).
   *
   * 🔴 모델명은 반드시 `handleModelNameChange` 를 지난다. 그래야 등록된
   * Model 과 글자 그대로 맞을 때만 productModelId 가 붙고, 없는 이름이면
   * 「새 모델로 등록」 안내가 그대로 뜬다 — **QR 이 새 모델을 만들지 않는다.**
   */
  function handleNameplateFill(patch: Partial<NameplateFields>) {
    if (patch.modelName !== undefined) handleModelNameChange(patch.modelName);
    const rest: Partial<IntakeDraftData> = {};
    if (patch.lotNumber !== undefined) rest.lotNumber = patch.lotNumber;
    if (patch.serialNumber !== undefined) rest.serialNumber = patch.serialNumber;
    if (Object.keys(rest).length > 0) updateDraft(rest);
  }

  function handleWorkflowKindChange(kind: WorkflowKind) {
    // 아직 유상/무상을 고르지 않은 채 종류를 선택하는 중간 상태는
    // 정상이다 — deriveWorkflowType은 이럴 때 절대 추측하지 않고 null을
    // 반환하므로, 내부 표시용 workflowType은 임시 기본값(PAID_GENERATOR)을
    // 쓴다. 실제 제출은 billingType 자체의 필수 검증이 막는다.
    const currentBillingType = draft.billingType === "" ? null : draft.billingType;
    const fallbackByKind = {
      MATCHER: "PAID_MATCHER",
      GENERATOR: "PAID_GENERATOR",
      TOTAL_CONTROLLER: "PAID_TOTAL_CONTROLLER",
    } as const;
    const workflowType = deriveWorkflowType(kind, currentBillingType) ?? fallbackByKind[kind];
    updateDraft({ workflowType });
  }

  function handleBillingTypeChange(billingType: BillingType | "") {
    const resolvedBillingType = billingType === "" ? null : billingType;
    const workflowType =
      deriveWorkflowType(workflowKindOf(draft.workflowType), resolvedBillingType) ?? draft.workflowType;
    updateDraft({ billingType, workflowType });
  }

  // 사내 목표 검수 완료일 기본값 = 인수일 + 14일. 사용자가 이 필드를 아직
  // 직접 손대지 않은 동안(internalTargetInspectionCompletionDateTouched가
  // false인 동안)에만 인수일 변경 시 자동으로 다시 계산한다 — 한 번이라도
  // 직접 손대면(빈 값으로 지우는 것 포함) 그 이후로는 인수일이 바뀌어도
  // 절대 덮어쓰지 않는다(draft-storage.ts의 타입 주석 참고).
  function handleReceivedAtChange(value: string) {
    updateDraft({
      receivedAt: value,
      internalTargetInspectionCompletionDate: nextTargetInspectionCompletionDate({
        newReceivedAt: value,
        touched: draft.internalTargetInspectionCompletionDateTouched,
        currentValue: draft.internalTargetInspectionCompletionDate,
      }),
    });
  }

  function handleInternalTargetInspectionCompletionDateChange(value: string) {
    updateDraft({
      internalTargetInspectionCompletionDate: value,
      internalTargetInspectionCompletionDateTouched: true,
    });
  }

  function focusFirstInvalid(fieldErrors: Partial<Record<FieldKey, string>>) {
    const firstField = FIELD_ORDER.find((key) => fieldErrors[key]);
    if (!firstField) return;
    const el = fieldRefs.current[firstField];
    if (el) {
      el.focus();
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitError(null);

    // Guards double-click/Enter-twice: the button is also disabled while
    // isSubmitting, but this is a second, state-based backstop that holds
    // even if a click somehow lands before the disabled attribute commits.
    if (isSubmitting) return;

    const fieldErrors = validateDraft(draft, { canRegisterProductModel });
    const trimmedIntakeNumberOverride = intakeNumberOverride.trim();
    if (trimmedIntakeNumberOverride && !isValidIntakeNumberFormat(trimmedIntakeNumberOverride)) {
      fieldErrors.intakeNumber = "인수번호 형식이 올바르지 않습니다. (예: D260601)";
    }
    setErrors(fieldErrors);
    if (Object.keys(fieldErrors).length > 0) {
      focusFirstInvalid(fieldErrors);
      return;
    }
    // validateDraft() above already required this to be non-empty — this
    // guard only gives TS real narrowing from BillingType | "" to BillingType.
    if (!draft.billingType) return;

    const input: IntakeSubmissionInput = {
      workflowType: draft.workflowType,
      billingType: draft.billingType,
      customerId: draft.customerId || null,
      newCustomerName: draft.customerCreateNew ? draft.customerName.trim() : null,
      endUserId: draft.endUserId,
      newEndUserName: draft.endUserCreateNew ? draft.endUserName.trim() : null,
      assignedEngineerId: draft.assignedEngineerId || null,
      priority: draft.priority,
      receivedAt: draft.receivedAt,
      customerRequestedDueDate: draft.customerRequestedDueDate || null,
      internalTargetInspectionCompletionDate: draft.internalTargetInspectionCompletionDate || null,
      internalTargetShipmentDate: draft.internalTargetShipmentDate || null,
      intakeNumber: trimmedIntakeNumberOverride || null,
      legacyReportNumber: draft.legacyReportNumber,
      modelName: draft.modelName,
      productModelId: draft.productModelCreateNew ? null : draft.productModelId || null,
      newProductModelName: draft.productModelCreateNew ? draft.modelName.trim() : null,
      lotNumber: draft.lotNumber,
      serialNumber: draft.serialNumber,
      partNumber: draft.partNumber,
      accessoryList: draft.accessoryList,
      externalConditionSummary: draft.externalConditionSummary,
      reasonForRemoval: draft.reasonForRemoval,
      reportedSymptom: draft.reportedSymptom,
      notes: draft.notes,
      contactName: draft.contactName,
      contactPhone: draft.contactPhone,
      contactEmail: draft.contactEmail,
    };

    /*
     * 🔴 수리 의뢰서를 **같은 요청에** 싣는다 — 단추 한 번이 요청 하나다.
     *
     * 안 붙였으면 `null` 이 넘어가고 서버는 예전과 한 글자도 다르지 않게 돈다
     * (선택 기능이다). FormData 인 까닭은 base64 가 33% 부풀기 때문이고,
     * 크기는 next.config 의 serverActions bodySizeLimit(21mb)이 받아 준다 —
     * 까닭 전부는 actions/create-repair-case.ts 머리말에 있다.
     */
    let repairRequest: FormData | null = null;
    if (repairRequestFile) {
      repairRequest = new FormData();
      repairRequest.set("file", repairRequestFile);
    }

    setIsSubmitting(true);
    try {
      const result = await createRepairCaseAction(input, idempotencyKey, repairRequest);
      if (!result.ok) {
        if (result.fieldErrors) {
          setErrors((prev) => ({ ...prev, ...result.fieldErrors }));
          focusFirstInvalid(result.fieldErrors as Partial<Record<FieldKey, string>>);
        }
        setSubmitError(result.message || RESULT_CODE_MESSAGES[result.code]);
        return;
      }
      clear();
      // 🔴 고른 파일도 함께 비운다 — 초안에 없는 값이라 clear() 가 지우지 못한다.
      //    안 비우면 뒤로 돌아왔을 때 지난 건의 의뢰서가 붙어 있는 것처럼 보인다.
      clearRepairRequestFile();
      // 등록 팝업을 0.5초 띄운 뒤 목록으로 넘어간다 — 넘기는 것은 팝업이 한다
      // (common/SavePopup.tsx).
      showSavePopup({
        message: `A/S 접수를 등록했습니다 (${result.intakeNumber})`,
        redirectTo: "/repair-cases",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleClearClick() {
    if (isEmpty) {
      clear();
      // 🔴 초안에 없는 값이라 clear() 가 지우지 못한다 — 함께 비운다.
      clearRepairRequestFile();
      return;
    }
    setIsClearDialogOpen(true);
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <DraftStatusLine />
        <button
          type="button"
          onClick={handleClearClick}
          className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          작성 내용 지우기
        </button>
      </div>

      <ClearDraftDialog
        isOpen={isClearDialogOpen}
        onConfirm={() => {
          clear();
          // 🔴 초안에 없는 값이라 clear() 가 지우지 못한다 — 함께 비운다.
          clearRepairRequestFile();
          setIsClearDialogOpen(false);
        }}
        onCancel={() => setIsClearDialogOpen(false)}
      />

      <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">워크플로 / 인수번호</h2>
        {/* 이 섹션의 입력 4개(종류/유상·무상/인수번호/보고서번호)는 넓은
            화면에서 한 줄에 놓인다 — 좁아지면 2열, 모바일은 1열. */}
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="workflowKind" className={labelClass}>종류 *</label>
            <select
              id="workflowKind"
              className={inputClass}
              value={workflowKindOf(draft.workflowType)}
              onChange={(e) => handleWorkflowKindChange(e.target.value as WorkflowKind)}
            >
              {(Object.keys(workflowKindLabels) as WorkflowKind[]).map((kind) => (
                <option key={kind} value={kind}>
                  {workflowKindLabels[kind]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="billingType" className={labelClass}>유상/무상 *</label>
            <select
              id="billingType"
              ref={(el) => {
                fieldRefs.current.billingType = el;
              }}
              className={inputClass}
              value={draft.billingType}
              onChange={(e) => handleBillingTypeChange(e.target.value as IntakeDraftData["billingType"])}
              aria-invalid={Boolean(errors.billingType)}
              aria-describedby={errors.billingType ? "billingType-error" : undefined}
            >
              <option value="">선택해 주세요</option>
              {MANUAL_INTAKE_BILLING_TYPE_CODES.map((type) => (
                <option key={type} value={type}>
                  {billingTypeLabels[type]}
                </option>
              ))}
            </select>
            {errors.billingType && <p id="billingType-error" className={errorClass}>{errors.billingType}</p>}
          </div>
          <div>
            <label htmlFor="intakeNumber" className={labelClass}>인수번호</label>
            <input
              id="intakeNumber"
              ref={(el) => {
                fieldRefs.current.intakeNumber = el;
              }}
              /* placeholder 는 흐린 회색이어야 한다 — 직접 친 값과 같은 진하기면
                 담당자가 이미 입력된 줄 알고 그대로 제출한다. */
              className={`${inputClass} placeholder:text-zinc-400 dark:placeholder:text-zinc-500`}
              value={intakeNumberOverride}
              onChange={(e) => setIntakeNumberOverride(e.target.value)}
              /* 값이 아니라 placeholder 다 — 비워 둔 칸은 그대로 "자동 채번"으로
                 제출된다. 여기에 미리 채워 넣으면 예상값이 사용자가 직접 지정한
                 번호로 굳어, 다른 사람이 먼저 접수한 순간 중복 오류가 난다. */
              placeholder={previewedIntakeNumber ? `${previewedIntakeNumber} (예상)` : undefined}
              aria-invalid={Boolean(errors.intakeNumber)}
              aria-describedby={errors.intakeNumber ? "intakeNumber-error" : "intakeNumber-help"}
            />
            {errors.intakeNumber ? (
              <p id="intakeNumber-error" className={errorClass}>{errors.intakeNumber}</p>
            ) : (
              <p id="intakeNumber-help" className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                비워두면 제출 시 서버가 인수일 기준으로 자동 채번합니다. 직접 입력한 값은 제출 시 형식과 중복 여부를 다시 확인합니다.
                {previewedIntakeNumber && (
                  <> ※ 칸에 흐리게 보이는 {previewedIntakeNumber} 는 예상값입니다 — 다른 접수가 먼저 등록되면 실제 번호는 달라질 수 있습니다.</>
                )}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="legacyReportNumber" className={labelClass}>보고서번호</label>
            <input
              id="legacyReportNumber"
              ref={(el) => {
                fieldRefs.current.legacyReportNumber = el;
              }}
              className={`${inputClass} placeholder:text-zinc-400 dark:placeholder:text-zinc-500`}
              value={draft.legacyReportNumber}
              onChange={(e) => setField("legacyReportNumber", e.target.value)}
              /* 🔴 값이 아니라 placeholder 다 — 인수번호 칸과 같은 이유이자, 여기서는
                 더 날카롭다. 미리 채워 넣으면 "사람이 적은 값"이 되어(mutation 의
                 우선순위 ①) 자동 채번이 아예 돌지 않고, 먼저 접수한 사람과 같은
                 번호가 그대로 굳는다. */
              placeholder={previewedReportNumber ? `${previewedReportNumber} (예상)` : undefined}
              aria-invalid={Boolean(errors.legacyReportNumber)}
              aria-describedby={errors.legacyReportNumber ? "legacyReportNumber-error" : "legacyReportNumber-help"}
            />
            {errors.legacyReportNumber ? (
              <p id="legacyReportNumber-error" className={errorClass}>{errors.legacyReportNumber}</p>
            ) : (
              <p id="legacyReportNumber-help" className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                비워두면 제출 시 서버가 올해 번호의 다음 칸으로 자동 채번합니다. 직접 입력한 값은 그대로 저장됩니다.
                {previewedReportNumber && (
                  <> ※ 칸에 흐리게 보이는 {previewedReportNumber} 는 예상값입니다 — 다른 접수가 먼저 등록되면 실제 번호는 달라질 수 있습니다.</>
                )}
                {" "}자동으로 매길 수 없는 경우에는 번호가 빈 채로 접수되고, 상세 화면 상단의 보고서번호에서 채울 수 있습니다.
              </p>
            )}
          </div>
        </div>
        <div className="mt-3">
          <DerivedProductFields workflowType={draft.workflowType} />
        </div>
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
          적용 워크플로: {uiText.workflowType[draft.workflowType]} (종류/유상·무상 선택에 따라 자동 결정됩니다)
        </p>
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">고객 / 담당자</h2>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="customerId" className={labelClass}>고객사 *</label>
            <input
              id="customerId"
              list="customerId-suggestions"
              autoComplete="off"
              ref={(el) => {
                fieldRefs.current.customerId = el;
              }}
              className={inputClass}
              placeholder="고객사명을 입력하세요"
              value={draft.customerName}
              onChange={(e) => handleCustomerNameChange(e.target.value)}
              aria-invalid={Boolean(errors.customerId)}
              aria-describedby={errors.customerId ? "customerId-error" : "customerId-help"}
            />
            <datalist id="customerId-suggestions">
              {customerSuggestions.map((c) => (
                <option key={c.id} value={c.name} />
              ))}
            </datalist>
            {errors.customerId && <p id="customerId-error" className={errorClass}>{errors.customerId}</p>}
            {!draft.customerId && draft.customerName.trim() && (
              draft.customerCreateNew ? (
                <p id="customerId-help" className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">
                  ✓ 새 고객사 &apos;{draft.customerName.trim()}&apos;로 등록됩니다.{" "}
                  <button
                    type="button"
                    onClick={() => updateDraft({ customerCreateNew: false })}
                    className="underline"
                  >
                    취소
                  </button>
                </p>
              ) : (
                <button
                  type="button"
                  id="customerId-help"
                  onClick={handleCreateNewCustomer}
                  className="mt-1 text-xs text-zinc-600 underline hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                >
                  새 고객사로 등록: &apos;{draft.customerName.trim()}&apos;
                </button>
              )
            )}
          </div>

          <div>
            <label htmlFor="endUserId" className={labelClass}>End-User</label>
            <input
              id="endUserId"
              list="endUserId-suggestions"
              autoComplete="off"
              ref={(el) => {
                fieldRefs.current.endUserId = el;
              }}
              className={inputClass}
              placeholder="End-User명을 입력하세요 (선택)"
              value={draft.endUserName}
              disabled={!draft.customerId && !draft.customerCreateNew}
              onChange={(e) => handleEndUserNameChange(e.target.value)}
              aria-invalid={Boolean(errors.endUserId)}
              aria-describedby={errors.endUserId ? "endUserId-error" : "endUserId-help"}
            />
            <datalist id="endUserId-suggestions">
              {endUserSuggestions.map((e) => (
                <option key={e.id} value={e.name} />
              ))}
            </datalist>
            {errors.endUserId && <p id="endUserId-error" className={errorClass}>{errors.endUserId}</p>}
            {!draft.endUserId && draft.endUserName.trim() && (
              draft.endUserCreateNew ? (
                <p id="endUserId-help" className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">
                  ✓ 새 End-User &apos;{draft.endUserName.trim()}&apos;로 등록됩니다.{" "}
                  <button
                    type="button"
                    onClick={() => updateDraft({ endUserCreateNew: false })}
                    className="underline"
                  >
                    취소
                  </button>
                </p>
              ) : (
                <button
                  type="button"
                  id="endUserId-help"
                  onClick={handleCreateNewEndUser}
                  className="mt-1 text-xs text-zinc-600 underline hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                >
                  새 End-User로 등록: &apos;{draft.endUserName.trim()}&apos;
                </button>
              )
            )}
          </div>

          <div>
            <label htmlFor="assignedEngineerId" className={labelClass}>담당 엔지니어</label>
            <select
              id="assignedEngineerId"
              ref={(el) => {
                fieldRefs.current.assignedEngineerId = el;
              }}
              className={inputClass}
              value={draft.assignedEngineerId}
              onChange={(e) => setField("assignedEngineerId", e.target.value)}
              aria-invalid={Boolean(errors.assignedEngineerId)}
              aria-describedby={errors.assignedEngineerId ? "assignedEngineerId-error" : undefined}
            >
              <option value="">선택 안 함</option>
              {eligibleEngineers.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
            {errors.assignedEngineerId && (
              <p id="assignedEngineerId-error" className={errorClass}>{errors.assignedEngineerId}</p>
            )}
          </div>

          <div>
            <label htmlFor="priority" className={labelClass}>우선순위</label>
            <select
              id="priority"
              className={inputClass}
              value={draft.priority}
              onChange={(e) => setField("priority", e.target.value as IntakeDraftData["priority"])}
            >
              {PRIORITY_CODES.map((p) => (
                <option key={p} value={p}>{uiText.priority[p]}</option>
              ))}
            </select>
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">일정</h2>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="receivedAt" className={labelClass}>인수일 *</label>
            <input
              id="receivedAt"
              type="date"
              // 연도를 네 자리로 묶는다(date-input-limits.ts) — 없으면 연도 칸이
              // 여섯 자리를 받아 월로 넘어가지 않는다. 이 화면의 날짜 칸 넷이
              // 모두 같은 값을 쓴다.
              max={DATE_INPUT_MAX}
              ref={(el) => {
                fieldRefs.current.receivedAt = el;
              }}
              className={inputClass}
              value={draft.receivedAt}
              onChange={(e) => handleReceivedAtChange(e.target.value)}
              aria-invalid={Boolean(errors.receivedAt)}
              aria-describedby={errors.receivedAt ? "receivedAt-error" : undefined}
            />
            {errors.receivedAt && <p id="receivedAt-error" className={errorClass}>{errors.receivedAt}</p>}
          </div>

          <div>
            <label htmlFor="customerRequestedDueDate" className={labelClass}>고객 요청 납기일</label>
            <input
              id="customerRequestedDueDate"
              type="date"
              max={DATE_INPUT_MAX}
              ref={(el) => {
                fieldRefs.current.customerRequestedDueDate = el;
              }}
              className={inputClass}
              value={draft.customerRequestedDueDate}
              onChange={(e) => setField("customerRequestedDueDate", e.target.value)}
              aria-invalid={Boolean(errors.customerRequestedDueDate)}
              aria-describedby={
                errors.customerRequestedDueDate ? "customerRequestedDueDate-error" : undefined
              }
            />
            {errors.customerRequestedDueDate && (
              <p id="customerRequestedDueDate-error" className={errorClass}>
                {errors.customerRequestedDueDate}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="internalTargetInspectionCompletionDate" className={labelClass}>
              사내 목표 검수 완료일
            </label>
            <input
              id="internalTargetInspectionCompletionDate"
              type="date"
              max={DATE_INPUT_MAX}
              ref={(el) => {
                fieldRefs.current.internalTargetInspectionCompletionDate = el;
              }}
              className={inputClass}
              value={draft.internalTargetInspectionCompletionDate}
              onChange={(e) => handleInternalTargetInspectionCompletionDateChange(e.target.value)}
              aria-invalid={Boolean(errors.internalTargetInspectionCompletionDate)}
              aria-describedby={
                errors.internalTargetInspectionCompletionDate
                  ? "internalTargetInspectionCompletionDate-error"
                  : undefined
              }
            />
            {errors.internalTargetInspectionCompletionDate && (
              <p id="internalTargetInspectionCompletionDate-error" className={errorClass}>
                {errors.internalTargetInspectionCompletionDate}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="internalTargetShipmentDate" className={labelClass}>사내 목표 완료일</label>
            <input
              id="internalTargetShipmentDate"
              type="date"
              max={DATE_INPUT_MAX}
              ref={(el) => {
                fieldRefs.current.internalTargetShipmentDate = el;
              }}
              className={inputClass}
              value={draft.internalTargetShipmentDate}
              onChange={(e) => setField("internalTargetShipmentDate", e.target.value)}
              aria-invalid={Boolean(errors.internalTargetShipmentDate)}
              aria-describedby={
                errors.internalTargetShipmentDate ? "internalTargetShipmentDate-error" : undefined
              }
            />
            {errors.internalTargetShipmentDate && (
              <p id="internalTargetShipmentDate-error" className={errorClass}>
                {errors.internalTargetShipmentDate}
              </p>
            )}
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">제품 정보</h2>
        <NameplateQrPicker
          fields={{
            modelName: draft.modelName,
            lotNumber: draft.lotNumber,
            serialNumber: draft.serialNumber,
          }}
          models={productModelNames}
          lookupBySerial={findProductBySerialAction}
          onFill={handleNameplateFill}
          disabled={isSubmitting}
        />
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="modelName" className={labelClass}>Model *</label>
            <input
              id="modelName"
              list="modelName-suggestions"
              autoComplete="off"
              ref={(el) => {
                fieldRefs.current.modelName = el;
              }}
              className={inputClass}
              placeholder="Model명을 입력하세요"
              value={draft.modelName}
              onChange={(e) => handleModelNameChange(e.target.value)}
              aria-invalid={Boolean(errors.modelName)}
              aria-describedby={errors.modelName ? "modelName-error" : "modelName-help"}
            />
            <datalist id="modelName-suggestions">
              {productModelSuggestions.map((m) => (
                <option key={m.id} value={m.name} />
              ))}
            </datalist>
            {errors.modelName && <p id="modelName-error" className={errorClass}>{errors.modelName}</p>}
            {!draft.productModelId && draft.modelName.trim() && (
              draft.productModelCreateNew ? (
                <p id="modelName-help" className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">
                  ✓ 새 Model &apos;{draft.modelName.trim()}&apos;로 등록됩니다.{" "}
                  <button
                    type="button"
                    onClick={() => updateDraft({ productModelCreateNew: false })}
                    className="underline"
                  >
                    취소
                  </button>
                </p>
              ) : canRegisterProductModel ? (
                <button
                  type="button"
                  id="modelName-help"
                  onClick={handleCreateNewProductModel}
                  className="mt-1 text-xs text-zinc-600 underline hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                >
                  새 모델로 등록: &apos;{draft.modelName.trim()}&apos;
                </button>
              ) : (
                <p id="modelName-help" className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  등록된 Model 중에서 선택해 주세요. 목록에 없다면 관리자에게 등록을 요청해 주세요.
                </p>
              )
            )}
          </div>
          <div>
            <label htmlFor="lotNumber" className={labelClass}>L/N *</label>
            <input
              id="lotNumber"
              ref={(el) => {
                fieldRefs.current.lotNumber = el;
              }}
              className={inputClass}
              value={draft.lotNumber}
              onChange={(e) => setField("lotNumber", e.target.value)}
              aria-invalid={Boolean(errors.lotNumber)}
              aria-describedby={errors.lotNumber ? "lotNumber-error" : undefined}
            />
            {errors.lotNumber && <p id="lotNumber-error" className={errorClass}>{errors.lotNumber}</p>}
          </div>
          <div>
            <label htmlFor="serialNumber" className={labelClass}>S/N *</label>
            <input
              id="serialNumber"
              ref={(el) => {
                fieldRefs.current.serialNumber = el;
              }}
              className={inputClass}
              value={draft.serialNumber}
              onChange={(e) => setField("serialNumber", e.target.value)}
              aria-invalid={Boolean(errors.serialNumber)}
              aria-describedby={errors.serialNumber ? "serialNumber-error" : undefined}
            />
            {errors.serialNumber && <p id="serialNumber-error" className={errorClass}>{errors.serialNumber}</p>}
          </div>
          {/* ── 이 장비의 과거 이력 (2026-12-04 사용자 요청) ──────────────────
              🔴 **S/N 칸 바로 아래**다. 접수를 끝내고 나서가 아니라 물건을 적는
              그 자리에서 보여야 「전에도 왔던 물건이네」가 접수에 반영된다.
              🔵 물음이 안 될 때는(품명·S/N 중 하나가 비었다) 아무것도 안 그린다 —
              구역 자체가 안 뜨므로 격자가 흔들리지 않는다. */}
          {productHistoryKey !== null && (
            <div className="sm:col-span-2">
              <ProductRepairHistoryPanel
                rows={productHistoryAnswered ? productHistory.rows : null}
                loading={!productHistoryAnswered}
              />
            </div>
          )}
          <div className="sm:col-span-2">
            <label htmlFor="accessoryList" className={labelClass}>동봉 액세서리</label>
            <input
              id="accessoryList"
              className={inputClass}
              value={draft.accessoryList}
              onChange={(e) => setField("accessoryList", e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="externalConditionSummary" className={labelClass}>외관 상태 요약</label>
            <textarea
              id="externalConditionSummary"
              rows={2}
              className={inputClass}
              value={draft.externalConditionSummary}
              onChange={(e) => setField("externalConditionSummary", e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="reasonForRemoval" className={labelClass}>탈거 사유</label>
            <input
              id="reasonForRemoval"
              className={inputClass}
              value={draft.reasonForRemoval}
              onChange={(e) => setField("reasonForRemoval", e.target.value)}
            />
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">고장 및 서비스 정보</h2>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="reportedSymptom" className={labelClass}>신고 증상</label>
            <textarea
              id="reportedSymptom"
              rows={2}
              className={inputClass}
              value={draft.reportedSymptom}
              onChange={(e) => setField("reportedSymptom", e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="notes" className={labelClass}>비고</label>
            <textarea
              id="notes"
              rows={2}
              className={inputClass}
              value={draft.notes}
              onChange={(e) => setField("notes", e.target.value)}
            />
          </div>
        </div>
      </section>

      {/*
        🔴 수리 의뢰서 — 선택이다. 안 붙이면 접수는 예전과 똑같이 돈다.
        위 REPAIR_REQUEST_EXTENSIONS 머리말에 이 칸의 규율 전부가 있다.
      */}
      <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">수리 의뢰서 (선택)</h2>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            id="repairRequestFile"
            ref={repairRequestInputRef}
            type="file"
            accept={REPAIR_REQUEST_ACCEPT}
            disabled={isSubmitting}
            onChange={(e) => handleRepairRequestPick(e.target.files?.[0] ?? null)}
            className="rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
            aria-invalid={Boolean(repairRequestError)}
            aria-describedby={repairRequestError ? "repairRequestFile-error" : "repairRequestFile-help"}
          />
          {repairRequestFile && (
            <button
              type="button"
              onClick={clearRepairRequestFile}
              disabled={isSubmitting}
              className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              파일 빼기
            </button>
          )}
        </div>
        {repairRequestError ? (
          <p id="repairRequestFile-error" className={errorClass}>
            {repairRequestError}
          </p>
        ) : (
          <p id="repairRequestFile-help" className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            붙이면 접수 알림 메일에 첨부되어 함께 나가고, 그 건의 연락서 폴더 안 「수리 의뢰서」 폴더에 저장됩니다.
            {" "}파일 한 장, {REPAIR_REQUEST_SIZE_LABEL} 까지입니다. ※ 이 파일은 [파일 관리] 목록에는 올라가지 않습니다.
          </p>
        )}
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">연락처 (선택)</h2>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="contactName" className={labelClass}>담당자 성함</label>
            <input
              id="contactName"
              className={inputClass}
              value={draft.contactName}
              onChange={(e) => setField("contactName", e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="contactPhone" className={labelClass}>연락처(전화)</label>
            <input
              id="contactPhone"
              className={inputClass}
              value={draft.contactPhone}
              onChange={(e) => setField("contactPhone", e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="contactEmail" className={labelClass}>연락처(이메일)</label>
            <input
              id="contactEmail"
              type="email"
              className={inputClass}
              value={draft.contactEmail}
              onChange={(e) => setField("contactEmail", e.target.value)}
            />
          </div>
        </div>
      </section>

      {submitError && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-400">
          {submitError}
        </p>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={isSubmitting}
          aria-busy={isSubmitting}
          className="rounded-md bg-primary-900 px-4 py-2 text-sm font-medium text-white hover:bg-primary-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-primary-50 dark:text-zinc-900 dark:hover:bg-primary-200"
        >
          {isSubmitting ? "저장 중..." : "A/S 접수 등록"}
        </button>
      </div>
    </form>
  );
}
