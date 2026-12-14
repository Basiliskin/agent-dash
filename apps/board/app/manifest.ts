import type { MetadataRoute } from 'next';

/**
 * What a phone needs to add the board to its home screen and open it without the browser's bars. There is no service
 * worker: the board needs the Mac, so nothing works offline.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Agent Board',
    short_name: 'Agent Board',
    description: 'Your cards and the agents working on them.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#f6f6f8',
    theme_color: '#ffffff',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
