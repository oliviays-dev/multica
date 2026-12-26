"use client";

import { useQuery } from "@tanstack/react-query";
import { Bot, UserRound } from "@multica/ui/icons";
import { useActorName } from "@multica/core/workspace/hooks";
import { useWorkspaceId } from "@multica/core/hooks";
import type { Project } from "@multica/core/types";
import {
  projectAgentMembersOptions,
  projectMembersOptions,
} from "@multica/core/projects/queries";
import { ActorAvatar } from "../../common/actor-avatar";
import { ObjectSection } from "../../layout/object-page";
import { useT } from "../../i18n";
import { ProjectAccessControl } from "./project-access";

export function ProjectTeamSection({ project }: { project: Project }) {
  const { t } = useT("projects");
  const wsId = useWorkspaceId();
  const { getActorName } = useActorName();
  const members = useQuery(projectMembersOptions(wsId, project.id));
  const agents = useQuery(projectAgentMembersOptions(wsId, project.id));

  const leadName = project.lead_type && project.lead_id
    ? getActorName(project.lead_type, project.lead_id)
    : null;

  return (
    <ObjectSection
      collapsible
      title={t(($) => $.access.members_label)}
      action={
        <ProjectAccessControl
          project={project}
          renderTrigger={() => (
            <span className="px-2 text-caption text-muted-foreground hover:text-foreground">
              {t(($) => $.access.manage_members)}
            </span>
          )}
        />
      }
    >
      <div className="space-y-3">
        <section className="flex min-w-0 items-center gap-3 rounded-lg border bg-muted/20 px-3 py-3">
          <div className="w-20 shrink-0 text-caption font-medium text-muted-foreground">
            {t(($) => $.table.lead)}
          </div>
          {project.lead_type && project.lead_id ? (
            <>
              <ActorAvatar
                actorType={project.lead_type}
                actorId={project.lead_id}
                name={leadName ?? undefined}
                size="sm"
                enableHoverCard
              />
              <span className="min-w-0 flex-1 truncate text-body">{leadName}</span>
              {project.lead_type === "agent" && <Bot className="size-3.5 text-muted-foreground" />}
            </>
          ) : (
            <span className="text-caption text-muted-foreground">{t(($) => $.lead.no_lead)}</span>
          )}
        </section>

        <section className="space-y-2">
          <div className="flex items-center gap-2">
            <h3 className="text-caption font-medium text-muted-foreground">
              {t(($) => $.access.members_count, {
                count: (members.data?.members.length ?? 0) + (agents.data?.agents.length ?? 0),
              })}
            </h3>
          </div>
          {members.isPending || agents.isPending ? (
            <p className="text-caption text-muted-foreground">{t(($) => $.access.loading)}</p>
          ) : (
            <div className="divide-y rounded-lg border">
              {members.data?.members.map((member) => (
                <div key={member.user_id} className="flex min-w-0 items-center gap-3 px-3 py-2.5">
                  <ActorAvatar actorType="member" actorId={member.user_id} size="sm" />
                  <UserRound aria-hidden="true" className="size-3.5 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-body">{member.name}</p>
                    <p className="truncate text-caption text-muted-foreground">{member.email}</p>
                  </div>
                </div>
              ))}
              {agents.data?.agents.map((agent) => (
                <div key={agent.agent_id} className="flex min-w-0 items-center gap-3 px-3 py-2.5">
                  <ActorAvatar
                    actorType="agent"
                    actorId={agent.agent_id}
                    name={agent.name}
                    avatarUrl={agent.avatar_url}
                    size="sm"
                  />
                  <Bot aria-hidden="true" className="size-3.5 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-body">{agent.name}</p>
                    <p className="truncate text-caption text-muted-foreground">
                      {t(($) => $.access.agent_owner, { name: agent.owner_name })}
                    </p>
                  </div>
                </div>
              ))}
              {!members.data?.members.length && !agents.data?.agents.length && (
                <p className="p-3 text-caption text-muted-foreground">
                  {t(($) => $.access.no_selected)}
                </p>
              )}
            </div>
          )}
        </section>
      </div>
    </ObjectSection>
  );
}
