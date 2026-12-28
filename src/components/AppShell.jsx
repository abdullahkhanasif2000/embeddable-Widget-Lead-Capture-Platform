import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/AuthContext";
import { isNativeApp } from "@/lib/nativeApp";
import NativeShell from "@/components/NativeShell";

const links = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/proof", label: "Proof lab" },
  { to: "/test-site", label: "Test site" },
];

export default function AppShell({ children }) {
  if (isNativeApp()) return <NativeShell>{children}</NativeShell>;
  return <WebShell>{children}</WebShell>;
}

function WebShell({ children }) {
  const { user, logout } = useAuth();
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3">
          <div className="flex items-center gap-8">
            <Link to="/" className="font-semibold tracking-tight">Widgetry</Link>
            <nav className="flex gap-5 text-sm text-muted-foreground">
              {links.map((l) => (
                <Link key={l.to} to={l.to} className="hover:text-foreground" activeProps={{ className: "text-foreground font-medium" }}>
                  {l.label}
                </Link>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <span className="hidden sm:inline">{user?.email}</span>
            <Link to="/settings/account" className="hover:text-foreground">Account</Link>
            <Button variant="outline" size="sm" onClick={() => logout()}>Sign out</Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
    </div>
  );
}