"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Check,
  CheckCircle2,
  ClipboardList,
  Coins,
  Copy,
  Eye,
  ImagePlus,
  Loader2,
  Lock,
  Megaphone,
  Plus,
  QrCode,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useAppStore } from "@/components/AppStoreProvider";
import {
  TurnstileWidget,
  verifyTurnstileClientToken,
} from "@/components/TurnstileWidget";
import { StudioModal } from "@/components/overlay/StudioModal";
import {
  QPayInvoicePanel,
  type QPayClientInvoice,
} from "@/components/advertise/QPayInvoicePanel";
import { formatMnt, formatPoints, POINTS_PER_MNT } from "@/lib/config";
import {
  AGE_GROUP_LABELS,
  OCCUPATION_LABELS,
  formatTargetAgeLabel,
  formatTargetOccupationLabel,
  parseTargetAges,
  parseTargetOccupations,
  toggleTargetAge,
  toggleTargetOccupation,
} from "@/lib/demographics";
import { compressAndHashImage } from "@/lib/imageCompress";
import { inspectTaskUrlSafety } from "@/lib/phishingGuard";
import { containsLinkOrDomain, inspectCampaignSafety } from "@/lib/privacyGuard";
import { sanitizeImageDataUrl } from "@/lib/url";
import type { AgeGroup, OccupationType, SurveyQuestion } from "@/lib/types";

function syncQuestionCorrectAnswers(
  q: SurveyQuestion,
  selectedIndices: number[]
): SurveyQuestion {
  if (q.type !== "single") {
    return { ...q, correctAnswer: undefined, correctAnswers: undefined };
  }
  const opts = q.options ?? [];
  const validIndices = Array.from(
    new Set(selectedIndices.filter((idx) => idx >= 0 && idx < opts.length))
  ).sort((a, b) => a - b);
  const values = Array.from(
    new Set(
      validIndices
        .map((idx) => opts[idx]?.trim() ?? "")
        .filter(Boolean)
    )
  );
  return {
    ...q,
    correctAnswers: values.length > 0 ? values : undefined,
    correctAnswer: values[0],
  };
}

function getDuplicateOptionSet(options?: string[]): Set<string> {
  const seen = new Set<string>();
  const dups = new Set<string>();
  for (const opt of options ?? []) {
    const norm = opt.trim().toLowerCase();
    if (!norm) continue;
    if (seen.has(norm)) dups.add(norm);
    seen.add(norm);
  }
  return dups;
}

type OrderType = "survey" | "banner";

const INITIAL_SURVEY_QUESTIONS: SurveyQuestion[] = [
  {
    id: "q_custom_1",
    prompt: "",
    type: "single",
    options: ["", ""],
  },
  {
    id: "q_custom_2",
    prompt: "",
    type: "text",
  },
];

const SURVEY_STARTER_TEMPLATES: Array<{
  id: string;
  label: string;
  title: string;
  desc: string;
  questions: SurveyQuestion[];
}> = [
  {
    id: "satisfaction",
    label: "Хэрэглэгчийн сэтгэл ханамж",
    title: "Үйлчилгээний чанар ба сэтгэл ханамжийн судалгаа",
    desc: "Хэрэглэгчийн туршлага болон сайжруулах саналыг тодорхойлох богино судалгаа.",
    questions: [
      {
        id: "tpl_sat_1",
        prompt: "Та манай үйлчилгээг нийтэд нь хэрхэн үнэлэх вэ?",
        type: "single",
        options: ["Маш сайн", "Сайн", "Дунд", "Сайжруулах шаардлагатай"],
      },
      {
        id: "tpl_sat_2",
        prompt: "Та ямар давтамжтай энэ төрлийн үйлчилгээ ашигладаг вэ?",
        type: "single",
        options: ["Өдөр бүр", "Долоо хоногт 1–3 удаа", "Сард 1–2 удаа", "Ховор"],
      },
      {
        id: "tpl_sat_3",
        prompt: "Танд хамгийн их таалагдсан болон сайжруулмаар зүйл юу вэ?",
        type: "text",
      },
    ],
  },
  {
    id: "product",
    label: "Бүтээгдэхүүн үнэлгээ",
    title: "Шинэ бүтээгдэхүүн ба үнийн хүлээлтийн судалгаа",
    desc: "Худалдан авалтын шийдвэр, үнийн босго болон сав баглаа боодлын судалгаа.",
    questions: [
      {
        id: "tpl_prd_1",
        prompt: "Шинэ бүтээгдэхүүн сонгохдоо та хамгийн түрүүнд юуг хардаг вэ?",
        type: "single",
        options: ["Үнэ боломжийн эсэх", "Чанар ба орц", "Дизайн ба харагдах байдал", "Хүмүүсийн сэтгэгдэл"],
      },
      {
        id: "tpl_prd_2",
        prompt: "Энэ ангиллын бүтээгдэхүүнд дунджаар хэдэн төгрөг зарцуулдаг вэ?",
        type: "single",
        options: ["15,000 ₮ хүртэл", "15,000–35,000 ₮", "35,000–70,000 ₮", "70,000 ₮-өөс дээш"],
      },
      {
        id: "tpl_prd_3",
        prompt: "Ямар шинэ амт эсвэл нэмэлт боломж байвал худалдан авах вэ?",
        type: "text",
      },
    ],
  },
  {
    id: "gaming",
    label: "Тоглоом / Медиа",
    title: "Монгол залуусын тоглоом ба дижитал контентын хэрэглээ",
    desc: "Гар утас, PC тоглоомын зуршил болон контент үзэлтийн судалгаа.",
    questions: [
      {
        id: "tpl_gam_1",
        prompt: "Та хамгийн их тоглодог төрөл аль нь вэ?",
        type: "single",
        options: ["MOBA / MLBB", "Battle Royale / PUBG", "Sandbox / Roblox", "Шүүтэр / Valorant"],
      },
      {
        id: "tpl_gam_2",
        prompt: "Долоо хоногт дунджаар хэдэн цаг тоглоом тоглодог вэ?",
        type: "single",
        options: ["3 цагаас бага", "3–7 цаг", "8–15 цаг", "15 цагаас их"],
      },
      {
        id: "tpl_gam_3",
        prompt: "Тоглоомын ямар эвент эсвэл урамшуулал танд хамгийн их сонирхолтой санагддаг вэ?",
        type: "text",
      },
    ],
  },
];

const PARTICIPANT_PRESETS = [10, 25, 50, 100, 200];

export default function AdvertisePage() {
  const {
    user,
    advertiserOrders,
    isAuthenticated,
    isAdminAuthenticated,
    isHydrated,
    hasCreatorAccess,
    myCreatorRequest,
    requestCreatorAccess,
    createAutomatedCampaign,
    confirmLocalOrderPaid,
    recordOrderEbarimtIssued,
  } = useAppStore();

  const canAccessBuilder = hasCreatorAccess || isAdminAuthenticated;

  const [reqOrgName, setReqOrgName] = useState("");
  const [reqContact, setReqContact] = useState("");
  const [reqPurpose, setReqPurpose] = useState("");
  const [reqSubmitting, setReqSubmitting] = useState(false);
  const [reqNotice, setReqNotice] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  const handleRequestCreatorAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    setReqNotice(null);
    setReqSubmitting(true);
    const res = await requestCreatorAccess({
      orgName: reqOrgName,
      contact: reqContact,
      purpose: reqPurpose,
    });
    setReqSubmitting(false);
    setReqNotice({ ok: res.ok, text: res.message });
    if (res.ok) {
      setReqOrgName("");
      setReqContact("");
      setReqPurpose("");
    }
  };

  const [packageType, setPackageType] = useState<OrderType>("survey");
  const [participantsCount, setParticipantsCount] = useState(20);
  const [orgName, setOrgName] = useState("");
  const [contact, setContact] = useState("");
  const [campaignTitle, setCampaignTitle] = useState("");
  const [campaignDesc, setCampaignDesc] = useState("");
  const [targetAgeGroup, setTargetAgeGroup] = useState<string>("all");
  const [targetOccupation, setTargetOccupation] = useState<string>("all");
  const [questions, setQuestions] = useState<SurveyQuestion[]>(
    INITIAL_SURVEY_QUESTIONS
  );
  const [correctIndicesByQId, setCorrectIndicesByQId] = useState<
    Record<string, number[]>
  >({});
  const [imageAuditLoadingByQId, setImageAuditLoadingByQId] = useState<
    Record<string, boolean>
  >({});
  const [imageErrorByQId, setImageErrorByQId] = useState<
    Record<string, string | null>
  >({});

  const [bannerDays, setBannerDays] = useState<1 | 3 | 7>(7);
  const [bannerBadge, setBannerBadge] = useState("Спонсор");
  const [bannerTitle, setBannerTitle] = useState("");
  const [bannerCta, setBannerCta] = useState("Үзэх");
  const [bannerTargetUrl, setBannerTargetUrl] = useState("/advertise");

  const [notes, setNotes] = useState("");
  const [closesAtLocal, setClosesAtLocal] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, string>>(
    {}
  );
  const [aiCaution, setAiCaution] = useState<{
    pendingMethod: "points_instant" | "invoice_auto";
    issues: string[];
    suggestionMn: string;
    engine: string;
  } | null>(null);
  const [aiChecking, setAiChecking] = useState(false);
  const [aiGate, setAiGate] = useState<{
    fingerprint: string;
    status: "safe" | "caution" | "blocked";
    riskScore: number;
    issues: string[];
    suggestionMn: string;
    engine: string;
    model?: string;
  } | null>(null);
  const [invoiceCode, setInvoiceCode] = useState<string | null>(null);
  const [qpayInvoice, setQpayInvoice] = useState<QPayClientInvoice | null>(
    null
  );
  const [qpayOrderId, setQpayOrderId] = useState<string | null>(null);
  const [qpayLoading, setQpayLoading] = useState(false);
  const [qpayError, setQpayError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  const perResponseMnt = useMemo(() => {
    if (packageType === "banner") return 0;
    return 350 + questions.length * 50;
  }, [packageType, questions.length]);

  const estimatedPriceMnt = useMemo(() => {
    if (packageType === "banner") {
      return bannerDays === 1 ? 6000 : bannerDays === 3 ? 15000 : 35000;
    }
    return participantsCount * perResponseMnt;
  }, [bannerDays, packageType, participantsCount, perResponseMnt]);

  const pointsCost = estimatedPriceMnt * POINTS_PER_MNT;
  const hasEnoughPoints = isAuthenticated && user.pointsBalance >= pointsCost;

  const myOrders = useMemo(
    () =>
      isAuthenticated
        ? advertiserOrders.filter((o) => o.creatorUserId === user.id)
        : [],
    [advertiserOrders, isAuthenticated, user.id]
  );

  // Live deterministic safety & zero-link inspection for instant UX feedback
  const liveCampaignAudit = useMemo(
    () =>
      inspectCampaignSafety({
        title: packageType === "banner" ? bannerTitle : campaignTitle,
        description: campaignDesc,
        instructions: notes,
        questions: packageType === "survey" ? questions : undefined,
      }),
    [bannerTitle, campaignDesc, campaignTitle, notes, packageType, questions]
  );

  const liveBannerUrlAudit = useMemo(
    () =>
      packageType === "banner"
        ? inspectTaskUrlSafety(bannerTargetUrl, { allowRelative: true })
        : { ok: true, risk: "safe" as const, reasons: [] },
    [bannerTargetUrl, packageType]
  );

  const questionsValidity = useMemo(() => {
    if (packageType === "banner") {
      return {
        ready: bannerTitle.trim().length >= 4 && liveBannerUrlAudit.ok,
        filledCount: 0,
      };
    }
    let readyCount = 0;
    let hasDuplicates = false;
    for (const q of questions) {
      if (q.type === "single" && getDuplicateOptionSet(q.options).size > 0) {
        hasDuplicates = true;
      }
      if (q.prompt.trim().length < 4) continue;
      if (q.type === "single") {
        const cleanOpts = (q.options ?? []).map((o) => o.trim()).filter(Boolean);
        if (cleanOpts.length < 2) continue;
        if (getDuplicateOptionSet(q.options).size > 0) continue;
      }
      readyCount += 1;
    }
    return {
      ready: readyCount === questions.length && questions.length >= 2,
      filledCount: readyCount,
      hasDuplicates,
    };
  }, [bannerTitle, liveBannerUrlAudit.ok, packageType, questions]);

  const aiFingerprint = useMemo(
    () =>
      JSON.stringify({
        packageType,
        title: (packageType === "banner" ? bannerTitle : campaignTitle).trim(),
        description: campaignDesc.trim(),
        notes: notes.trim(),
        externalUrl: packageType === "banner" ? bannerTargetUrl.trim() : "",
        questions:
          packageType === "survey"
            ? questions.map((q) => ({
                prompt: q.prompt.trim(),
                type: q.type,
                options: q.options?.map((o) => o.trim()) ?? [],
                imageSig: q.imageUrl
                  ? `${q.imageUrl.length}:${q.imageUrl.slice(-24)}`
                  : "",
              }))
            : [],
      }),
    [
      bannerTargetUrl,
      bannerTitle,
      campaignDesc,
      campaignTitle,
      notes,
      packageType,
      questions,
    ]
  );

  const isAiCurrent = Boolean(aiGate && aiGate.fingerprint === aiFingerprint);

  const addQuestion = () => {
    if (questions.length >= 20) return;
    setQuestions((prev) => [
      ...prev,
      {
        id: `q_custom_${Date.now()}_${prev.length + 1}`,
        prompt: "",
        type: "single",
        options: ["", ""],
      },
    ]);
  };

  const removeQuestion = (idx: number) => {
    if (questions.length <= 2) return;
    const removedId = questions[idx]?.id;
    setQuestions((prev) => prev.filter((_, i) => i !== idx));
    if (removedId) {
      setCorrectIndicesByQId((prev) => {
        const next = { ...prev };
        delete next[removedId];
        return next;
      });
      setImageErrorByQId((prev) => {
        const next = { ...prev };
        delete next[removedId];
        return next;
      });
    }
  };

  const moveQuestion = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= questions.length) return;
    setQuestions((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const duplicateQuestion = (idx: number) => {
    if (questions.length >= 20) return;
    const src = questions[idx];
    if (!src) return;
    const dupId = `q_dup_${Date.now()}_${idx}`;
    const srcIndices = correctIndicesByQId[src.id] ?? [];
    setQuestions((prev) => {
      const copy = [...prev];
      copy.splice(idx + 1, 0, {
        ...src,
        id: dupId,
        options: src.options ? [...src.options] : undefined,
        correctAnswers: src.correctAnswers ? [...src.correctAnswers] : undefined,
      });
      return copy;
    });
    if (srcIndices.length > 0) {
      setCorrectIndicesByQId((prev) => ({
        ...prev,
        [dupId]: [...srcIndices],
      }));
    }
  };

  const updateQuestion = (idx: number, patch: Partial<SurveyQuestion>) => {
    const target = questions[idx];
    if (!target) return;
    const currentIndices = correctIndicesByQId[target.id] ?? [];
    if (patch.type === "text" && currentIndices.length > 0) {
      setCorrectIndicesByQId((prev) => {
        const next = { ...prev };
        delete next[target.id];
        return next;
      });
    }
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== idx) return q;
        const merged = { ...q, ...patch };
        if (merged.type === "text") {
          merged.correctAnswer = undefined;
          merged.correctAnswers = undefined;
          return merged;
        }
        if (merged.type === "single" && (!merged.options || merged.options.length < 2)) {
          const existing = merged.options ?? [];
          merged.options = [...existing, "", ""].slice(0, Math.max(2, existing.length));
        }
        return syncQuestionCorrectAnswers(
          merged,
          patch.type === "text" ? [] : correctIndicesByQId[q.id] ?? []
        );
      })
    );
  };

  const updateQuestionOption = (qIdx: number, optIdx: number, val: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const nextOpts = [...(q.options ?? ["", ""])];
        nextOpts[optIdx] = val;
        const rawSelected = correctIndicesByQId[q.id] ?? [];
        return syncQuestionCorrectAnswers(
          { ...q, options: nextOpts },
          rawSelected
        );
      })
    );
  };

  const toggleCorrectAnswer = (qIdx: number, optIdx: number) => {
    const q = questions[qIdx];
    if (!q || q.type !== "single") return;
    const optVal = (q.options?.[optIdx] ?? "").trim();
    if (!optVal) return;

    const current = correctIndicesByQId[q.id] ?? [];
    const nextIndices = current.includes(optIdx)
      ? current.filter((idx) => idx !== optIdx)
      : [...current, optIdx].sort((a, b) => a - b);

    setCorrectIndicesByQId((prev) => ({
      ...prev,
      [q.id]: nextIndices,
    }));
    setQuestions((prev) =>
      prev.map((item, i) =>
        i === qIdx ? syncQuestionCorrectAnswers(item, nextIndices) : item
      )
    );
  };

  const addQuestionOption = (qIdx: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const nextOpts = [...(q.options ?? [])];
        if (nextOpts.length >= 8) return q;
        return { ...q, options: [...nextOpts, ""] };
      })
    );
  };

  const removeQuestionOption = (qIdx: number, optIdx: number) => {
    const targetQ = questions[qIdx];
    if (!targetQ) return;
    const currLen = targetQ.options?.length ?? 0;
    if (currLen <= 2) return;

    const currentIndices = correctIndicesByQId[targetQ.id] ?? [];
    const nextIndices = currentIndices
      .filter((idx) => idx !== optIdx)
      .map((idx) => (idx > optIdx ? idx - 1 : idx));

    setCorrectIndicesByQId((prev) => ({
      ...prev,
      [targetQ.id]: nextIndices,
    }));

    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const curr = [...(q.options ?? [])];
        if (curr.length <= 2) return q;
        curr.splice(optIdx, 1);
        return syncQuestionCorrectAnswers({ ...q, options: curr }, nextIndices);
      })
    );
  };

  const handleQuestionImageUpload = async (
    qIdx: number,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    const targetQ = questions[qIdx];
    if (!file || !targetQ) return;

    const qId = targetQ.id;
    setImageErrorByQId((prev) => ({ ...prev, [qId]: null }));
    setImageAuditLoadingByQId((prev) => ({ ...prev, [qId]: true }));

    try {
      const compressed = await compressAndHashImage(file);
      const resp = await fetch("/api/verify-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dataUrl: compressed.dataUrl,
          contextLabel: `Асуулт #${qIdx + 1}: ${targetQ.prompt.slice(0, 50) || "Зураг"}`,
        }),
      });
      const data = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        safe?: boolean;
        issues?: string[];
        reasonMn?: string;
      } | null;

      if (!resp.ok || !data?.safe) {
        updateQuestion(qIdx, { imageUrl: undefined });
        setImageErrorByQId((prev) => ({
          ...prev,
          [qId]:
            data?.reasonMn ||
            "Зургийн шалгалтаар хориотой эсвэл зохисгүй дүрслэл илэрсэн тул зураг цуцлагдлаа.",
        }));
        return;
      }

      updateQuestion(qIdx, { imageUrl: compressed.dataUrl });
      setImageErrorByQId((prev) => ({ ...prev, [qId]: null }));
    } catch (err) {
      updateQuestion(qIdx, { imageUrl: undefined });
      setImageErrorByQId((prev) => ({
        ...prev,
        [qId]:
          err instanceof Error
            ? err.message
            : "Зураг шалгах үед алдаа гарлаа. Дахин оролдоно уу.",
      }));
    } finally {
      setImageAuditLoadingByQId((prev) => ({ ...prev, [qId]: false }));
    }
  };

  const applyTemplate = (tpl: (typeof SURVEY_STARTER_TEMPLATES)[number]) => {
    setCampaignTitle(tpl.title);
    setCampaignDesc(tpl.desc);
    setCorrectIndicesByQId({});
    setImageErrorByQId({});
    setQuestions(
      tpl.questions.map((q, idx) => ({
        ...q,
        id: `${tpl.id}_${Date.now()}_${idx}`,
        options: q.options ? [...q.options] : undefined,
      }))
    );
    setNotice(null);
  };

  const resetQuestions = () => {
    setCampaignTitle("");
    setCampaignDesc("");
    setNotes("");
    setCorrectIndicesByQId({});
    setImageErrorByQId({});
    setQuestions(
      INITIAL_SURVEY_QUESTIONS.map((q, i) => ({
        ...q,
        id: `q_reset_${Date.now()}_${i}`,
        options: q.options ? [...q.options] : undefined,
      }))
    );
  };

  const openQPayForOrder = async (params: {
    orderId?: string;
    paymentRef: string;
    amountMnt: number;
    description: string;
  }) => {
    setQpayLoading(true);
    setQpayError(null);
    setQpayOrderId(params.orderId ?? null);
    try {
      const resp = await fetch("/api/qpay/invoice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentRef: params.paymentRef,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        invoice?: QPayClientInvoice;
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.invoice) {
        setQpayInvoice(null);
        setQpayError(
          data.error ??
            "QPay нэхэмжлэх үүсгэж чадсангүй. Гүйлгээний кодоор төлж болно."
        );
        return;
      }
      setQpayInvoice(data.invoice);
      setInvoiceCode(data.invoice.senderInvoiceNo);
    } catch {
      setQpayInvoice(null);
      setQpayError("QPay сервертэй холбогдож чадсангүй.");
    } finally {
      setQpayLoading(false);
    }
  };

  const runPrePaymentAiAudit = async (): Promise<{
    fingerprint: string;
    status: "safe" | "caution" | "blocked";
    riskScore: number;
    issues: string[];
    suggestionMn: string;
    engine: string;
    model?: string;
  } | null> => {
    setAiChecking(true);
    try {
      const modResp = await fetch("/api/verify-campaign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          packageType,
          title: packageType === "banner" ? bannerTitle : campaignTitle,
          description: campaignDesc,
          notes,
          externalUrl: packageType === "banner" ? bannerTargetUrl : undefined,
          questions:
            packageType === "survey"
              ? questions.map((q) => ({
                  prompt: q.prompt,
                  type: q.type,
                  options: q.options,
                  imageUrl: q.imageUrl,
                }))
              : undefined,
        }),
      });
      const mod = (await modResp.json().catch(() => null)) as {
        status?: "safe" | "caution" | "blocked";
        riskScore?: number;
        issues?: string[];
        suggestionMn?: string;
        engine?: string;
        model?: string;
      } | null;

      if (!mod || !mod.status) {
        return null;
      }

      const gateResult = {
        fingerprint: aiFingerprint,
        status: mod.status,
        riskScore: Number(mod.riskScore ?? 0),
        issues: Array.isArray(mod.issues) ? mod.issues : [],
        suggestionMn:
          mod.suggestionMn ||
          "Агуулга шалгалтаар зөвшөөрөгдлөө.",
        engine: mod.engine ?? "ai",
        model: mod.model,
      };
      setAiGate(gateResult);
      return gateResult;
    } catch {
      return null;
    } finally {
      setAiChecking(false);
    }
  };

  const handleLaunch = async (
    paymentMethod: "points_instant" | "invoice_auto",
    bypassCaution = false
  ) => {
    setNotice(null);
    if (!bypassCaution) {
      setAiCaution(null);
    }
    setInvoiceCode(null);
    setQpayInvoice(null);
    setQpayError(null);

    if (!isAuthenticated) {
      setNotice({
        ok: false,
        text: "Автомат захиалга өгөхийн тулд эхлээд бүртгэлээрээ нэвтэрнэ үү.",
      });
      return;
    }

    if (packageType === "survey" && questionsValidity.hasDuplicates) {
      setNotice({
        ok: false,
        text: "Нэг асуултын дотор ижил утгатай хариултын хувилбар давхцаж байна. Өөр ялгаатай утга оруулна уу.",
      });
      return;
    }

    if (!liveCampaignAudit.ok) {
      setNotice({
        ok: false,
        text:
          liveCampaignAudit.reason ??
          "Судалгааны асуултад холбоос эсвэл хувийн мэдээлэл оруулахыг хориглоно.",
      });
      return;
    }

    if (packageType === "banner" && !liveBannerUrlAudit.ok) {
      setNotice({
        ok: false,
        text:
          liveBannerUrlAudit.reasons[0] ??
          "Баннерын холбоос фишинг шалгалтад тэнцсэнгүй.",
      });
      return;
    }

    if (submitting) return;

    let closesAtIso: string | null = null;
    if (closesAtLocal.trim()) {
      const parsedDate = new Date(closesAtLocal);
      if (Number.isNaN(parsedDate.getTime()) || parsedDate.getTime() <= Date.now()) {
        setNotice({
          ok: false,
          text: "Хаах огноо нь ирээдүйн хүчинтэй огноо байх ёстой.",
        });
        return;
      }
      closesAtIso = parsedDate.toISOString();
    }

    setSubmitting(true);
    try {
      const guard = await verifyTurnstileClientToken(turnstileToken);
      if (!guard.ok) {
        setNotice({
          ok: false,
          text: guard.message ?? "Бот шалгалт амжилтгүй.",
        });
        return;
      }

      const gate =
        isAiCurrent && aiGate && aiGate.status !== "blocked"
          ? aiGate
          : await runPrePaymentAiAudit();

      if (!gate) {
        setNotice({
          ok: false,
          text: "Төлбөр төлөхөөс өмнөх агуулгын шалгалт хийгдэж чадсангүй. Дахин оролдоно уу.",
        });
        return;
      }

      if (gate.status === "blocked") {
        setNotice({
          ok: false,
          text:
            gate.suggestionMn ||
            "Агуулгын шалгалтаар хориотой холбоос, зураг, хувийн мэдээлэл эсвэл зохисгүй зүйл илэрсэн тул төлбөр хаагдлаа.",
        });
        return;
      }

      if (gate.status === "caution" && !bypassCaution) {
        setAiCaution({
          pendingMethod: paymentMethod,
          issues: gate.issues,
          suggestionMn:
            gate.suggestionMn ||
            "Хэрэглэгчийн хувийн мэдээлэлтэй ойр асуулт илэрсэн тул агуулгаа нягтална уу.",
          engine: gate.engine,
        });
        return;
      }
      setAiCaution(null);

      const titleForInvoice =
        (packageType === "banner" ? bannerTitle : campaignTitle).trim() ||
        orgName.trim() ||
        user.displayName;

      const res = await createAutomatedCampaign({
        packageType,
        paymentMethod,
        orgName: orgName || user.displayName,
        contact: contact || user.email || `@${user.username}`,
        title: packageType === "banner" ? bannerTitle : campaignTitle,
        description: campaignDesc,
        participantsCount,
        questions: packageType === "survey" ? questions : undefined,
        targetAgeGroup,
        targetOccupation,
        bannerDays: packageType === "banner" ? bannerDays : undefined,
        bannerConfig:
          packageType === "banner"
            ? {
                enabled: true,
                badge: bannerBadge,
                title: bannerTitle,
                ctaLabel: bannerCta,
                targetUrl: bannerTargetUrl,
              }
            : undefined,
        closesAt: closesAtIso,
        notes,
      });

      setNotice({ ok: res.ok, text: res.message });
      if (res.ok) {
        if (res.paymentRef) {
          setInvoiceCode(res.paymentRef);
          await openQPayForOrder({
            orderId: res.orderId,
            paymentRef: res.paymentRef,
            amountMnt: estimatedPriceMnt,
            description: `CANDYXEN: ${titleForInvoice}`,
          });
        }
        setCampaignTitle("");
        setCampaignDesc("");
        setNotes("");
      }
    } catch {
      setNotice({
        ok: false,
        text: "Захиалга илгээх явцад алдаа гарлаа. Дахин оролдоно уу.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const selectedAges = parseTargetAges(targetAgeGroup);
  const selectedOccs = parseTargetOccupations(targetOccupation);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Studio Top Bar — Obsidian 3D Radar Banner */}
      <header className="ink-card relative overflow-hidden p-5 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-2.5 max-w-xl">
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-text">
            Судалгаа захиалах
          </h1>
          <p className="text-xs sm:text-sm text-text-muted max-w-2xl leading-relaxed">
            Байгууллага, судлаач болон хувь хүмүүс зорилтот бүлгээсээ хурдан
            судалгаа авах боломжтой. Хувийн мэдээлэл болон гадны холбоос
            оруулахыг хориглоно.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto shrink-0">
          {isHydrated && isAuthenticated && canAccessBuilder && (
            <div className="inline-flex rounded-xl border border-border bg-surface-2 p-1 gap-1">
              <button
                type="button"
                onClick={() => setPackageType("survey")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 min-h-[38px] text-xs font-semibold cursor-pointer ${
                  packageType === "survey"
                    ? "bg-accent text-accent-fg shadow-xs"
                    : "text-text-muted hover:text-text"
                }`}
              >
                <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Судалгаа үүсгэх</span>
              </button>
              <button
                type="button"
                onClick={() => setPackageType("banner")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 min-h-[38px] text-xs font-semibold cursor-pointer ${
                  packageType === "banner"
                    ? "bg-accent text-accent-fg shadow-xs"
                    : "text-text-muted hover:text-text"
                }`}
              >
                <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Спонсор Баннер</span>
              </button>
            </div>
          )}

          {isHydrated && isAuthenticated && canAccessBuilder && (
            <Link
              href="/advertise/manage"
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3.5 min-h-[40px] text-xs font-semibold text-text hover:border-accent-border transition-colors"
            >
              <BarChart3 className="h-3.5 w-3.5 text-accent-text" aria-hidden="true" />
              <span className="tabular-nums">
                Миний судалгаанууд ({myOrders.length})
              </span>
            </Link>
          )}
        </div>
      </header>

      {!isHydrated ? (
        <div className="ink-card p-6 text-center text-xs text-text-muted">
          Ачаалж байна...
        </div>
      ) : !isAuthenticated ? (
        <div className="ink-card flex flex-wrap items-center justify-between gap-4 p-6 text-xs">
          <div className="space-y-1.5 max-w-xl">
            <p className="font-bold text-sm text-text flex items-center gap-1.5">
              <Lock className="h-4 w-4 text-accent-text" aria-hidden="true" />
              Захиалга өгөхийн тулд нэвтэрнэ үү
            </p>
            <p className="text-text-muted leading-relaxed">
              Судалгаа болон спонсор захиалга өгөх хүсэлт илгээхийн тулд эхлээд
              бүртгэлээрээ нэвтэрнэ үү. Зөвшөөрөл баталгаажсаны дараа үнийн
              мэдээлэл болон захиалга үүсгэх хэсэг нээгдэнэ.
            </p>
          </div>
          <Link
            href="/auth"
            className="ink-btn-primary min-h-[42px] rounded-full px-6 py-2 font-semibold"
          >
            Нэвтрэх / Бүртгүүлэх
          </Link>
        </div>
      ) : !canAccessBuilder ? (
        <section className="ink-card p-5 sm:p-7 max-w-2xl mx-auto space-y-5">
          {myCreatorRequest?.status === "pending" ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-text">
                  <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-base font-bold text-text">
                    Таны хүсэлт шалгагдаж байна
                  </h2>
                  <p className="text-xs text-text-muted leading-relaxed">
                    Таны хүсэлт илгээгдлээ. Админ шалгаж зөвшөөрмөгц судалгаа
                    үүсгэх болон үнийн мэдээлэл нээгдэнэ.
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-surface-2 p-4 space-y-2.5 text-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <span className="text-text-subtle">Байгууллага / Нэр</span>
                  <span className="font-semibold text-text">
                    {myCreatorRequest.orgName}
                  </span>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-t border-border/60 pt-2">
                  <span className="text-text-subtle">Холбоо барих</span>
                  <span className="font-semibold text-text">
                    {myCreatorRequest.contact}
                  </span>
                </div>
                <div className="space-y-1 border-t border-border/60 pt-2">
                  <span className="text-text-subtle block">
                    Судалгааны зорилго
                  </span>
                  <p className="text-text leading-relaxed">
                    {myCreatorRequest.purpose}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <form
              onSubmit={(e) => void handleRequestCreatorAccess(e)}
              className="space-y-4"
            >
              <div className="space-y-1.5">
                <h2 className="text-base sm:text-lg font-bold text-text">
                  Захиалга өгөх эрх хүсэх
                </h2>
                <p className="text-xs text-text-muted leading-relaxed">
                  Судалгаа болон спонсор баннер байршуулахын тулд эхлээд доорх
                  богино мэдээллийг бөглөж хүсэлт илгээнэ үү. Зөвшөөрөгдсөний
                  дараа үнийн мэдээлэл болон захиалга үүсгэх хэсэг шууд
                  нээгдэнэ.
                </p>
              </div>

              {myCreatorRequest?.status === "rejected" && (
                <div className="rounded-xl border border-danger/40 bg-danger/10 p-3.5 text-xs text-danger space-y-1">
                  <p className="font-bold">Өмнөх хүсэлт татгалзагдсан байна</p>
                  <p className="leading-relaxed">
                    {myCreatorRequest.reviewNote ||
                      "Мэдээллээ тодорхой болгон дахин хүсэлт илгээж болно."}
                  </p>
                </div>
              )}

              <div className="space-y-3.5">
                <div>
                  <label
                    htmlFor="req_org_name"
                    className="block text-xs font-semibold text-text mb-1"
                  >
                    Байгууллага эсвэл нэр
                  </label>
                  <input
                    id="req_org_name"
                    type="text"
                    required
                    value={reqOrgName}
                    onChange={(e) => setReqOrgName(e.target.value)}
                    placeholder="Жишээ нь: Номин Маркет эсвэл таны нэр"
                    className="ink-input w-full px-3.5 py-2.5 text-sm"
                  />
                </div>

                <div>
                  <label
                    htmlFor="req_contact"
                    className="block text-xs font-semibold text-text mb-1"
                  >
                    Холбоо барих утас эсвэл и-мэйл
                  </label>
                  <input
                    id="req_contact"
                    type="text"
                    required
                    value={reqContact}
                    onChange={(e) => setReqContact(e.target.value)}
                    placeholder="Утасны дугаар эсвэл и-мэйл хаяг"
                    className="ink-input w-full px-3.5 py-2.5 text-sm"
                  />
                </div>

                <div>
                  <label
                    htmlFor="req_purpose"
                    className="block text-xs font-semibold text-text mb-1"
                  >
                    Ямар чиглэлээр судалгаа авах вэ?
                  </label>
                  <textarea
                    id="req_purpose"
                    required
                    rows={3}
                    value={reqPurpose}
                    onChange={(e) => setReqPurpose(e.target.value)}
                    placeholder="Судалгааны сэдэв, зорилго болон хэнд зориулсан талаар товч бичнэ үү"
                    className="ink-input w-full px-3.5 py-2.5 text-sm resize-y"
                  />
                </div>
              </div>

              {reqNotice && (
                <div
                  role="status"
                  className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                    reqNotice.ok
                      ? "border-good/40 bg-good/10 text-good"
                      : "border-danger/40 bg-danger/10 text-danger"
                  }`}
                >
                  {reqNotice.text}
                </div>
              )}

              <button
                type="submit"
                disabled={reqSubmitting}
                className="ink-btn-primary min-h-[44px] w-full rounded-xl px-5 text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {reqSubmitting ? "Илгээж байна..." : "Хүсэлт илгээх"}
              </button>
            </form>
          )}
        </section>
      ) : (
        <div
          id="advertise-campaign-form"
          className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
        >
          {/* Left Studio Workspace (8 cols) */}
          <div className="lg:col-span-8 space-y-5">
            {packageType === "survey" ? (
              <>
                {/* 1. Core Metadata */}
                <section className="ink-card p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                    <h2 className="text-sm font-bold text-text">
                      1. Судалгааны үндсэн мэдээлэл
                    </h2>
                    {liveCampaignAudit.ok ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-good/15 px-2.5 py-0.5 text-[11px] font-semibold text-good">
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Дүрэмд нийцсэн
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-danger/15 px-2.5 py-0.5 text-[11px] font-semibold text-danger">
                        <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                        Хориотой агуулга илэрсэн
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-text mb-1">
                        Байгууллага / Судлаачийн нэр
                      </label>
                      <input
                        type="text"
                        value={orgName}
                        onChange={(e) => setOrgName(e.target.value)}
                        placeholder={user.displayName}
                        className="ink-input w-full px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-text mb-1">
                        Холбоо барих (Утас / И-мэйл)
                      </label>
                      <input
                        type="text"
                        value={contact}
                        onChange={(e) => setContact(e.target.value)}
                        placeholder={user.email || "name@company.mn"}
                        className="ink-input w-full px-3.5 py-2.5 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-text mb-1">
                      Судалгааны гарчиг
                    </label>
                    <input
                      type="text"
                      value={campaignTitle}
                      onChange={(e) => setCampaignTitle(e.target.value)}
                      placeholder="Жишээ: Монголын залуусын финтек хэрэглээний судалгаа"
                      className="ink-input w-full px-3.5 py-2.5 text-sm"
                    />
                    {containsLinkOrDomain(campaignTitle).matched && (
                      <p className="mt-1 text-[11px] font-semibold text-danger">
                        Гарчиг дотор вэб холбоос (линк, домэйн) оруулах хориотой.
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-text mb-1">
                      Зорилго ба товч тайлбар
                    </label>
                    <textarea
                      rows={2}
                      value={campaignDesc}
                      onChange={(e) => setCampaignDesc(e.target.value)}
                      placeholder="Судалгаа юуны тухай болон оролцогчид хэрхэн хариулахыг бичнэ үү..."
                      className="ink-input w-full px-3.5 py-2.5 text-sm"
                    />
                    {containsLinkOrDomain(campaignDesc).matched && (
                      <p className="mt-1 text-[11px] font-semibold text-danger">
                        Тайлбар дотор вэб холбоос (линк, домэйн) оруулах хориотой.
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-text mb-1">
                        Оролцогчийн нэмэлт заавар (сонголтоор)
                      </label>
                      <input
                        type="text"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Жишээ: Өөрийн бодит туршлагад тулгуурлан хариулна уу"
                        className="ink-input w-full px-3.5 py-2.5 text-xs"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="studio_closes_at"
                        className="block text-xs font-semibold text-text mb-1"
                      >
                        Автоматаар хаах огноо (сонголтоор)
                      </label>
                      <input
                        id="studio_closes_at"
                        type="datetime-local"
                        value={closesAtLocal}
                        onChange={(e) => setClosesAtLocal(e.target.value)}
                        className="ink-input w-full px-3.5 py-2 text-xs font-mono"
                      />
                    </div>
                  </div>
                </section>

                {/* 2. Target Audience Multi-Select */}
                <section className="ink-card p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-border pb-3">
                    <h2 className="text-sm font-bold text-text">
                      2. Зорилтот бүлэг (Олон сонголттой)
                    </h2>
                    <span className="text-[11px] text-text-muted">
                      {targetAgeGroup === "all" && targetOccupation === "all"
                        ? "Бүх хэрэглэгчдэд нээлттэй"
                        : `${formatTargetAgeLabel(targetAgeGroup) ?? "Бүх нас"} · ${formatTargetOccupationLabel(targetOccupation) ?? "Бүх ангилал"}`}
                    </span>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <p className="text-[11px] font-semibold text-text-muted mb-1.5">
                        Насны бүлэг
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setTargetAgeGroup("all")}
                          className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                            targetAgeGroup === "all"
                              ? "bg-accent text-accent-fg"
                              : "border border-border bg-surface-2 text-text-muted hover:text-text"
                          }`}
                        >
                          Бүх насны хэрэглэгч
                        </button>
                        {(Object.keys(AGE_GROUP_LABELS) as AgeGroup[]).map(
                          (ageKey) => {
                            const active = selectedAges.includes(ageKey);
                            return (
                              <button
                                key={ageKey}
                                type="button"
                                onClick={() =>
                                  setTargetAgeGroup(
                                    toggleTargetAge(targetAgeGroup, ageKey)
                                  )
                                }
                                className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                                  active
                                    ? "border border-border-strong bg-surface-2 text-text"
                                    : "border border-border bg-surface-2 text-text-muted hover:text-text"
                                }`}
                              >
                                {AGE_GROUP_LABELS[ageKey]}
                              </button>
                            );
                          }
                        )}
                      </div>
                    </div>

                    <div>
                      <p className="text-[11px] font-semibold text-text-muted mb-1.5">
                        Ажил / Сургалтын ангилал
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setTargetOccupation("all")}
                          className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                            targetOccupation === "all"
                              ? "bg-accent text-accent-fg"
                              : "border border-border bg-surface-2 text-text-muted hover:text-text"
                          }`}
                        >
                          Бүх ангилал
                        </button>
                        {(
                          Object.keys(OCCUPATION_LABELS) as OccupationType[]
                        ).map((occKey) => {
                          const active = selectedOccs.includes(occKey);
                          return (
                            <button
                              key={occKey}
                              type="button"
                              onClick={() =>
                                setTargetOccupation(
                                  toggleTargetOccupation(
                                    targetOccupation,
                                    occKey
                                  )
                                )
                              }
                              className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                                active
                                  ? "border border-border-strong bg-surface-2 text-text"
                                  : "border border-border bg-surface-2 text-text-muted hover:text-text"
                              }`}
                            >
                              {OCCUPATION_LABELS[occKey]}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </section>

                {/* 3. Visual Question Builder Studio */}
                <section className="ink-card p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-3">
                    <div>
                      <h2 className="text-sm font-bold text-text">
                        3. Асуултууд ({questions.length}/20)
                      </h2>
                      <p className="text-[11px] text-text-muted">
                        Асуулт болон хариултын хувилбар дотор{" "}
                        <strong className="text-text">линк/URL</strong> эсвэл
                        хувийн мэдээлэл (РД, утас, данс) оруулах хориотой.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={resetQuestions}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-2 px-2.5 py-1 text-[11px] font-semibold text-text-muted hover:text-text cursor-pointer self-start"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      <span>Цэвэрлэх</span>
                    </button>
                  </div>

                  {/* Quick Starter Templates */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-text-subtle mr-1">
                      Бэлэн загвар:
                    </span>
                    {SURVEY_STARTER_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => applyTemplate(tpl)}
                        className="rounded-full border border-border bg-surface-2 px-3 py-1 text-[11px] font-semibold text-text-muted hover:border-accent-border hover:text-accent-text transition-colors cursor-pointer"
                      >
                        + {tpl.label}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-3.5">
                    {questions.map((q, qIdx) => {
                      const qPromptLink = containsLinkOrDomain(q.prompt);
                      const qMatchIssue = liveCampaignAudit.matchedQuestions.find(
                        (m) => m.index === qIdx
                      );
                      const hasQuestionIssue =
                        qPromptLink.matched || Boolean(qMatchIssue);

                      return (
                        <article
                          key={q.id}
                          className={`rounded-2xl border p-4 space-y-3 transition-colors ${
                            hasQuestionIssue
                              ? "border-danger/60 bg-danger/5"
                              : "border-border bg-surface-2"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="inline-flex h-6 min-w-[28px] items-center justify-center rounded-md bg-accent-soft px-1.5 font-mono text-[11px] font-bold text-accent-text">
                                {String(qIdx + 1).padStart(2, "0")}
                              </span>
                              <div className="inline-flex rounded-lg border border-border bg-surface p-0.5 text-[11px] font-semibold">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateQuestion(qIdx, { type: "single" })
                                  }
                                  className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                                    q.type === "single"
                                      ? "bg-accent text-accent-fg"
                                      : "text-text-muted hover:text-text"
                                  }`}
                                >
                                  Сонголттой
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateQuestion(qIdx, { type: "text" })
                                  }
                                  className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                                    q.type === "text"
                                      ? "bg-accent text-accent-fg"
                                      : "text-text-muted hover:text-text"
                                  }`}
                                >
                                  Нээлттэй
                                </button>
                              </div>
                              {q.type === "single" &&
                                (q.correctAnswers?.length ?? 0) > 0 && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-good/15 px-2 py-0.5 text-[10px] font-bold text-good">
                                    <Check className="h-3 w-3" />
                                    {(q.correctAnswers?.length ?? 0) > 1
                                      ? `Зөв хариулттай (${q.correctAnswers?.length})`
                                      : "Зөв хариулттай"}
                                  </span>
                                )}
                            </div>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                title="Дээш зөөх"
                                aria-label="Асуулт дээш зөөх"
                                disabled={qIdx === 0}
                                onClick={() => moveQuestion(qIdx, -1)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-surface text-text-muted hover:text-text disabled:opacity-35 cursor-pointer"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                title="Доош зөөх"
                                aria-label="Асуулт доош зөөх"
                                disabled={qIdx === questions.length - 1}
                                onClick={() => moveQuestion(qIdx, 1)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-surface text-text-muted hover:text-text disabled:opacity-35 cursor-pointer"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                title="Хувилах"
                                aria-label="Асуулт хувилах"
                                disabled={questions.length >= 20}
                                onClick={() => duplicateQuestion(qIdx)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-surface text-text-muted hover:text-text disabled:opacity-35 cursor-pointer"
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </button>
                              {questions.length > 2 && (
                                <button
                                  type="button"
                                  title="Устгах"
                                  aria-label="Асуулт устгах"
                                  onClick={() => removeQuestion(qIdx)}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-danger/40 bg-surface text-danger hover:bg-danger/10 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          <input
                            type="text"
                            value={q.prompt}
                            onChange={(e) =>
                              updateQuestion(qIdx, { prompt: e.target.value })
                            }
                            placeholder={`Асуулт #${qIdx + 1}-ээ бичнэ үү...`}
                            className="ink-input w-full px-3.5 py-2.5 text-sm"
                          />

                          {/* Optional Question Image + Instant AI Moderation */}
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <input
                                  id={`q-img-input-${q.id}`}
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp"
                                  className="hidden"
                                  onChange={(e) =>
                                    void handleQuestionImageUpload(qIdx, e)
                                  }
                                />
                                <label
                                  htmlFor={`q-img-input-${q.id}`}
                                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                                    imageAuditLoadingByQId[q.id]
                                      ? "border-border-strong bg-surface-2 text-text pointer-events-none"
                                      : "border-border bg-surface text-text-muted hover:border-accent-border hover:text-accent-text"
                                  }`}
                                >
                                  {imageAuditLoadingByQId[q.id] ? (
                                    <>
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      <span>Зургийг шалгаж байна…</span>
                                    </>
                                  ) : (
                                    <>
                                      <ImagePlus className="h-3.5 w-3.5" />
                                      <span>
                                        {q.imageUrl
                                          ? "Зураг солих"
                                          : "Зураг нэмэх"}
                                      </span>
                                    </>
                                  )}
                                </label>
                                {q.imageUrl && !imageAuditLoadingByQId[q.id] && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-good/15 px-2 py-0.5 text-[10px] font-bold text-good">
                                    <ShieldCheck className="h-3 w-3" />
                                    Зураг зөвшөөрөгдлөө
                                  </span>
                                )}
                              </div>
                              {q.imageUrl && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateQuestion(qIdx, { imageUrl: undefined })
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-danger/35 px-2 py-1 text-[10px] font-semibold text-danger hover:bg-danger/10 cursor-pointer"
                                >
                                  <X className="h-3 w-3" />
                                  <span>Зураг устгах</span>
                                </button>
                              )}
                            </div>

                            {imageErrorByQId[q.id] && (
                              <div className="flex items-start gap-2 rounded-lg border border-danger/45 bg-danger/10 px-3 py-2 text-[11px] font-semibold text-danger">
                                <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                <span>{imageErrorByQId[q.id]}</span>
                              </div>
                            )}

                            {sanitizeImageDataUrl(q.imageUrl) && (
                              <div className="overflow-hidden rounded-xl border border-border bg-surface p-2">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={sanitizeImageDataUrl(q.imageUrl)}
                                  alt={`Асуулт #${qIdx + 1}-ийн хавсралт зураг`}
                                  className="max-h-44 rounded-lg object-contain"
                                />
                              </div>
                            )}
                          </div>

                          {hasQuestionIssue && (
                            <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-[11px] font-semibold text-danger">
                              <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                              <span>
                                {qPromptLink.matched
                                  ? `Вэб холбоос («${qPromptLink.sample}») илэрлээ. Судалгааны асуултад линк оруулах хориотой.`
                                  : qMatchIssue?.issue ||
                                    "Хориотой агуулга эсвэл хувийн мэдээлэл илэрлээ."}
                              </span>
                            </div>
                          )}

                          {q.type === "single" ? (
                            <div className="space-y-2 pl-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-[11px] font-semibold text-text-muted">
                                  Хариултын хувилбарууд (дор хаяж 2):
                                </p>
                                <span className="text-[10px] text-text-subtle">
                                  Шалгалт/сорил бол 1 эсвэл хэд хэдэн зөв
                                  хариултыг{" "}
                                  <strong className="text-good">✓ Зөв</strong>{" "}
                                  гэж тэмдэглэж болно
                                </span>
                              </div>
                              {getDuplicateOptionSet(q.options).size > 0 && (
                                <p className="text-[11px] font-semibold text-danger">
                                  Ижил утгатай хариултын хувилбар давхцаж байна —
                                  ялгах утга оруулна уу.
                                </p>
                              )}
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {(q.options ?? ["", ""]).map((opt, optIdx) => {
                                  const optHasLink =
                                    containsLinkOrDomain(opt).matched;
                                  const selectedIndices =
                                    correctIndicesByQId[q.id] ?? [];
                                  const isMarkedCorrect =
                                    Boolean(opt.trim()) &&
                                    selectedIndices.includes(optIdx);
                                  return (
                                    <div
                                      key={`${q.id}-opt-${optIdx}`}
                                      className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 bg-surface ${
                                        optHasLink
                                          ? "border-danger"
                                          : isMarkedCorrect
                                            ? "border-good/60 bg-good/5"
                                            : "border-border focus-within:border-accent-border"
                                      }`}
                                    >
                                      <span className="font-mono text-[10px] font-bold text-text-subtle w-4 shrink-0">
                                        {optIdx + 1}.
                                      </span>
                                      <input
                                        type="text"
                                        value={opt}
                                        onChange={(e) =>
                                          updateQuestionOption(
                                            qIdx,
                                            optIdx,
                                            e.target.value
                                          )
                                        }
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter") {
                                            e.preventDefault();
                                            if (
                                              optIdx ===
                                              (q.options?.length ?? 2) - 1
                                            ) {
                                              addQuestionOption(qIdx);
                                            }
                                          }
                                        }}
                                        placeholder={`Хувилбар ${optIdx + 1}`}
                                        className="w-full bg-transparent text-xs text-text placeholder:text-text-subtle focus:outline-none"
                                      />
                                      <button
                                        type="button"
                                        disabled={!opt.trim()}
                                        title="Зөв хариулт болгож тэмдэглэх (1 эсвэл хэд хэдэн зөв сонгож болно)"
                                        aria-pressed={isMarkedCorrect}
                                        onClick={() =>
                                          toggleCorrectAnswer(qIdx, optIdx)
                                        }
                                        className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-bold transition-colors shrink-0 cursor-pointer disabled:opacity-35 ${
                                          isMarkedCorrect
                                            ? "bg-good text-white"
                                            : "border border-border bg-surface-2 text-text-muted hover:text-good hover:border-good/40"
                                        }`}
                                      >
                                        <Check className="h-2.5 w-2.5" />
                                        <span>Зөв</span>
                                      </button>
                                      {(q.options?.length ?? 2) > 2 && (
                                        <button
                                          type="button"
                                          aria-label="Хувилбар устгах"
                                          onClick={() =>
                                            removeQuestionOption(qIdx, optIdx)
                                          }
                                          className="inline-flex h-5 w-5 items-center justify-center rounded text-text-muted hover:text-danger cursor-pointer shrink-0"
                                        >
                                          <X className="h-3 w-3" />
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                              {(q.options?.length ?? 2) < 8 && (
                                <button
                                  type="button"
                                  onClick={() => addQuestionOption(qIdx)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-dashed border-border-strong px-2.5 py-1 text-[11px] font-semibold text-accent-text hover:bg-accent-soft/40 cursor-pointer"
                                >
                                  <Plus className="h-3 w-3" />
                                  <span>Хувилбар нэмэх</span>
                                </button>
                              )}
                            </div>
                          ) : (
                            <p className="text-[11px] text-text-muted rounded-lg border border-dashed border-border px-3 py-2">
                              Оролцогч өөрийн үгээр бичнэ. Утга уялдаа болон
                              хуулалтыг автоматаар шалгана.
                            </p>
                          )}
                        </article>
                      );
                    })}
                  </div>

                  {questions.length < 20 && (
                    <button
                      type="button"
                      onClick={addQuestion}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-accent-border bg-accent-soft/30 py-3 text-xs font-bold text-accent-text hover:bg-accent-soft/60 transition-colors cursor-pointer"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>
                        Шинэ асуулт нэмэх ({questions.length}/20 · +50 ₮ / хүн)
                      </span>
                    </button>
                  )}
                </section>
              </>
            ) : (
              /* Sponsor Banner Studio */
              <section className="ink-card p-5 space-y-5">
                <div className="border-b border-border pb-3">
                  <h2 className="text-sm font-bold text-text">
                    Нүүр хуудасны Спонсор Баннер
                  </h2>
                  <p className="text-[11px] text-text-muted mt-0.5">
                    Таны брэнд болон онцлох мэдээлэл зөвхөн Нүүр (/) хуудсаны
                    дээд туузанд харагдана.
                  </p>
                </div>

                {/* Live Ribbon Preview */}
                <div className="rounded-xl border border-accent-border bg-surface-2 p-3.5 space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-text-subtle">
                    Шууд харагдах загвар
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent-border/70 bg-surface px-4 py-2.5 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="rounded-md bg-accent px-2 py-0.5 text-[10px] font-bold text-accent-fg shrink-0">
                        {bannerBadge.trim() || "Спонсор"}
                      </span>
                      <span className="font-medium text-text truncate">
                        {bannerTitle.trim() ||
                          "Энд таны сурталчилгааны гол мессеж харагдана"}
                      </span>
                    </div>
                    <span className="rounded-lg bg-accent-soft px-3 py-1 text-[11px] font-bold text-accent-text shrink-0">
                      {bannerCta.trim() || "Үзэх"} →
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-text mb-1">
                      Байгууллага / Брэнд
                    </label>
                    <input
                      type="text"
                      value={orgName}
                      onChange={(e) => setOrgName(e.target.value)}
                      placeholder={user.displayName}
                      className="ink-input w-full px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-text mb-1">
                      Холбоо барих
                    </label>
                    <input
                      type="text"
                      value={contact}
                      onChange={(e) => setContact(e.target.value)}
                      placeholder={user.email || "name@company.mn"}
                      className="ink-input w-full px-3.5 py-2.5 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-text mb-1">
                    Байршуулах хугацаа
                  </label>
                  <div className="grid grid-cols-3 gap-2.5">
                    {(
                      [
                        { days: 1 as const, price: 6000 },
                        { days: 3 as const, price: 15000 },
                        { days: 7 as const, price: 35000 },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.days}
                        type="button"
                        onClick={() => setBannerDays(opt.days)}
                        className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                          bannerDays === opt.days
                            ? "border-accent-border bg-accent-soft"
                            : "border-border bg-surface-2 hover:border-border-strong"
                        }`}
                      >
                        <p className="text-xs font-bold text-text">
                          {opt.days} хоног
                        </p>
                        <p className="font-mono text-xs font-bold text-accent-text mt-0.5 tabular-nums">
                          {formatMnt(opt.price)}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-text mb-1">
                      Шошго (Badge)
                    </label>
                    <input
                      type="text"
                      value={bannerBadge}
                      onChange={(e) => setBannerBadge(e.target.value)}
                      placeholder="Спонсор"
                      className="ink-input w-full px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-text mb-1">
                      Товчны текст
                    </label>
                    <input
                      type="text"
                      value={bannerCta}
                      onChange={(e) => setBannerCta(e.target.value)}
                      placeholder="Дэлгэрэнгүй"
                      className="ink-input w-full px-3.5 py-2.5 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-text mb-1">
                    Баннерын үндсэн текст
                  </label>
                  <input
                    type="text"
                    value={bannerTitle}
                    onChange={(e) => setBannerTitle(e.target.value)}
                    placeholder="Жишээ: Шинэ үйлчилгээ нээгдлээ — эхний 100 хэрэглэгчид бэлэгтэй"
                    className="ink-input w-full px-3.5 py-2.5 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-text mb-1">
                    Дарахад нээгдэх холбоос (HTTPS эсвэл /зам)
                  </label>
                  <input
                    type="text"
                    value={bannerTargetUrl}
                    onChange={(e) => setBannerTargetUrl(e.target.value)}
                    placeholder="https://example.mn эсвэл /advertise"
                    className="ink-input w-full px-3.5 py-2.5 text-sm font-mono"
                  />
                  {!liveBannerUrlAudit.ok && (
                    <p className="mt-1 text-[11px] font-semibold text-danger">
                      {liveBannerUrlAudit.reasons[0]}
                    </p>
                  )}
                </div>
              </section>
            )}
          </div>

          {/* Right Sticky Checkout & Live Pricing Dock (4 cols) */}
          <aside className="lg:col-span-4 lg:sticky lg:top-20 space-y-4">
            <div className="ink-card p-5 space-y-4">
              <h2 className="text-sm font-bold text-text border-b border-border pb-3">
                Төсөв ба Төлбөрийн хураангуй
              </h2>

              {packageType === "survey" && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-text">
                      Оролцогчийн тоо
                    </span>
                    <span className="font-mono font-bold text-accent-text tabular-nums">
                      {participantsCount} хүн
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Оролцогчийн тоо"
                    min={5}
                    max={300}
                    step={5}
                    value={participantsCount}
                    onChange={(e) =>
                      setParticipantsCount(Number(e.target.value))
                    }
                    className="w-full accent-accent cursor-pointer"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {PARTICIPANT_PRESETS.map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setParticipantsCount(n)}
                        className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-bold transition-colors cursor-pointer tabular-nums ${
                          participantsCount === n
                            ? "bg-accent text-accent-fg"
                            : "border border-border bg-surface-2 text-text-muted hover:text-text"
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-border bg-surface-2 p-3.5 space-y-2 text-xs tabular-nums">
                {packageType === "survey" ? (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="text-text-muted">Асуултын тоо</span>
                      <span className="font-mono font-bold text-text">
                        {questions.length} асуулт
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-text-muted">1 оролцогчийн үнэ</span>
                      <span className="font-mono font-bold text-text">
                        {formatMnt(perResponseMnt)}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="flex items-center justify-between">
                    <span className="text-text-muted">Баннерын хугацаа</span>
                    <span className="font-mono font-bold text-text">
                      {bannerDays} хоног
                    </span>
                  </div>
                )}

                <div className="border-t border-border pt-2 flex items-baseline justify-between">
                  <span className="font-bold text-text">Нийт дүн</span>
                  <div className="text-right">
                    <p className="font-mono text-lg font-extrabold text-accent-text">
                      {formatMnt(estimatedPriceMnt)}
                    </p>
                    <p className="font-mono text-[11px] text-text-muted">
                      эсвэл {formatPoints(pointsCost)} оноо
                    </p>
                  </div>
                </div>
              </div>

              {/* Readiness Checklist */}
              <div className="space-y-1.5 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <Check
                    className={`h-3.5 w-3.5 shrink-0 ${
                      (packageType === "banner" ? bannerTitle : campaignTitle)
                        .trim().length >= 4
                        ? "text-good"
                        : "text-text-subtle"
                    }`}
                  />
                  <span className="text-text-muted">
                    Гарчиг болон тайлбар бөглөгдсөн
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Check
                    className={`h-3.5 w-3.5 shrink-0 ${
                      questionsValidity.ready ? "text-good" : "text-text-subtle"
                    }`}
                  />
                  <span className="text-text-muted">
                    {packageType === "survey"
                      ? `Асуултууд бүрэн (${questionsValidity.filledCount}/${questions.length})`
                      : "Баннерын текст & URL бэлэн"}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Check
                    className={`h-3.5 w-3.5 shrink-0 ${
                      liveCampaignAudit.ok && liveBannerUrlAudit.ok
                        ? "text-good"
                        : "text-danger"
                    }`}
                  />
                  <span
                    className={
                      liveCampaignAudit.ok && liveBannerUrlAudit.ok
                        ? "text-text-muted"
                        : "text-danger font-semibold"
                    }
                  >
                    Дүрэмд нийцсэн
                  </span>
                </div>
              </div>

              <TurnstileWidget onToken={setTurnstileToken} />

              {/* Pre-Payment Google AI Verification Gate */}
              <div
                className={`rounded-xl border p-3 text-xs space-y-2 ${
                  isAiCurrent && aiGate?.status === "safe"
                    ? "border-good/40 bg-good/8"
                    : isAiCurrent && aiGate?.status === "blocked"
                      ? "border-danger/45 bg-danger/10"
                      : isAiCurrent && aiGate?.status === "caution"
                        ? "border-gold/45 bg-gold/10"
                        : "border-border bg-surface-2"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-bold text-text">
                    <Sparkles
                      className="h-3.5 w-3.5 text-accent-text shrink-0"
                      aria-hidden="true"
                    />
                    <span>Агуулга шалгах</span>
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      aiChecking
                        ? "bg-accent-soft text-accent-text"
                        : isAiCurrent && aiGate?.status === "safe"
                          ? "bg-good/15 text-good"
                          : isAiCurrent && aiGate?.status === "blocked"
                            ? "bg-danger/15 text-danger"
                            : isAiCurrent && aiGate?.status === "caution"
                              ? "bg-gold/15 text-gold"
                              : "bg-surface text-text-muted border border-border"
                    }`}
                  >
                    {aiChecking
                      ? "Шалгаж байна…"
                      : isAiCurrent && aiGate?.status === "safe"
                        ? "Зөвшөөрөгдсөн ✓"
                        : isAiCurrent && aiGate?.status === "blocked"
                          ? "Хориглогдсон"
                          : isAiCurrent && aiGate?.status === "caution"
                            ? "Анхааруулга"
                            : "Шалгаагүй"}
                  </span>
                </div>
                <p className="text-[11px] text-text-muted leading-relaxed">
                  {isAiCurrent && aiGate
                    ? aiGate.suggestionMn
                    : "Төлбөр төлөхөөс өмнө асуулт болон зургууд манай аюулгүй байдлын шаардлагад нийцэж байгааг нэг удаа шалгана."}
                </p>
                <button
                  type="button"
                  disabled={aiChecking || submitting}
                  onClick={() => void runPrePaymentAiAudit()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-[11px] font-semibold text-text hover:border-accent-border hover:text-accent-text disabled:opacity-50 cursor-pointer"
                >
                  {aiChecking ? (
                    <>
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>Шалгаж байна…</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="h-3 w-3 text-accent-text" />
                      <span>Асуултуудаа шалгах</span>
                    </>
                  )}
                </button>
              </div>

              <div className="space-y-2 pt-1">
                {packageType === "survey" && (
                  <button
                    type="button"
                    onClick={() => setPreviewOpen(true)}
                    className="ink-btn-secondary w-full gap-1.5 rounded-xl px-4 min-h-[40px] text-xs font-semibold cursor-pointer"
                  >
                    <Eye
                      className="h-4 w-4 text-accent-text"
                      aria-hidden="true"
                    />
                    <span>Оролцогчийн харагдцыг урьдчилан харах</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={submitting || aiChecking}
                  onClick={() => void handleLaunch("invoice_auto")}
                  className="ink-btn-primary w-full gap-1.5 rounded-xl px-4 min-h-[44px] text-xs font-semibold disabled:opacity-50 cursor-pointer tabular-nums"
                >
                  <QrCode className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {aiChecking
                      ? "Шалгаж байна…"
                      : `QPay-ээр төлж нийтлэх (${formatMnt(estimatedPriceMnt)})`}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={submitting || aiChecking || !hasEnoughPoints}
                  onClick={() => void handleLaunch("points_instant")}
                  className="ink-btn-secondary w-full gap-1.5 rounded-xl px-4 min-h-[42px] text-xs font-semibold disabled:opacity-50 cursor-pointer tabular-nums"
                >
                  <Coins
                    className="h-4 w-4 text-accent-text"
                    aria-hidden="true"
                  />
                  <span>
                    Оноогоор шууд нийтлэх ({formatPoints(pointsCost)} оноо)
                  </span>
                </button>

                {!hasEnoughPoints && (
                  <p className="text-[11px] text-text-muted text-center">
                    Таны үлдэгдэл: {formatPoints(user.pointsBalance)} оноо
                  </p>
                )}
              </div>

              {aiCaution && (
                <div className="rounded-xl border border-gold/40 bg-gold/10 p-3.5 space-y-2 text-xs">
                  <div className="flex items-start gap-2 text-gold font-bold">
                    <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>Анхааруулга</span>
                  </div>
                  <p className="text-text-muted leading-relaxed">
                    {aiCaution.suggestionMn}
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void handleLaunch(aiCaution.pendingMethod, true)
                      }
                      className="rounded-lg bg-gold/20 px-3 py-1.5 text-[11px] font-bold text-gold hover:bg-gold/30 cursor-pointer"
                    >
                      Хэвээр үргэлжлүүлэх
                    </button>
                    <button
                      type="button"
                      onClick={() => setAiCaution(null)}
                      className="rounded-lg border border-border px-3 py-1.5 text-[11px] font-semibold text-text-muted cursor-pointer"
                    >
                      Засах
                    </button>
                  </div>
                </div>
              )}

              {notice && (
                <div
                  role="status"
                  className={`rounded-xl border p-3.5 text-xs space-y-2 ${
                    notice.ok
                      ? "border-good/40 bg-good/10 text-good"
                      : "border-danger/40 bg-danger/10 text-danger"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {notice.ok ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                    ) : (
                      <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                    )}
                    <span>{notice.text}</span>
                  </div>
                  {notice.ok && (
                    <Link
                      href="/advertise/manage"
                      className="inline-block underline font-bold text-text hover:text-accent-text"
                    >
                      Судалгаа удирдах самбар руу орох →
                    </Link>
                  )}
                </div>
              )}

              {qpayLoading && (
                <div className="rounded-xl border border-border bg-surface-2 p-4 text-center text-xs text-text-muted">
                  QPay нэхэмжлэх болон QR код үүсгэж байна…
                </div>
              )}

              {qpayError && (
                <div className="rounded-xl border border-gold/35 bg-gold/10 px-3.5 py-2.5 text-xs text-gold">
                  {qpayError}
                </div>
              )}

              {qpayInvoice && (
                <QPayInvoicePanel
                  invoice={qpayInvoice}
                  onPaid={async (receipt) => {
                    if (qpayOrderId) {
                      const actRes = await confirmLocalOrderPaid(
                        qpayOrderId,
                        receipt
                      );
                      setNotice({ ok: actRes.ok, text: actRes.message });
                    }
                  }}
                  onEbarimtIssued={(receipt, issuedAt) => {
                    if (qpayOrderId) {
                      recordOrderEbarimtIssued(qpayOrderId, receipt, issuedAt);
                    }
                  }}
                />
              )}

              {invoiceCode && !qpayInvoice && !qpayLoading && (
                <div className="rounded-xl border border-accent-border bg-accent-soft p-3.5 space-y-1 text-xs">
                  <p className="font-bold text-accent-text">
                    Гүйлгээний код: <span className="font-mono">{invoiceCode}</span>
                  </p>
                  <p className="text-text-muted">
                    Төлбөр төлөгдмөгц таны захиалга автоматаар идэвхэжнэ.
                  </p>
                </div>
              )}

              <p className="text-[11px] text-text-subtle leading-relaxed border-t border-border pt-3">
                Квот дүүрэхгүй бол{" "}
                <Link
                  href="/advertise/manage"
                  className="font-semibold text-accent-text hover:underline"
                >
                  Миний судалгаанууд
                </Link>{" "}
                хэсгээс үлдэгдэл төлбөрөө 100% анх төлсөн IBAN данс руугаа
                буцаан авна.
              </p>
            </div>
          </aside>
        </div>
      )}

      {/* Interactive Respondent Preview Modal */}
      <StudioModal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        labelledBy="survey_preview_modal_title"
        maxWidthClass="max-w-2xl"
      >
        <div className="p-5 sm:p-6 space-y-5">
          <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-md border border-accent-border bg-accent-soft px-2 py-0.5 text-[11px] font-bold text-accent-text">
                  <Eye className="h-3 w-3" aria-hidden="true" />
                  Оролцогчийн харагдац
                </span>
                <span className="rounded-md bg-good/15 px-2 py-0.5 text-[11px] font-bold text-good">
                  Урамшуулалтай судалгаа
                </span>
                <span className="text-[11px] text-text-muted tabular-nums">
                  ~{Math.max(2, Math.ceil(questions.length * 0.5))} мин ·{" "}
                  {participantsCount} хүн
                </span>
              </div>
              <h2
                id="survey_preview_modal_title"
                className="font-display text-lg font-extrabold text-text"
              >
                {campaignTitle.trim() || "Судалгааны гарчиг оруулаагүй байна"}
              </h2>
              {campaignDesc.trim() && (
                <p className="text-xs text-text-muted leading-relaxed">
                  {campaignDesc.trim()}
                </p>
              )}
              <div className="flex flex-wrap gap-1.5 pt-1 text-[11px]">
                <span className="rounded-full border border-border bg-surface-2 px-2.5 py-0.5 text-text-muted">
                  Нас:{" "}
                  {formatTargetAgeLabel(targetAgeGroup) ?? "Бүх насны хэрэглэгч"}
                </span>
                <span className="rounded-full border border-border bg-surface-2 px-2.5 py-0.5 text-text-muted">
                  Ангилал:{" "}
                  {formatTargetOccupationLabel(targetOccupation) ?? "Бүх ангилал"}
                </span>
              </div>
            </div>
            <button
              type="button"
              aria-label="Урьдчилан харах цонх хаах"
              onClick={() => setPreviewOpen(false)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface-2 text-text-muted hover:text-text cursor-pointer shrink-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="rounded-xl border border-gold/40 bg-gold/10 px-3.5 py-2.5 text-[11px] text-gold leading-relaxed">
            Оролцогчид бөглөх үед асуулт бүрт 4 секундийн унших түгжээ болон
            анхаарал шалгах 1 хяналтын асуулт автоматаар орно.
          </div>

          <div className="space-y-4">
            {questions.map((q, idx) => {
              const selectedVal = previewAnswers[q.id] ?? "";
              return (
                <div
                  key={q.id}
                  className="rounded-xl border border-border bg-surface-2 p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-text">
                      {idx + 1}.{" "}
                      {q.prompt.trim() || `(Асуулт #${idx + 1} хоосон байна)`}
                    </p>
                    {q.correctAnswers && q.correctAnswers.length > 0 && (
                      <span className="rounded bg-good/15 px-2 py-0.5 text-[10px] font-bold text-good">
                        Зөв хариулт: {q.correctAnswers.join(" · ")}
                      </span>
                    )}
                  </div>
                  {sanitizeImageDataUrl(q.imageUrl) && (
                    <div className="overflow-hidden rounded-lg border border-border bg-surface p-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={sanitizeImageDataUrl(q.imageUrl)}
                        alt={`Асуулт #${idx + 1}-ийн зураг`}
                        className="max-h-44 rounded object-contain"
                      />
                    </div>
                  )}
                  {q.type === "single" ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(q.options ?? []).filter(Boolean).length === 0 ? (
                        <p className="text-[11px] text-text-muted italic">
                          Хариултын хувилбар оруулаагүй байна
                        </p>
                      ) : (
                        (q.options ?? [])
                          .filter(Boolean)
                          .map((opt, optIdx) => {
                            const picked = selectedVal === opt;
                            return (
                              <button
                                key={`${q.id}-${optIdx}`}
                                type="button"
                                onClick={() =>
                                  setPreviewAnswers((prev) => ({
                                    ...prev,
                                    [q.id]: opt,
                                  }))
                                }
                                className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                                  picked
                                    ? "border-border-strong bg-surface-2 text-text font-semibold"
                                    : "border-border bg-surface text-text-muted hover:text-text"
                                }`}
                              >
                                <span
                                  className={`h-3.5 w-3.5 rounded-full border shrink-0 ${
                                    picked
                                      ? "border-accent bg-accent"
                                      : "border-border-strong"
                                  }`}
                                />
                                <span>{opt}</span>
                              </button>
                            );
                          })
                      )}
                    </div>
                  ) : (
                    <textarea
                      rows={2}
                      value={selectedVal}
                      onChange={(e) =>
                        setPreviewAnswers((prev) => ({
                          ...prev,
                          [q.id]: e.target.value,
                        }))
                      }
                      placeholder="Оролцогчийн нээлттэй хариултын талбар..."
                      className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text focus:border-accent focus:outline-none"
                    />
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex justify-end border-t border-border pt-4">
            <button
              type="button"
              onClick={() => setPreviewOpen(false)}
              className="ink-btn-primary min-h-[40px] rounded-xl px-5 text-xs font-semibold cursor-pointer"
            >
              Засах руу буцах
            </button>
          </div>
        </div>
      </StudioModal>
    </div>
  );
}
