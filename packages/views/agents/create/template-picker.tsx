import { useMemo, useState, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { listAgentTemplates, mergeSuggestions, type AgentTemplate, type MergeSuggestionResponse } from "@multica/core/agents/templates";
import { Button } from "@multica/ui/components/ui/button";
import { Check, ChevronRight } from "@multica/ui/icons";
import { useT } from "../../i18n";

interface TemplatePickerProps {
  onConfirm: (templates: AgentTemplate[], suggestion: MergeSuggestionResponse) => void;
  onBack: () => void;
}

/**
 * Template library browser: lists active templates visible to the current
 * workspace, allows selecting 1..N, and generates a merge suggestion on
 * confirm.
 */
export function TemplatePicker({ onConfirm, onBack }: TemplatePickerProps) {
  const { t } = useT("agents");
  const { data, isLoading } = useQuery({
    queryKey: ["agent-templates"],
    queryFn: () => listAgentTemplates(false),
  });

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);
  const templates = useMemo(() => data?.templates ?? [], [data]);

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
    const selectedIds = [...selected];
    setSubmitting(true);
    try {
      const suggestion = await mergeSuggestions(selectedIds);
      const selectedTemplates = templates.filter((template) => selectedIds.includes(template.id));
      if (selectedTemplates.length !== selectedIds.length) return;
      onConfirm(selectedTemplates, suggestion);
    } finally {
      setSubmitting(false);
    }
  }, [selected, templates, onConfirm]);

  if (isLoading) {
    return (
      <div className="p-8 text-body text-muted-foreground">
        {t(($) => $.creation_studio.template_picker.loading)}
      </div>
    );
  }

  if (templates.length === 0) {
    return (
      <div className="p-8 text-center">
        <p className="text-body text-muted-foreground">
          {t(($) => $.creation_studio.template_picker.empty)}
        </p>
        <Button variant="ghost" onClick={onBack} className="mt-4">
          {t(($) => $.creation_studio.merge.back)}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 p-6">
      <p className="text-body text-muted-foreground">
        {t(($) => $.creation_studio.template_picker.intro)}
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
          {t(($) => $.creation_studio.merge.back)}
        </Button>
        <Button
          disabled={selected.size === 0 || submitting}
          onClick={handleConfirm}
        >
          {submitting
            ? t(($) => $.creation_studio.template_picker.generating)
            : t(($) => $.creation_studio.template_picker.merge_action, { count: selected.size })}
          <ChevronRight aria-hidden className="ml-1 size-4" />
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
  const { t } = useT("agents");
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={selected}
      className={`flex flex-col gap-1.5 rounded-card border p-4 text-left transition-colors ${
        selected
          ? "border-primary bg-primary/5"
          : "border-border hover:border-primary/40"
      }`}
    >
      <div className="flex items-center justify-between">
        <span className="text-body font-medium">{template.name}</span>
        {selected && <Check className="size-4 text-primary" />}
      </div>
      {template.description && (
        <p className="text-caption text-muted-foreground line-clamp-2">{template.description}</p>
      )}
      <div className="flex items-center gap-2 text-caption text-muted-foreground">
        <span>
          {t(($) => $.creation_studio.template_picker.guardrail_count, {
            count: template.behavior_guardrails.length,
          })}
        </span>
        {template.allowed_tool_categories.length > 0 && (
          <span>
            · {t(($) => $.creation_studio.template_picker.tools, {
              tools: template.allowed_tool_categories.join(", "),
            })}
          </span>
        )}
        <span className="ml-auto">
          {t(($) => $.creation_studio.template_picker.version, { version: template.version })}
        </span>
      </div>
    </button>
  );
}
