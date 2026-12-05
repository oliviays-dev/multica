"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { LayoutDashboard, Plus, Upload } from "@multica/ui/icons";
import { Button } from "@multica/ui/components/ui/button";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from "@multica/ui/components/ui/dialog";
import { Input } from "@multica/ui/components/ui/input";
import { useCurrentWorkspace, useWorkspacePaths } from "@multica/core/paths";
import {
  useCreateWorkbench, useImportWorkbench, workbenchListOptions,
} from "@multica/core/workbenches";
import { AppLink, useNavigation } from "../../navigation";
import { PageHeader } from "../../layout/page-header";
import { useT } from "../../i18n";

export function WorkbenchesPage() {
  const { t } = useT("workbench");
  const p = useWorkspacePaths();
  const navigation = useNavigation();
  const ws = useCurrentWorkspace();
  const wsId = ws?.id ?? "";
  const { data: workbenches = [], isLoading } = useQuery(workbenchListOptions(wsId));
  const create = useCreateWorkbench(wsId);
  const importWorkbench = useImportWorkbench(wsId);
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);

  const submitCreate = async () => {
    if (!title.trim() || create.isPending) return;
    try {
      const workbench = await create.mutateAsync({ title: title.trim() });
      setCreateOpen(false);
      setTitle("");
      navigation.push(p.workbenchDetail(workbench.id));
    } catch {
      // The dialog stays open so the user can retry or edit the name.
    }
  };

  const submitImport = async () => {
    if (!title.trim() || !file || importWorkbench.isPending) return;
    try {
      const workbench = await importWorkbench.mutateAsync({
        file, title: title.trim(), activeScope: { mode: "allAccessible", projectIds: [], statuses: [], assignee: "all" },
      });
      setImportOpen(false);
      setTitle("");
      setFile(null);
      navigation.push(p.workbenchDetail(workbench.id));
    } catch {
      // Keep the selected file and name for correction.
    }
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <PageHeader>
        <LayoutDashboard aria-hidden="true" className="size-4 text-muted-foreground" />
        <h1 className="text-body font-medium">{t(($) => $.title)}</h1>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
            <Upload aria-hidden="true" />
            {t(($) => $.import_action)}
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus aria-hidden="true" />
            {t(($) => $.create_action)}
          </Button>
        </div>
      </PageHeader>
      <div className="p-4 lg:p-6">
        {isLoading ? (
          <p className="text-caption text-muted-foreground">{t(($) => $.loading)}</p>
        ) : workbenches.length === 0 ? (
          <div className="rounded-lg border border-dashed p-8 text-center">
            <h2 className="text-heading-sm font-medium">{t(($) => $.empty_title)}</h2>
            <p className="mt-1 text-caption text-muted-foreground">{t(($) => $.empty_description)}</p>
          </div>
        ) : (
          <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(260px,1fr))]">
            {workbenches.map((workbench) => (
              <AppLink
                key={workbench.id}
                href={p.workbenchDetail(workbench.id)}
                className="rounded-lg border p-4 transition-colors hover:bg-muted"
              >
                <div className="flex items-center gap-2">
                  <LayoutDashboard aria-hidden="true" className="size-4 text-muted-foreground" />
                  <span className="min-w-0 truncate text-body font-medium">{workbench.title}</span>
                </div>
                <p className="mt-2 line-clamp-2 text-caption text-muted-foreground">
                  {workbench.description || t(($) => $.card_fallback)}
                </p>
              </AppLink>
            ))}
          </div>
        )}
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(($) => $.create_title)}</DialogTitle>
          </DialogHeader>
          <label className="block space-y-1">
            <span className="text-caption">{t(($) => $.name_label)}</span>
            <Input value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              {t(($) => $.cancel)}
            </Button>
            <Button onClick={() => void submitCreate()} disabled={create.isPending}>
              {t(($) => $.create_action)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(($) => $.import_title)}</DialogTitle>
          </DialogHeader>
          <label className="block space-y-1">
            <span className="text-caption">{t(($) => $.name_label)}</span>
            <Input value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label className="block space-y-1">
            <span className="text-caption">{t(($) => $.bundle_label)}</span>
            <input
              type="file"
              accept=".zip"
              className="text-body-sm"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </label>
          <DialogFooter>
            <Button variant="outline" onClick={() => setImportOpen(false)}>
              {t(($) => $.cancel)}
            </Button>
            <Button onClick={() => void submitImport()} disabled={!file || importWorkbench.isPending}>
              {t(($) => $.import_action)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
