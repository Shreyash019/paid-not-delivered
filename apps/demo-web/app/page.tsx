import { Demo } from './demo';

export default function Page() {
  return (
    <main>
      <header>
        <h1>Paid, but not delivered</h1>
        <p className="lead">
          A student pays for a course, but the shop never hears about it. Break
          a purchase below, then run the check to see what gets repaired and
          what goes to a person.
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
