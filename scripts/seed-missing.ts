/**
 * seed-missing.ts — one-off idempotent seed for missing data:
 *   disputes + dispute messages, social vouches, identity verification,
 *   platform revenue (DZD, Algerian context, Arabic content).
 *
 * Run: cd /home/z/my-project && bun scripts/seed-missing.ts
 *
 * Safe to re-run: wipes only the tables it seeds
 * (dispute_messages, disputes, social_vouches, identity_verifications,
 * platform_revenue) before inserting. Never touches users/products/bookings.
 */

import { db } from "../src/lib/db";

const NOW = new Date();

const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);
const daysAgo = (d: number, hours = 0) =>
  new Date(NOW.getTime() - d * 86_400_000 - hours * 3_600_000);

async function main() {
  // ─── Existing users (never create new ones) ───
  const users = await db.user.findMany({
    select: { id: true, email: true, role: true },
  });
  const customer =
    users.find((u) => u.email === "user@standard.dz") ??
    users.find((u) => u.role === "customer");
  if (!customer) throw new Error("No customer user found (user@standard.dz)");

  const bookings = await db.booking.findMany({
    where: { userId: customer.id },
    orderBy: { createdAt: "asc" },
    select: { id: true, createdAt: true },
  });

  // Booking that existed before the dispute date (FK-safe), else null.
  const bookingIdFor = (date: Date, pick = 0): string | null => {
    const eligible = bookings.filter((b) => b.createdAt <= date);
    if (eligible.length === 0) return null;
    return eligible[pick % eligible.length].id;
  };

  // ─── Idempotent: clear only the tables we seed ───
  await db.disputeMessage.deleteMany({});
  await db.dispute.deleteMany({});
  await db.socialVouch.deleteMany({});
  await db.identityVerification.deleteMany({});
  await db.platformRevenue.deleteMany({});

  // ─── 1) Disputes (نزاعات) + messages ───
  type Msg = {
    type: "message" | "system";
    message: string;
    afterMin: number; // minutes after dispute creation
  };
  type DisputeSeed = {
    title: string;
    description: string;
    claimType: "damage" | "non_delivery" | "quality" | "general";
    status: string;
    priority: string;
    claimedAmount: number;
    createdAt: Date;
    evidenceUrls?: string[];
    bookingPick?: number;
    messages: Msg[];
  };

  const disputes: DisputeSeed[] = [
    // ── resolved (public justice ledger) — today-ish ──
    {
      title: "تلف في منطقة التطريز",
      description:
        "تم استلام فستان الأعراس وفيه تمزق واضح في منطقة التطريز عند الأكمام. التلف موجود قبل الاستعمال ويظهر في صور الاستلام المرفقة.",
      claimType: "damage",
      status: "resolved",
      priority: "high",
      claimedAmount: 6500,
      createdAt: minutesAgo(50),
      evidenceUrls: [
        "/uploads/evidence/embroidery-tear-1.jpg",
        "/uploads/evidence/embroidery-tear-2.jpg",
      ],
      bookingPick: 0,
      messages: [
        { type: "system", message: "تم فتح ملف النزاع وإشعار الطرفين.", afterMin: 2 },
        {
          type: "message",
          message:
            "السلام عليكم، الفستان وصل وفيه تمزق في التطريز عند الأكمام كما هو ظاهر في الصور، أطلب تعويضاً عن التلف.",
          afterMin: 8,
        },
        {
          type: "system",
          message: "تم تعيين وسيط العدالة لمراجعة الملف.",
          afterMin: 25,
        },
        {
          type: "system",
          message:
            "تم حل النزاع لصالح المستأجر بعد إثبات التلف: تعويض بقيمة 6500 دج من الضمان.",
          afterMin: 45,
        },
      ],
    },
    // ── resolved — ~2 months ago ──
    {
      title: "تأخر في التسليم",
      description:
        "تأخر تسليم فستان المناسبة ثلاثة أيام كاملة عن الموعد المتفق عليه في العقد، ما تسبب في تعطّل حضور مناسبة عائلية.",
      claimType: "non_delivery",
      status: "resolved",
      priority: "medium",
      claimedAmount: 4000,
      createdAt: daysAgo(62),
      messages: [
        { type: "system", message: "تم فتح ملف النزاع وإشعار الطرفين.", afterMin: 5 },
        {
          type: "message",
          message:
            "مرّت ثلاثة أيام على تاريخ التسليم المتفق عليه والفستان لم يصل بعد، لدي مناسبة نهاية هذا الأسبوع.",
          afterMin: 300,
        },
        {
          type: "message",
          message:
            "توصلت برد من البائع يقول إن التأخير من شركة التوصيل، لكن العقد يُلزمه بالتسليم في الموعد المتفق عليه.",
          afterMin: 1800,
        },
        {
          type: "system",
          message:
            "تم حل النزاع بالتراضي: إرجاع مبلغ 4000 دج من الضمان إلى محفظة المستأجر.",
          afterMin: 4800,
        },
      ],
    },
    // ── resolved — ~4 months ago ──
    {
      title: "جودة القماش غير مطابقة",
      description:
        "القماش المستعمل مختلف عن الوصف والصور المعروضة في الإعلان، النوعية أقل بكثير من المتفق عليه عند الحجز.",
      claimType: "quality",
      status: "resolved",
      priority: "medium",
      claimedAmount: 9500,
      createdAt: daysAgo(118),
      messages: [
        { type: "system", message: "تم فتح ملف النزاع وإشعار الطرفين.", afterMin: 6 },
        {
          type: "message",
          message:
            "استلمت القطعة والقماش غير مطابق للصور إطلاقاً، الملمس خفيف واللون بعيد عن المعروض في الإعلان.",
          afterMin: 240,
        },
        {
          type: "system",
          message:
            "تم حل النزاع لصالح المستأجر بعد مقارنة القطعة بالمواصفات: تعويض بقيمة 9500 دج.",
          afterMin: 4320,
        },
      ],
    },
    // ── under_review ──
    {
      title: "أضرار في فستان الزفاف",
      description:
        "وصل فستان الزفاف وفيه بقع دائمة في الذيل لا تُزال بالتنظيف العادي، مع خدوش في التطريز.",
      claimType: "damage",
      status: "under_review",
      priority: "high",
      claimedAmount: 12000,
      createdAt: daysAgo(9),
      evidenceUrls: ["/uploads/evidence/trail-stain-1.jpg"],
      messages: [
        { type: "system", message: "تم فتح ملف النزاع وإشعار الطرفين.", afterMin: 4 },
        {
          type: "message",
          message:
            "الفستان وصل وفيه بقع في الذيل، أرفقت صور الوضع لحظة الاستلام مع الملف.",
          afterMin: 360,
        },
        {
          type: "system",
          message:
            "الملف قيد المراجعة من قبل فريق العدالة، في انتظار رد البائع.",
          afterMin: 2880,
        },
      ],
    },
    {
      title: "طلب استرداد مبلغ الحجز",
      description:
        "إلغاء الحجز قبل 48 ساعة كاملة من الموعد دون إرجاع المبلغ المعلّق في الضمان إلى المحفظة.",
      claimType: "general",
      status: "under_review",
      priority: "medium",
      claimedAmount: 7000,
      createdAt: daysAgo(15),
      messages: [
        { type: "system", message: "تم فتح ملف النزاع وإشعار الطرفين.", afterMin: 5 },
        {
          type: "message",
          message:
            "ألغيت الحجز قبل 48 ساعة كاملة كما ينص العقد، والمبلغ لم يرجع إلى محفظتي حتى الآن.",
          afterMin: 300,
        },
        {
          type: "message",
          message: "أنتظر رد إدارة المحفظة منذ ثلاثة أيام دون جواب.",
          afterMin: 1680,
        },
        {
          type: "system",
          message: "تم تحويل الملف إلى المراجعة من قبل مشرف المحفظة.",
          afterMin: 3000,
        },
      ],
    },
    // ── filed ──
    {
      title: "عدم تسليم الحجز في الموعد",
      description:
        "لم يتم تسليم القطعة المحجوزة في التاريخ المتفق عليه رغم تأكيد الحجز واستيفاء الدفع.",
      claimType: "non_delivery",
      status: "filed",
      priority: "high",
      claimedAmount: 3000,
      createdAt: daysAgo(4),
      messages: [
        { type: "system", message: "تم فتح ملف النزاع وإشعار الطرفين.", afterMin: 3 },
        {
          type: "message",
          message:
            "لم يصل الحجز في الموعد المتفق عليه، المرجو التدخل لاسترجاع المبلغ من الضمان.",
          afterMin: 180,
        },
      ],
    },
    {
      title: "اختلاف في المقاس",
      description:
        "المقاس المطلوب 38 والذي وصل 42، القطعة غير قابلة للاستعمال في المناسبة المتفق عليها.",
      claimType: "quality",
      status: "filed",
      priority: "medium",
      claimedAmount: 8500,
      createdAt: daysAgo(6),
      messages: [
        { type: "system", message: "تم فتح ملف النزاع وإشعار الطرفين.", afterMin: 4 },
        {
          type: "message",
          message:
            "طلبت مقاس 38 ووصلني مقاس 42، القطعة واسعة بشكل لا يصلح للمناسبة، أطلب الاستبدال أو الاسترداد.",
          afterMin: 240,
        },
      ],
    },
    // ── mediation ──
    {
      title: "نزاع حول تكاليف التنظيف",
      description:
        "البائع يطالب بتكاليف تنظيف جاف غير متفق عليها في العقد بعد إرجاع الفستان بحالة سليمة.",
      claimType: "general",
      status: "mediation",
      priority: "medium",
      claimedAmount: 15000,
      createdAt: daysAgo(34),
      messages: [
        { type: "system", message: "تم فتح ملف النزاع وإشعار الطرفين.", afterMin: 5 },
        {
          type: "message",
          message:
            "البائع يخصم 15000 دج من الضمان بذريعة تكاليف تنظيف جاف غير مذكورة في العقد.",
          afterMin: 300,
        },
        {
          type: "system",
          message: "تم تعيين وسيط العدالة لدراسة الملف وعرض حل ودّي.",
          afterMin: 2880,
        },
        {
          type: "message",
          message:
            "أنا مستعد للحل الودي وفق ما ينص عليه العقد، التكاليف غير المتفق عليها لا يجب أن تتحملها.",
          afterMin: 7200,
        },
      ],
    },
  ];

  let disputeCount = 0;
  let messageCount = 0;

  for (const d of disputes) {
    await db.dispute.create({
      data: {
        userId: customer.id,
        bookingId: bookingIdFor(d.createdAt, d.bookingPick ?? 0),
        title: d.title,
        description: d.description,
        claimType: d.claimType,
        status: d.status,
        priority: d.priority,
        claimedAmount: d.claimedAmount,
        evidenceUrls: JSON.stringify(d.evidenceUrls ?? []),
        createdAt: d.createdAt,
        messages: {
          create: d.messages.map((m) => ({
            senderId: m.type === "message" ? customer.id : null,
            type: m.type,
            message: m.message,
            createdAt: new Date(d.createdAt.getTime() + m.afterMin * 60_000),
          })),
        },
      },
    });
    disputeCount++;
    messageCount += d.messages.length;
  }

  // ─── 2) Social vouches (تزكيات) between existing users ───
  const byEmail = (email: string) => users.find((u) => u.email === email);
  const admin = byEmail("admin@standard.dz") ?? users.find((u) => u.role === "admin");
  const vendor = users.find((u) => u.role === "vendor");
  const vouchPairs: { senderId: string; receiverId: string; createdAt: Date }[] = [];

  if (vendor) {
    vouchPairs.push(
      { senderId: vendor.id, receiverId: customer.id, createdAt: daysAgo(75) },
      { senderId: customer.id, receiverId: vendor.id, createdAt: daysAgo(60) },
    );
  }
  if (admin) {
    vouchPairs.push(
      { senderId: customer.id, receiverId: admin.id, createdAt: daysAgo(45) },
      { senderId: admin.id, receiverId: customer.id, createdAt: daysAgo(30) },
    );
    if (vendor) {
      vouchPairs.push({ senderId: admin.id, receiverId: vendor.id, createdAt: daysAgo(20) });
    }
  }

  for (const v of vouchPairs) {
    await db.socialVouch.create({
      data: { senderId: v.senderId, receiverId: v.receiverId, createdAt: v.createdAt },
    });
  }

  // ─── 3) Identity verification — community review (customer) ───
  await db.identityVerification.create({
    data: {
      userId: customer.id,
      facePhoto: "",
      status: "community_review",
      aiScore: 78,
      approvalCount: 3,
      rejectionCount: 0,
      requiredApprovals: 5,
      aiAnalysis: '{"match": true, "quality": "good"}',
      createdAt: daysAgo(9),
    },
  });

  // ─── 4) Platform revenue (DZD, recent months) ───
  const b0 = bookings[0];
  const b1 = bookings[1];
  const revenueRows: {
    source: string;
    amount: number;
    bookingId: string | null;
    rate: number | null;
    note: string;
    createdAt: Date;
  }[] = [
    b0
      ? {
          source: "commission",
          amount: 1892,
          bookingId: b0.id,
          rate: 0.05,
          note: "عمولة حجز — فستان أعراس مكتمل (5%)",
          createdAt: minutesAgo(40),
        }
      : null,
    b1
      ? {
          source: "commission",
          amount: 946,
          bookingId: b1.id,
          rate: 0.05,
          note: "عمولة حجز — طقم تقليدي (5%)",
          createdAt: minutesAgo(25),
        }
      : null,
    {
      source: "commission",
      amount: 2600,
      bookingId: null,
      rate: 0.1,
      note: "عمولة إيجار معدات تصوير احترافية (10%)",
      createdAt: daysAgo(28),
    },
    {
      source: "commission",
      amount: 4400,
      bookingId: null,
      rate: 0.1,
      note: "عمولة حجز قاعة مناسبات (10%)",
      createdAt: daysAgo(92),
    },
    {
      source: "subscription",
      amount: 2500,
      bookingId: null,
      rate: null,
      note: "اشتراك شهري — باقة المصورين المحترفين",
      createdAt: daysAgo(55),
    },
    {
      source: "insurance",
      amount: 1200,
      bookingId: null,
      rate: null,
      note: "تأمين فستان العرس ضد التلف",
      createdAt: daysAgo(40),
    },
  ].filter(Boolean) as NonNullable<(typeof revenueRows)[number]>[];

  await db.platformRevenue.createMany({ data: revenueRows });

  // ─── Confirmation counts ───
  const [
    disputesTotal,
    messagesTotal,
    vouchesTotal,
    idvTotal,
    revenueTotal,
  ] = await Promise.all([
    db.dispute.count(),
    db.disputeMessage.count(),
    db.socialVouch.count(),
    db.identityVerification.count(),
    db.platformRevenue.count(),
  ]);

  console.log("✅ seed-missing.ts — done");
  console.log(`   disputes:                ${disputesTotal} (expected ${disputeCount})`);
  console.log(`   dispute_messages:        ${messagesTotal} (expected ${messageCount})`);
  console.log(`   social_vouches:          ${vouchesTotal} (expected ${vouchPairs.length})`);
  console.log(`   identity_verifications:  ${idvTotal} (expected 1)`);
  console.log(`   platform_revenue:        ${revenueTotal} (expected ${revenueRows.length})`);
  console.log(`   resolved disputes (ledger): ${await db.dispute.count({ where: { status: "resolved" } })}`);
}

main()
  .catch((err) => {
    console.error("❌ seed-missing.ts failed:", err);
    process.exitCode = 1;
  })
  .finally(() => {
    db.$disconnect().catch(() => {});
  });
