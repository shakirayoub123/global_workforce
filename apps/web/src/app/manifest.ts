import type { MetadataRoute } from 'next';

/** Lets workers add the app to their home screen (plan §4.5). Opens on the worker home. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Workforce',
    short_name: 'Workforce',
    description: 'Check in at the site, see your hours, leave and payslips.',
    start_url: '/worker',
    scope: '/',
    display: 'standalone',
    background_color: '#0a0a0b',
    theme_color: '#0a0a0b',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}
