import { createServer } from 'http';
import { Server } from 'socket.io';
import { Database } from 'bun:sqlite';
import { createHash } from 'crypto';

// ──── Configuration ────
// SEC-WS-AUTH (M-6): مصادقة الجلسة الآن مطابقة تماماً لآلية التطبيق:
//   1. الكوكي الصحيح sr_session (كان session_token — اسم لا يضعه التطبيق)
//   2. بصمة SHA-256 للرمز قبل المقارنة (التطبيق يخزّن البصمة — P0-1)
//   3. المقارنة الزمنية بالملّي ثانية (expires_at عمود epoch-ملّي ثانية،
//      و datetime('now') يعيد نصاً ثانويًا فكانت النتيجة دائماً فارغة)
// NEXTAUTH_SECRET لم يعد مطلوباً هنا — لم يكن التطبيق يوقّع الرموز أصلاً.
const DB_PATH = process.env.DB_PATH || '/app/data/custom.db';

// P2 fix: ALLOWED_ORIGINS env-configurable (was hardcoded with a production IP)
const DEFAULT_ORIGINS = ['http://localhost:3000', 'http://localhost:3001'];
const ALLOWED_ORIGINS = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map(s => s.trim()).filter(Boolean)
  : DEFAULT_ORIGINS;

const AUTH_TIMEOUT_MS = 10_000; // 10 seconds

// ──── SQLite (read-only — shared with Next.js Prisma) ────
let db: Database | null = null;
try {
  db = new Database(DB_PATH, { readonly: true });
} catch (err) {
  console.error(`[DB] Failed to open ${DB_PATH}:`, err);
}

// ──── Session Validation ────
// Table name is "sessions" (Prisma @@map("sessions") from model Session)
function validateSession(rawToken: string): { userId: string } | null {
  if (!db) return null;
  if (!rawToken || rawToken.length < 16) return null;

  // P0-1 parity: hash the raw cookie token exactly like src/lib/session.ts
  const hashed = createHash('sha256').update(rawToken).digest('hex');

  const row = db.query<{ userId: string }>(
    // expires_at is epoch milliseconds (Prisma DateTime on SQLite) —
    // compare against Date.now() in ms, NOT datetime('now') (seconds).
    `SELECT "userId" FROM sessions WHERE token = ? AND expires_at > ? LIMIT 1`
  ).get(hashed, Date.now());

  return row ?? null;
}

// ──── Extract sr_session from cookie string ────
function extractSessionToken(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  const match = cookieHeader.match(/sr_session=([^;]+)/);
  return match ? match[1] : null;
}

// ──── HTTP + Socket.IO Server ────
// M-6: معالج /health صريح — كان healthcheck الـ compose يضرب مساراً
// غير موجود (socket.io يرد 400 على GET العادي) فينكسر الـ container.
const httpServer = createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', db: !!db, service: 'notifications' }));
    return;
  }
  res.writeHead(404, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ error: 'not found' }));
});
const io = new Server(httpServer, {
  path: '/',
  cors: {
    origin: ALLOWED_ORIGINS,
    methods: ['GET', 'POST'],
  },
  pingTimeout: 60000,
  pingInterval: 25000,
});

const PORT = 3004;

// userId -> Set<socket.id>
const userSockets = new Map<string, Set<string>>();

io.on('connection', (socket) => {
  let isAuthenticated = false;
  let authTimeout: ReturnType<typeof setTimeout> | null = null;

  // ──── Helper: join user room and track socket ────
  function joinUserRoom(userId: string) {
    socket.data.userId = userId;
    isAuthenticated = true;

    if (!userSockets.has(userId)) {
      userSockets.set(userId, new Set());
    }
    userSockets.get(userId)!.add(socket.id);

    // Clear auth timeout if set
    if (authTimeout) {
      clearTimeout(authTimeout);
      authTimeout = null;
    }

    socket.emit('joined', { userId, status: 'connected' });
    console.log(`[WS] Socket ${socket.id} authenticated as user ${userId}`);
  }

  // ──── Helper: disconnect unauthenticated socket ────
  function disconnectUnauthenticated() {
    console.log(`[WS] Socket ${socket.id} disconnected — auth timeout`);
    socket.disconnect(true);
  }

  // ──── 1. Try cookie-based auth from handshake immediately ────
  const cookieHeader = socket.request.headers.cookie;
  const tokenFromCookie = extractSessionToken(cookieHeader);

  if (tokenFromCookie) {
    const session = validateSession(tokenFromCookie);
    if (session) {
      joinUserRoom(session.userId);
    }
  }

  // ──── 2. If not yet authenticated, wait for explicit authenticate event ────
  if (!isAuthenticated) {
    authTimeout = setTimeout(disconnectUnauthenticated, AUTH_TIMEOUT_MS);
  }

  // ──── authenticate event (fallback for programmatic clients) ────
  socket.on('authenticate', (data: { token: string }) => {
    if (isAuthenticated) return; // Already authenticated

    if (!data?.token) {
      socket.emit('auth_error', { message: 'Token required' });
      return;
    }

    const session = validateSession(data.token);
    if (!session) {
      socket.emit('auth_error', { message: 'Invalid or expired token' });
      socket.disconnect(true);
      return;
    }

    joinUserRoom(session.userId);
  });

  // ──── Legacy join event — ignored if already authenticated, rejected otherwise ────
  socket.on('join', () => {
    if (isAuthenticated) {
      // Already joined via auth — no-op
      return;
    }
    // Reject unauthenticated join attempts
    socket.emit('auth_error', { message: 'Authentication required. Send authenticate event with token.' });
  });

  socket.on('ping', () => {
    socket.emit('pong');
  });

  socket.on('disconnect', () => {
    if (authTimeout) {
      clearTimeout(authTimeout);
      authTimeout = null;
    }

    const userId = socket.data.userId as string | undefined;
    if (userId) {
      const sockets = userSockets.get(userId);
      if (sockets) {
        sockets.delete(socket.id);
        if (sockets.size === 0) {
          userSockets.delete(userId);
        }
      }
    }
  });
});

// Expose for programmatic use (e.g., sending notifications from main app)
export { io, userSockets, PORT };

httpServer.listen(PORT, () => {
  console.log(`Notifications WebSocket service running on port ${PORT}`);
  console.log(`[AUTH] CORS restricted to: ${ALLOWED_ORIGINS.join(', ')}`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('Notifications service shutting down...');
  httpServer.close(() => {
    if (db) db.close();
    console.log('Notifications service closed');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log('Notifications service shutting down...');
  httpServer.close(() => {
    if (db) db.close();
    console.log('Notifications service closed');
    process.exit(0);
  });
});
