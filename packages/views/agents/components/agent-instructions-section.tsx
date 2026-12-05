"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pencil, X } from "@multica/ui/icons";
import { agentInheritanceOptions, type TemplateInheritance } from "@multica/core/agents/templates";
import type { Agent } from "@multica/core/types";
import { useWorkspacePaths } from "@multica/core/paths";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@multica/ui/components/ui/alert-dialog";
import { cn } from "@multica/ui/lib/utils";
import { ReadonlyContent } from "../../editor/readonly-content";
import {
  ObjectSection,
  ObjectSectionAction,
} from "../../layout/object-page";
import { useT } from "../../i18n";
import { AppLink } from "../../navigation";
import { InstructionsTab } from "./tabs/instructions-tab";

/**
 * The agent's instructions: the prompt as it reads, clamped to a few lines,
 * and the full editor in place of it while editing.
 */
export function AgentInstructionsSection({
  agent,
  canEdit,
  onUpdate,
}: {
  agent: Agent;
  canEdit: boolean;
  onUpdate: (id: string, data: Record<string, unknown>) => Promise<void>;
}) {
  const { t } = useT("agents");
  const [editing, setEditing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const { data: inheritanceData } = useQuery(agentInheritanceOptions(agent.id));
  const inheritedTemplates = inheritanceData?.inheritance ?? [];

  const stopEditing = () => {
    setEditing(false);
    setDirty(false);
  };

  return (
    <ObjectSection
      title={t(($) => $.tabs.instructions)}
      action={
        !canEdit ? null : editing ? (
          <ObjectSectionAction
            icon={X}
            onClick={() => (dirty ? setConfirmDiscard(true) : stopEditing())}
          >
            {t(($) => $.inspector.cancel)}
          </ObjectSectionAction>
        ) : (
          <ObjectSectionAction icon={Pencil} onClick={() => setEditing(true)}>
            {t(($) => $.sections.edit)}
          </ObjectSectionAction>
        )
      }
    >
      {editing ? (
        <InstructionsTab
          agent={agent}
          onSave={async (updates) => {
            await onUpdate(agent.id, updates);
            stopEditing();
          }}
          onDirtyChange={setDirty}
        />
      ) : (
        <>
          <InstructionsPreview content={agent.instructions ?? ""} />
          <InheritedTemplatesLine templates={inheritedTemplates} />
        </>
      )}

      {confirmDiscard && (
        <AlertDialog
          open
          onOpenChange={(open) => {
            if (!open) setConfirmDiscard(false);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t(($) => $.tabs.discard_dialog_title)}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {t(($) => $.tabs.discard_dialog_description)}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t(($) => $.tabs.discard_keep)}</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => {
                  setConfirmDiscard(false);
                  stopEditing();
                }}
              >
                {t(($) => $.tabs.discard_confirm)}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </ObjectSection>
  );
}

function InheritedTemplatesLine({ templates }: { templates: readonly TemplateInheritance[] }) {
  const { t, i18n } = useT("agent-templates");
  const p = useWorkspacePaths();
  const inheritedTemplates = templates
    .map((template) => ({
      template,
      name: template.template_name.trim() || template.template_role_key,
    }))
    .filter(({ name }) => name.length > 0);
  if (inheritedTemplates.length === 0) return null;

  const listFormat = new Intl.ListFormat(i18n.resolvedLanguage ?? i18n.language, {
    type: "conjunction",
  });
  // Reuse the translated sentence as a shell: interpolating the placeholder
  // literally exposes the locale's prefix and suffix around the real links.
  const inheritedFromShell = t(($) => $.inherited_from, {
    names: "{{names}}",
    count: inheritedTemplates.length,
  });
  const [prefix, suffix] = inheritedFromShell.split("{{names}}");

  return (
    <p className="mt-1.5 text-caption text-muted-foreground">
      {prefix}
      {listFormat.formatToParts(inheritedTemplates.map(({ name }) => name)).map((part, index) =>
        part.type === "element" ? (
          <AppLink
            key={inheritedTemplates[index]?.template.template_id ?? index}
            href={p.agentTemplateDetail(inheritedTemplates[index]?.template.template_id ?? "")}
            className="rounded-sm text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {part.value}
          </AppLink>
        ) : (
          part.value
        ),
      )}
      {suffix}
    </p>
  );
}

function InstructionsPreview({ content }: { content: string }) {
  const { t } = useT("agents");
  const { t: tc } = useT("common");
  const bodyRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  // Measured rather than assumed: only a prompt taller than the clamp gets
  // the toggle. Re-measured on resize, because a narrower column wraps more.
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el || expanded) return;
    const measure = () => setOverflows(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [content, expanded]);

  if (!content.trim()) {
    return (
      <p className="text-body text-muted-foreground">
        {t(($) => $.sections.instructions_empty)}
      </p>
    );
  }

  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <div
        ref={bodyRef}
        className={cn("text-body", !expanded && "max-h-24 overflow-hidden")}
      >
        <ReadonlyContent content={content} />
      </div>
      {overflows || expanded ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="mt-1 rounded-sm text-caption font-medium text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {expanded
            ? tc(($) => $.expandable_description.collapse)
            : tc(($) => $.expandable_description.expand)}
        </button>
      ) : null}
    </div>
  );
}
