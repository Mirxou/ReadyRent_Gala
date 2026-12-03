'use client';

// ملاحظة: كان هذا المكوّن motion.div بحالة initial opacity:0 — أي أن كل صفحة
// في التطبيق كانت تُرسَل من الخادم مخفية تماماً! إذا تأخر الجافاسكريبت
// (شبكة بطيئة أو iframe المعاينة) بقي محتوى الصفحة كله غير مرئي.
// الآن الحركة CSS خالصة تعمل فور تحميل الورقة الأنيقة دون جافاسكريبت.

export function PageTransition({ children }: { children: React.ReactNode }) {
    return (
        <div className="animate-fade-up">
            {children}
        </div>
    );
}
