package management

import (
	"fmt"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/router-for-me/CLIProxyAPI/v8/internal/config"
)

// Per-model switches let an operator disable one model inside one channel
// without deleting the entry and without touching the channel's other models.
// A disabled model is skipped when the model catalog is published, and the
// catalog is what routing resolves against, so that channel stops serving the
// model. The same model id stays available through any other channel that
// still publishes it.
//
// Targeting is (kind, index, model): kind selects the config family, index is
// the position inside that family's array, model is the upstream model name.
// Index is used instead of a channel name because claude/codex/xai entries have
// no unique name (display-name is optional and may repeat), and the order
// matches what GET returns.
const (
	modelStatusKindClaude       = "claude"
	modelStatusKindCodex        = "codex"
	modelStatusKindXAI          = "xai"
	modelStatusKindMeta         = "meta"
	modelStatusKindGemini       = "gemini"
	modelStatusKindVertex       = "vertex"
	modelStatusKindOpenAICompat = "openai-compatibility"
)

// modelStatusEntry is one model row returned to the panel.
type modelStatusEntry struct {
	Name     string `json:"name"`
	Alias    string `json:"alias"`
	Disabled bool   `json:"disabled"`
	// CatalogID is the model id this entry publishes when enabled: the alias
	// when set, otherwise the upstream name.
	CatalogID string `json:"catalog-id"`
}

// modelStatusChannel is one channel row returned to the panel.
type modelStatusChannel struct {
	Kind        string `json:"kind"`
	Index       int    `json:"index"`
	DisplayName string `json:"display-name,omitempty"`
	// Label is a human-readable channel identifier for the panel.
	Label  string             `json:"label"`
	Models []modelStatusEntry `json:"models"`
}

// GetModelStatus returns every configured channel together with its models and
// their per-model enable state, so the panel can render one switch per model.
func (h *Handler) GetModelStatus(c *gin.Context) {
	if h == nil || h.cfg == nil {
		c.JSON(http.StatusOK, gin.H{"channels": []modelStatusChannel{}})
		return
	}
	channels := make([]modelStatusChannel, 0)
	for i := range h.cfg.ClaudeKey {
		entry := &h.cfg.ClaudeKey[i]
		models := make([]modelStatusEntry, 0, len(entry.Models))
		for _, m := range entry.Models {
			models = append(models, newModelStatusEntry(m.Name, m.Alias, m.Disabled))
		}
		channels = append(channels, newModelStatusChannel(modelStatusKindClaude, i, entry.DisplayName, entry.APIKey, models))
	}
	for i := range h.cfg.CodexKey {
		entry := &h.cfg.CodexKey[i]
		models := make([]modelStatusEntry, 0, len(entry.Models))
		for _, m := range entry.Models {
			models = append(models, newModelStatusEntry(m.Name, m.Alias, m.Disabled))
		}
		channels = append(channels, newModelStatusChannel(modelStatusKindCodex, i, entry.DisplayName, entry.APIKey, models))
	}
	for i := range h.cfg.XAIKey {
		entry := &h.cfg.XAIKey[i]
		models := make([]modelStatusEntry, 0, len(entry.Models))
		for _, m := range entry.Models {
			models = append(models, newModelStatusEntry(m.Name, m.Alias, m.Disabled))
		}
		channels = append(channels, newModelStatusChannel(modelStatusKindXAI, i, entry.DisplayName, entry.APIKey, models))
	}
	for i := range h.cfg.MetaKey {
		entry := &h.cfg.MetaKey[i]
		models := make([]modelStatusEntry, 0, len(entry.Models))
		for _, m := range entry.Models {
			models = append(models, newModelStatusEntry(m.Name, m.Alias, m.Disabled))
		}
		channels = append(channels, newModelStatusChannel(modelStatusKindMeta, i, entry.DisplayName, entry.APIKey, models))
	}
	for i := range h.cfg.GeminiKey {
		entry := &h.cfg.GeminiKey[i]
		models := make([]modelStatusEntry, 0, len(entry.Models))
		for _, m := range entry.Models {
			models = append(models, newModelStatusEntry(m.Name, m.Alias, m.Disabled))
		}
		channels = append(channels, newModelStatusChannel(modelStatusKindGemini, i, entry.DisplayName, entry.APIKey, models))
	}
	for i := range h.cfg.VertexCompatAPIKey {
		entry := &h.cfg.VertexCompatAPIKey[i]
		models := make([]modelStatusEntry, 0, len(entry.Models))
		for _, m := range entry.Models {
			models = append(models, newModelStatusEntry(m.Name, m.Alias, m.Disabled))
		}
		channels = append(channels, newModelStatusChannel(modelStatusKindVertex, i, entry.DisplayName, entry.APIKey, models))
	}
	for i := range h.cfg.OpenAICompatibility {
		entry := &h.cfg.OpenAICompatibility[i]
		models := make([]modelStatusEntry, 0, len(entry.Models))
		for _, m := range entry.Models {
			models = append(models, newModelStatusEntry(m.Name, m.Alias, m.Disabled))
		}
		channels = append(channels, newModelStatusChannel(modelStatusKindOpenAICompat, i, entry.DisplayName, entry.Name, models))
	}
	c.JSON(http.StatusOK, gin.H{"channels": channels})
}

// PatchModelStatus switches one model on or off inside one channel and
// persists the change to the config file.
func (h *Handler) PatchModelStatus(c *gin.Context) {
	var body struct {
		Kind     string `json:"kind"`
		Index    int    `json:"index"`
		Model    string `json:"model"`
		Disabled *bool  `json:"disabled"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid request body"})
		return
	}
	if body.Disabled == nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "disabled is required"})
		return
	}
	modelName := strings.TrimSpace(body.Model)
	if modelName == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "model is required"})
		return
	}

	h.mu.Lock()
	defer h.mu.Unlock()
	if h.cfg == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "config is not loaded"})
		return
	}
	kind := strings.TrimSpace(body.Kind)
	applied, err := setModelDisabled(h.cfg, kind, body.Index, modelName, *body.Disabled)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if !applied {
		c.JSON(http.StatusNotFound, gin.H{"error": fmt.Sprintf("model %q not found in channel %s[%d]", modelName, kind, body.Index)})
		return
	}
	h.persistLocked(c)
}

// newModelStatusEntry builds one model row for the panel.
func newModelStatusEntry(name, alias string, disabled bool) modelStatusEntry {
	catalogID := strings.TrimSpace(alias)
	if catalogID == "" {
		catalogID = strings.TrimSpace(name)
	}
	return modelStatusEntry{
		Name:      name,
		Alias:     alias,
		Disabled:  disabled,
		CatalogID: catalogID,
	}
}

// newModelStatusChannel builds one channel row. secret is used only to derive a
// short label (never returned in full) so the panel can tell two otherwise
// identical channels apart.
func newModelStatusChannel(kind string, index int, displayName, secret string, models []modelStatusEntry) modelStatusChannel {
	label := strings.TrimSpace(displayName)
	if label == "" {
		label = channelSecretLabel(secret)
	}
	return modelStatusChannel{
		Kind:        kind,
		Index:       index,
		DisplayName: displayName,
		Label:       label,
		Models:      models,
	}
}

// channelSecretLabel returns a short tail of a channel credential or name for
// display purposes only.
func channelSecretLabel(secret string) string {
	trimmed := strings.TrimSpace(secret)
	if trimmed == "" {
		return "(unnamed)"
	}
	if len(trimmed) <= 8 {
		return trimmed
	}
	return "…" + trimmed[len(trimmed)-6:]
}

// setModelDisabled flips the disabled flag for one model inside one channel and
// reports whether a matching entry was found.
func setModelDisabled(cfg *config.Config, kind string, index int, modelName string, disabled bool) (bool, error) {
	if cfg == nil {
		return false, fmt.Errorf("config is nil")
	}
	if index < 0 {
		return false, fmt.Errorf("index must not be negative")
	}
	switch kind {
	case modelStatusKindClaude:
		if index >= len(cfg.ClaudeKey) {
			return false, fmt.Errorf("claude channel index %d out of range", index)
		}
		return applyModelDisabled(cfg.ClaudeKey[index].Models, modelName, disabled,
			func(i int, v bool) { cfg.ClaudeKey[index].Models[i].Disabled = v })
	case modelStatusKindCodex:
		if index >= len(cfg.CodexKey) {
			return false, fmt.Errorf("codex channel index %d out of range", index)
		}
		return applyModelDisabled(cfg.CodexKey[index].Models, modelName, disabled,
			func(i int, v bool) { cfg.CodexKey[index].Models[i].Disabled = v })
	case modelStatusKindXAI:
		if index >= len(cfg.XAIKey) {
			return false, fmt.Errorf("xai channel index %d out of range", index)
		}
		return applyModelDisabled(cfg.XAIKey[index].Models, modelName, disabled,
			func(i int, v bool) { cfg.XAIKey[index].Models[i].Disabled = v })
	case modelStatusKindMeta:
		if index >= len(cfg.MetaKey) {
			return false, fmt.Errorf("meta channel index %d out of range", index)
		}
		return applyModelDisabled(cfg.MetaKey[index].Models, modelName, disabled,
			func(i int, v bool) { cfg.MetaKey[index].Models[i].Disabled = v })
	case modelStatusKindGemini:
		if index >= len(cfg.GeminiKey) {
			return false, fmt.Errorf("gemini channel index %d out of range", index)
		}
		return applyModelDisabled(cfg.GeminiKey[index].Models, modelName, disabled,
			func(i int, v bool) { cfg.GeminiKey[index].Models[i].Disabled = v })
	case modelStatusKindVertex:
		if index >= len(cfg.VertexCompatAPIKey) {
			return false, fmt.Errorf("vertex channel index %d out of range", index)
		}
		return applyModelDisabled(cfg.VertexCompatAPIKey[index].Models, modelName, disabled,
			func(i int, v bool) { cfg.VertexCompatAPIKey[index].Models[i].Disabled = v })
	case modelStatusKindOpenAICompat:
		if index >= len(cfg.OpenAICompatibility) {
			return false, fmt.Errorf("openai-compatibility channel index %d out of range", index)
		}
		return applyModelDisabled(cfg.OpenAICompatibility[index].Models, modelName, disabled,
			func(i int, v bool) { cfg.OpenAICompatibility[index].Models[i].Disabled = v })
	default:
		return false, fmt.Errorf("unsupported channel kind %q", kind)
	}
}

// modelNamer is implemented by every per-channel model struct.
type modelNamer interface {
	GetName() string
}

// applyModelDisabled sets the disabled flag on every entry whose upstream name
// matches. Duplicate names inside one channel are flipped together on purpose:
// they publish the same catalog id, so a partial flip would leave the model
// served through the sibling entry.
func applyModelDisabled[T modelNamer](models []T, modelName string, disabled bool, set func(i int, v bool)) (bool, error) {
	found := false
	for i := range models {
		if strings.TrimSpace(models[i].GetName()) != modelName {
			continue
		}
		set(i, disabled)
		found = true
	}
	return found, nil
}
