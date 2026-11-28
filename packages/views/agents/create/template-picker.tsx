import { useState, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { listAgentTemplates, mergeSuggestions, type AgentTemplate, type MergeSuggestionResponse } from "@multica/core/agents/templates";
import { Button } from "@multica/ui/components/ui/button";
import { Check, ChevronRight } from "@multica/ui/icons";

interface TemplatePickerProps {
  onConfirm: (templateIds: string[], suggestion: MergeSuggestionResponse) => void;
  onBack: () => void;
}

/**
 * Template library browser: lists active templates visible to the current
 * workspace, allows selecting 1..N, and generates a merge suggestion on
 * confirm.
 */
export function TemplatePicker({ onConfirm, onBack }: TemplatePickerProps) {
  const { data, isLoading } = useQuery({
    queryKey: ["agent-templates"],
    queryFn: listAgentTemplates,
  });

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);

  const toggle = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const handleConfirm = useCallback(async () => {
    if (selected.size === 0) return;
    setSubmitting(true);
    try {
      const suggestion = await mergeSuggestions([...selected]);
      onConfirm([...selected], suggestion);
    } finally {
      setSubmitting(false);
    }
  }, [selected, onConfirm]);

  if (isLoading) {
    return <div className="p-8 text-sm text-muted-foreground">Loading templates…</div>;
  }

  const templates = data?.templates ?? [];
  if (templates.length === 0) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm text-muted-foreground">
          No templates are available for this workspace yet.
        </p>
        <Button variant="ghost" onClick={onBack} className="mt-4">
          Back
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 p-6">
      <p className="text-sm text-muted-foreground">
        Select one or more templates to inherit. You can customize the result before creating your AI companion.
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {templates.map((t) => (
          <TemplateCard
            key={t.id}
            template={t}
            selected={selected.has(t.id)}
            onToggle={() => toggle(t.id)}
          />
        ))}
      </div>
      <div className="flex items-center justify-between pt-2">
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
        <Button
          disabled={selected.size === 0 || submitting}
          onClick={handleConfirm}
        >
          {submitting ? "Generating merge…" : `Merge ${selected.size || ""} template${selected.size > 1 ? "s" : ""}`}
          <ChevronRight className="ml-1 size-4" />
        </Button>
      </div>
    </div>
  );
}

function TemplateCard({
  template,
  selected,
  onToggle,
}: {
  template: AgentTemplate;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={selected}
      className={`flex flex-col gap-1.5 rounded-lg border p-4 text-left transition-colors ${
        selected
          ? "border-primary bg-primary/5"
          : "border-border hover:border-primary/40"
      }`}
    >
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">{template.name}</span>
        {selected && <Check className="size-4 text-primary" />}
      </div>
      {template.description && (
        <p className="text-xs text-muted-foreground line-clamp-2">{template.description}</p>
      )}
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>
          {template.behavior_guardrails.length} guardrail{template.behavior_guardrails.length !== 1 ? "s" : ""}
        </span>
        {template.allowed_tool_categories.length > 0 && (
          <span>· Tools: {template.allowed_tool_categories.join(", ")}</span>
        )}
        <span className="ml-auto">v{template.version}</span>
      </div>
    </button>
  );
}
