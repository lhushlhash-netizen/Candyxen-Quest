import type { SurveyQuestion, TaskItem, TaskSubmission } from "./types";

export const MIN_K_ANONYMITY = 5;

export interface AnonymizedQuestionStat {
  questionId: string;
  prompt: string;
  type: "single" | "text";
  optionCounts?: Array<{ option: string; count: number; percent: number }>;
  redactedTextAnswers?: string[];
}

export interface AnonymizedSurveyReport {
  taskId: string;
  totalApproved: number;
  minRequired: number;
  lockedByKAnonymity: boolean;
  questions: AnonymizedQuestionStat[];
}

export interface CampaignSafetyMatch {
  index: number; // -1 for title/description/instructions, 0..N for questions
  prompt: string;
  issue: string;
}

export interface CampaignSafetyReport {
  ok: boolean;
  status: "safe" | "blocked";
  issues: string[];
  reason?: string;
  matchedQuestions: CampaignSafetyMatch[];
}

const ZERO_WIDTH_RE = /[\u200B-\u200F\uFEFF]/g;
const LINK_SCHEME_RE = /(?:https?|hxxps?|ftp|tg):\/\/|www\.[a-z0-9-]+|mailto:/i;
const OBFUSCATED_DOT_LINK_RE =
  /[a-z0-9-]{2,}\s*(?:\[\s*(?:dot|\.)\s*\]|\(\s*(?:dot|\.)\s*\)|\s+dot\s+)\s*(?:com|mn|net|org|io|gg|me|ly|co|xyz|top|ru|tk|ml|ga|cf|gq|app|dev|site|online|info|biz|tv|cc|gl|be)\b/i;
const BARE_DOMAIN_RE =
  /(?:^|[\s([{"'«])([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9-]{1,63})*\.(?:com|mn|net|org|io|gg|me|ly|co|xyz|top|ru|tk|ml|ga|cf|gq|app|dev|site|online|info|biz|tv|cc|gl|be|to|sh|ai|pro|link|click|club|store|shop|live|page|fun|icu|cfd|sbs|gov|edu)(?:\/[^\s]*)?)(?=$|[\s.,;:!?)\]}"'»])/i;

/**
 * Detects any URL, bare domain, shortlink, or dot-obfuscated link in text.
 * Avoids false positives on decimal numbers ("1.5") or Cyrillic abbreviations ("г.м.").
 */
export function containsLinkOrDomain(raw: string): {
  matched: boolean;
  sample?: string;
} {
  const cleaned = (raw ?? "").replace(ZERO_WIDTH_RE, "").trim();
  if (!cleaned) return { matched: false };

  const schemeMatch = cleaned.match(LINK_SCHEME_RE);
  if (schemeMatch) {
    return { matched: true, sample: schemeMatch[0] };
  }

  const obfMatch = cleaned.match(OBFUSCATED_DOT_LINK_RE);
  if (obfMatch) {
    return { matched: true, sample: obfMatch[0] };
  }

  const bareMatch = cleaned.match(BARE_DOMAIN_RE);
  if (bareMatch) {
    return { matched: true, sample: bareMatch[1] ?? bareMatch[0] };
  }

  return { matched: false };
}

const ZERO_LINK_LABEL = "Холбоос / Линк оруулах хориотой";

const PII_RULES: Array<{ label: string; pattern: RegExp }> = [
  {
    label: "Иргэний бүртгэл / Бичиг баримт (РД, Паспорт, E-Mongolia)",
    pattern:
      /(?<![\p{L}\p{N}])(?:регистр(?:ийн)?\s*(?:дугаар|код)?|регистрээ|рд|рд-?(?:ээ|аа)|иргэний\s*үнэмлэх|паспорт(?:ын)?\s*(?:дугаар|зураг)?|жолооны\s*үнэмлэх|төрсний\s*гэрчилгээ|e-?mongolia|имонголиа|passport|national\s*id|id\s*card|ssn|registr(?:iin)?)(?![\p{L}\p{N}])/iu,
  },
  {
    label: "Банкны данс / Карт / ПИН / CVV",
    pattern:
      /(?<![\p{L}\p{N}])(?:банк(?:ны)?\s*(?:данс(?:ны)?|карт(?:ны)?|нууц)|данс(?:ны)?\s*(?:дугаар|мэдээлэл)|дансаа\s*(?:бич|оруул|өг|илгээ|үлдээ)|карт(?:ны|ын)?\s*(?:дугаар|мэдээлэл|ар\s*тал|хугацаа|код)|виза\s*карт|мастер\s*карт|mastercard|cvv|cvc|iban|пин\s*(?:код|дугаар)?|пинаа|dans(?:nii)?\s*dugaar|kart(?:nii)?\s*dugaar|card\s*number|bank\s*account)(?![\p{L}\p{N}])/iu,
  },
  {
    label: "Нууц үг / OTP код / Нэвтрэх эрх / Крипто түлхүүр",
    pattern:
      /(?<![\p{L}\p{N}])(?:нууц\s*(?:үг|код)(?:ээ|аа)?|пасс(?:ворд)?|нэвтрэх\s*(?:нэр|нууц|мэдээлэл)|логин\s*(?:мэдээлэл|нэр)?|otp\s*(?:код)?|смс\s*код|sms\s*код|баталгаажуулах\s*код|seed\s*phrase|recovery\s*phrase|private\s*key|cookie|auth\s*token|nuuts\s*ug|password|passcode)(?![\p{L}\p{N}])/iu,
  },
  {
    label: "Утасны дугаар / И-мэйл / Нарийн гэрийн хаяг (орц, тоот) / Иргэний мэдээлэл",
    pattern:
      /(?<![\p{L}\p{N}])(?:утас(?:ны)?\s*дугаар|утсаа\s*(?:бич|үлдээ|оруул|өг)|дугаараа\s*(?:бич|үлдээ|оруул|өг)|холбоо\s*барих\s*дугаар|и-?мэйл(?:ээ|ийн)?\s*(?:хаяг|бич|оруул|үлдээ)|гэрийн\s*(?:яг|нарийн|бүтэн)\s*хаяг|яг\s*(?:гэрийн\s*|оршин\s*суугаа\s*)?хаяг|орц(?:ны)?\s*(?:код|дугаар)|хаалга(?:ны)?\s*(?:код|тоот)|давхар,?\s*тоот|байр,?\s*(?:орц,?\s*)?тоот|хэдэн\s*тоот|тоот\s*дугаар|овог\s*нэр(?:ээ)?\s*(?:бүтнээр|бич|оруул)?|жинхэнэ\s*(?:овог\s*)?нэр|төрсөн\s*(?:он\s*сар\s*өдөр|өдөр)|хувийн\s*(?:facebook|фэйсбүүк|инстаграм|телеграм)|зур(?:гаа|аг)\s*(?:илгээ|оруул)|селфи|selfie|нүүрний\s*зураг|бичлэг\s*илгээ|utas(?:nii)?\s*dugaar|ovog\s*ner|phone\s*number|mobile\s*number|email\s*address|exact\s*(?:home\s*)?address|street\s*address|apartment\s*number|door\s*code)(?![\p{L}\p{N}])/iu,
  },
  {
    label: "Залилан / Мөнгө нэхэх / Мөрийтэй тоглоом / Хориотой агуулга",
    pattern:
      /(?<![\p{L}\p{N}])(?:мөнгө\s*(?:байршуул|шилжүүл|төл|цэнэглэ|илгээ)|урьдчилгаа\s*(?:төл|шилжүүл|өг)|барьцаа\s*(?:төл|байршуул)|мөрийтэй\s*тоглоом|казино|1xbet|melbet|порн(?:о)?|нүцгэн|секс|хар\s*тамхи|мансууруулах|тэсрэх\s*бөмбөг|амиа\s*хорло|хүчирхийл|шантааж|фишинг|phishing|малвер|malware|apk\s*тат|exe\s*тат)(?![\p{L}\p{N}])/iu,
  },
];

/**
 * Inspects a campaign title, description, instructions, and survey questions
 * for sensitive PII solicitation, credential harvesting, phishing, or unsafe prompts.
 */
export function inspectCampaignSafety(input: {
  title: string;
  description: string;
  instructions?: string;
  questions?: Array<Pick<SurveyQuestion, "prompt" | "options" | "trapExpectedValue">>;
}): CampaignSafetyReport {
  const matchedQuestions: CampaignSafetyMatch[] = [];
  const issuesSet = new Set<string>();

  const headerFields: Array<{ label: string; text: string }> = [
    { label: "Гарчиг", text: input.title ?? "" },
    { label: "Тайлбар", text: input.description ?? "" },
    { label: "Заавар", text: input.instructions ?? "" },
  ];

  for (const field of headerFields) {
    const trimmed = field.text.trim();
    if (!trimmed) continue;
    const linkHit = containsLinkOrDomain(trimmed);
    if (linkHit.matched) {
      issuesSet.add(ZERO_LINK_LABEL);
      matchedQuestions.push({
        index: -1,
        prompt: `${field.label}: ${linkHit.sample ?? trimmed.slice(0, 60)}`,
        issue: ZERO_LINK_LABEL,
      });
    }
    for (const rule of PII_RULES) {
      if (rule.pattern.test(trimmed)) {
        issuesSet.add(rule.label);
        matchedQuestions.push({
          index: -1,
          prompt: `${field.label}: ${trimmed.slice(0, 80)}`,
          issue: rule.label,
        });
      }
    }
  }

  (input.questions ?? []).forEach((q, idx) => {
    if (q.trapExpectedValue) return;
    const prompt = (q.prompt ?? "").trim();
    const optionTexts = (q.options ?? []).map((o) => (o ?? "").trim()).filter(Boolean);
    for (const part of [prompt, ...optionTexts]) {
      const linkHit = containsLinkOrDomain(part);
      if (linkHit.matched) {
        issuesSet.add(ZERO_LINK_LABEL);
        matchedQuestions.push({
          index: idx,
          prompt: prompt || linkHit.sample || "(хоосон асуулт)",
          issue: ZERO_LINK_LABEL,
        });
        break;
      }
    }

    const combined = [prompt, ...optionTexts].join(" ").trim();
    if (!combined) return;
    for (const rule of PII_RULES) {
      if (rule.pattern.test(combined)) {
        issuesSet.add(rule.label);
        matchedQuestions.push({
          index: idx,
          prompt: prompt || "(хоосон асуулт)",
          issue: rule.label,
        });
      }
    }
  });

  if (matchedQuestions.length > 0) {
    const issues = Array.from(issuesSet);
    const firstQ = matchedQuestions[0];
    const qNote =
      firstQ.index >= 0
        ? ` (Асуулт #${firstQ.index + 1}: «${firstQ.prompt.slice(0, 60)}»)`
        : "";
    const hasOnlyLinkIssue =
      issues.length === 1 && issues[0] === ZERO_LINK_LABEL;
    return {
      ok: false,
      status: "blocked",
      issues,
      reason: hasOnlyLinkIssue
        ? `Судалгааны гарчиг, тайлбар, асуулт болон хариултын хувилбар дотор ямар ч вэб холбоос (линк, домэйн, t.me, bit.ly г.м.) оруулахыг хатуу хориглоно.${qNote}`
        : `Хувь хүний нууц ба аюулгүй байдлын хамгаалалт: ${issues.join(", ")}${qNote} зэрэг хориотой агуулга (линк, эмзэг мэдээлэл, нууц үг, карт/данс, РД) илэрлээ. Эдгээрийг устгаад дахин илгээнэ үү.`,
      matchedQuestions,
    };
  }

  return {
    ok: true,
    status: "safe",
    issues: [],
    matchedQuestions: [],
  };
}

/**
 * Blocks campaigns/surveys that solicit sensitive personal identifying information (PII)
 * such as phone numbers, National IDs, emails, bank cards, passwords, or exact door/street addresses.
 * General district, neighborhood, complex, or resident-level location questions are permitted.
 */
export function validateCampaignPrivacy(input: {
  title: string;
  description: string;
  instructions?: string;
  questions?: SurveyQuestion[];
}): { ok: boolean; reason?: string } {
  const report = inspectCampaignSafety(input);
  return report.ok ? { ok: true } : { ok: false, reason: report.reason };
}

/**
 * Masks a member display name into clean initial + "***" format (e.g. "Б***")
 * without appending any verbose hidden-member label.
 */
export function maskHiddenName(displayName?: string | null): string {
  const cleaned = String(displayName ?? "")
    .replace(/\s*\(?\s*Нууц гишүүн\s*\)?/gi, "")
    .trim();
  if (!cleaned) return "Х***";
  const firstChar = Array.from(cleaned)[0];
  if (!firstChar || firstChar === "*") return "Х***";
  return `${firstChar.toUpperCase()}***`;
}

/**
 * Automatically scrubs accidental PII (Register ID, Email, Card/Bank, MN Phone)
 * from open-ended respondent answers before advertiser inspection or CSV export.
 */
export function redactRespondentPii(raw: string): string {
  return String(raw ?? "")
    .replace(/[А-ЯӨҮЁа-яөүёA-Za-z]{2}\s*-?\s*\d{8}\b/g, "[РД НУУЦАЛСАН]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[И-МЭЙЛ НУУЦАЛСАН]")
    .replace(/\bMN[\s-]?(?:\d[\s-]?){14,18}\b/gi, "[ДАНС НУУЦАЛСАН]")
    .replace(
      /(?<!\d)\+?976[\s-]?[6-9]\d{3}[\s-]?\d{4}(?!\d)/g,
      "[УТАС НУУЦАЛСАН]"
    )
    .replace(/(?<!\d)(?:\d[\s-]?){9,18}\d(?!\d)/g, "[ДАНС НУУЦАЛСАН]")
    .replace(/(?<!\d)[6-9]\d{3}[\s-]?\d{4}(?!\d)/g, "[УТАС НУУЦАЛСАН]");
}

function fnv1aHash(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Deterministically reorders items using a cryptographic-free hash seed
 * so submission timing/order cannot de-anonymize respondents.
 */
export function deterministicShuffle<T>(
  items: T[],
  seedKey: (item: T) => string
): T[] {
  return [...items].sort((a, b) => fnv1aHash(seedKey(a)) - fnv1aHash(seedKey(b)));
}

/**
 * Builds a strict k-anonymized, zero-identifier report for survey advertisers.
 */
export function buildAnonymizedSurveyReport(
  task: TaskItem,
  submissions: TaskSubmission[]
): AnonymizedSurveyReport {
  const approved = submissions.filter(
    (s) => s.taskId === task.id && s.status === "approved"
  );
  const publicQuestions = (task.questions ?? []).filter(
    (q) => !q.trapExpectedValue
  );

  if (approved.length < MIN_K_ANONYMITY) {
    return {
      taskId: task.id,
      totalApproved: approved.length,
      minRequired: MIN_K_ANONYMITY,
      lockedByKAnonymity: true,
      questions: [],
    };
  }

  const shuffled = deterministicShuffle(approved, (s) => `${task.id}:${s.id}`);

  const questions: AnonymizedQuestionStat[] = publicQuestions.map((q) => {
    if (q.type === "single") {
      const counts = new Map<string, number>();
      for (const opt of q.options ?? []) {
        counts.set(opt, 0);
      }
      for (const sub of shuffled) {
        const val = sub.answers?.[q.id]?.trim();
        if (val) {
          counts.set(val, (counts.get(val) ?? 0) + 1);
        }
      }
      const optionCounts = Array.from(counts.entries()).map(([option, count]) => ({
        option,
        count,
        percent: Math.round((count / approved.length) * 100),
      }));
      return {
        questionId: q.id,
        prompt: q.prompt,
        type: "single",
        optionCounts,
      };
    }

    const redactedTextAnswers = shuffled
      .map((sub) => redactRespondentPii(sub.answers?.[q.id] ?? "").trim())
      .filter((txt) => txt.length > 0);

    return {
      questionId: q.id,
      prompt: q.prompt,
      type: "text",
      redactedTextAnswers,
    };
  });

  return {
    taskId: task.id,
    totalApproved: approved.length,
    minRequired: MIN_K_ANONYMITY,
    lockedByKAnonymity: false,
    questions,
  };
}
