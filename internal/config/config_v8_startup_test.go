package config

import (
	"strings"
	"testing"
)

// The startup rewrite runs on every load (it persists a generated server-id).
// It must not drop the fork's canonical-only sections: those live only at their
// v8 location, so a conflict check that treats them as legacy twice removes
// them, silently disabling the 24h cost quota on each restart.
func TestStartupRewriteKeepsCanonicalOnlySections(t *testing.T) {
	raw := []byte(`config-version: 8
server:
  port: 3997
  server-id: "33333333-3333-4333-8333-333333333333"
api-keys:
  - sk-client
api-key-policies:
  - key: sk-client
    name: lj
api-key-default-policy: deny
model-acl-max-body-size-mb: 64
daily-cost-quota:
  enabled: true
  keeper-base-url: "http://cpa-usage-keeper:8080/v0/usage-keeper"
  refresh-seconds: 60
`)
	parsed, errParse := validateStartupConfig(raw, false)
	if errParse != nil {
		t.Fatalf("validate: %v", errParse)
	}
	prepared, errPrepare := prepareStartupConfig(raw, parsed, false)
	if errPrepare != nil {
		t.Fatalf("prepare: %v", errPrepare)
	}
	text := string(prepared)
	for _, section := range []string{
		"api-key-policies:",
		"api-key-default-policy:",
		"model-acl-max-body-size-mb:",
		"daily-cost-quota:",
		"refresh-seconds: 60",
	} {
		if !strings.Contains(text, section) {
			t.Errorf("startup rewrite dropped %q:\n%s", section, text)
		}
	}
}
