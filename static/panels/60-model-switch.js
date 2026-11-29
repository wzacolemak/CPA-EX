      (() => {
        const panelID = 'cpa-model-switch-panel', linkID = 'cpa-model-switch-nav-link';
        const endpoint = '/v8/management/models/status';
        const state = { key: '', channels: [], loading: false, error: '', busy: new Set(), keyPolls: 0 };
        const text = value => String(value ?? '');
        // Model names, aliases and channel labels come straight from the config
        // file and are interpolated into innerHTML, so escape instead of merely
        // stringifying.
        const esc = value => text(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const ACTIVE_CLASS = /^(?:is-)?(?:active|selected|current)$/i;

        const style = document.createElement('style');
        style.textContent = `
#${panelID}{box-sizing:border-box;flex:1;min-height:0;display:flex;flex-direction:column;gap:14px;overflow:auto;padding:4px}
#${panelID} .cpa-ms-head{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
#${panelID} .cpa-ms-title{font-size:16px;font-weight:600;color:var(--text-primary)}
#${panelID} .cpa-ms-hint{color:var(--text-secondary);font-size:12px;line-height:1.6}
#${panelID} .cpa-ms-card{border:1px solid var(--border-color);border-radius:10px;background:var(--bg-secondary);overflow:hidden}
#${panelID} .cpa-ms-card-head{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--border-color);background:var(--bg-tertiary)}
#${panelID} .cpa-ms-kind{font-family:ui-monospace,monospace;font-size:11px;padding:1px 6px;border-radius:5px;background:var(--bg-primary);color:var(--text-secondary);border:1px solid var(--border-color)}
#${panelID} .cpa-ms-label{font-size:13px;font-weight:600;color:var(--text-primary);word-break:break-all}
#${panelID} .cpa-ms-count{margin-left:auto;font-size:12px;color:var(--text-secondary);white-space:nowrap}
#${panelID} .cpa-ms-row{display:flex;align-items:center;gap:10px;padding:8px 12px;border-top:1px solid var(--border-color)}
#${panelID} .cpa-ms-row:first-of-type{border-top:0}
#${panelID} .cpa-ms-name{font-size:13px;color:var(--text-primary);word-break:break-all}
#${panelID} .cpa-ms-alias{font-size:12px;color:var(--text-secondary);word-break:break-all}
#${panelID} .cpa-ms-meta{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
#${panelID} .cpa-ms-row.is-off .cpa-ms-name{color:var(--text-secondary);text-decoration:line-through}
#${panelID} .cpa-ms-switch{position:relative;width:40px;height:22px;flex:0 0 auto;border:0;border-radius:11px;cursor:pointer;background:var(--border-color);transition:background .15s}
#${panelID} .cpa-ms-switch[aria-checked="true"]{background:var(--primary-color)}
#${panelID} .cpa-ms-switch::after{content:'';position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:#fff;transition:transform .15s}
#${panelID} .cpa-ms-switch[aria-checked="true"]::after{transform:translateX(18px)}
#${panelID} .cpa-ms-switch:disabled{opacity:.55;cursor:default}
#${panelID} .cpa-ms-state{font-size:12px;color:var(--text-secondary);min-width:28px;text-align:right}
#${panelID} .cpa-ms-empty,#${panelID} .cpa-ms-error{padding:12px;color:var(--text-secondary);font-size:13px}
#${panelID} .cpa-ms-error{color:var(--error-color)}
        `;
        document.head.appendChild(style);

        // The shared watcher (helper script above) hands over the management key
        // the SPA already sends, so this panel no longer wraps fetch itself.
        const nativeFetch = window.fetch.bind(window);
        window.__cpaAuthWatch(key => { state.key = key; state.keyPolls = 0; });
        const authHeaders = extra => ({ ...(state.key ? { Authorization: `Bearer ${state.key}` } : {}), ...(extra || {}) });

        function panel(main) {
          let node = document.getElementById(panelID);
          if (node) return node;
          node = document.createElement('section');
          node.id = panelID;
          node.className = `${main.className} cpa-embedded-panel`;
          node.innerHTML = '<div class="cpa-ms-empty">正在加载…</div>';
          // Delegated once per panel instance: rows are re-rendered into the
          // same node, so binding here survives every render() call.
          node.addEventListener('click', event => {
            const target = event.target instanceof Element ? event.target : null;
            const button = target?.closest('.cpa-ms-switch');
            if (!button || button.disabled) return;
            event.preventDefault();
            event.stopPropagation();
            toggle(node, button);
          });
          return node;
        }
        function hide() {
          const node = document.getElementById(panelID);
          if (!node) return;
          const main = document.querySelector('main');
          if (main) main.style.display = '';
          node.remove();
        }
        function activate(link) {
          if (!link) return;
          document.querySelectorAll('a[aria-current="page"],button[aria-current="page"]').forEach(item => {
            item.classList.forEach(name => { if (ACTIVE_CLASS.test(name)) item.classList.remove(name); });
            item.removeAttribute('aria-current');
          });
          link.className = `${link.dataset.baseClass || ''} ${link.dataset.activeName || 'active'}`.trim();
          link.setAttribute('aria-current', 'page');
        }
        function render(node) {
          // Rebuilding the markup replaces the toggled button; remember which
          // switch had focus and hand it back, otherwise keyboard users lose
          // their place after every click.
          const focusedModel = document.activeElement?.closest?.('.cpa-ms-switch')?.dataset.model || '';
          const head = `<div class="cpa-ms-head"><span class="cpa-ms-title">模型开关</span>
            <span class="cpa-ms-hint">关掉某个模型只会影响它所在的渠道；模型会从 /v1/models 与路由中消失，配置项保留，随时可重新打开。</span></div>`;
          if (state.error) {
            node.innerHTML = `${head}<div class="cpa-ms-error" role="alert">${esc(state.error)}</div>`;
            return;
          }
          if (state.loading && state.channels.length === 0) {
            node.innerHTML = `${head}<div class="cpa-ms-empty">正在加载…</div>`;
            return;
          }
          const channels = state.channels.filter(channel => (channel.models || []).length > 0);
          if (channels.length === 0) {
            node.innerHTML = `${head}<div class="cpa-ms-empty">没有配置任何模型。</div>`;
            return;
          }
          const cards = channels.map(channel => {
            const models = channel.models || [];
            const off = models.filter(m => m.disabled).length;
            const rows = models.map(model => {
              const busyKey = `${channel.kind}:${channel.index}:${model.name}`;
              const busy = state.busy.has(busyKey);
              const alias = model.alias && model.alias !== model.name ? `<span class="cpa-ms-alias">客户端名：${esc(model.alias)}</span>` : '';
              return `<div class="cpa-ms-row${model.disabled ? ' is-off' : ''}">
                <div class="cpa-ms-meta"><span class="cpa-ms-name">${esc(model.name)}</span>${alias}</div>
                <span class="cpa-ms-state">${model.disabled ? '已禁用' : '启用'}</span>
                <button type="button" class="cpa-ms-switch" role="switch"
                  aria-checked="${model.disabled ? 'false' : 'true'}"
                  aria-label="${model.disabled ? '启用' : '禁用'} ${esc(model.name)}"
                  data-kind="${esc(channel.kind)}" data-index="${esc(channel.index)}"
                  data-model="${esc(model.name)}" data-busy="${busy ? '1' : '0'}"
                  ${busy ? 'disabled' : ''}></button>
              </div>`;
            }).join('');
            return `<section class="cpa-ms-card">
              <div class="cpa-ms-card-head">
                <span class="cpa-ms-kind">${esc(channel.kind)}[${esc(channel.index)}]</span>
                <span class="cpa-ms-label">${esc(channel.label)}</span>
                <span class="cpa-ms-count">${models.length - off}/${models.length} 启用</span>
              </div>
              ${rows}
            </section>`;
          }).join('');
          node.innerHTML = head + cards;
          if (focusedModel) {
            const next = [...node.querySelectorAll('.cpa-ms-switch')].find(button => button.dataset.model === focusedModel);
            if (next) next.focus();
          }
        }
        let loadSeq = 0;
        async function load(node) {
          // Only the newest load may publish state, so a slow earlier response
          // cannot overwrite fresher data.
          const seq = ++loadSeq;
          state.loading = true; state.error = '';
          render(node);
          try {
            const response = await nativeFetch(endpoint, { headers: authHeaders() });
            const data = await response.json().catch(() => ({}));
            if (seq !== loadSeq) return;
            if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
            state.channels = Array.isArray(data.channels) ? data.channels : [];
          } catch (error) {
            if (seq !== loadSeq) return;
            state.error = `无法读取模型状态：${error.message}`;
          } finally {
            if (seq === loadSeq) { state.loading = false; render(node); }
          }
        }
        async function toggle(node, button) {
          const kind = button.dataset.kind, index = Number(button.dataset.index), model = button.dataset.model;
          const busyKey = `${kind}:${index}:${model}`;
          if (state.busy.has(busyKey)) return;
          const channel = state.channels.find(item => item.kind === kind && Number(item.index) === index);
          const entry = channel?.models?.find(item => item.name === model);
          if (!entry) return;
          const nextDisabled = !entry.disabled;
          state.busy.add(busyKey);
          render(node);
          try {
            const response = await nativeFetch(endpoint, {
              method: 'PATCH',
              headers: authHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({ kind, index, model, disabled: nextDisabled }),
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
            // Re-locate the entry: a concurrent load may have replaced the array.
            const current = state.channels.find(item => item.kind === kind && Number(item.index) === index);
            const target = current?.models?.find(item => item.name === model);
            if (target) target.disabled = nextDisabled;
            state.error = '';
          } catch (error) {
            state.error = `切换失败：${error.message}`;
          } finally {
            state.busy.delete(busyKey);
            render(node);
          }
        }
        async function show(event) {
          event?.preventDefault();
          const main = document.querySelector('main'), host = main?.parentElement;
          if (!main || !host) return;
          main.style.display = 'none';
          const node = panel(main);
          host.appendChild(node);
          activate(event?.currentTarget);
          if (!state.key) {
            // Bounded wait: an unbounded 800ms retry chain used to pile up one
            // timer per navigation attempt and never gave up.
            state.keyPolls += 1;
            if (state.keyPolls > 15) {
              node.innerHTML = '<div class="cpa-ms-error" role="alert">未能获取管理会话，请刷新页面后重试。</div>';
              return;
            }
            node.innerHTML = '<div class="cpa-ms-empty">正在同步管理会话…</div>';
            setTimeout(() => { if (document.getElementById(panelID)) show(); }, 600);
            return;
          }
          await load(node);
        }
        function mount() {
          if (document.getElementById(linkID)) return;
          // The panel is a hash-router SPA: nav items are <a href="#/ai-providers">.
          const anchorProvider = document.getElementById('cpa-provider-display-names-nav-link');
          const anyNav = anchorProvider || [...document.querySelectorAll('a,button')].find(item => {
            const href = item.getAttribute('href') || '', label = text(item.textContent).replace(/\s+/g, ' ').trim();
            if (/^#?\/?(ai-providers|providers|api-keys)(\/|$|\?|#)/i.test(href)) return true;
            return /^(ai providers|providers|提供商|渠道|api keys|api 密钥)$/i.test(label);
          });
          if (!anyNav?.parentElement) return;
          // Copy the SPA's own active class name instead of guessing it from a
          // too-broad /active|selected|current/ match, which also hit names like
          // "inactive".
          const activeName = [...anyNav.classList].find(name => ACTIVE_CLASS.test(name)) || 'active';
          const link = anyNav.cloneNode(true);
          link.id = linkID;
          link.classList.forEach(name => { if (ACTIVE_CLASS.test(name)) link.classList.remove(name); });
          link.removeAttribute('aria-current');
          link.dataset.baseClass = link.className;
          link.dataset.activeName = activeName;
          link.setAttribute('aria-label', '模型开关');
          if (link.tagName === 'A') link.href = '#model-switch';
          const labels = [...link.querySelectorAll('span')].filter(el => !el.querySelector('svg'));
          if (labels.length) labels[0].textContent = '模型开关';
          else {
            // Plain textContent would also drop the cloned nav icon.
            const icon = link.querySelector('svg');
            link.textContent = '模型开关';
            if (icon) link.prepend(icon);
          }
          link.addEventListener('click', show);
          anyNav.parentElement.insertBefore(link, anyNav.nextSibling);
        }
        document.addEventListener('click', event => {
          const node = document.getElementById(panelID);
          if (!node) return;
          // Clicks inside the panel (e.g. the per-model switches) must not be
          // mistaken for navigation, otherwise toggling a switch closes it.
          if (event.target instanceof Element && event.target.closest(`#${panelID}`)) return;
          const link = event.target instanceof Element ? event.target.closest('a,button') : null;
          if (!link || link.id === linkID) return;
          // Only navigational clicks close the panel. The SPA header is full of
          // action buttons (theme, language, menu) that should leave it open.
          const href = link.getAttribute('href') || '';
          if (href.startsWith('#') || link.closest('nav,[role="navigation"]')) hide();
        }, true);
        window.addEventListener('hashchange', () => {
          // Leaving the panel by browser back or by editing the address bar
          // fires no click, so hide() must also run here; otherwise main stays
          // display:none and the page looks blank.
          if (location.hash === '#model-switch') show(); else hide();
        });
        new MutationObserver(mount).observe(document.documentElement, { childList: true, subtree: true });
        mount();
        if (location.hash === '#model-switch') setTimeout(show, 700);
      })();
