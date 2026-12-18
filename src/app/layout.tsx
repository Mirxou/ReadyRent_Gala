import type { Metadata, Viewport } from "next";
import "./globals.css";
// M-11 fix: الخطوط محلية الآن (fonts.css + src/fonts/*.woff2) —
// next/font/google كان يفشل بلا إنترنت أثناء البناء.
import "./fonts.css";
import { Toaster } from "@/components/ui/toaster";

export const metadata: Metadata = {
  title: "STANDARD | هنا الأصول بضمان رقمي",
  description:
    "منصة جزائرية سيادية لكراء وبيع كل الأصول — من الأزياء الفاخرة (قفطان، جلابية، فساتين زفاف، بدلات) إلى كل أصل ثمين — بضمان رقمي: درجات ثقة، ختم هوية موثق، عقد إلكتروني موقّع، وميثاق عدالة مستقل.",
  keywords: [
    "STANDARD",
    "هنا الأصول بضمان رقمي",
    "كراء",
    "بيع",
    "الجزائر",
    "ثقة",
    "ضمان رقمي",
    "قفطان",
    "جلابة",
    "فستان زفاف",
  ],
};

export const viewport: Viewport = {
  themeColor: "#0A0A0C",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <body className="antialiased bg-background text-foreground">
        {children}
        <Toaster />
      </body>
    </html>
  );
}
