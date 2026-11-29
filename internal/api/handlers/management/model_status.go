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

// modelStatusSource is implemented by every per-channel model struct; the panel
// only needs these three fields.
type modelStatusSource interface {
	GetName() string
	GetAlias() string
	GetDisabled() bool
}

// GetModelStatus returns every configured channel together with its models and
// their per-model enable state, so the panel can render one switch per model.
func (h *Handler) GetModelStatus(c *gin.Context) {
	if h == nil || h.cfg == nil {
		c.JSON(http.StatusOK, gin.H{"channels": []modelStatusChannel{}})
		return
	}
	cfg := h.cfg
	channels := make([]modelStatusChannel, 0)
	for i := range cfg.ClaudeKey {
		e := &cfg.ClaudeKey[i]
		channels = append(channels, newModelStatusChannel(modelStatusKindClaude, i, e.DisplayName, e.APIKey, modelStatusEntries(e.Models)))
	}
	for i := range cfg.CodexKey {
		e := &cfg.CodexKey[i]
		channels = append(channels, newModelStatusChannel(modelStatusKindCodex, i, e.DisplayName, e.APIKey, modelStatusEntries(e.Models)))
	}
	for i := range cfg.XAIKey {
		e := &cfg.XAIKey[i]
		channels = append(channels, newModelStatusChannel(modelStatusKindXAI, i, e.DisplayName, e.APIKey, modelStatusEntries(e.Models)))
	}
	for i := range cfg.MetaKey {
		e := &cfg.MetaKey[i]
		channels = append(channels, newModelStatusChannel(modelStatusKindMeta, i, e.DisplayName, e.APIKey, modelStatusEntries(e.Models)))
	}
	for i := range cfg.GeminiKey {
		e := &cfg.GeminiKey[i]
		channels = append(channels, newModelStatusChannel(modelStatusKindGemini, i, e.DisplayName, e.APIKey, modelStatusEntries(e.Models)))
	}
	for i := range cfg.VertexCompatAPIKey {
		e := &cfg.VertexCompatAPIKey[i]
		channels = append(channels, newModelStatusChannel(modelStatusKindVertex, i, e.DisplayName, e.APIKey, modelStatusEntries(e.Models)))
	}
	for i := range cfg.OpenAICompatibility {
		e := &cfg.OpenAICompatibility[i]
		channels = append(channels, newModelStatusChannel(modelStatusKindOpenAICompat, i, e.DisplayName, e.Name, modelStatusEntries(e.Models)))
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

// modelStatusEntries projects configured models into panel rows.
func modelStatusEntries[T modelStatusSource](models []T) []modelStatusEntry {
	out := make([]modelStatusEntry, 0, len(models))
	for _, model := range models {
		catalogID := strings.TrimSpace(model.GetAlias())
		if catalogID == "" {
			catalogID = strings.TrimSpace(model.GetName())
		}
		out = append(out, modelStatusEntry{
			Name:      model.GetName(),
			Alias:     model.GetAlias(),
			Disabled:  model.GetDisabled(),
			CatalogID: catalogID,
		})
	}
	return out
}

// newModelStatusChannel builds one channel row. secret is used only to derive a
// short label (never returned in full) so the panel can tell two otherwise
// identical channels apart.
func newModelStatusChannel(kind string, index int, displayName, secret string, models []modelStatusEntry) modelStatusChannel {
	label := strings.TrimSpace(displayName)
	if label == "" {
		label = channelSecretLabel(secret)
	}
	return modelStatusChannel{Kind: kind, Index: index, DisplayName: displayName, Label: label, Models: models}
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
// reports whether a matching entry was found. XAIKey and MetaKey are distinct
// config fields whose element type is an alias of CodexKey.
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
			return false, outOfRange(kind, index)
		}
		return applyModelDisabled(cfg.ClaudeKey[index].Models, modelName, disabled,
			func(i int, v bool) { cfg.ClaudeKey[index].Models[i].Disabled = v })
	case modelStatusKindCodex:
		if index >= len(cfg.CodexKey) {
			return false, outOfRange(kind, index)
		}
		return applyModelDisabled(cfg.CodexKey[index].Models, modelName, disabled,
			func(i int, v bool) { cfg.CodexKey[index].Models[i].Disabled = v })
	case modelStatusKindXAI:
		if index >= len(cfg.XAIKey) {
			return false, outOfRange(kind, index)
		}
		return applyModelDisabled(cfg.XAIKey[index].Models, modelName, disabled,
			func(i int, v bool) { cfg.XAIKey[index].Models[i].Disabled = v })
	case modelStatusKindMeta:
		if index >= len(cfg.MetaKey) {
			return false, outOfRange(kind, index)
		}
		return applyModelDisabled(cfg.MetaKey[index].Models, modelName, disabled,
			func(i int, v bool) { cfg.MetaKey[index].Models[i].Disabled = v })
	case modelStatusKindGemini:
		if index >= len(cfg.GeminiKey) {
			return false, outOfRange(kind, index)
		}
		return applyModelDisabled(cfg.GeminiKey[index].Models, modelName, disabled,
			func(i int, v bool) { cfg.GeminiKey[index].Models[i].Disabled = v })
	case modelStatusKindVertex:
		if index >= len(cfg.VertexCompatAPIKey) {
			return false, outOfRange(kind, index)
		}
		return applyModelDisabled(cfg.VertexCompatAPIKey[index].Models, modelName, disabled,
			func(i int, v bool) { cfg.VertexCompatAPIKey[index].Models[i].Disabled = v })
	case modelStatusKindOpenAICompat:
		if index >= len(cfg.OpenAICompatibility) {
			return false, outOfRange(kind, index)
		}
		return applyModelDisabled(cfg.OpenAICompatibility[index].Models, modelName, disabled,
			func(i int, v bool) { cfg.OpenAICompatibility[index].Models[i].Disabled = v })
	default:
		return false, fmt.Errorf("unsupported channel kind %q", kind)
	}
}

func outOfRange(kind string, index int) error {
	return fmt.Errorf("%s channel index %d out of range", kind, index)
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
