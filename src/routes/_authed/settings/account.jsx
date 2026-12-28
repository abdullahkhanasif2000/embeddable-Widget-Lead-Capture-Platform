import { createFileRoute } from "@tanstack/react-router";
import DeleteAccountPanel from "@/components/settings/DeleteAccountPanel";

export const Route = createFileRoute("/_authed/settings/account")({
  ssr: false,
  head: () => ({ meta: [{ title: "Account · Widgetry" }] }),
  component: AccountPage,
});

function AccountPage() {
  const { user } = Route.useRouteContext();
  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Account</h1>
        <p className="text-sm text-muted-foreground">Your sign-in details and the data tied to this account.</p>
      </div>
      <div className="rounded-xl border bg-card p-6">
        <div className="text-sm text-muted-foreground">Signed in as</div>
        <div className="mt-1 font-medium">{user?.email}</div>
      </div>
      <DeleteAccountPanel />
    </div>
  );
}