import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import ZAI from "z-ai-web-dev-sdk";
import { getSessionUser } from "@/lib/session";
import { checkGeneralRateLimit, getClientIp } from "@/lib/rate-limiter";

const SYSTEM_PROMPT = `أنت "العرّاف" — المستشار الرقمي السيادي لمنصة STANDARD الجزائرية لكراء وبيع كل الأصول بضمان رقمي.
أجب دائماً بالعربية الفصحى الواضحة، بإيجاز أنيق وبنبرة نخبوية واثقة (كاستشارات فاخرة).
معلوماتك الأساسية عن المنصة:
- درجات الثقة (Trust Score) من 0 إلى 100، والأعضاء الموثقون (Elite) يتمتعون بمزايا أعلى.
- المحفظة السيادية بالدينار الجزائري (دج) مع ضمان (Escrow) يُحتجز فيه المبلغ حتى تسليم المنتج.
- التزكية الاجتماعية: الأعضاء ذوو الثقة العالية يزكّون غيرهم لرفع درجات الثقة.
- التوثيق ثنائي المرحلة (2FA) لحماية الحساب، وتوثيق الهوية عبر تصويت مجتمعي من 5 موثّقين.
- ميثاق العدالة المستقل لتسوية النزاعات مع سجل عام شفاف للمحسومة.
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
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json(
        { error: "سجّل الدخول لاستدعاء العرّاف" },
        { status: 401 }
      );
    }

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
        { role: "assistant", content: SYSTEM_PROMPT },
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
    logger.error("api/api/oracle", "oracle error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر استحضار العرّاف — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
