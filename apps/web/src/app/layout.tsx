import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { Outfit } from 'next/font/google';
import { ThemeProvider } from '@/components/theme-provider';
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
    // suppressHydrationWarning: next-themes sets the theme class on <html> before React loads.
    <html lang="en" suppressHydrationWarning className={cn('h-full font-sans', outfit.variable)}>
      <body className="min-h-full antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
