import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { checkAdminMutationRateLimit } from "@/lib/rate-limiter";

/**
 * GET /api/admin/branches — قائمة الفروع (منقول من النسخة القديمة، admin/staff).
 * POST /api/admin/branches — إنشاء فرع (المدير فقط + محدد معدل التعديلات).
 * الحقول وفق مخطط Branch والمانح: name مطلوب، والبقية اختيارية
 * (nameAr/code/city/address/phone/email/latitude/longitude/isActive).
 */

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (user.role !== "admin" && user.role !== "staff") {
      return NextResponse.json(
        { error: "هذه الواجهة مخصّصة للإدارة" },
        { status: 403 }
      );
    }

    const branches = await db.branch.findMany({
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({
      branches: branches.map((b) => ({
        id: b.id,
        name: b.name,
        nameAr: b.nameAr,
        code: b.code,
        city: b.city,
        address: b.address,
        phone: b.phone,
        email: b.email,
        isActive: b.isActive,
        createdAt: b.createdAt.toISOString(),
      })),
      total: branches.length,
    });
  } catch (e) {
    console.error("admin branches GET error:", e);
    return NextResponse.json(
      { error: "تعذّر جلب الفروع" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (user.role !== "admin") {
      return NextResponse.json(
        { error: "هذا الإجراء مخصّص للمدير فقط" },
        { status: 403 }
      );
    }

    const rateCheck = await checkAdminMutationRateLimit(user.id);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: "عمليات تعديل كثيرة — تباطأ قليلاً" },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
    }
    const b = body as Record<string, unknown>;

    const name =
      (typeof b.name === "string" ? b.name.trim() : "") ||
      (typeof b.name_ar === "string" ? b.name_ar.trim() : "");
    if (!name) {
      return NextResponse.json(
        { error: "اسم الفرع مطلوب" },
        { status: 400 }
      );
    }
    const str = (v: unknown): string | null =>
      typeof v === "string" && v.trim() ? v.trim() : null;
    const latitude =
      typeof b.latitude === "number" && Number.isFinite(b.latitude)
        ? b.latitude
        : null;
    const longitude =
      typeof b.longitude === "number" && Number.isFinite(b.longitude)
        ? b.longitude
        : null;

    const branch = await db.branch.create({
      data: {
        name,
        nameAr: str(b.name_ar ?? b.nameAr),
        code: str(b.code),
        city: str(b.city),
        address: str(b.address),
        phone: str(b.phone),
        email: str(b.email),
        latitude,
        longitude,
        isActive: b.is_active !== false && b.isActive !== false,
      },
    });

    return NextResponse.json(
      {
        branch: {
          id: branch.id,
          name: branch.name,
          nameAr: branch.nameAr,
          code: branch.code,
          city: branch.city,
          address: branch.address,
          phone: branch.phone,
          email: branch.email,
          isActive: branch.isActive,
          createdAt: branch.createdAt.toISOString(),
        },
      },
      { status: 201 }
    );
  } catch (e) {
    console.error("admin branches POST error:", e);
    return NextResponse.json(
      { error: "تعذّر إنشاء الفرع" },
      { status: 500 }
    );
  }
}
