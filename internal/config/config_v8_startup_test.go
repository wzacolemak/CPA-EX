package config

import (
	"strings"
	"testing"
)

// The startup rewrite runs on every load (it persists a generated server-id).
// It must not drop the fork's canonical-only sections: they live only at their
// v8 location, so treating them as legacy deletes them, which silently turned
// the rolling 24h cost quota off on every restart.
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
  refresh-seconds: 60
`)
	parsed, errValidate := validateStartupConfig(raw, false)
	if errValidate != nil {
		t.Fatalf("validate: %v", errValidate)
	}
	prepared, errPrepare := prepareStartupConfig(raw, parsed, false)
	if errPrepare != nil {
		t.Fatalf("prepare: %v", errPrepare)
	}
	for _, section := range []string{"api-key-policies:", "api-key-default-policy:", "model-acl-max-body-size-mb:", "daily-cost-quota:", "refresh-seconds: 60"} {
		if !strings.Contains(string(prepared), section) {
			t.Errorf("startup rewrite dropped %q", section)
		}
	}
}
