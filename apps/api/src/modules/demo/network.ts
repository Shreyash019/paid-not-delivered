import { isIPv4, isIPv6 } from 'node:net';

/**
 * What counts as one visitor: an IPv4 address, or an IPv6 /64 network, because
 * one home or phone can use every address in its /64. Anything else shares
 * one name, so a missing address is limited too.
 */
export function networkOf(ip: string | undefined): string {
  const address = (ip ?? '').trim().toLowerCase();
  const mapped = address.replace(/^::ffff:/, '');
  if (isIPv4(mapped)) {
    return mapped;
  }
  if (!isIPv6(address)) {
    return 'unknown';
  }
  const [head = '', tail] = (address.split('%')[0] ?? '').split('::');
  const start = head === '' ? [] : head.split(':');
  if (tail !== undefined) {
    const end = tail === '' ? [] : tail.split(':');
    // "::" stands for the missing zero groups. A trailing IPv4 part fills two.
    const used = start.length + end.length + (tail.includes('.') ? 1 : 0);
    start.push(...Array<string>(8 - used).fill('0'), ...end);
  }
  return start
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(':');
}
