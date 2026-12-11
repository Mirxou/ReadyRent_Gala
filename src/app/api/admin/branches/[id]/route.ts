import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { checkAdminMutationRateLimit } from "@/lib/rate-limiter";

/**
 * PATCH /api/admin/branches/[id] — تعديل فرع (المدير فقط، محدد المعدل).
 * DELETE /api/admin/branches/[id] — حذف فرع (المدير فقط، محدد المعدل).
 * الحقول الجزئية وفق المانح: name/nameAr/code/city/address/phone/email/
 * latitude/longitude/isActive — تحديث ما وُجد في الجسم فقط.
 */

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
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

    const { id } = await params;
    const existing = await db.branch.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "الفرع غير موجود" }, { status: 404 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
    }
    const b = body as Record<string, unknown>;

    const data: Record<string, unknown> = {};
    if (typeof b.name === "string" && b.name.trim()) data.name = b.name.trim();
    if (b.nameAr !== undefined) data.nameAr = typeof b.nameAr === "string" && b.nameAr.trim() ? b.nameAr.trim() : b.nameAr;
    if (b.name_ar !== undefined) data.nameAr = typeof b.name_ar === "string" && b.name_ar.trim() ? b.name_ar.trim() : b.name_ar;
    if (b.code !== undefined) data.code = typeof b.code === "string" && b.code.trim() ? b.code.trim() : b.code;
    if (b.city !== undefined) data.city = typeof b.city === "string" && b.city.trim() ? b.city.trim() : b.city;
    if (b.address !== undefined) data.address = typeof b.address === "string" && b.address.trim() ? b.address.trim() : b.address;
    if (b.phone !== undefined) data.phone = typeof b.phone === "string" && b.phone.trim() ? b.phone.trim() : b.phone;
    if (b.email !== undefined) data.email = typeof b.email === "string" && b.email.trim() ? b.email.trim() : b.email;
    if (typeof b.latitude === "number" && Number.isFinite(b.latitude)) data.latitude = b.latitude;
    if (typeof b.longitude === "number" && Number.isFinite(b.longitude)) data.longitude = b.longitude;
    if (b.isActive !== undefined) data.isActive = b.isActive === true || (b.is_active === true);
    else if (b.is_active !== undefined) data.isActive = b.is_active === true;

    if (Object.keys(data).length === 0) {
      return NextResponse.json(
        { error: "لا توجد حقول قابلة للتعديل في الطلب" },
        { status: 400 }
      );
    }

    const branch = await db.branch.update({ where: { id }, data });

    return NextResponse.json({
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
    });
  } catch (e) {
    console.error("admin branch PATCH error:", e);
    return NextResponse.json(
      { error: "تعذّر تحديث الفرع" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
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

    const { id } = await params;
    const existing = await db.branch.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "الفرع غير موجود" }, { status: 404 });
    }

    await db.branch.delete({ where: { id } });

    return NextResponse.json({ ok: true, id });
  } catch (e) {
    console.error("admin branch DELETE error:", e);
    return NextResponse.json(
      { error: "تعذّر حذف الفرع" },
      { status: 500 }
    );
  }
}
