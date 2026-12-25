import { Demo } from './demo';

export default function Page() {
  return (
    <main>
      <header>
        <h1>Paid, but not delivered</h1>
        <p className="lead">
          A student pays for a course, but the shop misses the message and the
          course stays locked. This system finds such purchases and repairs the
          clear ones.
        </p>
        <p className="rule">
          <strong>The rule:</strong> a course opens only for exactly one
          completed payment of exactly the right price. Everything else goes to
          a person.
        </p>
      </header>
      <Demo />
      <footer>
        This is a demo with a fake payment provider. No real money or customer
        data is used.
      </footer>
    </main>
  );
}
