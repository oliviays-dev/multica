"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "@multica/ui/icons";
import { Button } from "@multica/ui/components/ui/button";
import {
  EMPTY_AGENT_DRAFT,
  type AgentDraft,
} from "@multica/core/agents";
import {
  agentTemplateOptions,
  agentTemplatesOptions,
  useCreateAgentTemplate,
  useUpdateAgentTemplate,
  type UpdateAgentTemplateInput,
} from "@multica/core/agents/templates";
import { useAuthStore } from "@multica/core/auth";
import { useWorkspaceId } from "@multica/core/hooks";
import { useWorkspacePaths } from "@multica/core/paths";
import { memberListOptions } from "@multica/core/workspace/queries";
import { PAGE_GUTTER, PAGE_RAIL } from "../../layout/page-header";
import { useNavigation } from "../../navigation";
import { AgentConfigurationPanel } from "../../agents/create/agent-configuration-panel";
import { AgentCreateShell } from "../../agents/create/create-shell";
import { CreateFlowFooter } from "../../agents/create/create-agent-footer";
import { useT } from "../../i18n";
import type { AgentTemplate } from "@multica/core/agents/templates";

function templateDraft(template?: AgentTemplate | null): AgentDraft {
  return {
    ...EMPTY_AGENT_DRAFT,
    name: template?.name ?? "",
    description: template?.description ?? "",
    avatarUrl: template?.avatar_url ?? null,
    instructions: template?.instructions_core ?? "",
    conversationStarters: template?.conversation_starters ?? [],
    skillIds: new Set(template?.skill_ids ?? []),
    permissionScope: template?.permission_scope ?? "private",
    memberIds: new Set(template?.member_ids ?? []),
  };
}

export function AgentTemplateEditor({ templateId }: { templateId?: string }) {
  const { t } = useT("agent-templates");
  const wsId = useWorkspaceId();
  const p = useWorkspacePaths();
  const currentUserId = useAuthStore((state) => state.user?.id ?? null);
  const { data: members = [] } = useQuery({
    ...memberListOptions(wsId),
    enabled: !!wsId,
  });
  const { data: template, isLoading } = useQuery(
    agentTemplateOptions(wsId, templateId ?? ""),
  );
  const { data: library, isLoading: libraryLoading } = useQuery(
    agentTemplatesOptions(wsId),
  );
  const [draft, setDraft] = useState<AgentDraft>(() => templateDraft());
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const createTemplate = useCreateAgentTemplate();
  const updateTemplate = useUpdateAgentTemplate();
  const navigation = useNavigation();
  const { t: tAgents } = useT("agents");

  useEffect(() => {
    if (templateId && template && loadedId !== template.id) {
      setDraft(templateDraft(template));
      setLoadedId(template.id);
    }
  }, [loadedId, template, templateId]);

  const isSystemTemplate = template?.is_system === true;
  const organizationLinked = library?.organization_linked === true;
  const canManage = library?.can_manage === true;
  const canEdit = canManage && !isSystemTemplate;
  const canSave = canEdit && Boolean(draft.name.trim());
  const saving = createTemplate.isPending || updateTemplate.isPending;

  const payload = useMemo(
    () => ({
      name: draft.name.trim(),
      description: draft.description.trim(),
      avatar_url: draft.avatarUrl || null,
      instructions_core: draft.instructions,
      conversation_starters: draft.conversationStarters,
      skill_ids: Array.from(draft.skillIds),
      permission_scope: draft.permissionScope,
      member_ids: Array.from(draft.memberIds),
    }),
    [draft],
  );

  const save = async () => {
    try {
      if (templateId) {
        const input: UpdateAgentTemplateInput = payload;
        await updateTemplate.mutateAsync({ id: templateId, input });
      } else {
        await createTemplate.mutateAsync(payload);
        navigation.replace(p.agentTemplates());
      }
      toast.success(t(($) => $.saved));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t(($) => $.save_failed));
    }
  };

  return (
    <AgentCreateShell
      title={tAgents(($) => $.creation_studio.configure_title)}
      step={t(($) => $.title)}
      onClose={() => navigation.push(p.agentTemplates())}
    >
      {templateId && isLoading ? (
        <main className={PAGE_GUTTER}>{t(($) => $.loading)}</main>
      ) : templateId && !template ? (
        <main className={PAGE_GUTTER}>{t(($) => $.not_found)}</main>
      ) : (
        <main className="min-h-0 flex-1 overflow-y-auto">
          {isSystemTemplate && (
            <div className={PAGE_GUTTER}>
              <p className="pt-5 text-caption text-muted-foreground">
                {t(($) => $.read_only)}
              </p>
            </div>
          )}
          <div className={`${PAGE_RAIL} ${PAGE_GUTTER} py-5`}>
            {!templateId && !libraryLoading && !canManage && (
              <p className="mb-4 text-caption text-muted-foreground">
                {t(organizationLinked ? ($) => $.managed_by_org : ($) => $.organization_required)}
              </p>
            )}
            <AgentConfigurationPanel
              draft={draft}
              onChange={setDraft}
              runtimes={[]}
              runtimesLoading={false}
              members={members}
              currentUserId={currentUserId}
              nameError={null}
              onNameChange={(name) => setDraft((current) => ({ ...current, name }))}
              includeExecution={false}
            />
          </div>
        </main>
      )}
      <CreateFlowFooter>
        <Button type="button" variant="ghost" onClick={() => navigation.push(p.agentTemplates())}>
          {t(($) => $.cancel)}
        </Button>
        {(!templateId || canEdit) && (
          <Button type="button" onClick={() => void save()} disabled={!canSave || saving}>
            {saving ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}
            {templateId ? t(($) => $.save) : t(($) => $.create)}
          </Button>
        )}
      </CreateFlowFooter>
    </AgentCreateShell>
  );
}
