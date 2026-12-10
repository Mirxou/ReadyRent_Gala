// ═══════════════════════════════════════════════════════════════
// STANDARD.Rent — Auth Register API Route
// POST /api/auth/register/
// ═══════════════════════════════════════════════════════════════

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { hashPassword, createSession, formatUserResponse } from '@/lib/auth-server';
import { registerSchema, validateBody } from '@/lib/validators';
import { logger } from '@/lib/logger';
import { checkRegisterRateLimit, getClientIp } from '@/lib/rate-limiter';
import { sendEmail } from '@/lib/email';
import { welcomeEmail } from '@/lib/email-templates';

const SEVEN_DAYS = 7 * 24 * 60 * 60;

export async function POST(request: NextRequest) {
  try {
    // ── Rate limiting: 3 attempts per 60 min per IP ──
    const clientIp = getClientIp(request);
    const rateCheck = await checkRegisterRateLimit(clientIp);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          dignity_preserved: true,
          message_ar: 'محاولات تسجيل كثيرة. حاول بعد ساعة.',
          message_en: 'Too many registration attempts. Please try again in an hour.',
          code: 'RATE_LIMITED',
          retry_after_ms: rateCheck.retryAfterMs,
        },
        { status: 429 }
      );
    }

    const bodyText = await request.text();
    if (bodyText.length > 1024) {
      return NextResponse.json(
        { success: false, dignity_preserved: true, message_ar: 'بيانات كبيرة جداً', message_en: 'Request body too large', code: 'PAYLOAD_TOO_LARGE' },
        { status: 413 }
      );
    }
    const body = JSON.parse(bodyText);

    // ── Field-name normalization ──
    // The register page (react-hook-form) sends `password_confirm` while the
    // schema expects `confirmPassword`. Accept both so registration never
    // breaks on either client shape.
    if (body && body.confirmPassword === undefined && typeof body.password_confirm === 'string') {
      body.confirmPassword = body.password_confirm;
    }

    // ── Zod validation ──
    const vResult = validateBody(registerSchema, body);
    if (!vResult.success) {
      return NextResponse.json(
        { success: false, dignity_preserved: true, message_ar: vResult.message, message_en: vResult.message, code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }

    const { email, password, username, first_name, last_name, phone, role, business_name, city } = vResult.data;

    // Check if email already exists
    const existingUser = await db.user.findUnique({ where: { email } });
    if (existingUser) {
      return NextResponse.json(
        {
          success: false,
          dignity_preserved: true,
          message_ar: 'هذا البريد الإلكتروني مسجل مسبقاً',
          message_en: 'This email is already registered',
          code: 'EMAIL_EXISTS',
        },
        { status: 409 }
      );
    }

    // Check if username already exists (if provided)
    if (username) {
      const existingUsername = await db.user.findFirst({ where: { username } });
      if (existingUsername) {
        return NextResponse.json(
          {
            success: false,
            dignity_preserved: true,
            message_ar: 'اسم المستخدم مستخدم مسبقاً',
            message_en: 'Username is already taken',
            code: 'USERNAME_EXISTS',
          },
          { status: 409 }
        );
      }
    }

    // Hash password
    const passwordHash = await hashPassword(password);

    // Create user in DB
    const user = await db.user.create({
      data: {
        email,
        passwordHash,
        username: username || null,
        firstName: first_name || null,
        lastName: last_name || null,
        phone: phone || null,
        role: role ?? 'customer',
      },
    });

    // ── Vendor onboarding ──
    // Sellers/service providers register with role=vendor: create the linked
    // Vendor profile immediately so the vendor dashboard, product creation
    // and marketplace presence all work from the very first login.
    if (role === 'vendor') {
      const displayName = business_name || [first_name, last_name].filter(Boolean).join(' ') || username || email;
      await db.vendor.create({
        data: {
          name: displayName,
          nameAr: business_name || displayName,
          descriptionAr: null,
          city: city || null,
          location: city || null,
          userId: user.id,
          isActive: true,
          joinedDate: new Date().toISOString().slice(0, 10),
        },
      });
    }

    // Create session
    const token = await createSession(user.id);

    // Build response with Set-Cookie
    // access_token: dual-track auth (see login route for rationale) —
    // required because cross-origin preview iframes block the session cookie.
    const response = NextResponse.json(
      {
        success: true,
        dignity_preserved: true,
        data: {
          user: formatUserResponse(user),
          access_token: token,
        },
      },
      { status: 201 }
    );

    // Set HttpOnly session cookie
    // P2-36 fix: __Host- prefix in production (forces secure=true, path=/, no subdomain)
    const cookieName = process.env.NODE_ENV === 'production' ? '__Host-session_token' : 'session_token';
    response.cookies.set(cookieName, token, {
      path: '/',
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: SEVEN_DAYS,
    });

    // Send welcome email (fire-and-forget — don't block response)
    const displayName = user.firstName || user.username || user.email;
    sendEmail({
      to: user.email,
      subject: 'مرحباً بك في STANDARD.Rent 🚗',
      html: welcomeEmail(displayName),
    }).catch(() => {/* already logged inside sendEmail */});

    return response;
  } catch (error) {
    logger.error('Auth/Register', 'Registration error', error);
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