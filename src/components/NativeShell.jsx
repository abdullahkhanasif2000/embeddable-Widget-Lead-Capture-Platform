import { useEffect } from "react";
import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import { ArrowLeft, FlaskConical, Globe2, LayoutDashboard, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/AuthContext";

const tabs = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/proof", label: "Proof lab", icon: FlaskConical },
  { to: "/test-site", label: "Test site", icon: Globe2 },
];

const rootPaths = tabs.map((t) => t.to);

export default function NativeShell({ children }) {
  const { logout } = useAuth();
  const router = useRouter();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isRoot = rootPaths.includes(pathname);

  useEffect(() => {
    const root = document.documentElement;
    root.style.overscrollBehaviorY = "none";
    return () => {
      root.style.overscrollBehaviorY = "";
    };
  }, []);

  return (
    <div className="native-app min-h-screen bg-background">
      <header
        className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur"
        style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
      >
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-1">
            {!isRoot && (
              <Button variant="ghost" size="icon" aria-label="Back" onClick={() => router.history.back()}>
                <ArrowLeft className="h-5 w-5" />
              </Button>
            )}
            <Link to="/" className="font-semibold tracking-tight">Widgetry</Link>
          </div>
          <div className="flex items-center gap-2">
            <Button asChild variant="ghost" size="icon">
              <Link to="/settings/account" aria-label="Account"><UserRound className="h-5 w-5" /></Link>
            </Button>
            <Button variant="outline" size="sm" onClick={() => logout()}>Sign out</Button>
          </div>
        </div>
      </header>

      <main
        key={pathname}
        className="mx-auto max-w-6xl px-4 py-6 animate-in fade-in slide-in-from-right-4 duration-200"
        style={{ paddingBottom: "calc(96px + env(safe-area-inset-bottom, 0px))" }}
      >
        {children}
      </main>

      <nav
        className="fixed inset-x-3 z-40 flex items-stretch gap-1 rounded-2xl border border-border bg-card/95 px-1 pt-1 shadow-lg backdrop-blur"
        style={{ bottom: "8px", paddingBottom: "max(10px, calc(env(safe-area-inset-bottom, 0px) - 8px))" }}
      >
        {tabs.map((t) => (
          <Link
            key={t.to}
            to={t.to}
            className="flex flex-1 flex-col items-center gap-1 rounded-xl px-2 py-2 text-sm text-muted-foreground"
            activeProps={{ className: "bg-accent text-foreground font-medium" }}
          >
            <t.icon className="h-5 w-5" />
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}