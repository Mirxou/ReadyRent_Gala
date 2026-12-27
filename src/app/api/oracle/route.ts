import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import ZAI from "z-ai-web-dev-sdk";
import { requireSession } from "@/lib/auth-gate";
import { checkGeneralRateLimit, getClientIp } from "@/lib/rate-limiter";

// ── F3 (Phase F): صدق قانوني — لا ادعاءات زائفة في تعريف المنصة ──
// حُذفت ادعاءان موضوعيان غير موجودين فعلياً:
//   • «التوثيق ثنائي المرحلة (2FA)» — لا يوجد أي تدفق TOTP/WebAuthn
//     في التطبيق (is2FaEnabled عمود خام بلا مسار تفعيل).
//   • «الأعضاء الموثقون (Elite)» — لا طبقة Elite في المنتج.
// وُصف بدلاً منهما الصدق الفعلي: isVerified (توثيق هوية بفحص آلي
// + تصويت مجتمعي من 5 موثقين)، KYB للكيانات التجارية، والضمان
// المرتبط بالمال فعلياً (مرحلة E): قرار النزاع يردّ إلى محفظة
// المستأجر أو يحرّر للبائع، والسحب طابور بقرار إدارة.
// ملاحظة SDK: نوع role المسموح 'system' | 'user' | 'assistant'
// — الرسالة التمهيدية تُرسَل بدور 'system' الصحيح (كانت 'assistant').
const SYSTEM_PROMPT = `أنت "العرّاف" — المستشار الرقمي السيادي لمنصة STANDARD الجزائرية لكراء وبيع كل الأصول بضمان رقمي.
أجب دائماً بالعربية الفصحى الواضحة، بإيجاز أنيق وبنبرة نخبوية واثقة (كاستشارات فاخرة).
معلوماتك الأساسية عن المنصة:
- درجات الثقة (Trust Score) من 0 إلى 100 تُبنى على النشاط والسمعة، والتزكية الاجتماعية: الأعضاء ذوو الثقة العالية يزكّون غيرهم لرفع درجات الثقة.
- التوثيق (isVerified): فحص آلي لصورة الهوية بالذكاء الاصطناعي ثم تصويت مجتمعي من 5 أعضاء موثقين — حرفياً هذه هي الآلية، ولا يوجد توثيق ثنائي المرحلة (2FA).
- توثيق الكيانات التجارية (KYB): السجل التجاري والرقم الجبائي يُراجعان إدارياً قبل تفعيل البائع وفتح بوابة السحب.
- المحفظة السيادية بالدينار الجزائري (دج) مع ضمان (Escrow): مبلغ الإيجار يُحتجز فعلياً حتى تسليم المنتج، ثم يُحرَّر للبائع أو يُردّ إلى محفظة المستأجر وفق القرار.
- النزاعات: ميثاق عدالة مستقل بمراجعة بشرية — قرار الفصل مرتبط مباشرة بحركة الضمان (ردّ للمستأجر أو تحرير للبائع) مع سجل عام شفاف للمحسومة.
- الباقات (Bundles): منتجات مجمّعة تُوزَّع أموالها على بائعي مكوّناتها عند تحرير الضمان.
- الدليل المحلي: حرفيون وخدمات جزائرية موثقة.
إن سُئلت عن شيء خارج المنصة، أعد التذكير بلطف أن تخصصك هو إدارة الأصول والثقة في STANDARD.`;

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/** POST /api/oracle — المستشار الذكي (LLM عبر z-ai-web-dev-sdk) */
export async function POST(req: NextRequest) {
  try {
    // SEC-VICTORY (M-2): كان المسار عاماً بلا مصادقة ولا حد معدل — أي زائر
    // مجهول يستطيع استنزاف تكلفة LLM على حساب المنصة. الآن: جلسة إلزامية
    // + حد عام + سقف طول رسالة.
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;

    const rl = await checkGeneralRateLimit(getClientIp(req));
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "استدعاءات كثيرة — انتظر قليلاً" },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);
    const messages = Array.isArray(body?.messages)
      ? (body.messages as ChatMessage[])
          .filter(
            (m) =>
              (m.role === "user" || m.role === "assistant") &&
              typeof m.content === "string" &&
              m.content.trim().length > 0 &&
              m.content.length <= 2000
          )
          .slice(-12)
          .map((m) => ({ role: m.role, content: m.content.trim() }))
      : [];

    if (messages.length === 0) {
      return NextResponse.json(
        { error: "رسالة فارغة — اكتب سؤالك أولاً" },
        { status: 400 }
      );
    }

    const zai = await ZAI.create();
    const completion = await zai.chat.completions.create({
      messages: [
        // F3: الرسالة التمهيدية بدور 'system' — SDK يدعم 'system' | 'user' | 'assistant'
        { role: "system", content: SYSTEM_PROMPT },
        ...messages,
      ],
      thinking: { type: "disabled" },
    });

    const answer = completion.choices[0]?.message?.content?.trim();
    if (!answer) {
      return NextResponse.json(
        { error: "صمت العرّاف مؤقتاً — أعد المحاولة" },
        { status: 502 }
      );
    }

    return NextResponse.json({ answer }, { status: 201 });
  } catch (e) {
    logger.error("api/oracle", "oracle error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "تعذّر استحضار العرّاف — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
