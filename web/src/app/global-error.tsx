'use client';

import * as Sentry from '@sentry/nextjs';
import { browserLocale, translations } from '@/i18n';
import Link from 'next/link';
import { useEffect } from 'react';

// Outside the root layout, use the browser preferences directly.
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  const locale = browserLocale(
    globalThis.navigator?.languages?.join(',') || globalThis.navigator?.language,
  );
  const t = translations(locale);
  return (
    <html lang={locale}>
      <body>
        <main>
          <h1>{t('error.global')}</h1>
          <Link href="/">{t('error.home')}</Link>
        </main>
      </body>
    </html>
  );
}
