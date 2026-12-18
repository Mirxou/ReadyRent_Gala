#!/bin/bash

# 将 stderr 重定向到 stdout，避免 execute_command 因为 stderr 输出而报错
exec 2>&1

set -e

# 获取脚本所在目录（.zscripts 目录，即 workspace-agent/.zscripts）
# 使用 $0 获取脚本路径（兼容 sh 和 bash）
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

# Next.js 项目路径
NEXTJS_PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"

# 检查 Next.js 项目目录是否存在
if [ ! -d "$NEXTJS_PROJECT_DIR" ]; then
    echo "❌ 错误: Next.js 项目目录不存在: $NEXTJS_PROJECT_DIR"
    exit 1
fi

echo "🚀 开始构建 Next.js 应用和 mini-services..."
echo "📁 Next.js 项目路径: $NEXTJS_PROJECT_DIR"

# 切换到 Next.js 项目目录
cd "$NEXTJS_PROJECT_DIR" || exit 1

# 设置环境变量
export NEXT_TELEMETRY_DISABLED=1

BUILD_DIR="/tmp/build_fullstack_$BUILD_ID"
echo "📁 清理并创建构建目录: $BUILD_DIR"
mkdir -p "$BUILD_DIR"

# 安装依赖
echo "📦 安装依赖..."
bun install

# 构建 Next.js 应用
echo "🔨 构建 Next.js 应用..."
bun run build

# 构建 mini-services
# 检查 Next.js 项目目录下是否有 mini-services 目录
if [ -d "$NEXTJS_PROJECT_DIR/mini-services" ]; then
    echo "🔨 构建 mini-services..."
    # 使用 workspace-agent 目录下的 mini-services 脚本
    sh "$SCRIPT_DIR/mini-services-install.sh"
    sh "$SCRIPT_DIR/mini-services-build.sh"

    # 复制 mini-services-start.sh 到 mini-services-dist 目录
    echo "  - 复制 mini-services-start.sh 到 $BUILD_DIR"
    cp "$SCRIPT_DIR/mini-services-start.sh" "$BUILD_DIR/mini-services-start.sh"
    chmod +x "$BUILD_DIR/mini-services-start.sh"
else
    echo "ℹ️  mini-services 目录不存在，跳过"
fi

# 将所有构建产物复制到临时构建目录
echo "📦 收集构建产物到 $BUILD_DIR..."

# 复制 Next.js standalone 构建输出
if [ -d ".next/standalone" ]; then
    echo "  - 复制 .next/standalone"
    cp -r .next/standalone "$BUILD_DIR/next-service-dist/"
fi

# 复制 Next.js 静态文件
if [ -d ".next/static" ]; then
    echo "  - 复制 .next/static"
    mkdir -p "$BUILD_DIR/next-service-dist/.next"
    cp -r .next/static "$BUILD_DIR/next-service-dist/.next/"
fi

# 复制 public 目录
if [ -d "public" ]; then
    echo "  - 复制 public"
    cp -r public "$BUILD_DIR/next-service-dist/"
fi

# ─── SEC-DB-LEAK (P0-1): القاعدة النظيفة ───
# القديم: كان ينسخ db/custom.db (قاعدة الاختبار — 246 جلسة منها 173
# سارية و16 جلسة admin، و8 حسابات بـ password123) إلى الحزمة ويستخدمها
# الإنتاج مباشرة. الجديد: قاعدة جديدة فارغة تُنشأ هنا عبر db push،
# والمخطط يطبَّق عند إقلاع الحاوية أيضاً (entrypoint.sh)، وأول مدير
# يُنشأ من متغيرات البيئة (BOOTSTRAP_ADMIN_*) لا من بيانات مخبوزة.
echo "🗄️  إنشاء قاعدة إنتاج نظيفة (بلا مستخدمين ولا جلسات)..."

# أوقف العمليات المفتوحة على قاعدة التطوير ثم انسخ بنيةً مجردة؟ لا —
# الأدق: db push على ملف جديد بالكامل.
mkdir -p "$BUILD_DIR/db"
rm -f "$BUILD_DIR/db/custom.db" "$BUILD_DIR/db/custom.db-wal" "$BUILD_DIR/db/custom.db-shm"
DATABASE_URL="file:$BUILD_DIR/db/custom.db" bun run db:push

# admin اختياري من البيئة — نفس عقد bootstrap-admin.mjs في Docker
if [ -n "$BOOTSTRAP_ADMIN_EMAIL" ] && [ -n "$BOOTSTRAP_ADMIN_PASSWORD" ]; then
    DATABASE_URL="file:$BUILD_DIR/db/custom.db" \
    BOOTSTRAP_ADMIN_EMAIL="$BOOTSTRAP_ADMIN_EMAIL" \
    BOOTSTRAP_ADMIN_PASSWORD="$BOOTSTRAP_ADMIN_PASSWORD" \
    node bootstrap-admin.mjs || true
fi

echo "✅ قاعدة إنتاج نظيفة جاهزة (مخطط كامل، صفر مستخدمين، صفر جلسات)"
ls -lah "$BUILD_DIR/db"

# ⚠️ تذكير حتمي (خارج نطاق هذا السكربت): تاريخ git ما زال يحمل db/custom.db
# و.env القديمة. قبل أول دفع للإنتاج:
#   git filter-repo --path db/custom.db --invert-paths
#   git filter-repo --path .env --invert-paths
#   ثم force-push + تدوير كل الأسرار (NEXTAUTH_SECRET / PAYMENT_HMAC_SECRET /
#   CHARGILY test key) — القيم القديمة في التاريخ تعتبر مكشوفة.

# 复制 Caddyfile（如果存在）
if [ -f "Caddyfile" ]; then
    echo "  - 复制 Caddyfile"
    cp Caddyfile "$BUILD_DIR/"
else
    echo "ℹ️  Caddyfile 不存在，跳过"
fi

# 复制 start.sh 脚本
echo "  - 复制 start.sh 到 $BUILD_DIR"
cp "$SCRIPT_DIR/start.sh" "$BUILD_DIR/start.sh"
chmod +x "$BUILD_DIR/start.sh"

# 打包到 $BUILD_DIR.tar.gz
PACKAGE_FILE="${BUILD_DIR}.tar.gz"
echo ""
echo "📦 打包构建产物到 $PACKAGE_FILE..."
cd "$BUILD_DIR" || exit 1
tar -czf "$PACKAGE_FILE" .
cd - > /dev/null || exit 1

# # 清理临时目录
# rm -rf "$BUILD_DIR"

echo ""
echo "✅ 构建完成！所有产物已打包到 $PACKAGE_FILE"
echo "📊 打包文件大小:"
ls -lh "$PACKAGE_FILE"
