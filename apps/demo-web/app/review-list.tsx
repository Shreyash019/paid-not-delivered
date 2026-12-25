import { money } from '../lib/format';
import { type DemoOrder, scenarios } from '../lib/types';

export function ReviewList({ orders }: { orders: DemoOrder[] }) {
  const waiting = orders.flatMap((order) =>
    order.cases
      .filter(({ state }) => state === 'IN_REVIEW')
      .map((found) => ({ order, found })),
  );
  return (
    <section aria-labelledby="review">
      <h2 id="review">For a person to decide</h2>
      {waiting.length === 0 ? (
        <p className="empty">
          Nothing to review. Unclear cases, like a wrong amount, appear here
          after a check.
        </p>
      ) : (
        <ul className="review">
          {waiting.map(({ order, found }) => (
            <li key={found.id}>
              <code>{found.code}</code>
              <strong>{found.reviewReason}</strong>
              <span>
                {scenarios.find(({ id }) => id === order.scenario)?.title}: paid{' '}
                {order.paid
                  .map((p) => money(p.amountMinor, p.currency))
                  .join(' + ')}
                , price {money(order.amountMinor, order.currency)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
