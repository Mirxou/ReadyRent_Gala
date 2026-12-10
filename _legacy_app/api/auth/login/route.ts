// ═══════════════════════════════════════════════════════════════
// STANDARD.Rent — Auth Login API Route
// POST /api/auth/login/
// ═══════════════════════════════════════════════════════════════

import { NextRequest, NextResponse } from 'next/server';
import { authenticateUser, createSession, formatUserResponse } from '@/lib/auth-server';
import { logger } from '@/lib/logger';
import { checkLoginRateLimit, getClientIp } from '@/lib/rate-limiter';

const SEVEN_DAYS = 7 * 24 * 60 * 60;

export async function POST(request: NextRequest) {
  try {
    // ── Rate limiting: 5 attempts per 15 min per IP ──
    const clientIp = getClientIp(request);
    const rateCheck = await checkLoginRateLimit(clientIp);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          dignity_preserved: true,
          message_ar: 'محاولات تسجيل دخول كثيرة جداً. حاول بعد قليل.',
          message_en: 'Too many login attempts. Please try again later.',
          code: 'RATE_LIMITED',
          retry_after_ms: rateCheck.retryAfterMs,
        },
        { status: 429 }
      );
    }

    // ── Body size limit (max 1KB for email+password) ──
    const bodyText = await request.text();
    if (bodyText.length > 1024) {
      return NextResponse.json(
        { success: false, dignity_preserved: true, message_ar: 'بيانات كبيرة جداً', message_en: 'Request body too large', code: 'PAYLOAD_TOO_LARGE' },
        { status: 413 }
      );
    }
    const body = JSON.parse(bodyText);
    const { email, password } = body;

    if (!email || !password) {
      return NextResponse.json(
        {
          success: false,
          dignity_preserved: true,
          message_ar: 'البريد الإلكتروني وكلمة المرور مطلوبان',
          message_en: 'Email and password are required',
          code: 'MISSING_CREDENTIALS',
        },
        { status: 400 }
      );
    }

    // Authenticate user against DB
    const user = await authenticateUser(email, password);

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          dignity_preserved: true,
          message_ar: 'بيانات الدخول غير صحيحة',
          message_en: 'Invalid email or password',
          code: 'INVALID_CREDENTIALS',
        },
        { status: 401 }
      );
    }

    // Create session
    const token = await createSession(user.id);

    // Build response with Set-Cookie
    // access_token: dual-track auth — the HttpOnly cookie is blocked in
    // cross-origin preview iframes (third-party cookie rules), so the
    // client stores this signed token and sends it as Authorization: Bearer.
    // getSessionFromRequest() validates the Bearer header FIRST, so this is
    // the same server-side-validated session, just over a second channel.
    const response = NextResponse.json(
      {
        success: true,
        dignity_preserved: true,
        data: {
          user: formatUserResponse(user),
          access_token: token,
        },
      },
      { status: 200 }
    );

    // Set HttpOnly session cookie
    // P2-36 fix: __Host- prefix forces secure=true, path=/, no subdomain scope.
    // In dev (NODE_ENV !== 'production') we keep secure=false so localhost
    // over HTTP still works; in prod, __Host- requires HTTPS.
    const cookieName = process.env.NODE_ENV === 'production' ? '__Host-session_token' : 'session_token';
    response.cookies.set(cookieName, token, {
      path: '/',
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: SEVEN_DAYS,
    });

    return response;
  } catch (error) {
    logger.error('Auth/Login', 'Login error', error);
    return NextResponse.json(
      {
        success: false,
        dignity_preserved: true,
        message_ar: 'حدث خطأ داخلي في الخادم',
        message_en: 'Internal server error',
        code: 'INTERNAL_ERROR',
      },
      { status: 500 }
    );
  }
}