// ═══════════════════════════════════════════════════════════════
// STANDARD — عميل API الموحد للواجهة (الاتفاقية الوحيدة)
// استُحدث بموجة W25: بدل ~107 موقعاً يكرر fetch/ok/json/error يدوياً،
// الحد الأدنى الذكي: طلب واحد → اتحاد بيت العودة نفسه الذي تعيده
// نوى المسار ({ ok, data } | { ok: false, error, status }).
// لا تخزين ولا أطر — اتفاقية تحليل JSON وخطأ واحدة فقط.
// الهجرة تزحف تدريجياً: كل موجة تعيد توصيل ما تلمسه.
// ═══════════════════════════════════════════════════════════════

export type ApiResult<T> =
  | { ok: true; data: T; status: number }
  | { ok: false; error: string; status: number; /** رمز الخطأ الميكانيكي من الخادم (KYC_REQUIRED، DATE_CONFLICT، UNAVAILABLE، INSUFFICIENT_BALANCE...) */ code?: string };

/** تحليل استجابة الخادم بشكل موحد: خطأ JSON ثم الرسالة النصية ثم الافتراض. */
async function extractError(res: Response): Promise<{ error: string; code?: string }> {
  const j = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
  return {
    error: j?.error ?? `فشل الطلب (${res.status})`,
    code: typeof j?.code === "string" ? j.code : undefined,
  };
}

/** GET — يعيد اتحاد بيت العودة؛ 401 يُترك للمتصل (لا إعادة توجيه صامتة). */
export async function apiGet<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, init);
    if (!res.ok) {
      const { error, code } = await extractError(res);
      return { ok: false, error, status: res.status, code };
    }
    // جسم 200 قد يكون فارغاً (204/محمول بلا payload) — ليس فشل تحليل.
    const text = await res.text();
    const data = (text ? JSON.parse(text) : null) as T;
    return { ok: true, data, status: res.status };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "تعذّر الاتصال بالخادم",
      status: 0,
    };
  }
}

/** نتيجة الإرسال — جسم الاستجابة قد يكون غائباً فعلاً (204/نواة بلا
 *  payload) فـdata هنا صادقة النوع: T | null بدل إكراه null إلى T. */
export type ApiSendResult<T> =
  | { ok: true; data: T | null; status: number }
  | { ok: false; error: string; status: number; code?: string };

/** POST/PATCH/DELETE — جسم JSON تلقائي، نفس الاتحاد. */
export async function apiSend<T>(
  url: string,
  method: "POST" | "PATCH" | "PUT" | "DELETE",
  body?: unknown,
  init?: RequestInit
): Promise<ApiSendResult<T>> {
  try {
    const res = await fetch(url, {
      ...init,
      method,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      const { error, code } = await extractError(res);
      return { ok: false, error, status: res.status, code };
    }
    const parsed: unknown = await res.json().catch(() => null);
    return { ok: true, data: (parsed ?? null) as T | null, status: res.status };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "تعذّر الاتصال بالخادم",
      status: 0,
    };
  }
}
