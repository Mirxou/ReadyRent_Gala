import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Cairo, IBM_Plex_Sans_Arabic } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const cairo = Cairo({
  variable: "--font-cairo",
  subsets: ["arabic", "latin"],
});

/* خط السيادة العربي من النظام القديم — Elite Arabic Pairing */
const ibmPlexArabic = IBM_Plex_Sans_Arabic({
  variable: "--font-ibm-plex",
  weight: ["400", "500", "600", "700"],
  subsets: ["arabic", "latin"],
});

export const metadata: Metadata = {
  title: "STANDARD.Rent | كراء الأزياء الفاخرة في الجزائر بضمان رقمي",
  description:
    "منصة جزائرية لكراء وبيع الأزياء الفاخرة (قفطان، جلابية، فساتين زفاف، بدلات) بضمان رقمي سيادي: درجات ثقة، ختم هوية موثق، عقد إلكتروني موقّع، وميثاق عدالة مستقل — والمنطق نفسه يمتد من الأزياء إلى كل الأصول.",
  keywords: [
    "كراء الأزياء الفاخرة",
    "STANDARD.Rent",
    "إيجار",
    "بيع",
    "الجزائر",
    "ثقة",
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
      <body
        className={`${ibmPlexArabic.variable} ${cairo.variable} ${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        {children}
        <Toaster />
      </body>
    </html>
  );
}
