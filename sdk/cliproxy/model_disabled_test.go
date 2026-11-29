package cliproxy

import (
	"testing"

	"github.com/router-for-me/CLIProxyAPI/v8/internal/config"
)

// TestDisabledModelsAreNotPublished pins the single place that makes a switch
// effective: disabled entries must not reach the published catalog, which is
// what routing resolves against. Both catalog builders are covered because
// openai-compatibility has its own path.
func TestDisabledModelsAreNotPublished(t *testing.T) {
	claude := buildConfigModels([]config.ClaudeModel{
		{Name: "on", Alias: "on"},
		{Name: "off", Alias: "off", Disabled: true},
	}, "anthropic", "claude", "claude")
	if len(claude) != 1 || claude[0].ID != "on" {
		t.Fatalf("claude catalog = %+v", claude)
	}

	compat := buildOpenAICompatibilityConfigModels(&config.OpenAICompatibility{
		Name: "p",
		Models: []config.OpenAICompatibilityModel{
			{Name: "keep", Alias: "keep"},
			{Name: "drop", Alias: "drop", Disabled: true},
		},
	})
	if len(compat) != 1 || compat[0].ID != "keep" {
		t.Fatalf("openai-compat catalog = %+v", compat)
	}
}
