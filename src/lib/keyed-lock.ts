// ═══════════════════════════════════════════════════════════════
// القفل المفتاحي المشترك — المصدر الوحيد لنمط خريطة الوعد.
// الاستحواذ الذرّي عبر SQLite (كاتب وحيد) يحكم عبر النسخ المتعددة،
// وداخل النسخة الواحدة يسلسل هذا القفل الوصول لكل مفتاح: الفائز
// ينفّذ بلا مزاحمة، والخاسرون يصلون للحالة الجديدة فيقرؤون 400 نظيف.
// كل وحدة تملك خريطتها (createKeyedLock) — لا حالة مشتركة بينها.
// ═══════════════════════════════════════════════════════════════

export type KeyedLock = <T>(key: string, fn: () => Promise<T>) => Promise<T>;

/** مصنع قفل مفتاحي — خريطة وعد قياسية بلا اعتماد خارجي. */
export function createKeyedLock(): KeyedLock {
  const locks = new Map<string, Promise<void>>();
  return <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    const prev = locks.get(key) ?? Promise.resolve();
    const task = prev.catch(() => undefined).then(fn);
    const chained = task.then(
      () => undefined,
      () => undefined
    );
    locks.set(key, chained);
    void chained.then(() => {
      if (locks.get(key) === chained) locks.delete(key);
    });
    return task;
  };
}
