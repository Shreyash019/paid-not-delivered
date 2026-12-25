import type { Tone } from '../lib/outcome';

const paths: Record<Tone, string> = {
  good: 'M4.5 8.3 7 10.8l4.5-5',
  review: 'M8 4.5v4.25M8 11.25v.01',
  problem: 'm5.5 5.5 5 5m0-5-5 5',
  waiting: 'M8 4.75V8l2.25 1.5',
};

/** Only decoration: the text next to it says the same. */
export function ToneIcon({ tone }: { tone: Tone }) {
  return (
    <svg className={`icon ${tone}`} viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="7.25" />
      <path d={paths[tone]} />
    </svg>
  );
}

export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" />
      <path d="m8 16.5 5 5 11-11" />
    </svg>
  );
}
