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
  | { ok: false; error: string; status: number };

/** تحليل استجابة الخادم بشكل موحد: خطأ JSON ثم الرسالة النصية ثم الافتراض. */
async function extractError(res: Response): Promise<string> {
  const j = (await res.json().catch(() => null)) as { error?: string } | null;
  return j?.error ?? `فشل الطلب (${res.status})`;
}

/** GET — يعيد اتحاد بيت العودة؛ 401 يُترك للمتصل (لا إعادة توجيه صامتة). */
export async function apiGet<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, init);
    if (!res.ok) return { ok: false, error: await extractError(res), status: res.status };
    const data = (await res.json()) as T;
    return { ok: true, data, status: res.status };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "تعذّر الاتصال بالخادم",
      status: 0,
    };
  }
}

/** POST/PATCH/DELETE — جسم JSON تلقائي، نفس الاتحاد. */
export async function apiSend<T>(
  url: string,
  method: "POST" | "PATCH" | "PUT" | "DELETE",
  body?: unknown,
  init?: RequestInit
): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      ...init,
      method,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) return { ok: false, error: await extractError(res), status: res.status };
    const data = (await res.json().catch(() => null)) as T | null;
    return { ok: true, data: data as T, status: res.status };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "تعذّر الاتصال بالخادم",
      status: 0,
    };
  }
}
