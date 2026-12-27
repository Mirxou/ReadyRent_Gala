import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/auth-gate";
import { STAFF_ROLES } from "@/lib/roles";

// ═══════════════════════════════════════════════════════════════
// GET /api/admin/kyb — طابور مراجعة توثيق الكيانات التجارية
// (15-KYC-KYB-ACTIVATION — نمط Ballerine: المراجعة البشرية هي
// الرِجل البشرية في مسار الثقة 360°).
// الدخول محصور بـ admin/staff. الطلبات الأحدث أولاً بسقف 100 مع
// بيانات RC/NIF + درجات VLM للوثائق + بيانات المتجر والبائع،
// ومجاميع الحالة (طابور انتظار المراجعة).
// F4 (Phase F) — حد الصور الصادق: التعليق القديم «أول 2KB» لم يطابق
// الكود قط (كان يُعاد الـ dataUrl كاملاً للطاقم والإدارة معاً).
// الحد الصادق الآن: الوثيقة الكاملة (dataUrl) للإدارة admin حصراً —
// نفس حدود مسار القرار (/api/admin/kyb/[id]/decision بـ
// requireRole("admin")) — الطاقم staff يرى البيانات الوصفية
// (النوع/الدرجة/الحكم/الملاحظات) بلا الصور نفسها.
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
    const gate = await requireRole(req, ...STAFF_ROLES);
    if (!gate.ok) return gate.response;
    // F4: الدور صاحب القرار هنا — وثائق KYC حساسة، الصورة الكاملة
    // للإدارة admin حصراً (الطاقم staff يرى البيانات الوصفية فقط).
    const viewerIsAdmin = gate.user.role === "admin";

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
          // F4: الصورة الكاملة للإدارة admin حصراً — الطاقم يرى null
          // (نفس حدود مسار القرار)؛ الواجهة تعالج null بلا كسر
          dataUrl: viewerIsAdmin ? (d.dataUrl ?? null) : null,
        })),
      };
    });

    return NextResponse.json({
      submissions,
      pendingCount: queueAgg._count._all,
    });
  } catch (e) {
    logger.error("api/admin/kyb", "admin/kyb list error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "تعذّر جلب طابور توثيق الكيانات — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
