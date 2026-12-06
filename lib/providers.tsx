'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { useState } from 'react';
import { Toaster } from '@/components/ui/sonner';

import { useOfflineSync } from '@/hooks/useOfflineSync';

// Hydration marker for the stalled-JS safety net (inline script in app/layout.tsx).
// Module scope executes the moment the client bundle actually runs during
// hydration. If React hydrated in time, __stdHydrated becomes true and the
// 4s timer never force-reveals content; framer-motion handles its own
// animations. If bundles are still crawling over a slow connection, the
// timer fires and CSS reveals every SSR-hidden (opacity:0) element.
if (typeof window !== 'undefined') {
  (window as unknown as { __stdHydrated?: boolean }).__stdHydrated = true;
}

export function Providers({ children }: { children: React.ReactNode }) {
  useOfflineSync(); // Initialize offline sync listener

  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider
        attribute="class"
        defaultTheme="light"
        enableSystem={true}
        disableTransitionOnChange={false}
      >
        {children}
        <Toaster />
      </ThemeProvider>
    </QueryClientProvider>
  );
}

