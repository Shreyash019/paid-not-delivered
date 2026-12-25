import { Demo } from './demo';
import { Logo } from './icons';
import { ThemeSwitch } from './theme-switch';

export default function Page() {
  return (
    <>
      <header className="topbar">
        <Logo />
        <h1>Paid but Not Delivered</h1>
        <p>Finds customers who paid but got nothing, and repairs it</p>
        <ThemeSwitch />
      </header>
      <Demo />
    </>
  );
}
