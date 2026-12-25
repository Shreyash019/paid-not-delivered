import { canChangeOrderState, type OrderState } from './order-state.js';

const states: OrderState[] = ['PENDING', 'PAID', 'CANCELLED', 'REFUNDED'];

it('allows only PENDING to PAID and PENDING to CANCELLED', () => {
  const allowed = states.flatMap((from) =>
    states
      .filter((to) => canChangeOrderState(from, to))
      .map((to) => `${from} > ${to}`),
  );
  expect(allowed).toEqual(['PENDING > PAID', 'PENDING > CANCELLED']);
});
