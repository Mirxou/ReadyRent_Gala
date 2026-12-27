import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";
import { checkProfileDeleteRateLimit, getClientIp } from "@/lib/rate-limiter";
import { isStaff } from "@/lib/roles";
import {
  SWEEP_TRACKED_STATUSES,
  ACTIVE_DISPUTE_STATUSES,
} from "@/lib/bookings/state-machines";
import bcrypt from "bcryptjs";
import crypto from "crypto";

/**
 * ═══════════════════════════════════════════════════════════════
 * F4 (Phase F) — POST /api/auth/profile/delete — حق الإخفاء الآمن
 * (القانون 18-07 — الحق في المحو) مع الحقيقة المالية والقانونية:
 *
 * إخفاء (Anonymization) لا حذف صلب — كل السجلات المالية/التدقيقية
 * المرتبطة بعلاقات Restrict (المعاملات، سجلات النشاط، KYC/KYB،
 * دفتر القيود المزدوج) تبقى سليمة، وتُزال فقط المعرفات الشخصية:
 *   email → عنوان مهلَك فريد (deleted-<hex>@deleted.standard.local)
 *   name/username/phone → NULL، passwordHash → عشوائي غير قابل للمطابقة
 *   الجلسات → محذوفة، isActive → false (لا دخول بعد الإخفاء)
 *
 * الموانع الصارمة (409 قبل أي كتابة):
 *   • كلمة المرور مطلوبة ومُتحقَّق منها (bcrypt.compare وقت ثابت).
 *   • حجوزات حيّة (pending/confirmed/active/overdue) أو ضمان محتجز
 *     (escrowStatus="held") — لا إخفاء فوق التزام قائم أو مال محتجز.
 *   • نزاع مفتوح (filed/under_review/mediation/appealed).
 *   • رصيد محفظة موجب — اسحب أموالك أولاً (طابور السحب جاهز من
 *     مرحلة E) فالإخفاء لا يُخفي رصيداً لا يمكن استعادته.
 *   • الطاقم الإداري (admin/staff) لا يُخفي نفسه من هنا — حوكمة
 *     اللوحة تتطلب حساباً قائماً (نفس روح حارس آخر-مدير-نشط).
 * ═══════════════════════════════════════════════════════════════
 */

const ANONYMOUS_DOMAIN = "deleted.standard.local";

export async function POST(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const sessionUser = gate.user;

    const rl = await checkProfileDeleteRateLimit(sessionUser.id);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "طلبات حذف كثيرة — حاول بعد ساعة" },
        { status: 429 }
      );
    }

    // حوكمة الطاقم: admin/staff لا يُخفي حسابه ذاتياً من هذه البوابة
    if (isStaff(sessionUser.role)) {
      return NextResponse.json(
        {
          error:
            "حسابات الطاقم الإداري لا تُخفى ذاتياً — تواصل مع الإدارة العليا للتعامل مع الحساب",
        },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);
    const password = typeof body?.password === "string" ? body.password : "";
    if (!password) {
      return NextResponse.json(
        { error: "تأكيد كلمة المرور مطلوب لحذف الحساب" },
        { status: 400 }
      );
    }

    // المستخدم بامتلاء الحقول — كائن الجلسة بلا passwordHash عمداً
    const user = await db.user.findUnique({
      where: { id: sessionUser.id },
      select: { id: true, role: true, isActive: true, walletBalance: true, passwordHash: true },
    });
    if (!user || !user.isActive) {
      return NextResponse.json(
        { error: "الحساب غير موجود أو معطَّل" },
        { status: 404 }
      );
    }

    // ── تأكيد كلمة المرور (bcrypt.compare — وقت ثابت ضد التوقيت) ──
    const passwordOk = await bcrypt.compare(password, user.passwordHash);
    if (!passwordOk) {
      return NextResponse.json(
        { error: "كلمة المرور غير صحيحة" },
        { status: 403 }
      );
    }

    // ── الموانع: التزام قائم أو مال متحرك — فحص متوازٍ قبل أي كتابة ──
    const [aliveBookings, escrowHeld, openDisputes] = await Promise.all([
      db.booking.count({
        where: {
          userId: user.id,
          status: { in: [...SWEEP_TRACKED_STATUSES, "pending"] },
        },
      }),
      db.booking.count({
        where: { userId: user.id, escrowStatus: "held" },
      }),
      db.dispute.count({
        where: {
          userId: user.id,
          status: { in: [...ACTIVE_DISPUTE_STATUSES] },
        },
      }),
    ]);

    if (aliveBookings > 0 || escrowHeld > 0) {
      return NextResponse.json(
        {
          error:
            "لا يمكن حذف الحساب — لديك حجوزات قائمة أو ضمان مالي محتجز. أنهِ حجوزاتك أو أنتظر تسوية الضمان أولاً.",
          blockers: { activeBookings: aliveBookings, escrowHeld },
        },
        { status: 409 }
      );
    }
    if (openDisputes > 0) {
      return NextResponse.json(
        {
          error:
            "لا يمكن حذف الحساب — لديك نزاع مفتوح. انتظر صدور قرار الفصل في نزاعك أولاً.",
          blockers: { openDisputes },
        },
        { status: 409 }
      );
    }
    if (user.walletBalance > 0) {
      return NextResponse.json(
        {
          error: `لا يمكن حذف الحساب — رصيد محفظتك ${user.walletBalance} دج. اطلب سحب رصيدك أولاً ثم أعد المحاولة.`,
          blockers: { walletBalance: user.walletBalance },
        },
        { status: 409 }
      );
    }

    // ── الإخفاء داخل معاملة ذرّية: مسح المعرفات + إسقاط الجلسات ──
    // المال/التدقيق/KYC تبقى بحكم علاقات Restrict — لا حذف متتالي يلمسها.
    const anonymousEmail = `deleted-${crypto.randomBytes(12).toString("hex")}@${ANONYMOUS_DOMAIN}`;
    const unmatchableHash = crypto.randomBytes(32).toString("hex"); // ليس bcrypt — أي مقارنة تفشل

    await db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          email: anonymousEmail,
          firstName: null,
          lastName: null,
          username: null,
          phone: null,
          passwordHash: unmatchableHash,
          isActive: false,
        },
      });
      await tx.session.deleteMany({ where: { userId: user.id } });
      await tx.activityLog.create({
        data: {
          userId: user.id,
          action: "account_self_anonymized",
          target: `user:${user.id} (PII removed per Law 18-07, financial/audit history preserved)`,
          ip: getClientIp(req),
        },
      });
    });

    logger.info("api/auth/profile/delete", "account anonymized", {
      userId: user.id,
    });

    return NextResponse.json({
      ok: true,
      anonymized: true,
      message:
        "تم إخفاء حسابك بنجاح: بياناتك الشخصية أُزيلت وجلساتك أُغلقت، وسجلك المالي والتدقيقي محفوظ قانونياً. توديعاً.",
    });
  } catch (e) {
    logger.error("api/auth/profile/delete", "profile delete error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "تعذّر تنفيذ طلب الحذف — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
