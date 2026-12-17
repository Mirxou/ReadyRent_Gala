import { logger } from "@/lib/logger";

// ═══════════════════════════════════════════════════════════════
// KYC VLM — فحص هوية بالرؤية الحاسوبية (z-ai-web-dev-sdk)
// «سرقة فكرة» موثّقة من 13-GLOBAL-APPS-MATRIX §9 بند 6 + 08-FEATURES
// (درس Airbnb/HURR: توثيق الهوية قبل الإعارة) — يشغّل glm-4.6v
// على صورة الهوية المقدَّمة ويُرجع نتيجة محكيدة:
//   • score 0-100 (ثقة الفحص الآلي)
//   • verdict: "pass" | "review" | "fail"
//   • findings: ملاحظات إنسانية بالعربية
// قاعدة الأمان: فشل VLM لا يمنع التقديم أبدًا — يتراجع إلى
// "review" (مراجعة يدوية/مجتمعية) كما كان التصميم قبل التفعيل.
// ═══════════════════════════════════════════════════════════════

export type KycVerdict = "pass" | "review" | "fail";

export interface KycAnalysis {
  score: number; // 0-100
  verdict: KycVerdict;
  findings: string[]; // ملاحظات عربية قابلة للعرض
}

/** الحد الأدنى لاجتياز الفحص الآلي، والحد الأدنى للرفض الآلي. */
export const KYC_PASS_THRESHOLD = 70;
export const KYC_FAIL_THRESHOLD = 40;

/** جملة النظام للنموذج — يطلب JSON صارمًا بلا نثر زائد. */
const SYSTEM_PROMPT =
  "You are an identity-document photo QA system for a rental marketplace in Algeria. " +
  "Assess the submitted selfie/ID photo for verification suitability: real human subject, " +
  "single face or ID visible, acceptable lighting, focus, not obviously edited/damaged. " +
  "You must NEVER extract, read out, or transcribe personal identity numbers. " +
  "Reply with ONLY a JSON object: " +
  '{"score": <0-100 integer>, "verdict": "pass"|"review"|"fail", "findings": [<up to 3 short strings>]}. ' +
  "Findings must be short and in Arabic.";

const VLM_TIMEOUT_MS = 45_000;

/**
 * تحليل صورة هوية (data URL base64) عبر نموذج الرؤية.
 * آمنة الفشل: أي خطأ → verdict "review" (لا يحجب المستخدم).
 */
export async function analyzeIdPhoto(
  photoDataUrl: string
): Promise<KycAnalysis> {
  // بديل الفشل الآمن — يُستعمل عند أي استثناء
  const fallback: KycAnalysis = {
    score: 0,
    verdict: "review",
    findings: ["تعذّر إجراء الفحص الذكي — الطلب ينتقل المراجعة اليدوية/المجتمعية"],
  };

  try {
    const ZAI = (await import("z-ai-web-dev-sdk")).default;
    const zai = await ZAI.create();

    const response = await Promise.race([
      zai.chat.completions.createVision({
        model: "glm-4.6v",
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: SYSTEM_PROMPT },
              { type: "image_url", image_url: { url: photoDataUrl } },
            ],
          },
        ],
        thinking: { type: "disabled" },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error("VLM timeout")),
          VLM_TIMEOUT_MS
        )
      ),
    ]);

    const raw =
      (response as { choices?: { message?: { content?: string } }[] })
        ?.choices?.[0]?.message?.content ?? "";
    const parsed = parseVlmJson(raw);
    if (!parsed) return fallback;

    const score = clampScore(parsed.score);
    const verdict = verdictFromScore(score);
    const findings = sanitizeFindings(parsed.findings);
    return { score, verdict, findings };
  } catch (e) {
    logger.warn("kyc-vlm", "analysis failed → manual review fallback", {
      error: e instanceof Error ? e.message : String(e),
    });
    return fallback;
  }
}

/** استخراج أول كائن JSON صالح من ردّ النموذج (يتحمّل أسوار النص). */
function parseVlmJson(
  raw: string
): { score?: unknown; verdict?: unknown; findings?: unknown } | null {
  if (!raw) return null;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const obj = JSON.parse(raw.slice(start, end + 1));
    return typeof obj === "object" && obj !== null ? obj : null;
  } catch {
    return null;
  }
}

function clampScore(score: unknown): number {
  const n = typeof score === "number" ? Math.round(score) : 0;
  if (!Number.isFinite(n) || n < 0) return 0;
  if (n > 100) return 100;
  return n;
}

/** الحكم النهائي يُشتق من الدرجة دائمًا (لا من نصّ النموذج). */
function verdictFromScore(score: number): KycVerdict {
  if (score >= KYC_PASS_THRESHOLD) return "pass";
  if (score <= KYC_FAIL_THRESHOLD) {
    return "fail";
  }
  return "review";
}

function sanitizeFindings(findings: unknown): string[] {
  if (!Array.isArray(findings)) {
    return ["اكتمل الفحص الذكي — لا ملاحظات إضافية"];
  }
  const clean = findings
    .filter((f): f is string => typeof f === "string")
    .map((f) => f.trim().slice(0, 160))
    .filter(Boolean)
    .slice(0, 3);
  return clean.length > 0 ? clean : ["اكتمل الفحص الذكي — لا ملاحظات إضافية"];
}

/** الحالة المترتبة على نتيجة الفحص (تُستعمل في submit). */
export function statusFromVerdict(verdict: KycVerdict): string {
  switch (verdict) {
    case "pass":
      return "community_review"; // اجتياز الفحص → التصويت المجتمعي مباشرة
    case "fail":
      return "ai_rejected"; // رفض آلي — إعادة التقديم متاحة
    default:
      return "pending"; // مراجعة يدوية/مجتمعية (كما قبل التفعيل)
  }
}

// ═══════════════════════════════════════════════════════════════
// KYB — فحص وثائق الكيان التجاري (15-KYC-KYB-ACTIVATION)
// نفس النموذج (glm-4.6v) ومبدأ الخصوصية نفسه: تقييم جودة الوثيقة
// (حقيقية/كاملة/مقروءة/غير معدّلة بوضوح) — ممنوع استخراج أو قراءة
// أرقام RC/NIF أو أي بيانات شخصية من الوثيقة. المطابقة الرقمية
// عبر CNRC/DGI مسؤولية بشرية (لا يوجد API عام — أرض الواقع).
// ═══════════════════════════════════════════════════════════════

const KYB_DOC_PROMPT =
  "You are a business-document photo QA system for an Algerian rental marketplace. " +
  "Assess the submitted business document image (commercial registry extract, tax ID " +
  "document, address proof, or representative ID) for verification suitability: the document " +
  "is fully visible within the frame, appears to be an authentic official paper document " +
  "(or card), text/stamps are legible, lighting and focus are acceptable, and it is not " +
  "obviously edited, cropped suspiciously, or damaged. " +
  "You must NEVER extract, read out, or transcribe any numbers, names, or personal data " +
  "from the document — judge only visual quality and authenticity signals. " +
  "Reply with ONLY a JSON object: " +
  '{"score": <0-100 integer>, "verdict": "pass"|"review"|"fail", "findings": [<up to 3 short strings>]}. ' +
  "Findings must be short and in Arabic.";

/** تحليل وثيقة أعمال (data URL base64) — آمن الفشل كالأخت. */
export async function analyzeBusinessDoc(
  photoDataUrl: string
): Promise<KycAnalysis> {
  const fallback: KycAnalysis = {
    score: 0,
    verdict: "review",
    findings: ["تعذّر إجراء الفحص الذكي للوثيقة — تنتقل المراجعة اليدوية"],
  };

  try {
    const ZAI = (await import("z-ai-web-dev-sdk")).default;
    const zai = await ZAI.create();

    const response = await Promise.race([
      zai.chat.completions.createVision({
        model: "glm-4.6v",
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: KYB_DOC_PROMPT },
              { type: "image_url", image_url: { url: photoDataUrl } },
            ],
          },
        ],
        thinking: { type: "disabled" },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("VLM timeout")), VLM_TIMEOUT_MS)
      ),
    ]);

    const raw =
      (response as { choices?: { message?: { content?: string } }[] })
        ?.choices?.[0]?.message?.content ?? "";
    const parsed = parseVlmJson(raw);
    if (!parsed) return fallback;

    const score = clampScore(parsed.score);
    const verdict = verdictFromScore(score);
    const findings = sanitizeFindings(parsed.findings);
    return { score, verdict, findings };
  } catch (e) {
    logger.warn("kyc-vlm", "kyb doc analysis failed → manual review fallback", {
      error: e instanceof Error ? e.message : String(e),
    });
    return fallback;
  }
}
