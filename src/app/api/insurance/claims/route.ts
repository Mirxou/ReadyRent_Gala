import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage, bestEffort } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";
import { isStaff } from "@/lib/roles";
import { checkCreateRateLimit, getClientIp } from "@/lib/rate-limiter";
import { INSURANCE_CLAIM_ALREADY } from "@/lib/bookings/sentinels";
import {
  sanitizeImageDataUrl,
  MAX_DATA_URL_LENGTH,
  ALLOWED_MIME_PREFIXES,
} from "@/lib/kyc/upload-guard";
import {
  ACTIVE_CLAIM_STATUSES,
  CLAIM_REASONS,
  CLAIM_STATUS_LABELS_AR,
  CLAIM_REASON_LABELS_AR,
  computeClaimCap,
  isPositiveIntegerAmount,
  type ClaimStatus,
  type ClaimReason,
} from "@/lib/insurance/claims";

// ═══════════════════════════════════════════════════════════════
// /api/insurance/claims — مطالبات التأمين (Phase H/H3)
//
// GET  — مطالبات صاحب الجلسة فقط؛ الطاقم (admin/staff) يرى الطابور
//        الكامل (طلبات + عدّادات + الالتزام المفتوح، نمط طابور السحب)
//        و?id= يجلب مطالبة واحدة بأدلتها (عرض المراجعة الإداري).
// POST — مالك الحجز فقط + hasInsurance=true حرفياً + مطالبة نشطة واحدة
//        لكل حجز (بوابة CAS على Booking.hasOpenClaim — نمط شراء التأمين
//        نفسه) + سقف التغطية المثبت (computeClaimCap) + كل دليل صورة
//        يُعاد ترميزه عبر sanitizeImageDataUrl (Phase F — لا EXIF/GPS
//        يُخزَّن أبداً).
//
// المال لا يُلمَس هنا إطلاقاً — التقديم حالة فقط؛ الصرف مسار الإدارة
// (PATCH /api/admin/insurance/claims/[id]) عبر postMoneyEvent.
// ═══════════════════════════════════════════════════════════════

const MAX_DESCRIPTION = 1000;
const MAX_EVIDENCE = 6;

/** تحويل حالة خالصة إلى صف آمن للعرض (بلا بيانات أدلة الثقل). */
function claimRowShape(c: {
  id: string;
  userId: string;
  bookingId: string;
  status: string;
  reason: string;
  claimedAmount: number | bigint; // درع Phase L — bigint على مخطط PG
  approvedAmount: number | bigint | null;
  adminNote: string | null;
  decidedAt: Date | null;
  createdAt: Date;
  evidenceUrls: string;
}) {
  const evidence = safeParseUrls(c.evidenceUrls);
  return {
    id: c.id,
    userId: c.userId,
    bookingId: c.bookingId,
    status: c.status,
    statusAr: CLAIM_STATUS_LABELS_AR[c.status as ClaimStatus] ?? c.status,
    reason: c.reason,
    reasonAr:
      CLAIM_REASON_LABELS_AR[c.reason as ClaimReason] ?? c.reason,
    claimedAmount: Number(c.claimedAmount), // Number(): درع Phase L
    approvedAmount: c.approvedAmount == null ? null : Number(c.approvedAmount),
    adminNote: c.adminNote,
    decidedAt: c.decidedAt?.toISOString() ?? null,
    createdAt: c.createdAt.toISOString(),
    evidenceCount: evidence.length,
  };
}

function safeParseUrls(json: string): string[] {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed)
      ? parsed.filter((s): s is string => typeof s === "string")
      : [];
  } catch {
    return [];
  }
}

/** GET — مطالباتي / طابور الطاقم (+ ?id= لتفصيل أدلة مطالبة واحدة). */
export async function GET(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    // ── تفصيل مطالبة واحدة بالأدلة — للطاقم فقط (عرض المراجعة) ──
    const detailId = new URL(req.url).searchParams.get("id");
    if (detailId && isStaff(user.role)) {
      const claim = await db.insuranceClaim.findUnique({
        where: { id: detailId },
        include: {
          user: {
            select: { id: true, email: true, firstName: true, lastName: true },
          },
          booking: {
            select: {
              id: true,
              productName: true,
              totalPrice: true,
              status: true,
              insurancePlanId: true,
            },
          },
          plan: { select: { id: true, nameAr: true, price: true } },
        },
      });
      if (!claim) {
        return NextResponse.json(
          { error: "المطالبة غير موجودة" },
          { status: 404 }
        );
      }
      return NextResponse.json({
        claim: {
          ...claimRowShape(claim),
          evidenceUrls: safeParseUrls(claim.evidenceUrls),
          userName:
            [claim.user.firstName, claim.user.lastName]
              .filter(Boolean)
              .join(" ") || claim.user.email,
          userEmail: claim.user.email,
          bookingName: claim.booking.productName,
          bookingTotal: claim.booking.totalPrice,
          planNameAr: claim.plan?.nameAr ?? null,
          maxCoverage: claim.plan?.price ?? null,
        },
      });
    }

    // ── الطاقم: الطابور الكامل (نمط طابور السحب — المعلّق أولاً) ──
    if (isStaff(user.role)) {
      const { searchParams } = new URL(req.url);
      const status = searchParams.get("status");

      const [claims, counts, openAgg] = await Promise.all([
        db.insuranceClaim.findMany({
          where: status ? { status } : undefined,
          orderBy: { createdAt: "desc" },
          take: 50,
          include: {
            user: {
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
              },
            },
            booking: {
              select: {
                id: true,
                productName: true,
                totalPrice: true,
                status: true,
              },
            },
            plan: { select: { id: true, nameAr: true, price: true } },
          },
        }),
        db.insuranceClaim.groupBy({ by: ["status"], _count: { _all: true } }),
        db.insuranceClaim.aggregate({
          _sum: { claimedAmount: true },
          where: { status: { in: [...ACTIVE_CLAIM_STATUSES] } },
        }),
      ]);

      return NextResponse.json({
        claims: claims.map((c) => ({
          ...claimRowShape(c),
          userName:
            [c.user.firstName, c.user.lastName].filter(Boolean).join(" ") ||
            c.user.email,
          userEmail: c.user.email,
          bookingName: c.booking.productName,
          bookingTotal: c.booking.totalPrice,
          planNameAr: c.plan?.nameAr ?? null,
          maxCoverage: c.plan?.price ?? null,
        })),
        counts: Object.fromEntries(
          counts.map((c) => [c.status, c._count._all])
        ),
        openCommitted: Number(openAgg._sum.claimedAmount ?? 0), // Number(): على PG يعيد _sum من BigInt bigint — درع Phase L
      });
    }

    // ── المستخدم: مطالباته فقط ──
    const claims = await db.insuranceClaim.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        booking: {
          select: { id: true, productName: true, productImage: true },
        },
      },
    });

    return NextResponse.json({
      claims: claims.map((c) => ({
        ...claimRowShape(c),
        productName: c.booking.productName,
        productImage: c.booking.productImage,
      })),
    });
  } catch (e) {
    logger.error("api/insurance/claims", "claims GET error:", {
      error: errorMessage(e),
    });
    return NextResponse.json(
      { error: "تعذّر تحميل مطالبات التأمين — حاول لاحقاً" },
      { status: 500 }
    );
  }
}

/** POST — تقديم مطالبة تأمين على حجز مؤمَّن (مالك الحجز فقط). */
export async function POST(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    // مطالبات الإنشاء ضمن حد الإنشاءات العام (نمط الحجوزات/النزاعات)
    const rateCheck = await checkCreateRateLimit(getClientIp(req));
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: "طلبات كثيرة جداً — انتظر قليلاً ثم أعد المحاولة" },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);
    const bookingId =
      typeof body?.bookingId === "string" ? body.bookingId : "";
    if (!bookingId) {
      return NextResponse.json(
        { error: "معرّف الحجز مطلوب" },
        { status: 400 }
      );
    }

    // السبب: من القائمة الموحّدة حصراً (الافتراضي تلف)
    const reason: ClaimReason =
      typeof body?.reason === "string" &&
      (CLAIM_REASONS as readonly string[]).includes(body.reason)
        ? (body.reason as ClaimReason)
        : "damage";

    const description =
      typeof body?.description === "string" && body.description.trim()
        ? body.description.trim().slice(0, MAX_DESCRIPTION)
        : null;

    const claimedAmount = body?.claimedAmount;
    if (!isPositiveIntegerAmount(claimedAmount)) {
      return NextResponse.json(
        { error: "المبلغ المطلوب يجب أن يكون دجراً صحيحاً موجباً" },
        { status: 400 }
      );
    }

    // ── الأدلة: تُنظَّف قبل أي معاملة — لا EXIF/GPS يلمس التخزين ──
    const rawEvidence = Array.isArray(body?.evidence) ? body.evidence : [];
    if (rawEvidence.length > MAX_EVIDENCE) {
      return NextResponse.json(
        { error: `الحد الأقصى ${MAX_EVIDENCE} صور للأدلة` },
        { status: 400 }
      );
    }
    const cleanEvidence: string[] = [];
    for (const raw of rawEvidence) {
      if (typeof raw !== "string" || raw.length === 0) continue;
      if (raw.length > MAX_DATA_URL_LENGTH) {
        return NextResponse.json(
          { error: "حجم إحدى الصور يتجاوز الحد المسموح (٥ ميغابايت تقريباً)" },
          { status: 400 }
        );
      }
      // البادئة المعلنة من القائمة الوحيدة — دفاع مزدوج قبل الحارس
      if (!ALLOWED_MIME_PREFIXES.some((p) => raw.startsWith(p))) {
        return NextResponse.json(
          {
            error:
              "صيغة الصورة غير مدعومة — استخدم JPG أو PNG أو WebP أو GIF",
          },
          { status: 400 }
        );
      }
      // إعادة الترميز النظيف (Phase F): إسقاط EXIF/GPS نهائياً
      const sanitized = await sanitizeImageDataUrl(raw);
      if (!sanitized.ok) {
        return NextResponse.json({ error: sanitized.reason }, { status: 400 });
      }
      cleanEvidence.push(sanitized.dataUrl);
    }

    // ── الفحوص الودية قبل المعاملة (رسائل 404/403/400 صادقة) ──
    const booking = await db.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true,
        userId: true,
        hasInsurance: true,
        hasOpenClaim: true,
        totalPrice: true,
        insurancePlanId: true,
      },
    });
    if (!booking) {
      return NextResponse.json({ error: "الحجز غير موجود" }, { status: 404 });
    }
    if (booking.userId !== user.id) {
      return NextResponse.json(
        { error: "غير مصرح بتقديم مطالبة لهذا الحجز" },
        { status: 403 }
      );
    }
    if (!booking.hasInsurance) {
      return NextResponse.json(
        { error: "هذا الحجز غير مؤمَّن — التأمين شرط التقديم" },
        { status: 400 }
      );
    }

    // سقف التغطية المثبت: ثمن الخطة المدفوع + كراء الحجز (أدناهما يفوز)
    const plan = booking.insurancePlanId
      ? await db.insurancePlan.findUnique({
          where: { id: booking.insurancePlanId },
          select: { id: true, price: true, nameAr: true },
        })
      : null;
    const claimCap = computeClaimCap(
      claimedAmount,
      Number(plan?.price) ?? null,
      Number(booking.totalPrice) // Number(): درع Phase L
    );
    if (claimCap <= 0) {
      return NextResponse.json(
        { error: "لا تغطية قابلة للإثبات لهذا الحجز" },
        { status: 400 }
      );
    }
    if (claimedAmount > claimCap) {
      return NextResponse.json(
        {
          error: `المبلغ المطلوب يتجاوز سقف التغطية — الحد الأقصى ${claimCap}`,
          claimCap,
        },
        { status: 400 }
      );
    }

    // ── المعاملة: بوابة CAS + إنشاء المطالبة (كلاهما أو لا شيء) ──
    const claim = await db.$transaction(async (tx) => {
      // الاستحواذ الذرّي: الحجز بلا مطالبة نشطة فقط — الطلب المتزامن
      // الثاني يفشل هنا (count=0) قبل إنشاء أي صف (نمط شراء التأمين)
      const claimed = await tx.booking.updateMany({
        where: { id: bookingId, hasOpenClaim: false },
        data: { hasOpenClaim: true },
      });
      if (claimed.count === 0) {
        throw new Error(INSURANCE_CLAIM_ALREADY);
      }

      return tx.insuranceClaim.create({
        data: {
          userId: user.id,
          bookingId,
          planId: booking.insurancePlanId,
          reason,
          description,
          claimedAmount,
          evidenceUrls: JSON.stringify(cleanEvidence),
          status: "submitted",
        },
        select: {
          id: true,
          status: true,
          claimedAmount: true,
          createdAt: true,
        },
      });
    });

    // إشعار best-effort خارج المعاملة (سياسة الإشعارات المالية)
    await db.notification
      .create({
        data: {
          userId: user.id,
          type: "financial",
          title: "تم استلام مطالبة التأمين",
          message: `مطالبتك (${CLAIM_REASON_LABELS_AR[reason]}) بمبلغ ${claimedAmount} على الحجز #${bookingId.slice(-6)} قيد المراجعة — سيصلك إشعار بالقرار خلال المهلة القانونية.`,
        },
      })
      .catch(bestEffort("side-effect", "best-effort state update failed"));

    return NextResponse.json(
      {
        claim: {
          id: claim.id,
          status: claim.status,
          statusAr: CLAIM_STATUS_LABELS_AR.submitted,
          claimedAmount: claim.claimedAmount,
          claimCap,
          planNameAr: plan?.nameAr ?? null,
        },
      },
      { status: 201 }
    );
  } catch (e) {
    if (e instanceof Error && e.message === INSURANCE_CLAIM_ALREADY) {
      return NextResponse.json(
        { error: "توجد مطالبة نشطة على هذا الحجز بالفعل" },
        { status: 409 }
      );
    }
    logger.error("api/insurance/claims", "claims POST error:", {
      error: errorMessage(e),
    });
    return NextResponse.json(
      { error: "حدث خطأ أثناء تقديم المطالبة — حاول مرة أخرى" },
      { status: 500 }
    );
  }
}
