import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { applySavedTheme } from './theme-script';

export const metadata: Metadata = {
  title: 'Paid but Not Delivered: demo',
  description:
    'Break a payment on purpose and watch the system find and repair it.',
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    // The script sets data-theme before React starts, so React must accept it.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: applySavedTheme }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
