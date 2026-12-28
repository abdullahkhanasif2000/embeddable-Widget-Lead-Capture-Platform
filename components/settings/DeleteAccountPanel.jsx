import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/lib/AuthContext";
import { deleteAccount } from "@/lib/server-fns";

export default function DeleteAccountPanel() {
  const remove = useServerFn(deleteAccount);
  const { logout } = useAuth();
  const [busy, setBusy] = useState(false);

  const del = async () => {
    setBusy(true);
    try {
      await remove({ data: {} });
      toast.success("Your data has been deleted");
      await logout();
    } catch {
      setBusy(false);
      toast.error("Could not delete your data. Please try again.");
    }
  };

  return (
    <section className="rounded-xl border border-destructive/40 bg-card p-6">
      <h2 className="font-semibold">Delete account</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        This permanently deletes every widget you created and every submission collected on it, including embed
        snippets that will stop working immediately. It cannot be undone, and you are signed out when it finishes.
      </p>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="destructive" className="mt-4" disabled={busy}>
            <Trash2 className="mr-2 h-4 w-4" />{busy ? "Deleting..." : "Delete account"}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your account data?</AlertDialogTitle>
            <AlertDialogDescription>
              All widgets and leads are removed for good. Your sign-in details stay with the platform so you can
              come back with an empty workspace.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={del}>Yes, delete everything</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}