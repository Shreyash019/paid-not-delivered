import { forward } from '../../../lib/api';

export async function POST(request: Request) {
  return forward('/purchases', { method: 'POST', body: await request.text() });
}
