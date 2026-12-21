import { canManageVendorArea } from "@/lib/roles";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { checkVerificationSubmitRateLimit } from "@/lib/rate-limiter";
import { analyzeBusinessDoc, type KycAnalysis } from "@/lib/kyc/kyc-vlm";
import {
  verifyImageDocument,
  hammingDistanceHex,
  PHASH_NEAR_THRESHOLD,
} from "@/lib/kyc/kyc-upload-guard";
import { logger } from "@/lib/logger";

// ═══════════════════════════════════════════════════════════════
// /api/vendors/kyb — توثيق الكيان التجاري (15-KYC-KYB-ACTIVATION)
// GET  : حالة KYB للمتجر الحالي (آخر طلب + حالة المتجر)
// POST : تقديم طلب KYB — رقم السجل التجاري (RC) + الرقم الجبائي
//        (NIF 15 رقمًا) + وثائق داعمة (مستخرج/عنوان/هوية ممثل):
//        كل وثيقة تُفحص بـ VLM (جودة فقط — لا استخراج أرقام) ثم
//        الطلب ينتظر قرار الأدمن (طابور مراجعة — نمط Ballerine).
// الأثر: القبول يرفع Vendor.isVerified + kybStatus=verified
//        فيفتح بوابة السحب (PayoutRequest gate).
// ═══════════════════════════════════════════════════════════════

const MAX_DOC_DATA_URL = 7 * 1024 * 1024; // ~5MB ثنائيًا بعد base64
const MAX_DOCS = 4;
const MAX_FIELD = 120;

const ALLOWED_MIME_PREFIXES = [
  "data:image/jpeg",
  "data:image/png",
  "data:image/webp",
  "data:image/gif",
];

const DOC_KINDS = ["rc_doc", "nif_doc", "address_proof", "rep_id"] as const;
type DocKind = (typeof DOC_KINDS)[number];

const DOC_KIND_LABELS: Record<DocKind, string> = {
  rc_doc: "مستخرج السجل التجاري",
  nif_doc: "شهادة/بطاقة التعريف الجبائي",
  address_proof: "إثبات عنوان المقر",
  rep_id: "هوية الممثل القانوني",
};

interface IncomingDoc {
  kind: string;
  dataUrl: string;
}

function parseDocKind(v: unknown): DocKind | null {
  return typeof v === "string" && (DOC_KINDS as readonly string[]).includes(v)
    ? (v as DocKind)
    : null;
}

/** GET — حالة KYB لمتجر البائع الحالي. */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (!canManageVendorArea(user.role)) {
      return NextResponse.json(
        { error: "توثيق الكيان التجاري مخصّص للبائعين" },
        { status: 403 }
      );
    }

    const vendor = await db.vendor.findFirst({
      where: { userId: user.id },
      select: {
        id: true,
        nameAr: true,
        isVerified: true,
        kybStatus: true,
        organizationType: true,
      },
    });
    if (!vendor) {
      return NextResponse.json(
        { error: "لم يتم ربط حسابك بمتجر — تواصل مع الإدارة" },
        { status: 404 }
      );
    }

    const latest = await db.kybVerification.findFirst({
      where: { vendorId: vendor.id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        status: true,
        organizationType: true,
        legalName: true,
        rcNumber: true,
        nifNumber: true,
        city: true,
        aiScore: true,
        decisionNote: true,
        decidedAt: true,
        submittedAt: true,
        documents: true,
      },
    });

    // الوثائق تُعاد كنظرة عامة (نوع + درجة + حكم) بلا dataUrl —
    // الصور الثقيلة تبقى للمراجع الأدمن فقط.
    const docs = latest
      ? (JSON.parse(latest.documents) as {
          kind: string;
          vlm?: { score?: number; verdict?: string; findings?: string[] };
        }[]).map((d) => ({
          kind: d.kind,
          label: DOC_KIND_LABELS[d.kind as DocKind] ?? d.kind,
          score: d.vlm?.score ?? 0,
          verdict: d.vlm?.verdict ?? "review",
          findings: d.vlm?.findings ?? [],
        }))
      : [];

    return NextResponse.json({
      vendor: {
        id: vendor.id,
        nameAr: vendor.nameAr,
        isVerified: vendor.isVerified,
        kybStatus: vendor.kybStatus,
        organizationType: vendor.organizationType,
      },
      submission: latest
        ? {
            id: latest.id,
            status: latest.status,
            organizationType: latest.organizationType,
            legalName: latest.legalName,
            rcNumber: latest.rcNumber,
            nifNumber: latest.nifNumber,
            city: latest.city,
            aiScore: latest.aiScore,
            decisionNote: latest.decisionNote,
            decidedAt: latest.decidedAt?.toISOString() ?? null,
            submittedAt: latest.submittedAt.toISOString(),
            docs,
          }
        : null,
    });
  } catch (e) {
    logger.error("vendors/kyb GET", "failed", {
      error: e instanceof Error ? e.message : String(e),
    });
    return NextResponse.json(
      { error: "تعذّر جلب حالة توثيق الكيان — حاول لاحقاً" },
      { status: 500 }
    );
  }
}

// ═══════════════════════════════════════════════════════════════
// DELETE — تحيين طلب KYB: سحب الطلب الجاري (إعادة رفع وثائق أفضل).
// محجوب بعد التوثيق النهائي (verified) — سحب الملف الموثّق مع بقاء
// Vendor.isVerified يخلق فجوة ثقة زائفة. السحب يعيد kybStatus إلى
// "none" فتُفتح بوابة إعادة التقديم فورًا.
// ═══════════════════════════════════════════════════════════════
export async function DELETE(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (!canManageVendorArea(user.role)) {
      return NextResponse.json(
        { error: "توثيق الكيان التجاري مخصّص للبائعين" },
        { status: 403 }
      );
    }

    const vendor = await db.vendor.findFirst({
      where: { userId: user.id },
      select: { id: true, kybStatus: true },
    });
    if (!vendor) {
      return NextResponse.json(
        { error: "لم يتم ربط حسابك بمتجر — تواصل مع الإدارة" },
        { status: 404 }
      );
    }

    const latest = await db.kybVerification.findFirst({
      where: { vendorId: vendor.id },
      orderBy: { createdAt: "desc" },
      select: { id: true, status: true },
    });
    if (!latest) {
      return NextResponse.json(
        { error: "لا يوجد طلب توثيق كيان لسحبه" },
        { status: 404 }
      );
    }
    if (latest.status === "verified") {
      return NextResponse.json(
        { error: "متجرك موثّق بالفعل — لا حاجة للسحب (للتحيين تواصل مع الإدارة)" },
        { status: 409 }
      );
    }

    await db.kybVerification.delete({ where: { id: latest.id } });
    // إعادة حالة المتجر إلى ما قبل الطلب — فتح بوابة إعادة التقديم
    if (vendor.kybStatus === "pending") {
      await db.vendor
        .update({ where: { id: vendor.id }, data: { kybStatus: "none" } })
        .catch(() => {});
    }

    await db.notification
      .create({
        data: {
          userId: user.id,
          type: "trust",
          title: "تم سحب طلب توثيق الكيان",
          message:
            "سحبت طلب توثيق المتجر السابق بناءً على طلبك — يمكنك إعادة التقديم بوثائق محسّنة في أي وقت.",
        },
      })
      .catch(() => {});

    return NextResponse.json({ ok: true, withdrawn: true });
  } catch (e) {
    logger.error("vendors/kyb DELETE", "failed", {
      error: e instanceof Error ? e.message : String(e),
    });
    return NextResponse.json(
      { error: "تعذّر سحب طلب توثيق الكيان — حاول لاحقاً" },
      { status: 500 }
    );
  }
}

/** POST — تقديم/إعادة تقديم طلب KYB. */

// ═══ أنابيب تقديم KYB — مفصولة عن المعالج (درس kyb-route-mixed):
// كل مرحلة دالة واحدة باسم صريح، والمعالج POST ينسّق فقط.

/** توقيعات الوثائق الواردة من الجسم (قبل التحقق). */

type GuardedDoc = { kind: DocKind; dataUrl: string; phash: string };

type GuardResult =
  | { ok: true; docs: GuardedDoc[] }
  | { ok: false; error: string; status: number };

/** التحقق من الوارد + حارس الرفع الفعلي لكل وثيقة (OWASP v8-D). */
async function guardKybDocs(incoming: IncomingDoc[]): Promise<GuardResult> {
  const docs: GuardedDoc[] = [];
  for (const d of incoming) {
    const kind = parseDocKind(d?.kind);
    const dataUrl = typeof d?.dataUrl === "string" ? d.dataUrl : "";
    if (!kind) {
      return {
        ok: false,
        error: `نوع وثيقة غير صالح — المسموح: ${DOC_KINDS.join(" / ")}`,
        status: 400,
      };
    }
    if (!ALLOWED_MIME_PREFIXES.some((p) => dataUrl.startsWith(p))) {
      return {
        ok: false,
        error: `صيغة «${DOC_KIND_LABELS[kind]}» غير مدعومة — استخدم JPG أو PNG أو WebP`,
        status: 400,
      };
    }
    if (dataUrl.length > MAX_DOC_DATA_URL) {
      return {
        ok: false,
        error: `«${DOC_KIND_LABELS[kind]}» يتجاوز 5 ميجابايت`,
        status: 413,
      };
    }
    const guard = await verifyImageDocument(dataUrl, ALLOWED_MIME_PREFIXES);
    if (!guard.ok) {
      return {
        ok: false,
        error: `«${DOC_KIND_LABELS[kind]}»: ${guard.reason ?? "محتوى غير صالح"}`,
        status: 400,
      };
    }
    if (!docs.some((x) => x.kind === kind)) {
      docs.push({ kind, dataUrl, phash: guard.phash });
    }
  }
  return { ok: true, docs };
}

export type AnalyzedDoc = {
  kind: DocKind;
  dataUrl: string;
  phash: string;
  vlm: { score: number; verdict: string; findings: string[] };
  duplicateSignal?: "exact" | "near";
};

/** الفحص الذكي لكل وثيقة + إشارة التكرار عبر المتاجر (pHash/Hamming). */
async function analyzeKybDocs(
  vendorId: string,
  docs: GuardedDoc[]
): Promise<{ analyzed: AnalyzedDoc[]; aiScore: number; failCount: number }> {
  const analyzed: AnalyzedDoc[] = [];
  let failCount = 0;
  let scoreSum = 0;
  for (const d of docs) {
    const analysis: KycAnalysis = await analyzeBusinessDoc(d.dataUrl);
    analyzed.push({
      kind: d.kind,
      dataUrl: d.dataUrl,
      phash: d.phash,
      vlm: {
        score: analysis.score,
        verdict: analysis.verdict,
        findings: analysis.findings,
      },
    });
    scoreSum += analysis.score;
    if (analysis.verdict === "fail") failCount++;
  }
  const aiScore = Math.round(scoreSum / analyzed.length);

  // إشارة التكرار: وثيقة متجر آخر = إشارة احتيال موثقة (لا حجب —
  // القرار البشري صاحب السيادة، مبدأ آمن الفشل).
  try {
    const otherSubs = await db.kybVerification.findMany({
      where: { vendorId: { not: vendorId } },
      select: { documents: true },
      orderBy: { createdAt: "desc" },
      take: 300,
    });
    const storedHashes: { phash: string; kind: string }[] = [];
    for (const sub of otherSubs) {
      try {
        const subDocs = JSON.parse(sub.documents) as {
          phash?: string;
          kind: string;
        }[];
        if (Array.isArray(subDocs)) {
          for (const sd of subDocs) {
            if (typeof sd.phash === "string") {
              storedHashes.push({ phash: sd.phash, kind: sd.kind });
            }
          }
        }
      } catch {
        // وثائق قديمة قبل عصر البصمة — تُتجاهل بصمت
      }
    }
    for (const doc of analyzed) {
      const exact = storedHashes.find((s) => s.phash === doc.phash);
      const near = exact
        ? undefined
        : storedHashes.find(
            (s) => hammingDistanceHex(s.phash, doc.phash) <= PHASH_NEAR_THRESHOLD
          );
      if (exact || near) {
        doc.duplicateSignal = exact ? "exact" : "near";
        doc.vlm.findings = [
          exact
            ? `وثيقة مطابقة تماماً لوثيقة متجر آخر (${DOC_KIND_LABELS[doc.kind]})`
            : `وثيقة شبه مطابقة لوثيقة متجر آخر (${DOC_KIND_LABELS[doc.kind]})`,
          ...doc.vlm.findings,
        ];
      }
    }
  } catch (dupScanError) {
    logger.warn("kyb duplicate scan", "skipped", {
      error: dupScanError instanceof Error ? dupScanError.message : String(dupScanError),
    });
  }
  return { analyzed, aiScore, failCount };
}

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (!canManageVendorArea(user.role)) {
      return NextResponse.json(
        { error: "توثيق الكيان التجاري مخصّص للبائعين" },
        { status: 403 }
      );
    }

    const rateCheck = await checkVerificationSubmitRateLimit(user.id);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error:
            "لقد تجاوزت حد تقديم طلبات التوثيق (3 في الساعة). حاول لاحقاً.",
        },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);
    const organizationType =
      body?.organizationType === "organization" ? "organization" : "individual";
    const legalName =
      typeof body?.legalName === "string" ? body.legalName.trim().slice(0, MAX_FIELD) : "";
    const rcNumber =
      typeof body?.rcNumber === "string"
        ? body.rcNumber.replace(/[\s-]/g, "").slice(0, MAX_FIELD)
        : "";
    const nifNumber =
      typeof body?.nifNumber === "string"
        ? body.nifNumber.replace(/[\s-]/g, "").slice(0, MAX_FIELD)
        : "";
    const city =
      typeof body?.city === "string" ? body.city.trim().slice(0, MAX_FIELD) : null;
    const incomingDocs: IncomingDoc[] = Array.isArray(body?.documents)
      ? body.documents.slice(0, MAX_DOCS)
      : [];

    // ── تحقق صيغة أرض الواقع (CNRC/DGI) ──
    if (!legalName) {
      return NextResponse.json(
        { error: "الاسم التجاري المسجّل مطلوب" },
        { status: 400 }
      );
    }
    if (!/^[0-9]{10,20}$/.test(rcNumber)) {
      return NextResponse.json(
        {
          error:
            "رقم السجل التجاري (RC) يجب أن يكون 10-20 رقماً (كما في مستخرج CNRC)",
        },
        { status: 400 }
      );
    }
    if (!/^\d{15}$/.test(nifNumber)) {
      return NextResponse.json(
        {
          error: "رقم التعريف الجبائي (NIF) يجب أن يكون 15 رقماً بالضبط (معيار DGI)",
        },
        { status: 400 }
      );
    }
    if (incomingDocs.length === 0) {
      return NextResponse.json(
        { error: "وثيقة داعمة واحدة على الأقل مطلوبة (مستخرج السجل مثلاً)" },
        { status: 400 }
      );
    }

    // تنظيف الوثائق: نوع صالح + data URL بصيغة مسموحة
    // ── حارس الرفع عبر الأنبوب المشترك (guardKybDocs) ──
    const guarded = await guardKybDocs(incomingDocs);
    if (!guarded.ok) {
      return NextResponse.json({ error: guarded.error }, { status: guarded.status });
    }
    const docs = guarded.docs;
    // مستخرج السجل إلزامي (الوثيقة الجوهرية للكيان)
    if (!docs.some((d) => d.kind === "rc_doc")) {
      return NextResponse.json(
        { error: "مستخرج السجل التجاري (rc_doc) إلزامي في كل طلب" },
        { status: 400 }
      );
    }

    const vendor = await db.vendor.findFirst({
      where: { userId: user.id },
      select: { id: true, kybStatus: true },
    });
    if (!vendor) {
      return NextResponse.json(
        { error: "لم يتم ربط حسابك بمتجر — تواصل مع الإدارة" },
        { status: 404 }
      );
    }

    // طلب جارٍ غير قابل للتكرار — إعادة التقديم متاحة بعد رفض فقط
    const existing = await db.kybVerification.findFirst({
      where: { vendorId: vendor.id, status: { in: ["pending", "admin_review"] } },
      orderBy: { createdAt: "desc" },
    });
    if (existing) {
      return NextResponse.json(
        { error: "لديك طلب توثيق كيان قيد المراجعة بالفعل" },
        { status: 409 }
      );
    }

    // ── الفحص الذكي + إشارة التكرار عبر الأنبوب المشترك (analyzeKybDocs) ──
    const { analyzed, aiScore, failCount } = await analyzeKybDocs(vendor.id, docs);

    // أي فشل آلي → رفض آلي بالكامل (وثيقة سيئة تُفسد الملف) — التكرار ليس رفضاً
    const status = failCount > 0 ? "ai_rejected" : "pending";

    const submission = await db.kybVerification.create({
      data: {
        vendorId: vendor.id,
        userId: user.id,
        organizationType,
        legalName,
        rcNumber,
        nifNumber,
        city,
        documents: JSON.stringify(analyzed),
        status,
        aiScore,
        decisionNote:
          status === "ai_rejected"
            ? "رفض آلي: وثيقة واحدة أو أكثر رديئة الجودة — حسّن الصور وأعد التقديم"
            : null,
      },
    });

    if (status === "pending") {
      // تحديث حالة المتجر إلى pending (طلب جارٍ)
      await db.vendor
        .update({ where: { id: vendor.id }, data: { kybStatus: "pending" } })
        .catch(() => {});
    }

    const findingsFlat = analyzed
      .flatMap((a) => a.vlm.findings)
      .slice(0, 3)
      .join(" · ");

    await db.notification
      .create({
        data: {
          userId: user.id,
          type: "trust",
          title: status === "ai_rejected" ? "طلب توثيق الكيان مرفوض آلياً" : "تم استلام طلب توثيق الكيان",
          message:
            status === "ai_rejected"
              ? `لم تجتز الوثائق الفحص الذكي: ${findingsFlat} — يمكنك تحسين الصور وإعادة التقديم.`
              : "طلب توثيق متجرك (RC/NIF) قيد المراجعة — سنبلغك بقرار المراجعة.",
        },
      })
      .catch(() => {});

    return NextResponse.json(
      {
        submission: {
          id: submission.id,
          status: submission.status,
          aiScore: submission.aiScore,
          submittedAt: submission.submittedAt.toISOString(),
        },
        docs: analyzed.map((a) => ({
          kind: a.kind,
          label: DOC_KIND_LABELS[a.kind],
          score: a.vlm.score,
          verdict: a.vlm.verdict,
          findings: a.vlm.findings,
        })),
      },
      { status: 201 }
    );
  } catch (e) {
    logger.error("vendors/kyb POST", "failed", {
      error: e instanceof Error ? e.message : String(e),
    });
    return NextResponse.json(
      { error: "تعذّر معالجة طلب توثيق الكيان — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
