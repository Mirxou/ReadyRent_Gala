import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { isStaff } from "@/lib/roles";

// ═══════════════════════════════════════════════════════════════
// GET /api/admin/kyb — طابور مراجعة توثيق الكيانات التجارية
// (15-KYC-KYB-ACTIVATION — نمط Ballerine: المراجعة البشرية هي
// الرِجل البشرية في مسار الثقة 360°).
// الدخول محصور بـ admin/staff. الطلبات الأحدث أولاً بسقف 100 مع
// بيانات RC/NIF + درجات VLM للوثائق + بيانات المتجر والبائع،
// ومجاميع الحالة (طابور انتظار المراجعة).
// الصور نفسها تُعاد مُصغَّرة إلى «معاينة» فقط للمراجع (أول 2KB
// من كل dataUrl كإشارة توفر — العرض الكامل عبر معاينة الوثيقة).
// ═══════════════════════════════════════════════════════════════

interface StoredDoc {
  kind: string;
  dataUrl: string;
  vlm?: { score?: number; verdict?: string; findings?: string[] };
}

const DOC_KIND_LABELS: Record<string, string> = {
  rc_doc: "مستخرج السجل التجاري",
  nif_doc: "شهادة/بطاقة التعريف الجبائي",
  address_proof: "إثبات عنوان المقر",
  rep_id: "هوية الممثل القانوني",
};

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (!isStaff(user.role)) {
      return NextResponse.json(
        { error: "هذه الواجهة مخصّصة للإدارة" },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const status = (searchParams.get("status") ?? "").trim();
    const where: { status?: string } = {};
    if (status) where.status = status;

    const [requests, queueAgg] = await Promise.all([
      db.kybVerification.findMany({
        where,
        include: {
          vendor: {
            select: {
              id: true,
              name: true,
              nameAr: true,
              city: true,
              kybStatus: true,
              isVerified: true,
            },
          },
          user: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
              username: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      db.kybVerification.aggregate({
        _count: { _all: true },
        where: { status: "pending" },
      }),
    ]);

    const submissions = requests.map((r) => {
      let docs: StoredDoc[] = [];
      try {
        docs = JSON.parse(r.documents) as StoredDoc[];
      } catch {
        docs = [];
      }
      return {
        id: r.id,
        status: r.status,
        organizationType: r.organizationType,
        legalName: r.legalName,
        rcNumber: r.rcNumber,
        nifNumber: r.nifNumber,
        city: r.city,
        aiScore: r.aiScore,
        decisionNote: r.decisionNote,
        decidedBy: r.decidedBy,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        submittedAt: r.submittedAt.toISOString(),
        vendor: r.vendor,
        user: r.user,
        docs: docs.map((d) => ({
          kind: d.kind,
          label: DOC_KIND_LABELS[d.kind] ?? d.kind,
          score: d.vlm?.score ?? 0,
          verdict: d.vlm?.verdict ?? "review",
          findings: d.vlm?.findings ?? [],
          // المعاينة الكاملة للمراجع — القرار البشري يحتاج رؤية الوثيقة
          dataUrl: d.dataUrl ?? null,
        })),
      };
    });

    return NextResponse.json({
      submissions,
      pendingCount: queueAgg._count._all,
    });
  } catch (e) {
    logger.error("api/api/admin/kyb", "admin/kyb list error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر جلب طابور توثيق الكيانات — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
