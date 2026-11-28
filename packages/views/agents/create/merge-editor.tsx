import { useMemo, useState, useCallback } from "react";
import type { MergeSuggestionResponse, MergeViolation, ValidateMergeResponse } from "@multica/core/agents/templates";
import { validateMerge } from "@multica/core/agents/templates";
import { Button } from "@multica/ui/components/ui/button";
import { Check, X, AlertTriangle } from "@multica/ui/icons";

interface MergeEditorProps {
  suggestion: MergeSuggestionResponse;
  templateIds: string[];
  onConfirm: (templateIds: string[], mergedInstructions: string, guardrails: string[]) => void;
  onBack: () => void;
}

/**
 * Layered merge editor: shows the inherited layer (locked), constraint
 * boundary (narrow-only), and personal customization area (free).
 *
 * The four zones match the product spec:
 * - 🔒 Inherited (grey, read-only): SOP from templates
 * - 🟡 Constraints (yellow, narrow-only): tool allow/deny lists
 * - ✏️ Personal (green, free): name, instructions supplement
 */
export function MergeEditor({ suggestion, templateIds, onConfirm, onBack }: MergeEditorProps) {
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
        template_ids: templateIds,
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
      onConfirm(templateIds, effectiveInstructions, merged.behavior_guardrails);
    } finally {
      setSubmitting(false);
    }
  }, [templateIds, merged, allowedTools, deniedTools, personalInstructions, effectiveInstructions, onConfirm]);

  return (
    <div className="flex flex-col gap-6 p-6">
      {/* ── Inherited layer (locked) ── */}
      <section className="rounded-lg border bg-muted/50 p-4" aria-label="Inherited from templates">
        <h3 className="mb-2 text-sm font-medium">🔒 Inherited SOP &amp; guardrails</h3>
        <div className="max-h-40 overflow-y-auto rounded border bg-background p-3 text-xs text-muted-foreground">
          <pre className="whitespace-pre-wrap font-sans">{merged.instructions_core}</pre>
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          {merged.behavior_guardrails.map((g) => (
            <span key={g} className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700">
              <X className="size-3" /> {g}
            </span>
          ))}
        </div>
      </section>

      {/* ── Constraint boundary (narrow-only) ── */}
      <section className="rounded-lg border border-yellow-200 bg-yellow-50/50 p-4" aria-label="Tool boundary">
        <h3 className="mb-2 text-sm font-medium">🟡 Tool boundary (narrow-only)</h3>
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
                label={`⛔ ${tool}`}
                enabled={false}
                onToggle={() => {}}
                locked
              />
            ))}
          </div>
        )}
      </section>

      {/* ── Personalization (free) ── */}
      <section className="rounded-lg border border-green-200 bg-green-50/50 p-4" aria-label="Personal instructions">
        <h3 className="mb-2 text-sm font-medium">✏️ Personal instructions (optional)</h3>
        <textarea
          value={personalInstructions}
          onChange={(e) => setPersonalInstructions(e.target.value)}
          placeholder="Add personal work-style preferences, communication tone, or domain-specific guidance. Cannot contradict template guardrails."
          rows={4}
          className="w-full rounded border bg-background p-2 text-sm"
        />
      </section>

      {/* ── Violations ── */}
      {violations.length > 0 && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3" role="alert">
          <div className="mb-1 flex items-center gap-1 text-sm font-medium text-red-700">
            <AlertTriangle className="size-4" /> Merge exceeds template boundaries
          </div>
          <ul className="space-y-0.5 text-xs text-red-600">
            {violations.map((v, i) => (
              <li key={i}>· {v.detail}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex items-center justify-between">
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
        <Button onClick={handleConfirm} disabled={submitting}>
          {submitting ? "Validating…" : "Create AI companion"}
          <Check className="ml-1 size-4" />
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
      <span className="inline-flex items-center rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs text-red-600 cursor-not-allowed">
        {label}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={enabled}
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
        enabled
          ? "border-primary bg-primary/10 text-primary"
          : "border-border text-muted-foreground line-through opacity-60"
      }`}
    >
      {label}
    </button>
  );
}
