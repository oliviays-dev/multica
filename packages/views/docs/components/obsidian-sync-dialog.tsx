"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { FolderOpen } from "@multica/ui/icons";
import { Button } from "@multica/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@multica/ui/components/ui/dialog";
import { cn } from "@multica/ui/lib/utils";
import { useWorkspaceId } from "@multica/core/hooks";
import { useT } from "../../i18n";
import {
  loadObsidianDirectory,
  pickObsidianDirectory,
  syncKnowledgeBaseToObsidian,
} from "../../platform/obsidian-sync";

export function ObsidianSyncDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useT("docs");
  const wsId = useWorkspaceId();
  const [path, setPath] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [picking, setPicking] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setChecking(true);
    setError(null);
    void loadObsidianDirectory(wsId).then((directory) => {
      if (!active) return;
      setPath(directory.path);
      setChecking(false);
    });
    return () => {
      active = false;
    };
  }, [open, wsId]);

  const chooseFolder = async () => {
    if (checking || picking || syncing) return;
    setPicking(true);
    setError(null);
    try {
      const picked = await pickObsidianDirectory(wsId, path ?? undefined);
      if (!picked.ok) {
        if (picked.reason !== "cancelled") {
          const message =
            picked.reason === "invalid_directory"
              ? t(($) => $.obsidian.invalid_folder)
              : picked.reason === "permission_denied"
                ? t(($) => $.obsidian.permission_denied)
                : (picked.error ?? t(($) => $.obsidian.pick_failed));
          setError(message);
        }
        return;
      }
      setPath(picked.path);
    } finally {
      setPicking(false);
    }
  };

  const sync = async () => {
    if (!path || checking || picking || syncing) return;
    setSyncing(true);
    setError(null);
    try {
      const result = await syncKnowledgeBaseToObsidian(wsId);
      if (!result.ok) {
        if (result.reason === "invalid_directory") {
          setError(t(($) => $.obsidian.invalid_folder));
        } else if (result.reason === "permission_denied") {
          setError(t(($) => $.obsidian.permission_denied));
        } else if (result.reason === "no_directory") {
          setPath(null);
          setError(t(($) => $.obsidian.unselected));
        } else {
          setError(result.error ?? t(($) => $.obsidian.sync_failed));
        }
        return;
      }
      toast.success(
        t(($) => $.obsidian.success, { count: result.fileCount }),
      );
      onOpenChange(false);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next || !syncing) onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t(($) => $.obsidian.title)}</DialogTitle>
          <DialogDescription>{t(($) => $.obsidian.description)}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <div className="text-caption font-medium text-muted-foreground">
            {t(($) => $.obsidian.folder_label)}
          </div>
          <div className="flex items-center gap-2 rounded-lg border py-2 pr-1.5 pl-2.5">
            <FolderOpen className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              {checking ? (
                <span className="text-caption text-muted-foreground">
                  {t(($) => $.history.loading)}
                </span>
              ) : path ? (
                <div className="break-all font-mono text-micro text-muted-foreground">
                  {path}
                </div>
              ) : (
                <span
                  className={cn(
                    "text-body text-muted-foreground",
                    picking && "opacity-60",
                  )}
                >
                  {t(($) => $.obsidian.unselected)}
                </span>
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={checking || picking || syncing}
              onClick={() => void chooseFolder()}
            >
              {path
                ? t(($) => $.obsidian.change_folder)
                : t(($) => $.obsidian.choose_folder)}
            </Button>
          </div>
        </div>
        {error && (
          <p role="alert" className="text-caption text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={syncing}
            onClick={() => onOpenChange(false)}
          >
            {t(($) => $.actions.cancel)}
          </Button>
          <Button
            type="button"
            disabled={!path || checking || picking || syncing}
            aria-busy={syncing}
            onClick={() => void sync()}
          >
            {syncing
              ? t(($) => $.obsidian.syncing)
              : t(($) => $.obsidian.confirm)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
