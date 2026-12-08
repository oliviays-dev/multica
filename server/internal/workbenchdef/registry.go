// Package workbenchdef owns the compiled component and data-source contracts
// for declarative workbench definitions. ZIP imports never load code: every
// component key here must already be rendered by the application.
package workbenchdef

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"
)

const DefinitionVersion = 1

type ComponentSpec struct {
	Key             string         `json:"key"`
	Version         int            `json:"version"`
	Category        string         `json:"category"`
	DataSourceTypes []string       `json:"data_source_types"`
	DefaultProps    map[string]any `json:"default_props"`
}

type DataSourceSpec struct {
	Type        string `json:"type"`
	Description string `json:"description"`
}

type RegistryResponse struct {
	Version     int              `json:"version"`
	Components  []ComponentSpec  `json:"components"`
	DataSources []DataSourceSpec `json:"data_sources"`
}

type FieldError struct {
	Path    string `json:"path"`
	Message string `json:"message"`
}

type Definition struct {
	Version     int              `json:"version"`
	EntryPageID string           `json:"entryPageId"`
	Pages       []map[string]any `json:"pages"`
	DataSources []map[string]any `json:"dataSources"`
}

var components = map[string]ComponentSpec{
	"SupplyBrief": {
		Key: "SupplyBrief", Version: 1, Category: "supply",
		DataSourceTypes: []string{"briefs"},
		DefaultProps: map[string]any{
			"defaultKind": "all",
			"showCounts":  true,
		},
	},
	"IssueTable": {
		Key: "IssueTable", Version: 1, Category: "work",
		DataSourceTypes: []string{"issues"},
		DefaultProps: map[string]any{
			"variant":         "default",
			"showDescription": false,
			"showPriority":    true,
			"showSourceTask":  false,
			"showAssignee":    true,
			"showDueDate":     true,
		},
	},
	"Watchlist": {
		Key: "Watchlist", Version: 1, Category: "supply",
		DataSourceTypes: []string{"issues", "projects", "briefs"},
		DefaultProps: map[string]any{
			"limit": 20,
		},
	},
	"SupplyExceptionList": {
		Key: "SupplyExceptionList", Version: 1, Category: "supply",
		DataSourceTypes: []string{"briefs"},
		DefaultProps: map[string]any{
			"limit": 20,
		},
	},
	"MetricGrid": {
		Key: "MetricGrid", Version: 1, Category: "metrics",
		DataSourceTypes: []string{"metrics", "issues", "projects"},
		DefaultProps: map[string]any{
			"metricKeys":      []string{},
			"showUnavailable": true,
		},
	},
}

var legacyComponents = map[string][]string{
	"IssueBoard":      {"issues"},
	"ProjectList":     {"projects"},
	"ProjectProgress": {"projects"},
	"AgentActivity":   {"agentRuns"},
	"Chart":           {"metrics", "issues", "projects", "agentRuns"},
	"Markdown":        {},
	"Image":           {},
	"Tabs":            {},
	"Container":       {},
}

var dataSources = map[string]string{
	"issues":    "Tasks in the active project scope.",
	"projects":  "Projects in the active project scope.",
	"briefs":    "The current local-day supply-planning Brief.",
	"metrics":   "Supply metric snapshots from a configured provider.",
	"agentRuns": "Agent activity compatible with existing workbench definitions.",
}

func Components() RegistryResponse {
	keys := make([]string, 0, len(components))
	for key := range components {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	out := make([]ComponentSpec, 0, len(keys))
	for _, key := range keys {
		out = append(out, components[key])
	}
	sourceKeys := make([]string, 0, len(dataSources))
	for key := range dataSources {
		sourceKeys = append(sourceKeys, key)
	}
	sort.Strings(sourceKeys)
	sources := make([]DataSourceSpec, 0, len(sourceKeys)+len(legacyComponents))
	for _, key := range sourceKeys {
		sources = append(sources, DataSourceSpec{Type: key, Description: dataSources[key]})
	}
	return RegistryResponse{Version: DefinitionVersion, Components: out, DataSources: sources}
}

func Validate(def Definition) []FieldError {
	var errs []FieldError
	if len(def.Pages) == 0 || len(def.Pages) > 20 {
		errs = append(errs, FieldError{Path: "pages", Message: "must contain between 1 and 20 pages"})
	}
	if def.Version == 0 {
		def.Version = DefinitionVersion
	}
	if def.Version != DefinitionVersion {
		errs = append(errs, FieldError{Path: "version", Message: fmt.Sprintf("must be %d", DefinitionVersion)})
	}

	pageIDs := map[string]struct{}{}
	sourceTypes := map[string]string{}
	if len(def.DataSources) > 50 {
		errs = append(errs, FieldError{Path: "dataSources", Message: "must contain at most 50 entries"})
	}
	for i, source := range def.DataSources {
		path := fmt.Sprintf("dataSources[%d]", i)
		id, _ := source["id"].(string)
		typ, _ := source["type"].(string)
		scope, _ := source["scope"].(string)
		if id == "" {
			errs = append(errs, FieldError{Path: path + ".id", Message: "is required"})
		} else if _, exists := sourceTypes[id]; exists {
			errs = append(errs, FieldError{Path: path + ".id", Message: "must be unique"})
		}
		if _, ok := dataSources[typ]; !ok {
			errs = append(errs, FieldError{Path: path + ".type", Message: "unknown data source"})
		}
		if scope != "activeScope" {
			errs = append(errs, FieldError{Path: path + ".scope", Message: "must be activeScope"})
		}
		if id != "" {
			sourceTypes[id] = typ
		}
	}

	for pageIndex, page := range def.Pages {
		pagePath := fmt.Sprintf("pages[%d]", pageIndex)
		id, _ := page["id"].(string)
		if id == "" {
			errs = append(errs, FieldError{Path: pagePath + ".id", Message: "is required"})
		} else if _, exists := pageIDs[id]; exists {
			errs = append(errs, FieldError{Path: pagePath + ".id", Message: "must be unique"})
		}
		pageIDs[id] = struct{}{}
		layout, ok := page["layout"].(map[string]any)
		if !ok {
			errs = append(errs, FieldError{Path: pagePath + ".layout", Message: "must be an object"})
			continue
		}
		children, ok := layout["children"].([]any)
		if !ok {
			children = []any{}
		}
		if len(children) > 100 {
			errs = append(errs, FieldError{Path: pagePath + ".layout.children", Message: "must contain at most 100 nodes"})
		}
		nodeIDs := map[string]struct{}{}
		for childIndex, child := range children {
			validateNode(child, fmt.Sprintf("%s.layout.children[%d]", pagePath, childIndex), sourceTypes, nodeIDs, &errs)
		}
	}
	if def.EntryPageID == "" {
		errs = append(errs, FieldError{Path: "entryPageId", Message: "is required"})
	} else if _, ok := pageIDs[def.EntryPageID]; !ok {
		errs = append(errs, FieldError{Path: "entryPageId", Message: "must reference a page"})
	}
	return errs
}

func validateNode(value any, path string, sourceTypes map[string]string, nodeIDs map[string]struct{}, errs *[]FieldError) {
	node, ok := value.(map[string]any)
	if !ok {
		*errs = append(*errs, FieldError{Path: path, Message: "must be an object"})
		return
	}
	id, _ := node["id"].(string)
	if id == "" {
		*errs = append(*errs, FieldError{Path: path + ".id", Message: "is required"})
	} else if _, exists := nodeIDs[id]; exists {
		*errs = append(*errs, FieldError{Path: path + ".id", Message: "must be unique within the page"})
	}
	nodeIDs[id] = struct{}{}

	component, _ := node["component"].(string)
	sourceID, _ := node["dataSource"].(string)
	sourceType := ""
	if sourceID != "" {
		var exists bool
		sourceType, exists = sourceTypes[sourceID]
		if !exists {
			*errs = append(*errs, FieldError{Path: path + ".dataSource", Message: "references an unknown data source"})
		}
	}
	if component != "" {
		spec, ok := components[component]
		allowed := spec.DataSourceTypes
		if !ok {
			var legacy bool
			allowed, legacy = legacyComponents[component]
			if !legacy {
				*errs = append(*errs, FieldError{Path: path + ".component", Message: "unknown component"})
			}
		}
		if len(allowed) > 0 && sourceType != "" && !contains(allowed, sourceType) {
			*errs = append(*errs, FieldError{
				Path:    path + ".dataSource",
				Message: fmt.Sprintf("%s does not support %s data", component, sourceType),
			})
		}
		if ok && sourceID == "" && (component == "SupplyBrief" || component == "Watchlist" || component == "SupplyExceptionList") {
			*errs = append(*errs, FieldError{Path: path + ".dataSource", Message: "is required for this component"})
		}
		if ok {
			validateProps(component, node["props"], path+".props", errs)
		}
	}

	if children, ok := node["children"].([]any); ok {
		if len(children) > 100 {
			*errs = append(*errs, FieldError{Path: path + ".children", Message: "must contain at most 100 nodes"})
		}
		for index, child := range children {
			validateNode(child, fmt.Sprintf("%s.children[%d]", path, index), sourceTypes, nodeIDs, errs)
		}
	}
}

func validateProps(component string, raw any, path string, errs *[]FieldError) {
	if raw == nil {
		return
	}
	props, ok := raw.(map[string]any)
	if !ok {
		*errs = append(*errs, FieldError{Path: path, Message: "must be an object"})
		return
	}
	switch component {
	case "SupplyBrief":
		enumProp(props, "defaultKind", []string{"all", "progress", "exception", "todo"}, path, errs)
		boolProp(props, "showCounts", path, errs)
		rejectUnknown(props, []string{"defaultKind", "showCounts"}, path, errs)
	case "IssueTable":
		enumProp(props, "variant", []string{"default", "todo"}, path, errs)
		for _, key := range []string{"showDescription", "showPriority", "showSourceTask", "showAssignee", "showDueDate"} {
			boolProp(props, key, path, errs)
		}
		rejectUnknown(props, []string{
			"variant", "showDescription", "showPriority", "showSourceTask", "showAssignee", "showDueDate",
		}, path, errs)
	case "Watchlist", "SupplyExceptionList":
		integerProp(props, "limit", 1, 100, path, errs)
		rejectUnknown(props, []string{"limit"}, path, errs)
	case "MetricGrid":
		stringArrayProp(props, "metricKeys", path, errs)
		boolProp(props, "showUnavailable", path, errs)
		rejectUnknown(props, []string{"metricKeys", "showUnavailable"}, path, errs)
	}
}

func enumProp(props map[string]any, key string, values []string, path string, errs *[]FieldError) {
	raw, ok := props[key]
	if !ok {
		return
	}
	value, ok := raw.(string)
	if !ok || !contains(values, value) {
		*errs = append(*errs, FieldError{Path: path + "." + key, Message: "unknown enum value"})
	}
}

func boolProp(props map[string]any, key, path string, errs *[]FieldError) {
	if raw, ok := props[key]; ok {
		if _, ok := raw.(bool); !ok {
			*errs = append(*errs, FieldError{Path: path + "." + key, Message: "must be a boolean"})
		}
	}
}

func integerProp(props map[string]any, key string, min, max int, path string, errs *[]FieldError) {
	raw, ok := props[key]
	if !ok {
		return
	}
	number, ok := raw.(float64)
	if !ok || number != float64(int(number)) || int(number) < min || int(number) > max {
		*errs = append(*errs, FieldError{
			Path:    path + "." + key,
			Message: fmt.Sprintf("must be an integer between %d and %d", min, max),
		})
	}
}

func stringArrayProp(props map[string]any, key, path string, errs *[]FieldError) {
	raw, ok := props[key]
	if !ok {
		return
	}
	values, ok := raw.([]any)
	if !ok {
		*errs = append(*errs, FieldError{Path: path + "." + key, Message: "must be an array of strings"})
		return
	}
	for index, value := range values {
		if _, ok := value.(string); !ok {
			*errs = append(*errs, FieldError{
				Path:    fmt.Sprintf("%s.%s[%d]", path, key, index),
				Message: "must be a string",
			})
		}
	}
}

func rejectUnknown(props map[string]any, allowed []string, path string, errs *[]FieldError) {
	for key := range props {
		if !contains(allowed, key) {
			*errs = append(*errs, FieldError{Path: path + "." + key, Message: "unknown prop"})
		}
	}
}

func contains(values []string, want string) bool {
	for _, value := range values {
		if value == want {
			return true
		}
	}
	return false
}

func Parse(raw json.RawMessage) (Definition, error) {
	var def Definition
	if err := json.Unmarshal(raw, &def); err != nil {
		return Definition{}, err
	}
	if def.Version == 0 {
		def.Version = DefinitionVersion
	}
	return def, nil
}

func FormatErrors(errs []FieldError) string {
	parts := make([]string, 0, len(errs))
	for _, err := range errs {
		parts = append(parts, strings.TrimSpace(err.Path+": "+err.Message))
	}
	return strings.Join(parts, "; ")
}
