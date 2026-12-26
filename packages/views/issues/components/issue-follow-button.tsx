"use client";

import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuthStore } from "@multica/core/auth";
import { useWorkspaceId } from "@multica/core/hooks";
import { useToggleIssueSubscriber } from "@multica/core/issues/mutations";
import { subscribedIssueIdsOptions } from "@multica/core/issues/subscribed";
import { Button } from "@multica/ui/components/ui/button";
import { Star } from "@multica/ui/icons";
import { cn } from "@multica/ui/lib/utils";
import { useT } from "../../i18n";

export function IssueFollowButton({
  issueId,
  className,
}: {
  issueId: string;
  className?: string;
}) {
  const { t } = useT("issues");
  const wsId = useWorkspaceId();
  const userId = useAuthStore((s) => s.user?.id);
  const { data: subscribedIssueIds, isSuccess } = useQuery({
    ...subscribedIssueIdsOptions(wsId),
    enabled: !!wsId && !!userId,
  });
  const toggleSubscriber = useToggleIssueSubscriber(issueId);
  const subscribed = subscribedIssueIds?.includes(issueId) ?? false;
  const disabled = !userId || !isSuccess || toggleSubscriber.isPending;

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      disabled={disabled}
      aria-label={
        subscribed ? t(($) => $.card.unfollow) : t(($) => $.card.follow)
      }
      aria-pressed={subscribed}
      className={cn(!subscribed && "text-muted-foreground", className)}
      onClick={() => {
        if (!userId) return;
        toggleSubscriber.mutate(
          { userId, userType: "member", subscribed },
          {
            onError: () =>
              toast.error(t(($) => $.detail.subscription_update_failed)),
          },
        );
      }}
    >
      <Star
        aria-hidden="true"
        className={cn(
          "size-3",
          subscribed &&
            "fill-current text-amber-500 [&_.icon-body]:fill-current",
        )}
      />
    </Button>
  );
}
