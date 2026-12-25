// ═══════════════════════════════════════════════════════════════
// STANDARD — اختبار المسار الذهبي الشامل (API-level E2E)
// دخول → حجز → تعبئة محفظة (topup→confirm = التسوية الموحدة) →
// سداد ضمان → عقد ببصمة SHA-256 → توقيع مكتوب → تحرير الضمان →
// محاسبة القيود (DEPOSIT/EXPENDITURE/ESCROW_HELD/ESCROW_RELEASED/INCOME).
// يضرب الخادم الحي على :3000 — بلا محاكاة: نفس ما يفعله الزبون.
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import {
  api,
  createFreshTestUser,
  pickCheapestRentalProduct,
  futureDatePair,
  BASE_URL,
  type RentalProduct,
  cleanupTestUserData,
} from "./helpers";

afterAll(async () => {
  await cleanupTestUserData();
});

const TYPED_SIGNER = "مختبر الجودة السيادي";

// حالة مشتركة بين خطوات المسار (تسلسل حتمي — bun test تنفيذ تتابعي)
let cookie = "";
let product: RentalProduct;
let dates: { startDate: string; endDate: string };
let bookingId = "";
let contractId = "";
let quote = { rent: 0, deposit: 0, charge: 0 };
let walletBeforePay = 0;

beforeAll(async () => {
  // الخادم يجب أن يكون حياً — رسالة واضحة بدل أخطاء fetch مبعثرة
  const health = await api<{ status: string }>("GET", "/api/health");
  if (health.status !== 200) {
    throw new Error(
      `الخادم غير حي على ${BASE_URL} (health=${health.status}) — شغّل bun run dev أولاً`
    );
  }
  product = await pickCheapestRentalProduct();
  dates = futureDatePair();
  const user = await createFreshTestUser();
  const login = await api<{ user?: { id: string } }>("POST", "/api/auth/login", {
    body: { email: user.email, password: user.password },
  });
  if (login.status !== 200 || !login.sessionToken) {
    throw new Error(`فشل تهيئة الجلسة (${login.status})`);
  }
  cookie = login.sessionToken;
});

describe("المسار الذهبي: دخول → حجز → محفظة → ضمان → عقد → توقيع → تحرير", () => {
  test("المصادقة: بريد غير موجود → 401 (لا تسريب وجود الحساب)", async () => {
    const r = await api("POST", "/api/auth/login", {
      body: { email: "nonexistent-golden@standard.dz", password: "whatever#123" },
    });
    expect(r.status).toBe(401);
  });

  test("الحجز: إنشاء حجز مستقبلي → pending/none + quote متسق رياضياً", async () => {
    const r = await api<{
      booking: { id: string; status: string; escrowStatus: string };
      quote: { rent: number; deposit: number; charge: number };
    }>("POST", "/api/bookings", {
      cookie,
      body: {
        productId: product.id,
        startDate: dates.startDate,
        endDate: dates.endDate,
        notes: "اختبار المسار الذهبي الآلي",
      },
    });
    expect(r.status).toBe(201);
    expect(r.data.booking.status).toBe("pending");
    expect(r.data.booking.escrowStatus).toBe("none");
    bookingId = r.data.booking.id;

    // رياضيات الضمان السيادي: وديعة صريحة تغلب؛ وإلا 30% من الكراء
    quote.rent = r.data.quote.rent;
    quote.deposit = r.data.quote.deposit;
    quote.charge = r.data.quote.charge;
    const expectedDeposit =
      product.depositAmount && product.depositAmount > 0
        ? Math.round(product.depositAmount)
        : Math.ceil(quote.rent * 0.3);
    expect(quote.rent).toBe(product.pricePerDay); // يوم واحد (فرق تاريخ = 1)
    expect(quote.deposit).toBe(expectedDeposit);
    expect(quote.charge).toBe(quote.rent + quote.deposit);
  });

  test("الحجز: تعارض نفس التواريخ → 409 DATE_CONFLICT (القفل الزمني)", async () => {
    const r = await api<{ code?: string }>("POST", "/api/bookings", {
      cookie,
      body: { productId: product.id, startDate: dates.startDate, endDate: dates.endDate },
    });
    expect(r.status).toBe(409);
    expect(r.data.code).toBe("DATE_CONFLICT");
  });

  test("المحفظة: وصول بلا كوكي → 401", async () => {
    const r = await api("GET", "/api/wallet");
    expect(r.status).toBe(401);
  });

  test("المحفظة: تعبئة دون الحد الأدنى 500 → 400", async () => {
    const r = await api("POST", "/api/wallet/topup", {
      cookie,
      body: { amount: 100 },
    });
    expect(r.status).toBe(400);
  });

  test("المحفظة: topup→confirm (التسوية الموحدة) → رصيد دقيق 0+N", async () => {
    const amount = quote.charge + 500; // يكفي السداد + هامش مضمون
    const init = await api<{ mode: string; paymentId: string; amount: number }>(
      "POST",
      "/api/wallet/topup",
      { cookie, body: { amount } }
    );
    expect(init.status).toBe(201);
    expect(init.data.mode).toBe("sandbox_card"); // dev بلا مفتاح Chargily — مسار التسوية نفسه
    expect(init.data.amount).toBe(amount);

    const confirm = await api<{ mode: string; walletBalance: number }>(
      "POST",
      "/api/wallet/topup/confirm",
      { cookie, body: { paymentId: init.data.paymentId } }
    );
    expect(confirm.status).toBe(200);
    expect(confirm.data.mode).toBe("sandbox_card_settled");
    expect(confirm.data.walletBalance).toBe(amount); // مستخدم جديد: 0 + N
    walletBeforePay = confirm.data.walletBalance;
  });

  test("المحفظة: تأكيد مزدوج لنفس الدفعة → 409 (لا ازدواجية تسوية)", async () => {
    const init = await api<{ paymentId: string }>("POST", "/api/wallet/topup", {
      cookie,
      body: { amount: 500 },
    });
    expect(init.status).toBe(201);
    const first = await api("POST", "/api/wallet/topup/confirm", {
      cookie,
      body: { paymentId: init.data.paymentId },
    });
    expect(first.status).toBe(200);
    walletBeforePay += 500; // تأكيد أول ناجح زاد الرصيد فعلياً
    const second = await api("POST", "/api/wallet/topup/confirm", {
      cookie,
      body: { paymentId: init.data.paymentId },
    });
    expect(second.status).toBe(409);
  });

  test("السداد: من المحفظة → confirmed/held + خصم دقيق + contractId", async () => {
    const pay = await api<{
      booking: { id: string; status: string; escrowStatus: string };
      charge: number;
      contractId: string | null;
    }>("POST", `/api/bookings/${bookingId}/pay`, { cookie });
    expect(pay.status).toBe(201);
    expect(pay.data.booking.status).toBe("confirmed");
    expect(pay.data.booking.escrowStatus).toBe("held");
    expect(pay.data.charge).toBe(quote.charge);
    if (pay.data.contractId) contractId = pay.data.contractId;

    const wallet = await api<{ walletBalance: number }>("GET", "/api/wallet", { cookie });
    expect(wallet.status).toBe(200);
    expect(wallet.data.walletBalance).toBe(walletBeforePay - quote.charge);
    walletBeforePay = wallet.data.walletBalance;
  });

  test("السداد: سداد مكرر → 400 (الحالة لا تسمح)", async () => {
    const r = await api("POST", `/api/bookings/${bookingId}/pay`, { cookie });
    expect(r.status).toBe(400);
  });

  test("العقد: مسودة ببصمة SHA-256 سليمة (verified=true) + أطراف", async () => {
    // إن لم يُلتقط من السداد نأخذه من قائمة الحجوزات
    if (!contractId) {
      const list = await api<{
        bookings: { id: string; contract: { id: string; status: string } | null }[];
      }>("GET", "/api/bookings", { cookie });
      const b = list.data.bookings?.find((x) => x.id === bookingId);
      contractId = b?.contract?.id ?? "";
    }
    expect(contractId).toBeTruthy();

    const detail = await api<{
      contract: {
        status: string;
        contractHash: string;
        verified: boolean;
        parties: { role: string; signed?: boolean }[];
      };
    }>("GET", `/api/contracts/${contractId}`, { cookie });
    expect(detail.status).toBe(200);
    expect(detail.data.contract.status).toBe("draft");
    expect(detail.data.contract.verified).toBe(true); // إعادة حساب الخادم تطابق البصمة
    expect(detail.data.contract.contractHash).toMatch(/^[a-f0-9]{64}$/); // SHA-256
    expect(detail.data.contract.parties.some((p) => p.role === "renter")).toBe(true);
    expect(detail.data.contract.parties.some((p) => p.role === "vendor")).toBe(true);
  });

  test("التوقيع: مكتوب (القانون 18-05) → signed؛ إعادة التوقيع → 400", async () => {
    const sign = await api<{ contract: { status: string; signedAt: string | null } }>(
      "POST",
      `/api/contracts/${contractId}/sign`,
      { cookie, body: { signatureType: "typed", typedName: TYPED_SIGNER } }
    );
    expect(sign.status).toBe(200);
    expect(sign.data.contract.status).toBe("signed");
    expect(sign.data.contract.signedAt).toBeTruthy();

    const resign = await api("POST", `/api/contracts/${contractId}/sign`, {
      cookie,
      body: { signatureType: "typed", typedName: TYPED_SIGNER },
    });
    expect(resign.status).toBe(400); // المسودة فقط قابلة للتوقيع
  });

  test("التحرير: escrow → released/completed + إعادة الوديعة بدقة + عقد نهائي", async () => {
    const rel = await api<{
      booking: { status: string; escrowStatus: string };
      depositReturned: number;
      contractFinalized: boolean;
      vendorNetAmount: number;
    }>("POST", `/api/bookings/${bookingId}/release-escrow`, { cookie });
    expect(rel.status).toBe(200);
    expect(rel.data.booking.status).toBe("completed");
    expect(rel.data.booking.escrowStatus).toBe("released");
    expect(rel.data.depositReturned).toBe(quote.deposit); // الوديعة كاملة وليست مكتسبة
    expect(rel.data.contractFinalized).toBe(true);
    // عمولة 10% الافتراضية على الكراء (feePayer=vendor الافتراضي التاريخي)
    expect(rel.data.vendorNetAmount).toBe(quote.rent - Math.round((quote.rent * 10) / 100));

    const wallet = await api<{ walletBalance: number }>("GET", "/api/wallet", { cookie });
    expect(wallet.data.walletBalance).toBe(walletBeforePay + quote.deposit);
  });

  test("التحرير: إعادة التحرير → 400 (الضمان لم يعد محتجزاً)", async () => {
    const r = await api("POST", `/api/bookings/${bookingId}/release-escrow`, { cookie });
    expect(r.status).toBe(400);
  });

  test("المحاسبة: قيود DEPOSIT/EXPENDITURE/ESCROW_HELD/ESCROW_RELEASED/INCOME كلها مسجلة", async () => {
    const w = await api<{ transactions: { type: string; referenceId: string | null }[] }>(
      "GET",
      "/api/wallet",
      { cookie }
    );
    expect(w.status).toBe(200);
    const types = new Set(w.data.transactions.map((t) => t.type));
    for (const t of ["DEPOSIT", "EXPENDITURE", "ESCROW_HELD", "ESCROW_RELEASED", "INCOME"]) {
      expect(types.has(t)).toBe(true);
    }
    // قيود هذا الحجز تحديداً تشير إليه بمرجع صريح
    const bookingTypes = w.data.transactions
      .filter((t) => t.referenceId === bookingId)
      .map((t) => t.type);
    expect(bookingTypes).toContain("EXPENDITURE");
    expect(bookingTypes).toContain("ESCROW_HELD");
    expect(bookingTypes).toContain("ESCROW_RELEASED");
  });

  test("الحالة النهائية: الحجز completed/released في قائمة الحجوزات", async () => {
    const list = await api<{
      bookings: { id: string; status: string; escrowStatus: string }[];
    }>("GET", "/api/bookings", { cookie });
    expect(list.status).toBe(200);
    const b = list.data.bookings?.find((x) => x.id === bookingId);
    expect(b?.status).toBe("completed");
    expect(b?.escrowStatus).toBe("released");
  });
});
