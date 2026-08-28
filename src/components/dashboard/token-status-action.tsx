"use client";

import { useState } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useUpdateToken } from "@/hooks/use-tokens";
import type { Token } from "@/lib/api/types";

/**
 * The disable/re-arm control: a button that opens a confirm dialog, then
 * fires the PATCH /tokens/:id mutation. Shared by TokenCard (dashboard grid)
 * and the token detail page so there is exactly one place this flow is
 * implemented and tested.
 */
export function TokenStatusAction({ token }: { token: Token }) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const updateStatus = useUpdateToken();

  const nextAction = token.status === "disabled" ? "re-arm" : "disable";

  function handleConfirm() {
    const nextStatus = token.status === "disabled" ? "armed" : "disabled";

    // Close immediately. The cache is updated optimistically, so the badge has
    // already changed behind the dialog — holding it open would reintroduce
    // exactly the wait the optimistic update exists to remove.
    setConfirmOpen(false);

    updateStatus.mutate(
      { id: token.token_id, patch: { status: nextStatus } },
      {
        onSuccess: () => {
          toast.success(
            nextStatus === "disabled"
              ? `${token.name} disabled`
              : `${token.name} re-armed`,
          );
        },
        onError: () => {
          // The hook has already rolled the cache back, so the badge is
          // accurate again by now. This message still has to be emphatic:
          // a failed RE-ARM means the user believes a token is watching when
          // it isn't, which is the one failure here with real consequences.
          toast.error(
            nextStatus === "armed"
              ? `${token.name} is still DISABLED — re-arming failed. It is not watching.`
              : `Couldn't disable ${token.name}. It is still armed and will alert.`,
            { duration: 10000 },
          );
        },
      },
    );
  }

  return (
    <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
      <AlertDialogTrigger
        render={<Button variant="outline" size="sm" className="capitalize" />}
      >
        {nextAction}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="capitalize">
            {nextAction} &ldquo;{token.name}&rdquo;?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {nextStatusDescription(nextAction)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant={nextAction === "disable" ? "destructive" : "default"}
            disabled={updateStatus.isPending}
            onClick={handleConfirm}
          >
            {updateStatus.isPending ? "Working…" : `Yes, ${nextAction}`}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function nextStatusDescription(action: "disable" | "re-arm"): string {
  return action === "disable"
    ? "It stops counting as armed, but keeps its history. Use this while you run your own tests so your own traffic doesn't look like an attacker."
    : "It goes back to armed and watching. Any future interaction will trigger an alert again.";
}
