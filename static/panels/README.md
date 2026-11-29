# Injected management-console panels

Each file here is one `<script>` block that `static/apply-panels.py` appends to the
management console. They are the fork's UI layer on top of the upstream Vite
bundle in `static/management.html`; the generated file is a build artifact, these
files are the source.

| File | Panel |
|---|---|
| `00-shared-auth-watch.js` | Shared management-key watcher. **Must stay first** — every other block calls `window.__cpaAuthWatch`. |
| `10-daily-cost-quota.js` | `daily-cost-quota` / API key editor, mounted inside the API keys page. |
| `20-zcode-quota-modal.js` | zcode quota modal (`zcode` plugin UI). |
| `30-usage-keeper.js` | Embedded usage-keeper dashboard. |
| `40-model-tester.js` | Embedded model tester (iframe). |
| `50-provider-display-names.js` | Per-provider display names. |
| `60-model-switch.js` | Per-model enable switches (`/v8/management/models/status`). |

## Applying

```bash
python3 static/apply-panels.py            # rewrite static/management.html
python3 static/apply-panels.py --check    # verify only, exit 1 on drift
```

The injected region sits between `<div id="root"></div>` and `</body>`, delimited
by `<!-- cpa-panels:begin/end -->`. Re-running is a no-op; a marker-less file has
its whole region replaced, which is how an upstream refresh is recovered:

```bash
# after dropping in a fresh upstream static/management.html
python3 static/apply-panels.py
python3 static/apply-panels.py --check      # should be clean
```

Then copy the result to the deployment (`cli-proxy-api/management.html`), which is
what `MANAGEMENT_STATIC_PATH` serves.

## Rules for new panels

These all bit us once; the regressions are pinned by `cpa-deploy/tests/panel-smoke.js`.

1. **Never wrap `window.fetch` or `XMLHttpRequest` yourself.** Register with the
   shared watcher: `window.__cpaAuthWatch(key => { state.key = key; })`. It is
   idempotent and only inspects `/v0/management` and `/v8/management` calls, so a
   provider key typed into "fetch models" cannot overwrite the management key.
2. **Escape every value that reaches `innerHTML`.** Model names, aliases and
   channel labels come from `config.yaml`; a `"` inside one breaks `data-model`.
   Use `esc()` (see `60-model-switch.js`), not plain `String()`.
3. **`hashchange` needs an `else` branch.** Handling only "entered the panel"
   leaves `main` at `display:none` when the user goes Back, i.e. a blank page.
4. **Block navigation clicks only.** A capture-phase `click` handler that hides on
   any `<a>`/`<button>` also fires for theme and menu buttons.
5. **Match the SPA's nav by hash route**, not by link text (`<a href="#/ai-providers">`);
   clone an existing nav item so styling follows the host.
6. **Don't leave unbounded retry timers.** Cap them and show a message instead
   (see the `keyPolls` guard in `60-model-switch.js`).

## Verifying without a browser

```bash
cd ~/infra/cpa-deploy
node tests/panel-smoke.js update-work/CLIProxyAPI/static/management.html
```

It syntax-checks every injected block, runs them in one shared context against a
minimal DOM stub, and asserts the key-scoping, escaping and `main`-restore
behaviour. It does not replace a real browser check of the rendered UI.
