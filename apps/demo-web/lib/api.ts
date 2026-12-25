import { cookies, headers } from 'next/headers';
import { NextResponse } from 'next/server';

const COOKIE = 'demo_session';

/**
 * Passes one browser request on to our API with the visitor's session. Runs
 * only on the server: the browser never sees the token or any key.
 */
export async function forward(
  path: string,
  init: { method?: 'POST'; body?: string } = {},
): Promise<NextResponse> {
  try {
    const store = await cookies();
    let token = store.get(COOKIE)?.value;
    let response = token ? await call(path, token, init) : undefined;

    // No session yet, or it has expired: start a new one and try again.
    if (!response || response.status === 401) {
      const started = await startSession();
      if (!started) {
        return unavailable();
      }
      token = started.token;
      const isHttps = (await headers()).get('x-forwarded-proto') === 'https';
      store.set(COOKIE, token, {
        httpOnly: true,
        sameSite: 'strict',
        secure: isHttps,
        path: '/',
        expires: new Date(started.expiresAt),
      });
      response = await call(path, token, init);
    }
    const body: unknown = await response.json();
    return NextResponse.json(body, { status: response.status });
  } catch (error) {
    console.error('Demo API call failed:', error);
    return unavailable();
  }
}

function call(
  path: string,
  token: string,
  init: { method?: 'POST'; body?: string },
): Promise<Response> {
  return fetch(apiUrl(path), {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      ...(init.body === undefined
        ? {}
        : { 'content-type': 'application/json' }),
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(35_000),
  });
}

async function startSession(): Promise<{
  token: string;
  expiresAt: string;
} | null> {
  const response = await fetch(apiUrl('/sessions'), {
    method: 'POST',
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  });
  return response.ok
    ? ((await response.json()) as { token: string; expiresAt: string })
    : null;
}

function apiUrl(path: string): string {
  const base = process.env.DEMO_API_URL ?? 'http://127.0.0.1:3000';
  return `${base}/v1/demo${path}`;
}

function unavailable(): NextResponse {
  return NextResponse.json(
    { message: 'The demo is not available right now' },
    { status: 503 },
  );
}
