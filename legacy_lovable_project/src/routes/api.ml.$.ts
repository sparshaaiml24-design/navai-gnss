import { createFileRoute } from '@tanstack/react-router';

// Development-only relay to the standalone Python process. Never enabled on publish.
async function relay({ request }: { request: Request }) {
  if (!import.meta.env.DEV) return Response.json({ error: 'Configure VITE_API_BASE_URL with your hosted Python service URL.' }, { status: 503 });
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/ml/, '/api');
  if (!/^\/api\/(health|inspect|upload|datasets|analyze|train|predict|metrics|results|preferences|jobs)(\/[^/]+)?$/.test(path)) return Response.json({ error: 'Unknown Python endpoint.' }, { status: 404 });
  const headers = new Headers();
  for (const key of ['content-type', 'origin']) { const v = request.headers.get(key); if (v) headers.set(key, v); }
  const cookie = request.headers.get('cookie')?.split(';').map(c=>c.trim()).find(c=>c.startsWith('navai_session='));
  if (cookie) headers.set('cookie', cookie);
  const body = request.method === 'GET' || request.method === 'HEAD' ? null : await request.arrayBuffer();
  if (body && body.byteLength > 10 * 1024 * 1024) return Response.json({ error: 'Upload exceeds 10 MB.' }, { status: 413 });
  try {
    const response = await fetch(`http://127.0.0.1:5001${path}${url.search}`, { method: request.method, headers, body, signal: AbortSignal.timeout(30000) });
    const output = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    const sessionCookie = response.headers.get('set-cookie'); if (sessionCookie) output.set('set-cookie', sessionCookie);
    return new Response(response.body, { status: response.status, headers: output });
  } catch {
    return Response.json({ error: 'Python service is offline or unreachable. No demo fallback was applied.' }, { status: 503 });
  }
}

export const Route = createFileRoute('/api/ml/$')({ server: { handlers: { GET: relay, POST: relay, DELETE: relay, OPTIONS: relay } } });