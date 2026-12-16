import app from '../server/index.js';

export const config = { runtime: 'edge' };

/**
 * Serverless Edge Function for MovieGlu purchaseConfirmation deep links.
 * Delegates to Hono's /api/checkout-link handler with server-side credentials only.
 */
export default async function handler(request, env) {
  if (env && typeof process !== 'undefined' && process.env) {
    for (const key of ['MOVIEGLU_CLIENT', 'MOVIEGLU_API_KEY', 'MOVIEGLU_AUTHORIZATION', 'MOVIEGLU_TERRITORY']) {
      if (env[key] && !process.env[key]) process.env[key] = env[key];
    }
  }
  const url = new URL(request.url);
  if (!url.pathname.endsWith('/api/checkout-link')) {
    url.pathname = '/api/checkout-link';
  }
  const proxied = new Request(url.toString(), request);
  return app.fetch(proxied);
}
