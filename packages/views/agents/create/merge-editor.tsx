import { useMemo, useState, useCallback } from "react";
import type { AgentTemplate, MergeSuggestionResponse, MergeViolation, ValidateMergeResponse } from "@multica/core/agents/templates";
import { validateMerge } from "@multica/core/agents/templates";
import { Button } from "@multica/ui/components/ui/button";
import { Textarea } from "@multica/ui/components/ui/textarea";
import { Check, Lock, Pencil, X, AlertTriangle } from "@multica/ui/icons";
import { useT } from "../../i18n";

interface MergeEditorProps {
  suggestion: MergeSuggestionResponse;
  templates: AgentTemplate[];
  onConfirm: (templates: AgentTemplate[], mergedInstructions: string, guardrails: string[]) => void;
  onBack: () => void;
}

/**
 * Layered merge editor: shows the inherited layer (locked), constraint
 * boundary (narrow-only), and personal customization area (free).
 *
 * The four zones match the product spec:
 * - Inherited (read-only): SOP from templates
 * - Constraints (warning tone, narrow-only): tool allow/deny lists
 * - Personal (success tone, free): identity metadata and instruction supplement
 */
export function MergeEditor({ suggestion, templates, onConfirm, onBack }: MergeEditorProps) {
  const { t } = useT("agents");
  const merged = suggestion.merged_config;
  const [personalInstructions, setPersonalInstructions] = useState("");
  const [allowedTools, setAllowedTools] = useState<string[]>(merged.allowed_tool_categories);
  const [deniedTools, setDeniedTools] = useState<string[]>(merged.denied_tool_categories);
  const [violations, setViolations] = useState<MergeViolation[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const effectiveInstructions = useMemo(() => {
    if (!personalInstructions.trim()) return merged.instructions_core;
    return `${merged.instructions_core}\n\n---\n\n${personalInstructions.trim()}`;
  }, [merged.instructions_core, personalInstructions]);

  const handleToolToggle = useCallback((tool: string, allow: boolean) => {
    if (allow) {
      setAllowedTools((prev) =>
        prev.includes(tool) ? prev.filter((t) => t !== tool) : [...prev, tool],
      );
    } else {
      setDeniedTools((prev) =>
        prev.includes(tool) ? prev.filter((t) => t !== tool) : [...prev, tool],
      );
    }
  }, []);

  const handleConfirm = useCallback(async () => {
    setSubmitting(true);
    setViolations([]);
    try {
      const result: ValidateMergeResponse = await validateMerge({
        template_ids: templates.map((template) => template.id),
        behavior_guardrails: merged.behavior_guardrails,
        allowed_tool_categories: allowedTools,
        denied_tool_categories: deniedTools,
        composio_allowlist: merged.composio_allowlist,
        allowed_skill_categories: merged.allowed_skill_categories,
        instructions_personal: personalInstructions,
      });
      if (!result.valid) {
        setViolations(result.violations);
        return;
      }
      onConfirm(templates, effectiveInstructions, merged.behavior_guardrails);
    } finally {
      setSubmitting(false);
    }
  }, [templates, merged, allowedTools, deniedTools, personalInstructions, effectiveInstructions, onConfirm]);

  return (
    <div className="flex flex-col gap-6 p-6">
      {/* ── Inherited layer (locked) ── */}
      <section className="rounded-card border border-border bg-card p-4" aria-label={t(($) => $.creation_studio.merge.inherited_aria)}>
        <h3 className="mb-3 flex items-center gap-2 text-body font-medium">
          <Lock aria-hidden className="size-4 text-muted-foreground" />
          {t(($) => $.creation_studio.merge.inherited)}
        </h3>
        <div className="max-h-40 overflow-y-auto rounded-xs border border-border bg-background p-3 text-caption text-muted-foreground">
          <pre className="whitespace-pre-wrap font-sans">{merged.instructions_core}</pre>
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          {merged.behavior_guardrails.map((g) => (
            <span key={g} className="inline-flex items-center gap-1 rounded-lg bg-destructive/10 px-2 py-0.5 text-caption text-destructive">
              <X aria-hidden className="size-3" />
              {g}
            </span>
          ))}
        </div>
      </section>

      {/* ── Constraint boundary (narrow-only) ── */}
      <section className="rounded-card border border-warning/30 bg-warning/10 p-4" aria-label={t(($) => $.creation_studio.merge.tool_boundary_aria)}>
        <h3 className="mb-3 text-body font-medium">{t(($) => $.creation_studio.merge.tool_boundary)}</h3>
        <div className="flex flex-wrap gap-2">
          {merged.allowed_tool_categories.map((tool) => (
            <ToolToggle
              key={tool}
              label={tool}
              enabled={allowedTools.includes(tool)}
              onToggle={() => handleToolToggle(tool, true)}
              locked={false}
            />
          ))}
        </div>
        {merged.denied_tool_categories.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {merged.denied_tool_categories.map((tool) => (
              <ToolToggle
                key={tool}
                label={tool}
                enabled={false}
                onToggle={() => {}}
                locked
              />
            ))}
          </div>
        )}
      </section>

      {/* ── Personalization (free) ── */}
      <section className="rounded-card border border-success/30 bg-success/10 p-4" aria-label={t(($) => $.creation_studio.merge.personal_aria)}>
        <h3 className="mb-3 flex items-center gap-2 text-body font-medium">
          <Pencil aria-hidden className="size-4 text-muted-foreground" />
          {t(($) => $.creation_studio.merge.personal)}
        </h3>
        <Textarea
          value={personalInstructions}
          onChange={(event) => setPersonalInstructions(event.target.value)}
          placeholder={t(($) => $.creation_studio.merge.personal_placeholder)}
          rows={4}
          className="resize-y border-border bg-background"
        />
      </section>

      {/* ── Violations ── */}
      {violations.length > 0 && (
        <div className="rounded-card border border-destructive/30 bg-destructive/10 p-3" role="alert">
          <div className="mb-1 flex items-center gap-1.5 text-body font-medium text-destructive">
            <AlertTriangle aria-hidden className="size-4" />
            {t(($) => $.creation_studio.merge.violations)}
          </div>
          <ul className="space-y-0.5 text-caption text-destructive">
            {violations.map((v, i) => (
              <li key={i}>· {v.detail}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex items-center justify-between">
        <Button variant="ghost" onClick={onBack}>
          {t(($) => $.creation_studio.merge.back)}
        </Button>
        <Button onClick={handleConfirm} disabled={submitting}>
          {submitting ? t(($) => $.creation_studio.merge.validating) : t(($) => $.creation_studio.merge.create)}
          <Check aria-hidden className="ml-1 size-4" />
        </Button>
      </div>
    </div>
  );
}

function ToolToggle({
  label,
  enabled,
  locked,
  onToggle,
}: {
  label: string;
  enabled: boolean;
  locked: boolean;
  onToggle: () => void;
}) {
  if (locked) {
    return (
      <span className="inline-flex cursor-not-allowed items-center gap-1 rounded-full border border-destructive/30 bg-destructive/10 px-2.5 py-0.5 text-caption text-destructive">
        <X aria-hidden className="size-3" />
        {label}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={enabled}
      className={`inline-flex items-center rounded-lg border px-2.5 py-0.5 text-caption transition-colors ${
        enabled
          ? "border-primary bg-primary/10 text-primary"
          : "border-border text-muted-foreground line-through opacity-60"
      }`}
    >
      {label}
    </button>
  );
}
