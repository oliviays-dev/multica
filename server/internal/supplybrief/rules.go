package supplybrief

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/multica-ai/multica/server/pkg/db/generated"
)

type projectFacts struct {
	Project     db.Project
	Members     []string
	Memory      *db.Doc
	Issues      []db.ListSupplyBriefIssuesRow
	Decisions   []db.ProjectDecision
	Subscribed  bool
	IssuePrefix string
}

func buildCandidates(
	facts []projectFacts,
	metrics MetricSnapshot,
	viewerID string,
	now time.Time,
	loc *time.Location,
	language string,
) []ruleItem {
	var items []ruleItem
	for _, project := range facts {
		items = append(items, issueCandidates(project, viewerID, now, loc, language)...)
		items = append(items, decisionCandidates(project, now, loc, language)...)
		items = append(items, memoryCandidate(project, now, language)...)
	}
	items = append(items, metricCandidates(metrics, language)...)
	items = dedupeCandidates(items)
	sort.SliceStable(items, func(i, j int) bool {
		if items[i].Priority != items[j].Priority {
			return priorityRank(items[i].Priority) < priorityRank(items[j].Priority)
		}
		if items[i].RuleScore != items[j].RuleScore {
			return items[i].RuleScore > items[j].RuleScore
		}
		left, right := sourceTime(items[i]), sourceTime(items[j])
		if !left.Equal(right) {
			return left.After(right)
		}
		return items[i].DedupeKey < items[j].DedupeKey
	})
	return items
}

func issueCandidates(project projectFacts, viewerID string, now time.Time, loc *time.Location, language string) []ruleItem {
	var out []ruleItem
	nowDate := now.In(loc).Format("2006-01-02")
	tomorrowDate := now.In(loc).Add(24 * time.Hour).Format("2006-01-02")
	for _, issue := range project.Issues {
		if isTerminal(issue.Status) {
			continue
		}
		projectID := uuidPtr(project.Project.ID)
		issueID := uuidPtr(issue.ID)
		identifier := issueIdentifier(project.IssuePrefix, issue.Number)
		updatedAt := issue.UpdatedAt.Time
		dueDate := ""
		if issue.DueDate.Valid {
			dueDate = issue.DueDate.Time.Format("2006-01-02")
		}
		score := int32(0)
		if project.Subscribed {
			score += 20
		}
		if issue.Subscribed.Bool {
			score += 30
		}

		if issue.Status == "done" || issue.Status == "in_review" {
			if !updatedAt.Before(now.Add(-24 * time.Hour)) {
				title := issue.Title
				summary := localized(language,
					fmt.Sprintf("%s moved to %s.", identifier, humanStatus(issue.Status)),
					fmt.Sprintf("%s 已进入%s。", identifier, humanStatusZH(issue.Status)),
					fmt.Sprintf("%s 已進入%s。", identifier, humanStatusZH(issue.Status)),
				)
				out = append(out, makeRuleItem(
					projectID, issueID, "progress", "P2", "issue_status_progress",
					"issue", uuidString(issue.ID), title, summary,
					nil, localizedPtr(language, "Open the task to review the result.", "打开任务查看结果。", "開啟任務查看結果。"),
					[]Evidence{{Type: "issue", ID: uuidString(issue.ID), Label: issue.Title, Identifier: identifier}},
					score+20, &updatedAt,
				))
			}
		}

		if issue.Status == "blocked" && updatedAt.Before(now.Add(-24*time.Hour)) {
			severity := "P0"
			summary := localized(language,
				fmt.Sprintf("%s has been blocked since %s.", identifier, updatedAt.In(loc).Format("2006-01-02 15:04")),
				fmt.Sprintf("%s 自 %s 起处于阻塞状态。", identifier, updatedAt.In(loc).Format("2006-01-02 15:04")),
				fmt.Sprintf("%s 自 %s 起處於阻塞狀態。", identifier, updatedAt.In(loc).Format("2006-01-02 15:04")),
			)
			out = append(out, makeRuleItem(
				projectID, issueID, "exception", severity, "issue_blocked",
				"issue", uuidString(issue.ID), issue.Title, summary,
				localizedPtr(language, "Blocked work can break the operating plan.", "阻塞任务可能影响计划达成。", "阻塞任務可能影響計畫達成。"),
				localizedPtr(language, "Review the blocker and assign a resolution owner.", "检查阻塞原因并明确解决负责人。", "檢查阻塞原因並明確解決負責人。"),
				[]Evidence{{Type: "issue", ID: uuidString(issue.ID), Label: issue.Title, Identifier: identifier}},
				score+80, &updatedAt,
			))
		}

		if dueDate != "" && !isTerminal(issue.Status) && (dueDate <= tomorrowDate) {
			overdue := dueDate < nowDate
			severity := "P1"
			if overdue && (issue.Priority == "urgent" || issue.Priority == "high") {
				severity = "P0"
			}
			when := localized(language,
				fmt.Sprintf("%s is due %s.", identifier, dueDate),
				fmt.Sprintf("%s 将于 %s 到期。", identifier, dueDate),
				fmt.Sprintf("%s 將於 %s 到期。", identifier, dueDate),
			)
			if overdue {
				when = localized(language,
					fmt.Sprintf("%s was due %s.", identifier, dueDate),
					fmt.Sprintf("%s 已于 %s 到期。", identifier, dueDate),
					fmt.Sprintf("%s 已於 %s 到期。", identifier, dueDate),
				)
			}
			out = append(out, makeRuleItem(
				projectID, issueID, "exception", severity, "issue_due_soon",
				"issue", uuidString(issue.ID), issue.Title, when,
				localizedPtr(language, "A near-term or overdue commitment is still open.", "近期承诺仍未完成。", "近期承諾仍未完成。"),
				localizedPtr(language, "Confirm the delivery date or replan the task.", "确认交付日期或重新安排任务。", "確認交付日期或重新安排任務。"),
				[]Evidence{{Type: "issue", ID: uuidString(issue.ID), Label: issue.Title, Identifier: identifier}},
				score+70, &updatedAt,
			))
		}

		assignedToViewer := issue.AssignedToMe.Bool
		awaitingViewer := issue.Status == "in_review" && issue.RequesterUserID.Valid &&
			uuidString(issue.RequesterUserID) == viewerID
		if assignedToViewer || awaitingViewer {
			severity := "P2"
			if issue.Priority == "urgent" || issue.Priority == "high" {
				severity = "P1"
			}
			summary := localized(language,
				fmt.Sprintf("%s is assigned to you and is %s.", identifier, humanStatus(issue.Status)),
				fmt.Sprintf("%s 由你负责，当前状态为%s。", identifier, humanStatusZH(issue.Status)),
				fmt.Sprintf("%s 由你負責，目前狀態為%s。", identifier, humanStatusZH(issue.Status)),
			)
			if awaitingViewer {
				summary = localized(language,
					fmt.Sprintf("%s is waiting for your review.", identifier),
					fmt.Sprintf("%s 等待你审核。", identifier),
					fmt.Sprintf("%s 等待你審核。", identifier),
				)
			}
			out = append(out, makeRuleItem(
				projectID, issueID, "todo", severity, "issue_my_work",
				"issue", uuidString(issue.ID), issue.Title, summary,
				nil,
				localizedPtr(language, "Continue from the task details.", "从任务详情继续处理。", "從任務詳情繼續處理。"),
				[]Evidence{{Type: "issue", ID: uuidString(issue.ID), Label: issue.Title, Identifier: identifier}},
				score+50, &updatedAt,
			))
		}
	}
	return capKinds(out, 12)
}

func decisionCandidates(project projectFacts, now time.Time, loc *time.Location, language string) []ruleItem {
	var out []ruleItem
	for _, decision := range project.Decisions {
		updated := decision.UpdatedAt.Time
		if decision.DecidedAt.Valid {
			updated = decision.DecidedAt.Time
		}
		if updated.Before(now.Add(-24 * time.Hour)) {
			continue
		}
		projectID := uuidPtr(project.Project.ID)
		summary := strings.TrimSpace(decision.Decision)
		if summary == "" {
			summary = strings.TrimSpace(decision.Context)
		}
		if summary == "" {
			summary = localized(language,
				fmt.Sprintf("Decision DEC-%03d was accepted.", decision.Number),
				fmt.Sprintf("决策 DEC-%03d 已确认。", decision.Number),
				fmt.Sprintf("決策 DEC-%03d 已確認。", decision.Number),
			)
		}
		out = append(out, makeRuleItem(
			projectID, nil, "progress", "P2", "decision_accepted",
			"decision", uuidString(decision.ID), decision.Title, truncate(summary, 500),
			nil, nil,
			[]Evidence{{
				Type: "decision", ID: uuidString(decision.ID), Label: decision.Title,
				Identifier: fmt.Sprintf("DEC-%03d", decision.Number),
			}},
			boolScore(project.Subscribed, 20)+30, &updated,
		))
	}
	return capKinds(out, 8)
}

func memoryCandidate(project projectFacts, now time.Time, language string) []ruleItem {
	if project.Memory == nil || project.Memory.UpdatedAt.Time.Before(now.Add(-24*time.Hour)) {
		return nil
	}
	excerpt := memoryExcerpt(project.Memory.Content)
	if excerpt == "" {
		return nil
	}
	updated := project.Memory.UpdatedAt.Time
	projectID := uuidPtr(project.Project.ID)
	return []ruleItem{makeRuleItem(
		projectID, nil, "progress", "P2", "project_memory_updated",
		"project_memory", uuidString(project.Memory.ID),
		localized(language, "Project memory updated", "项目记忆已更新", "專案記憶已更新"),
		excerpt,
		nil,
		localizedPtr(language, "Open Project Memory for the full context.", "打开项目记忆查看完整背景。", "開啟專案記憶查看完整背景。"),
		[]Evidence{{
			Type: "project_memory", ID: uuidString(project.Memory.ID), Label: project.Memory.Title,
		}},
		boolScore(project.Subscribed, 20)+10, &updated,
	)}
}

func metricCandidates(snapshot MetricSnapshot, language string) []ruleItem {
	if !snapshot.Available {
		return nil
	}
	var out []ruleItem
	for _, metric := range snapshot.Items {
		if metric.RuleState != "breach" && metric.RuleState != "warning" {
			continue
		}
		severity := "P1"
		if metric.RuleState == "breach" {
			severity = "P0"
		}
		value := ""
		if metric.Value != nil {
			value = fmt.Sprintf("%g%s", *metric.Value, metric.Unit)
		}
		target := ""
		if metric.Target != nil {
			target = fmt.Sprintf("%g%s", *metric.Target, metric.Unit)
		}
		summary := localized(language,
			fmt.Sprintf("%s is %s against a target of %s.", metric.Label, value, target),
			fmt.Sprintf("%s 当前为 %s，目标为 %s。", metric.Label, value, target),
			fmt.Sprintf("%s 目前為 %s，目標為 %s。", metric.Label, value, target),
		)
		out = append(out, makeRuleItem(
			nil, nil, "exception", severity, "metric_threshold",
			"metric", metric.Key, metric.Label, summary,
			localizedPtr(language, metric.Description, metric.Description, metric.Description),
			localizedPtr(language, "Open the metric source and review the variance.", "打开指标来源并检查偏差原因。", "開啟指標來源並檢查偏差原因。"),
			[]Evidence{{Type: "metric", ID: metric.Key, Label: metric.Label}},
			100, snapshot.FetchedAt,
		))
	}
	return capKinds(out, 12)
}

func makeRuleItem(
	projectID, issueID *string,
	kind, priority, ruleID, sourceType, sourceID, title, summary string,
	impact, nextStep *string,
	evidence []Evidence,
	score int32,
	updatedAt *time.Time,
) ruleItem {
	project := deref(projectID)
	key := strings.Join([]string{kind, project, sourceID, ruleID}, "|")
	hashInput, _ := json.Marshal(map[string]any{
		"title": title, "summary": summary, "impact": impact, "next_step": nextStep, "evidence": evidence,
	})
	sum := sha256.Sum256(hashInput)
	return ruleItem{
		ProjectID: projectID, IssueID: issueID, Kind: kind, Priority: priority,
		RuleID: ruleID, SourceType: sourceType, SourceID: sourceID,
		Title: truncate(title, 300), Summary: truncate(summary, 2000),
		Impact: truncatePtr(impact, 1000), NextStep: truncatePtr(nextStep, 1000),
		Evidence: evidence, RuleScore: score, DedupeKey: key,
		ContentHash: hex.EncodeToString(sum[:]), SourceUpdatedAt: updatedAt,
	}
}

func dedupeCandidates(items []ruleItem) []ruleItem {
	seen := map[string]int{}
	out := make([]ruleItem, 0, len(items))
	for _, item := range items {
		if index, ok := seen[item.DedupeKey]; ok {
			if priorityRank(item.Priority) < priorityRank(out[index].Priority) {
				out[index] = item
			}
			continue
		}
		seen[item.DedupeKey] = len(out)
		out = append(out, item)
	}
	return out
}

func capKinds(items []ruleItem, perKind int) []ruleItem {
	counts := map[string]int{}
	out := make([]ruleItem, 0, len(items))
	for _, item := range items {
		if counts[item.Kind] >= perKind {
			continue
		}
		counts[item.Kind]++
		out = append(out, item)
	}
	return out
}

func goalFrom(content string) string {
	lines := strings.Split(content, "\n")
	headings := []string{"goal", "objective", "目标", "目標", "目的"}
	for index, line := range lines {
		trimmed := strings.TrimSpace(line)
		lower := strings.ToLower(strings.TrimLeft(trimmed, "# "))
		matched := false
		for _, heading := range headings {
			if lower == heading || strings.HasPrefix(lower, heading+":") {
				matched = true
				break
			}
		}
		if !matched {
			continue
		}
		if colon := strings.Index(trimmed, ":"); colon >= 0 {
			if value := strings.TrimSpace(trimmed[colon+1:]); value != "" {
				return truncate(value, 500)
			}
		}
		for next := index + 1; next < len(lines); next++ {
			value := strings.TrimSpace(strings.TrimLeft(lines[next], "-* "))
			if value == "" {
				continue
			}
			if strings.HasPrefix(value, "#") {
				break
			}
			return truncate(value, 500)
		}
	}
	return ""
}

var markdownNoise = regexp.MustCompile("[#*_>`]+")

func memoryExcerpt(content string) string {
	content = markdownNoise.ReplaceAllString(content, " ")
	return truncate(strings.Join(strings.Fields(content), " "), 600)
}

func achievement(issues []db.ListSupplyBriefIssuesRow, language string) string {
	total, done := 0, 0
	for _, issue := range issues {
		total++
		if issue.Status == "done" || issue.Status == "cancelled" {
			done++
		}
	}
	if total == 0 {
		return localized(language, "No tasks configured.", "尚未配置任务。", "尚未設定任務。")
	}
	return localized(language,
		fmt.Sprintf("%d of %d tasks are complete.", done, total),
		fmt.Sprintf("已完成 %d / %d 个任务。", done, total),
		fmt.Sprintf("已完成 %d / %d 個任務。", done, total),
	)
}

func priorityRank(priority string) int {
	switch priority {
	case "P0":
		return 0
	case "P1":
		return 1
	default:
		return 2
	}
}

func sourceTime(item ruleItem) time.Time {
	if item.SourceUpdatedAt != nil {
		return *item.SourceUpdatedAt
	}
	return time.Time{}
}

func isTerminal(status string) bool {
	return status == "done" || status == "cancelled"
}

func humanStatus(status string) string {
	return strings.ReplaceAll(status, "_", " ")
}

func humanStatusZH(status string) string {
	switch status {
	case "backlog":
		return "待规划"
	case "todo":
		return "待办"
	case "in_progress":
		return "进行中"
	case "in_review":
		return "审核中"
	case "done":
		return "已完成"
	case "blocked":
		return "已阻塞"
	case "cancelled":
		return "已取消"
	default:
		return status
	}
}

func localized(language, en, zhHans, zhHant string) string {
	if strings.HasPrefix(language, "zh-Hant") || strings.HasPrefix(language, "zh-TW") || strings.HasPrefix(language, "zh-HK") {
		return zhHant
	}
	if strings.HasPrefix(language, "zh") {
		return zhHans
	}
	return en
}

func localizedPtr(language, en, zhHans, zhHant string) *string {
	value := localized(language, en, zhHans, zhHant)
	if value == "" {
		return nil
	}
	return &value
}

func truncate(value string, limit int) string {
	runes := []rune(strings.TrimSpace(value))
	if len(runes) <= limit {
		return string(runes)
	}
	return string(runes[:limit])
}

func truncatePtr(value *string, limit int) *string {
	if value == nil {
		return nil
	}
	out := truncate(*value, limit)
	if out == "" {
		return nil
	}
	return &out
}

func boolScore(condition bool, value int32) int32 {
	if condition {
		return value
	}
	return 0
}

func issueIdentifier(prefix string, number int32) string {
	if prefix == "" {
		return fmt.Sprintf("#%d", number)
	}
	return fmt.Sprintf("%s-%d", prefix, number)
}

func uuidString(id pgtype.UUID) string {
	if !id.Valid {
		return ""
	}
	value := id.Bytes
	return fmt.Sprintf("%x-%x-%x-%x-%x", value[0:4], value[4:6], value[6:8], value[8:10], value[10:])
}

func uuidPtr(id pgtype.UUID) *string {
	value := uuidString(id)
	if value == "" {
		return nil
	}
	return &value
}

func deref(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}
