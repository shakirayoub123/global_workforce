import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { Outfit } from 'next/font/google';
import { THEME_INIT_SCRIPT, ThemeProvider } from '@/components/theme-provider';
import { cn } from '@/lib/utils';

// Outfit is the admin reference's typeface — geometric sans, clean at display sizes,
// crisp as body copy. Self-hosted through next/font so there's no FOIT and no network hop.
const outfit = Outfit({
  subsets: ['latin'],
  variable: '--font-sans',
  display: 'swap',
});

export const metadata: Metadata = {
  title: { default: 'Workforce', template: '%s · Workforce' },
  description: 'Projects, GPS attendance, leave, inventory and payroll for field workforces.',
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    // suppressHydrationWarning: the FOUC script below sets the `dark` class on
    // <html> before React runs, so its first client render has the right class.
    <html lang="en" suppressHydrationWarning className={cn('h-full font-sans', outfit.variable)}>
      <head>
        {/* Inline FOUC-prevention script. `dangerouslySetInnerHTML` streams as
            static HTML (not a React child), so Next 16's "scripts inside React
            components" warning doesn't fire. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full antialiased">
        <ThemeProvider defaultTheme="system">{children}</ThemeProvider>
      </body>
    </html>
  );
}
