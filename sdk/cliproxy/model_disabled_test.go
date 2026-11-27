package cliproxy

import (
	"testing"

	"github.com/router-for-me/CLIProxyAPI/v8/internal/config"
)

func TestBuildConfigModelsSkipsDisabledModel(t *testing.T) {
	models := []config.ClaudeModel{
		{Name: "glm-5.4", Alias: "glm-aaa"},
		{Name: "glm-5.3-flash", Alias: "glm-aaa-flash", Disabled: true},
	}
	out := buildConfigModels(models, "anthropic", "claude", "claude")
	if len(out) != 1 {
		t.Fatalf("expected 1 published model, got %d", len(out))
	}
	if out[0].ID != "glm-aaa" {
		t.Fatalf("unexpected model id %q", out[0].ID)
	}
}

func TestBuildConfigModelsAllDisabled(t *testing.T) {
	models := []config.ClaudeModel{{Name: "a", Disabled: true}, {Name: "b", Disabled: true}}
	if out := buildConfigModels(models, "anthropic", "claude", "claude"); len(out) != 0 {
		t.Fatalf("expected empty catalog, got %d", len(out))
	}
}

func TestBuildOpenAICompatConfigModelsSkipsDisabled(t *testing.T) {
	compat := &config.OpenAICompatibility{
		Name: "opencode_go",
		Models: []config.OpenAICompatibilityModel{
			{Name: "deepseek-v4.1-flash", Alias: "dsfgo"},
			{Name: "gemini-4-argon", Alias: "gemini-4-argon", Disabled: true},
		},
	}
	out := buildOpenAICompatibilityConfigModels(compat)
	if len(out) != 1 {
		t.Fatalf("expected 1 published model, got %d", len(out))
	}
	if out[0].ID != "dsfgo" {
		t.Fatalf("unexpected model id %q", out[0].ID)
	}
}
