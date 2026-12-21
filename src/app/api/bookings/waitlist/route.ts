import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";

/**
 * قائمة الانتظار (حرفي من القديم): انضم عند عدم توفر المنتج/تعارض التواريخ.
 */
export async function GET(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;
    const items = await db.waitlistItem.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 30,
    });
    return NextResponse.json({
      items: items.map((w) => ({
        id: w.id,
        productId: w.productId,
        productName: w.productName,
        productImage: w.productImage,
        pricePerDay: w.pricePerDay,
        preferredStart: w.preferredStart,
        status: w.status,
      })),
    });
  } catch (e) {
    logger.error("api/bookings/waitlist", "waitlist GET error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: "تعذّر تحميل قائمة الانتظار" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    const body = await req.json().catch(() => null);
    const productId = typeof body?.productId === "string" ? body.productId : "";
    if (!productId) {
      return NextResponse.json({ error: "معرّف المنتج مطلوب" }, { status: 400 });
    }

    const product = await db.product.findUnique({ where: { id: productId } });
    if (!product) {
      return NextResponse.json({ error: "المنتج غير موجود" }, { status: 404 });
    }

    const existing = await db.waitlistItem.findFirst({
      where: { userId: user.id, productId, status: "waiting" },
    });
    if (existing) {
      return NextResponse.json(
        { error: "أنت في قائمة الانتظار لهذا المنتج بالفعل", item: { id: existing.id } },
        { status: 409 }
      );
    }

    const item = await db.waitlistItem.create({
      data: {
        userId: user.id,
        productId,
        productName: product.nameAr,
        productImage: product.primaryImage,
        pricePerDay: product.pricePerDay,
        preferredStart: typeof body?.preferredStart === "string" ? body.preferredStart : null,
      },
    });

    await db.notification
      .create({
        data: {
          userId: user.id,
          type: "booking",
          title: "تم الانضمام لقائمة الانتظار",
          message: `سنُعلمك فور توفر «${product.nameAr ?? "المنتج"}» للتأجير.`,
        },
      })
      .catch((e) => logger.error("side-effect", "best-effort state update failed", { error: e instanceof Error ? e.message : String(e) }));

    return NextResponse.json(
      { item: { id: item.id, productId: item.productId, status: item.status } },
      { status: 201 }
    );
  } catch (e) {
    logger.error("api/bookings/waitlist", "waitlist POST error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: "تعذّر الانضمام لقائمة الانتظار" }, { status: 500 });
  }
}
