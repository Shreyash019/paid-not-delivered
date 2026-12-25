import { NextResponse } from 'next/server';
import { isWorking, remember } from '../../lib/status';

export const dynamic = 'force-dynamic';

const check = remember(() =>
  isWorking(process.env.DEMO_API_URL ?? 'http://127.0.0.1:3000'),
);

/** For an outside uptime service. It is public, so it gives no details. */
export async function GET() {
  const works = await check();
  return NextResponse.json(
    { status: works ? 'ok' : 'not ok' },
    { status: works ? 200 : 503, headers: { 'cache-control': 'no-store' } },
  );
}
