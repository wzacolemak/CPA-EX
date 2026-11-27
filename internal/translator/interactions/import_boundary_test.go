package interactions_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/MoeForge/moego/regexp"
)

func TestInteractionsTranslatorsDoNotImportGeminiTranslators(t *testing.T) {
	repoRoot := filepath.Clean(filepath.Join("..", "..", ".."))
	scanDirs := []string{
		"internal/translator/openai/interactions",
		"internal/translator/claude/interactions",
		"internal/translator/codex/interactions",
		"internal/translator/antigravity/interactions",
	}
	// 只禁止「跨家族」借用 Gemini 翻译器。同一家族的 gemini 子包是允许的：
	// antigravity/interactions 使用 antigravity/gemini 的签名清理与请求规范化
	// （上游 v8.1.8 引入），那是本家族的共享辅助，不是边界违规。
	// 注意本测试原先写死 v7 模块路径，模块改名 v8 后该断言实际空转，
	// 直到此处修正为 v8 才重新生效。
	geminiImport := regexp.MustCompile(`"github\.com/router-for-me/CLIProxyAPI/v8/internal/translator/([^"/]+)/gemini[^"]*"`)
	var violations []string
	for _, scanDir := range scanDirs {
		parts := strings.Split(scanDir, "/")
		family := ""
		if len(parts) > 2 {
			family = parts[2]
		}
		root := filepath.Join(repoRoot, scanDir)
		errWalk := filepath.WalkDir(root, func(path string, entry os.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if entry.IsDir() || !strings.HasSuffix(path, ".go") {
				return nil
			}
			data, errRead := os.ReadFile(path)
			if errRead != nil {
				return errRead
			}
			crossFamily := false
			for _, match := range geminiImport.FindAllSubmatch(data, -1) {
				if string(match[1]) != family {
					crossFamily = true
					break
				}
			}
			if crossFamily {
				rel, errRel := filepath.Rel(repoRoot, path)
				if errRel != nil {
					rel = path
				}
				violations = append(violations, rel)
			}
			return nil
		})
		if errWalk != nil {
			t.Fatalf("scan %s: %v", scanDir, errWalk)
		}
	}
	if len(violations) > 0 {
		t.Fatalf("non-Gemini Interactions translators import Gemini translators: %s", strings.Join(violations, ", "))
	}
}
