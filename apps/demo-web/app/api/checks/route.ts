import { forward } from '../../../lib/api';

export const POST = () => forward('/checks', { method: 'POST' });
