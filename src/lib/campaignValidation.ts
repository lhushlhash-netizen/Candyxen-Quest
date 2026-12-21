export const VALID_BANNER_DAYS = [1, 3, 7] as const;
export type ValidBannerDays = (typeof VALID_BANNER_DAYS)[number];

export function normalizeBannerDays(raw: unknown): ValidBannerDays {
  const num = Number(raw);
  if (num === 1 || num === 3 || num === 7) return num;
  return 7;
}

export const MAX_SURVEY_QUESTIONS = 20;
export const MAX_CAMPAIGN_IMAGES = 10;
export const MAX_IMAGE_DECODED_BYTES = 350_000;
export const MIN_IMAGE_DECODED_BYTES = 64;

const SAFE_IMAGE_DATA_RE =
  /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i;

export interface SanitizedSurveyQuestion {
  id: string;
  prompt: string;
  type: "single" | "text";
  options?: string[];
  allowMultipleCorrect?: boolean;
  correctAnswer?: string;
  correctAnswers?: string[];
  imageUrl?: string;
  trapExpectedValue?: string;
}

export interface ExtractedCampaignImage {
  label: string;
  mimeType: string;
  base64Data: string;
}

function hasValidImageMagicBytes(buf: Buffer, mimeType: string): boolean {
  if (buf.length < 12) return false;
  if (mimeType === "image/png") {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mimeType === "image/jpeg") {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === "image/webp") {
    return (
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x45 &&
      buf[10] === 0x42 &&
      buf[11] === 0x50
    );
  }
  return false;
}

export function validateQuestionImageDataUrl(
  rawUrl: unknown,
  label: string
):
  | { ok: true; dataUrl: string; mimeType: string; base64Data: string }
  | { ok: false; error: string } {
  if (typeof rawUrl !== "string") {
    return {
      ok: false,
      error: `${label}: Зургийн формат буруу байна.`,
    };
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length > 500_000) {
    return {
      ok: false,
      error: `${label}: Зургийн хэмжээ хэт том байна (дээд хязгаар 350KB).`,
    };
  }
  const match = SAFE_IMAGE_DATA_RE.exec(trimmed);
  if (!match) {
    return {
      ok: false,
      error: `${label}: Зөвхөн PNG, JPG эсвэл WebP зургийн формат зөвшөөрөгдөнө.`,
    };
  }
  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  const base64Data = match[2];
  const decoded = Buffer.from(base64Data, "base64");
  if (
    decoded.byteLength < MIN_IMAGE_DECODED_BYTES ||
    decoded.byteLength > MAX_IMAGE_DECODED_BYTES
  ) {
    return {
      ok: false,
      error: `${label}: Зургийн хэмжээ хүчингүй байна (64B – 350KB хооронд байх ёстой).`,
    };
  }
  if (!hasValidImageMagicBytes(decoded, mimeType)) {
    return {
      ok: false,
      error: `${label}: Зургийн файлын толгой (MIME) таарахгүй байна.`,
    };
  }
  return {
    ok: true,
    dataUrl: `data:${mimeType};base64,${base64Data}`,
    mimeType,
    base64Data,
  };
}

export function validateAndSanitizeSurveyQuestions(
  rawInput: unknown,
  options: {
    minQuestions?: number;
    maxQuestions?: number;
    minPromptLength?: number;
  } = {}
):
  | {
      ok: true;
      questions: SanitizedSurveyQuestion[];
      images: ExtractedCampaignImage[];
    }
  | { ok: false; error: string } {
  const minQuestions = options.minQuestions ?? 2;
  const maxQuestions = options.maxQuestions ?? MAX_SURVEY_QUESTIONS;
  const minPromptLength = options.minPromptLength ?? 3;

  if (!Array.isArray(rawInput)) {
    return {
      ok: false,
      error: "Судалгааны асуултын жагсаалт буруу форматтай байна.",
    };
  }

  if (rawInput.length < minQuestions) {
    return {
      ok: false,
      error: `Дор хаяж ${minQuestions} асуулт оруулна уу.`,
    };
  }

  if (rawInput.length > maxQuestions) {
    return {
      ok: false,
      error: `Хамгийн ихдээ ${maxQuestions} асуулт оруулах боломжтой.`,
    };
  }

  const questions: SanitizedSurveyQuestion[] = [];
  const images: ExtractedCampaignImage[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < rawInput.length; i++) {
    const item = rawInput[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return {
        ok: false,
        error: `Асуулт #${i + 1}-ийн бүтэц буруу байна.`,
      };
    }

    const q = item as Record<string, unknown>;
    const rawId = typeof q.id === "string" ? q.id.trim().slice(0, 48) : "";
    if (rawId.toLowerCase().startsWith("trap_")) {
      return {
        ok: false,
        error: `Асуулт #${i + 1}: Хориотой асуултын дугаар ашигласан байна.`,
      };
    }
    let id = rawId || `q_${i + 1}`;
    if (seenIds.has(id)) {
      id = `q_${i + 1}_${seenIds.size + 1}`;
    }
    seenIds.add(id);

    const type = q.type;
    if (type !== "single" && type !== "text") {
      return {
        ok: false,
        error: `Асуулт #${i + 1}: Асуултын төрөл буруу байна (single эсвэл text).`,
      };
    }

    const prompt =
      typeof q.prompt === "string" ? q.prompt.trim().slice(0, 240) : "";
    if (prompt.length < minPromptLength) {
      return {
        ok: false,
        error: `Асуулт #${i + 1}: Асуултын текст дор хаяж ${minPromptLength} тэмдэгт байх ёстой.`,
      };
    }

    let cleanOptions: string[] | undefined;
    let correctAnswer: string | undefined;
    let correctAnswers: string[] | undefined;

    if (type === "single") {
      if (!Array.isArray(q.options)) {
        return {
          ok: false,
          error: `Асуулт #${i + 1}: Сонголттой асуулт нь хариултын хувилбаруудтай байх ёстой.`,
        };
      }
      const dedupedOpts: string[] = [];
      const seenOpt = new Set<string>();
      for (const rawOpt of q.options) {
        if (typeof rawOpt !== "string") {
          return {
            ok: false,
            error: `Асуулт #${i + 1}: Хариултын хувилбар буруу форматтай байна.`,
          };
        }
        const trimmedOpt = rawOpt.trim().slice(0, 120);
        if (!trimmedOpt) continue;
        if (!seenOpt.has(trimmedOpt)) {
          seenOpt.add(trimmedOpt);
          dedupedOpts.push(trimmedOpt);
        }
      }
      if (dedupedOpts.length < 2 || dedupedOpts.length > 12) {
        return {
          ok: false,
          error: `Асуулт #${i + 1}: Сонголттой асуулт 2–12 ялгаатай хувилбартай байх ёстой.`,
        };
      }
      cleanOptions = dedupedOpts;

      const rawCorrectList = Array.isArray(q.correctAnswers)
        ? Array.from(
            new Set(
              q.correctAnswers
                .filter((c): c is string => typeof c === "string")
                .map((c) => c.trim().slice(0, 120))
                .filter((c) => Boolean(c) && dedupedOpts.includes(c))
            )
          )
        : [];
      const rawCorrectSingle =
        typeof q.correctAnswer === "string"
          ? q.correctAnswer.trim().slice(0, 120)
          : "";
      const validSingle =
        rawCorrectSingle && dedupedOpts.includes(rawCorrectSingle)
          ? rawCorrectSingle
          : undefined;

      if (rawCorrectList.length > 0) {
        correctAnswers = rawCorrectList;
        correctAnswer = rawCorrectList[0];
      } else if (validSingle) {
        correctAnswer = validSingle;
        correctAnswers = [validSingle];
      }
    }

    let safeImageUrl: string | undefined;
    if (
      q.imageUrl !== undefined &&
      q.imageUrl !== null &&
      String(q.imageUrl).trim() !== ""
    ) {
      const label = `Асуулт #${i + 1} зураг`;
      const imgRes = validateQuestionImageDataUrl(q.imageUrl, label);
      if (!imgRes.ok) {
        return { ok: false, error: imgRes.error };
      }
      if (images.length >= MAX_CAMPAIGN_IMAGES) {
        return {
          ok: false,
          error: `Нэг судалгаанд хамгийн ихдээ ${MAX_CAMPAIGN_IMAGES} зураг хавсаргах боломжтой.`,
        };
      }
      safeImageUrl = imgRes.dataUrl;
      images.push({
        label,
        mimeType: imgRes.mimeType,
        base64Data: imgRes.base64Data,
      });
    }

    const sanitized: SanitizedSurveyQuestion = {
      id,
      prompt,
      type,
      ...(cleanOptions ? { options: cleanOptions } : {}),
      ...(q.allowMultipleCorrect === true ? { allowMultipleCorrect: true } : {}),
      ...(correctAnswer ? { correctAnswer } : {}),
      ...(correctAnswers ? { correctAnswers } : {}),
      ...(safeImageUrl ? { imageUrl: safeImageUrl } : {}),
    };

    questions.push(sanitized);
  }

  return { ok: true, questions, images };
}
