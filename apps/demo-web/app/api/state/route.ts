import { forward } from '../../../lib/api';

export const dynamic = 'force-dynamic';

export const GET = () => forward('/state');
