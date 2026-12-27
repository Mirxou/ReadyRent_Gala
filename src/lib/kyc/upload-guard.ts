import sharp from "sharp";

// ═══════════════════════════════════════════════════════════════
// upload-guard.ts — حارس رفع وثائق KYC/KYB (مُخرجات v8 T1)
//
// المصدر المعياري: docs/production-plan/research-v8-next-depths/
//   • owasp-file-upload-cheatsheet.json (الدائرة D): التحقق بمحتوى
//     الملف الفعلي (magic bytes) لا بالامتداد/بادئة Content-Type —
//     البادئة النصية القابلة للتزوير لا تكفي.
//   • perceptual-blockhash.json / perceptual-imhash.json (الدائرة F):
//     pHash + مسافة Hamming = الحل القياسي لكشف near-duplicates —
//     نفس صورة CIN/RC من حسابين مختلفين = إشارة احتيال لطابور الأدمن.
//
// التنفيذ: sharp (0.35.5 مثبّت أصلاً — بلا تبعية جديدة):
//   1. فك ترميز حقيقي (أقوى من magic bytes وحدها: يقرأ الحاوية كاملة)
//   2. مطابقة الصيغة المُعلنة مع الصيغة الفعلية (منع polyglot)
//   3. حد pixel-bomb (قنبلة فك الضغط: ملف صغير بأبعاد هائلة)
//   4. بصمة إدراكية aHash 64-bit (نفس فئة خوارزميات pHash المؤكدة
//     في الأدبيات — 8x8 رمادي × عتبة المتوسط)
// ═══════════════════════════════════════════════════════════════

/** 40 ميغابكسل — حد قنبلة فك الضغط (صورة A4 بمسح 300dpi ≈ 8.5MP) */
const MAX_PIXELS = 40_000_000;

/** الصيغ التي يقبضها sharp كمدخلات عندنا — لا SVG أبداً (XSS مخزّن) */
const ALLOWED_SHARP_FORMATS = new Set(["jpeg", "png", "webp", "gif"]);

/** بادئات data-URL المسموحة للصور/الوثائق — المصدر الوحيد للمسارات الثلاثة
 *  (identity/submit، vendors/kyb، disputes/[id]/evidence). */
export const ALLOWED_MIME_PREFIXES = [
  "data:image/jpeg",
  "data:image/png",
  "data:image/webp",
  "data:image/gif",
] as const;

/** سقف data-URL بالأحرف — ~5MB ثنائياً بعد base64. المصدر الوحيد أيضاً. */
export const MAX_DATA_URL_LENGTH = 7 * 1024 * 1024;

/** مطابقة البادئة المُعلنة مع الصيغة الفعلية المفكوكة (منع polyglot) */
const DECLARED_TO_SHARP: Record<string, string> = {
  "data:image/jpeg": "jpeg",
  "data:image/png": "png",
  "data:image/webp": "webp",
  "data:image/gif": "gif",
};

/** جدول popcount لكل nibble — مسافة Hamming على hex بلا BigInt */
const NIBBLE_POPCOUNT = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

/**
 * نتيجة حارس الرفع — اتحاد مميز حسباصطلاح AGENTS.md AGENTS.md: الفرع الناجح
 * يحمل كل حقول القياس مضمونة (بلا حقول اختيارية معلقة)، وفرع
 * الرفض يكفيه سبب العرض. التضييق بـ if (!result.ok) يكفي بلا يكرة.
 */
export type ImageGuardResult =
  | {
      ok: true;
      /** الصيغة الفعلية كما قرأها sharp */
      format: string;
      width: number;
      height: number;
      /** بصمة إدراكية 64-bit (16 محرف hex) — لكشف التكرار عبر الحسابات */
      phash: string;
    }
  | { ok: false; /** سبب الرفض بالعربية (للعرض على المستخدم) */ reason: string };

/** فك data URL إلى buffer ثنائي — يعيد null عند البنية غير الصالحة */
function decodeDataUrl(dataUrl: string): Buffer | null {
  const comma = dataUrl.indexOf(",");
  if (comma <= 0 || !dataUrl.startsWith("data:")) return null;
  const base64 = dataUrl.slice(comma + 1);
  try {
    const buffer = Buffer.from(base64, "base64");
    // Buffer.from يتساهل مع المدخلات الفاسدة — الفحص الفعلي يتم بـ sharp
    return buffer.length > 0 ? buffer : null;
  } catch {
    return null;
  }
}

/**
 * بصمة إدراكية aHash: تحويل 8x8 رمادي + عتبة المتوسط → 64 bit hex.
 * (فئة pHash نفسها — الأدبيات المؤكدة في research-v8: hamming ≤ 8 ≈ نفس الصورة)
 */
async function computePhash(buffer: Buffer): Promise<string | null> {
  try {
    const { data, info } = await sharp(buffer)
      .greyscale()
      .resize(8, 8, { fit: "fill" })
      .raw()
      .toBuffer({ resolveWithObject: true });
    const stride = Math.max(1, info.channels);
    let sum = 0;
    const vals: number[] = [];
    for (let i = 0; i < 64; i++) {
      const v = data[i * stride] ?? 0;
      vals.push(v);
      sum += v;
    }
    const mean = sum / 64;
    let hash = "";
    for (let byte = 0; byte < 8; byte++) {
      let nib = 0;
      for (let bit = 0; bit < 8; bit++) {
        nib = (nib << 1) | (vals[byte * 8 + bit] > mean ? 1 : 0);
      }
      hash += nib.toString(16).padStart(2, "0");
    }
    return hash;
  } catch {
    return null;
  }
}

/**
 * التحقق الكامل من وثيقة صورة مرفوعة كـ data URL:
 *   1. البنية + فك base64
 *   2. البادئة المُعلنة من قائمة مسموحة (يستدعيه المسار بعد فحصه أصلاً — دفاع مزدوج)
 *   3. فك ترميز فعلي عبر sharp + مطابقة الصيغة المُعلنة (منع polyglot)
 *   4. حد pixel-bomb (40MP)
 *   5. حساب البصمة الإدراكية (نجاح الفك = نجاح الحساب)
 */
export async function verifyImageDocument(
  dataUrl: string,
  allowedMimePrefixes: readonly string[]
): Promise<ImageGuardResult> {
  // (2) البادئة المُعلنة — أياً كان الترتيب، لا تمرّ بادئة خارج القائمة
  const declared = allowedMimePrefixes.find((p) => dataUrl.startsWith(p));
  if (!declared) {
    return {
      ok: false,
      reason: "صيغة الصورة غير مدعومة — استخدم JPG أو PNG أو WebP أو GIF",
    };
  }

  // (1) فك base64
  const buffer = decodeDataUrl(dataUrl);
  if (!buffer) {
    return { ok: false, reason: "محتوى الصورة غير قابل للقراءة" };
  }

  // (3) فك فعلي عبر sharp — magic bytes + حاوية كاملة
  let format: string;
  let width: number | undefined;
  let height: number | undefined;
  try {
    const meta = await sharp(buffer).metadata();
    if (!meta.format || !ALLOWED_SHARP_FORMATS.has(meta.format)) {
      return {
        ok: false,
        reason:
          "محتوى الملف ليس صورة صالحة من الصيغ المسموحة (فحص المحتوى الفعلي)",
        };
    }
    format = meta.format;
    width = meta.width;
    height = meta.height;

    // مطابقة الصيغة المُعلنة مع الفعلية — بادئة jpeg مع محتوى PNG = polyglot مرفوض
    const expected = DECLARED_TO_SHARP[declared];
    if (expected && format !== expected) {
      return {
        ok: false,
        reason: `محتوى الملف (${format}) لا يطابق الصيغة المُعلنة — أعد الرفع بصورة سليمة`,
      };
    }
  } catch {
    return {
      ok: false,
      reason: "تعذّر فك ترميز الصورة — الملف تالف أو ليس صورة حقيقية",
    };
  }

  // (4) حد pixel-bomb — أبعاد هائلة بملف صغير = استنزاف الذاكرة عند المعالجة
  if (width && height && width * height > MAX_PIXELS) {
    return {
      ok: false,
      reason: `أبعاد الصورة (${width}×${height}) تتجاوز الحد المسموح (40 ميغابكسل)`,
    };
  }

  // (5) البصمة الإدراكية — فك كامل إضافي (resize يجبر قراءة كل البكسلات)
  const phash = await computePhash(buffer);
  if (!phash) {
    return {
      ok: false,
      reason: "تعذّرت معالجة بيانات الصورة — الملف تالف",
    };
  }

  return { ok: true, format, width, height, phash };
}

// ═══════════════════════════════════════════════════════════════
// F1 (Phase F) — إزالة بيانات EXIF/GPS: إعادة الترميز النظيفة
// sharp لا ينسخ الميتاداتا عند الإخراج بلا withMetadata() صراحة،
// و rotate() بلا معاملات يُطبّق دوران EXIF تلقائياً (اتجاه العرض
// الصحيح بعد إسقاط الوسم نفسه) — النتيجة: صورة معاد ترميزها بلا
// EXIF/GPS/كاميرا/إحداثيات، وهو السطح القياسي للخصوصية (القانون
// 18-07: الإحداثيات الجغرافية بيانات شخصية).
// ═══════════════════════════════════════════════════════════════

export type ImageSanitizeResult =
  | { ok: true; /** data URL نظيف معاد ترميزه — هو ما يُخزَّن ولا يُخزَّن الأصلي */ dataUrl: string }
  | { ok: false; reason: string };

/**
 * إعادة ترميز صورة data URL بلا أي ميتاداتا (EXIF/GPS/camera):
 *   1. فك base64
 *   2. sharp(buffer).rotate() — دوران تلقائي وفق EXIF + إسقاط كل الميتاداتا
 *   3. toBuffer() بنفس الصيغة (jpeg→jpeg، png→png …) — بلا تحويل صيغة
 *   4. البناء من البادئة المُعلنة (وليس المزوَّعة من الملف)
 *
 * ملاحظة أمان: المتصل يجب أن يكون قد اجتاز verifyImageDocument قبله —
 * هذه الدالة تنظيفٌ خصوصيّة لا بديل عن الحارس (وهي لا تعيد صيغة مطابقة
 * فعلياً إن فشل الفك — تعيد رفضاً صادقاً).
 */
export async function sanitizeImageDataUrl(
  dataUrl: string,
  allowedMimePrefixes: readonly string[] = ALLOWED_MIME_PREFIXES
): Promise<ImageSanitizeResult> {
  const declared = allowedMimePrefixes.find((p) => dataUrl.startsWith(p));
  if (!declared) {
    return {
      ok: false,
      reason: "صيغة الصورة غير مدعومة — استخدم JPG أو PNG أو WebP أو GIF",
    };
  }
  const buffer = decodeDataUrl(dataUrl);
  if (!buffer) {
    return { ok: false, reason: "محتوى الصورة غير قابل للقراءة" };
  }
  try {
    // rotate() بلا معاملات = التوجيه الآلي وفق EXIF. sharp لا ينسخ
    // الميتاداتا إلى المخرج إلا عبر withMetadata() — فالمخرج نظيف.
    const clean = await sharp(buffer).rotate().toBuffer();
    if (clean.length === 0) {
      return { ok: false, reason: "تعذّر إعادة ترميز الصورة — الملف تالف" };
    }
    return { ok: true, dataUrl: `${declared};base64,${clean.toString("base64")}` };
  } catch {
    return {
      ok: false,
      reason: "تعذّر إعادة ترميز الصورة — الملف تالف أو ليس صورة حقيقية",
    };
  }
}

/** مسافة Hamming بين بصمتين hex (0-64) — 64 عند أطوال مختلفة (افتراض مختلف تماماً) */
export function hammingDistanceHex(a: string, b: string): number {
  if (a.length !== b.length) return 64;
  let d = 0;
  for (let i = 0; i < a.length; i++) {
    const x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    d += NIBBLE_POPCOUNT[x & 0xf];
  }
  return d;
}

/**
 * عتبة «نفس الصورة تقريباً» — من الأدبيات المؤكدة (pHash survey):
 * hamming ≤ 8/64 للتطابق العملي (نفس اللقطة مع ضغط/تعديل طفيف).
 */
export const PHASH_NEAR_THRESHOLD = 8;
