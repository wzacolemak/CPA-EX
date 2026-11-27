package management

import (
	"testing"

	"github.com/router-for-me/CLIProxyAPI/v8/internal/config"
)

func TestSetModelDisabledClaude(t *testing.T) {
	cfg := &config.Config{
		ClaudeKey: []config.ClaudeKey{{
			APIKey: "sk-a",
			Models: []config.ClaudeModel{
				{Name: "glm-5.4", Alias: "glm-aaa"},
				{Name: "glm-5.3-flash", Alias: "glm-aaa-flash"},
			},
		}},
	}
	applied, err := setModelDisabled(cfg, modelStatusKindClaude, 0, "glm-5.4", true)
	if err != nil || !applied {
		t.Fatalf("applied=%v err=%v", applied, err)
	}
	if !cfg.ClaudeKey[0].Models[0].Disabled {
		t.Fatal("target model was not disabled")
	}
	if cfg.ClaudeKey[0].Models[1].Disabled {
		t.Fatal("sibling model must stay enabled")
	}

	applied, err = setModelDisabled(cfg, modelStatusKindClaude, 0, "glm-5.4", false)
	if err != nil || !applied {
		t.Fatalf("re-enable applied=%v err=%v", applied, err)
	}
	if cfg.ClaudeKey[0].Models[0].Disabled {
		t.Fatal("model was not re-enabled")
	}
}

func TestSetModelDisabledUnknownModel(t *testing.T) {
	cfg := &config.Config{ClaudeKey: []config.ClaudeKey{{Models: []config.ClaudeModel{{Name: "a"}}}}}
	applied, err := setModelDisabled(cfg, modelStatusKindClaude, 0, "missing", true)
	if err != nil {
		t.Fatalf("unexpected err: %v", err)
	}
	if applied {
		t.Fatal("expected no match")
	}
}

func TestSetModelDisabledOutOfRange(t *testing.T) {
	cfg := &config.Config{}
	for _, kind := range []string{modelStatusKindClaude, modelStatusKindCodex, modelStatusKindGemini, modelStatusKindOpenAICompat} {
		if _, err := setModelDisabled(cfg, kind, 3, "m", true); err == nil {
			t.Fatalf("%s: expected out-of-range error", kind)
		}
	}
	if _, err := setModelDisabled(cfg, "nope", 0, "m", true); err == nil {
		t.Fatal("expected unsupported kind error")
	}
}

func TestSetModelDisabledOpenAICompat(t *testing.T) {
	cfg := &config.Config{
		OpenAICompatibility: []config.OpenAICompatibility{{
			Name: "opencode_go",
			Models: []config.OpenAICompatibilityModel{
				{Name: "deepseek-v4.1-flash", Alias: "dsfgo"},
				{Name: "gemini-4-argon", Alias: "gemini-4-argon"},
			},
		}},
	}
	applied, err := setModelDisabled(cfg, modelStatusKindOpenAICompat, 0, "gemini-4-argon", true)
	if err != nil || !applied {
		t.Fatalf("applied=%v err=%v", applied, err)
	}
	if cfg.OpenAICompatibility[0].Models[0].Disabled {
		t.Fatal("sibling must stay enabled")
	}
	if !cfg.OpenAICompatibility[0].Models[1].Disabled {
		t.Fatal("target must be disabled")
	}
}

func TestSetModelDisabledDuplicateNameFlipsTogether(t *testing.T) {
	cfg := &config.Config{ClaudeKey: []config.ClaudeKey{{Models: []config.ClaudeModel{
		{Name: "dup", Alias: "one"}, {Name: "dup", Alias: "two"},
	}}}}
	if _, err := setModelDisabled(cfg, modelStatusKindClaude, 0, "dup", true); err != nil {
		t.Fatal(err)
	}
	for i, m := range cfg.ClaudeKey[0].Models {
		if !m.Disabled {
			t.Fatalf("entry %d not disabled", i)
		}
	}
}
