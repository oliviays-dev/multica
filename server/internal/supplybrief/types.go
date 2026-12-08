package supplybrief

import "time"

type Evidence struct {
	Type       string `json:"type"`
	ID         string `json:"id"`
	Label      string `json:"label"`
	Identifier string `json:"identifier,omitempty"`
}

type BriefRun struct {
	ID          string  `json:"id"`
	WorkspaceID string  `json:"workspace_id"`
	WorkbenchID string  `json:"workbench_id"`
	BriefDate   string  `json:"brief_date"`
	Timezone    string  `json:"timezone"`
	Status      string  `json:"status"`
	GeneratedAt *string `json:"generated_at"`
	EnhancedAt  *string `json:"enhanced_at"`
}

type ProjectSnapshot struct {
	ID            string     `json:"id"`
	ProjectID     string     `json:"project_id"`
	Title         string     `json:"title"`
	Background    *string    `json:"background"`
	Members       []string   `json:"members"`
	Goal          *string    `json:"goal"`
	Achievement   *string    `json:"achievement"`
	ProjectStatus string     `json:"project_status"`
	Evidence      []Evidence `json:"evidence"`
}

type Item struct {
	ID                 string     `json:"id"`
	ProjectID          *string    `json:"project_id"`
	IssueID            *string    `json:"issue_id"`
	Kind               string     `json:"kind"`
	Priority           string     `json:"priority"`
	RuleID             string     `json:"rule_id"`
	SourceType         string     `json:"source_type"`
	SourceID           string     `json:"source_id"`
	Title              string     `json:"title"`
	Summary            string     `json:"summary"`
	Impact             *string    `json:"impact"`
	NextStep           *string    `json:"next_step"`
	Evidence           []Evidence `json:"evidence"`
	RuleScore          int32      `json:"rule_score"`
	ContentVersion     int32      `json:"content_version"`
	SourceUpdatedAt    *string    `json:"source_updated_at"`
	Unread             bool       `json:"unread"`
	Subscribed         bool       `json:"subscribed"`
	SubscriptionReason *string    `json:"subscription_reason"`
}

type Counts struct {
	Progress  int `json:"progress"`
	Exception int `json:"exception"`
	Todo      int `json:"todo"`
	Unread    int `json:"unread"`
}

type Payload struct {
	Run      BriefRun          `json:"run"`
	Projects []ProjectSnapshot `json:"projects"`
	Items    []Item            `json:"items"`
	Counts   Counts            `json:"counts"`
}

type Metric struct {
	Key         string   `json:"key"`
	Label       string   `json:"label"`
	Value       *float64 `json:"value"`
	Target      *float64 `json:"target"`
	Unit        string   `json:"unit"`
	Trend       string   `json:"trend"`
	RuleState   string   `json:"rule_state"`
	Source      string   `json:"source"`
	Freshness   string   `json:"freshness"`
	Description string   `json:"description"`
}

type MetricSnapshot struct {
	Available bool       `json:"available"`
	Provider  string     `json:"provider"`
	FetchedAt *time.Time `json:"fetched_at"`
	Message   *string    `json:"message"`
	Items     []Metric   `json:"items"`
}

type ruleItem struct {
	ProjectID       *string
	IssueID         *string
	Kind            string
	Priority        string
	RuleID          string
	SourceType      string
	SourceID        string
	Title           string
	Summary         string
	Impact          *string
	NextStep        *string
	Evidence        []Evidence
	RuleScore       int32
	DedupeKey       string
	ContentHash     string
	SourceUpdatedAt *time.Time
}
