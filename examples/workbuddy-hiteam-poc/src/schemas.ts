import { z } from "zod";

export const AppConfigWireSchema = z
  .object({
    server_version: z.string().optional(),
  })
  .loose();

export const ProjectWireSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().default(""),
  })
  .loose();

export const ProjectListWireSchema = z
  .object({
    projects: z.array(ProjectWireSchema).default([]),
    total: z.number().default(0),
  })
  .loose();

export const AgentWireSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().default(""),
    runtime_availability: z.string().optional().catch(undefined),
    archived_at: z.string().nullable().optional().catch(undefined),
  })
  .loose();

export const AgentListWireSchema = z.array(AgentWireSchema);

export const IssueWireSchema = z
  .object({
    id: z.string().min(1),
    identifier: z.string().default(""),
    title: z.string().default(""),
    status: z.string().default("unknown"),
    status_category: z.string().optional().catch(undefined),
    status_name: z.string().default(""),
    priority: z.string().default("none"),
    project_id: z.string().nullable().optional().catch(undefined),
    assignee_type: z.string().nullable().optional().catch(undefined),
    assignee_id: z.string().nullable().optional().catch(undefined),
    due_date: z.string().nullable().optional().catch(undefined),
    created_at: z.string().optional(),
    updated_at: z.string().optional(),
  })
  .loose();

export type ProjectWire = z.infer<typeof ProjectWireSchema>;
export type AgentWire = z.infer<typeof AgentWireSchema>;
export type IssueWire = z.infer<typeof IssueWireSchema>;
