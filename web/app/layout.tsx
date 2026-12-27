import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '@fontsource-variable/archivo/wght.css';

export const metadata: Metadata = { title: 'GetMeetingChat', robots: { index: false, follow: false } };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
