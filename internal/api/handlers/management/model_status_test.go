package management

import (
	"testing"

	"github.com/router-for-me/CLIProxyAPI/v8/internal/config"
)

// TestSetModelDisabledSwitchesOneModel covers the contract of a single switch:
// it flips one model, leaves its siblings alone, and re-enables cleanly.
func TestSetModelDisabledSwitchesOneModel(t *testing.T) {
	cfg := &config.Config{ClaudeKey: []config.ClaudeKey{{Models: []config.ClaudeModel{
		{Name: "a", Alias: "alias-a"},
		{Name: "b", Alias: "alias-b"},
	}}}}
	apply := func(name string, disabled bool) bool {
		applied, err := setModelDisabled(cfg, modelStatusKindClaude, 0, name, disabled)
		if err != nil || !applied {
			t.Fatalf("apply %s=%v: applied=%v err=%v", name, disabled, applied, err)
		}
		return applied
	}

	apply("a", true)
	if !cfg.ClaudeKey[0].Models[0].Disabled || cfg.ClaudeKey[0].Models[1].Disabled {
		t.Fatalf("only the target must flip: %+v", cfg.ClaudeKey[0].Models)
	}
	apply("a", false)
	if cfg.ClaudeKey[0].Models[0].Disabled {
		t.Fatal("target must be re-enabled")
	}
}

// TestSetModelDisabledRejectsBadTargets covers the error surface: an unknown
// model is "no match" rather than an error, while a bad index or kind is one.
func TestSetModelDisabledRejectsBadTargets(t *testing.T) {
	cfg := &config.Config{ClaudeKey: []config.ClaudeKey{{Models: []config.ClaudeModel{{Name: "a"}}}}}
	if applied, err := setModelDisabled(cfg, modelStatusKindClaude, 0, "missing", true); err != nil || applied {
		t.Fatalf("unknown model: applied=%v err=%v", applied, err)
	}
	if _, err := setModelDisabled(cfg, modelStatusKindClaude, 3, "a", true); err == nil {
		t.Fatal("expected out-of-range error")
	}
	if _, err := setModelDisabled(cfg, "nope", 0, "a", true); err == nil {
		t.Fatal("expected unsupported kind error")
	}
}

// TestSetModelDisabledOpenAICompatAndDuplicates pins the two non-obvious cases:
// the openai-compatibility config family uses its own branch, and entries that
// share a name must flip together (they publish the same catalog id).
func TestSetModelDisabledOpenAICompatAndDuplicates(t *testing.T) {
	cfg := &config.Config{OpenAICompatibility: []config.OpenAICompatibility{{Name: "p", Models: []config.OpenAICompatibilityModel{
		{Name: "dup", Alias: "one"},
		{Name: "dup", Alias: "two"},
		{Name: "other", Alias: "other"},
	}}}}
	if applied, err := setModelDisabled(cfg, modelStatusKindOpenAICompat, 0, "dup", true); err != nil || !applied {
		t.Fatalf("applied=%v err=%v", applied, err)
	}
	models := cfg.OpenAICompatibility[0].Models
	if !models[0].Disabled || !models[1].Disabled || models[2].Disabled {
		t.Fatalf("duplicates flip together, sibling untouched: %+v", models)
	}
}
