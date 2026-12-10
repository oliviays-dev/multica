export const DESCRIPTION_MAX_LENGTH = 8_000;
export const SOURCE_SUMMARY_MAX_LENGTH = 1_000;

export function buildIssueDescription(input: {
  descriptionMarkdown: string;
  sourceSummary: string | null;
}): string {
  const goal = input.descriptionMarkdown.trim().slice(0, DESCRIPTION_MAX_LENGTH);
  const context = input.sourceSummary?.trim().slice(0, SOURCE_SUMMARY_MAX_LENGTH);
  const sections = ["## 目标", "", goal];
  if (context) sections.push("", "## 已知上下文", "", context);
  sections.push("", "## 来源", "", "由 WorkBuddy 对话经用户确认后创建。");
  return sections.join("\n");
}
