      (() => {
        // Provider names are deliberately managed independently from routing
        // identifiers (notably openai-compatibility.name).  The panel is kept
        // as a small native extension so it remains available with upstream
        // Management Center releases.
        const panelID = 'cpa-provider-display-names';
        const linkID = 'cpa-provider-display-names-nav-link';
        const state = { managementKey: '', rows: [] };
        const providers = [
          { endpoint: '/v0/management/gemini-api-key', key: 'gemini-api-key', type: 'Gemini API Key', fallback: 'Gemini' },
          { endpoint: '/v0/management/interactions-api-key', key: 'interactions-api-key', type: 'Gemini Interactions API Key', fallback: 'Gemini Interactions' },
          { endpoint: '/v0/management/claude-api-key', key: 'claude-api-key', type: 'Claude API Key', fallback: 'Claude' },
          { endpoint: '/v0/management/codex-api-key', key: 'codex-api-key', type: 'Codex API Key', fallback: 'Codex' },
          { endpoint: '/v0/management/vertex-api-key', key: 'vertex-api-key', type: 'Vertex API Key', fallback: 'Vertex' },
          { endpoint: '/v0/management/openai-compatibility', key: 'openai-compatibility', type: 'OpenAI Compatibility', fallback: 'OpenAI Compatible' },
        ];
        const text = value => String(value ?? '');
        const hostFrom = value => {
          try { return new URL(text(value)).host || ''; } catch { return ''; }
        };
        const authHeaders = () => ({ Authorization: `Bearer ${state.managementKey}`, 'Content-Type': 'application/json' });
        // Key capture moved to the shared watcher (helper script at the top).
        const nativeFetch = window.fetch.bind(window);
        window.__cpaAuthWatch(key => { state.managementKey = key; });

        const style = document.createElement('style');
        style.textContent = `
          #${panelID}{box-sizing:border-box;flex:1;min-height:0;padding:24px;overflow:auto;color:var(--text-primary,#e8edf5)}
          #${panelID} .cpdn-shell{max-width:980px;margin:0 auto}
          #${panelID} .cpdn-heading{display:flex;gap:16px;align-items:flex-start;justify-content:space-between;margin-bottom:18px}
          #${panelID} h1{margin:0;font-size:24px;line-height:1.3}#${panelID} .cpdn-desc{margin:6px 0 0;color:var(--text-secondary,#a9b3c3);font-size:14px;line-height:1.55}
          #${panelID} .cpdn-card{background:var(--bg-secondary,var(--bg-primary,#1d2430));border:1px solid var(--border-color,rgba(148,163,184,.24));border-radius:12px;overflow:hidden}
          #${panelID} .cpdn-message{margin:0 0 14px;padding:10px 12px;border-radius:8px;font-size:13px;background:rgba(59,130,246,.12);color:var(--text-secondary,#a9b3c3)}
          #${panelID} .cpdn-message.error{background:rgba(239,68,68,.13);color:#fca5a5}#${panelID} .cpdn-message.ok{background:rgba(34,197,94,.13);color:#86efac}
          #${panelID} .cpdn-row{display:grid;grid-template-columns:minmax(185px,1fr) minmax(250px,1.4fr) auto;gap:16px;align-items:center;padding:15px 18px;border-top:1px solid var(--border-color,rgba(148,163,184,.2))}
          #${panelID} .cpdn-row:first-child{border-top:0}#${panelID} .cpdn-type{font-weight:600;font-size:14px}#${panelID} .cpdn-meta{margin-top:4px;font-size:12px;color:var(--text-secondary,#a9b3c3)}
          #${panelID} .cpdn-field label{display:block;margin-bottom:5px;font-size:12px;color:var(--text-secondary,#a9b3c3)}#${panelID} .cpdn-field input{box-sizing:border-box;width:100%;height:34px;padding:6px 9px;border:1px solid var(--border-color,rgba(148,163,184,.3));border-radius:7px;background:var(--bg-primary,#121821);color:var(--text-primary,#e8edf5)}
          #${panelID} button{border:0;border-radius:7px;padding:8px 12px;background:var(--primary-color,#3b82f6);color:#fff;cursor:pointer;font:inherit;font-size:13px}#${panelID} button:disabled{cursor:wait;opacity:.6}#${panelID} .cpdn-refresh{background:var(--bg-tertiary,#293342);color:var(--text-primary,#e8edf5)}
          #${panelID} .cpdn-empty{padding:32px;text-align:center;color:var(--text-secondary,#a9b3c3)}@media(max-width:720px){#${panelID}{padding:16px}#${panelID} .cpdn-heading{display:block}#${panelID} .cpdn-heading button{margin-top:12px}#${panelID} .cpdn-row{grid-template-columns:1fr;gap:9px}#${panelID} .cpdn-row button{width:100%}}
        `;
        document.head.appendChild(style);

        function fallbackName(provider, item, index) {
          if (provider.key === 'openai-compatibility') return text(item.name).trim() || `${provider.fallback} ${index + 1}`;
          return item['display-name']?.trim() || `${provider.fallback}${index ? ` ${index + 1}` : ''}`;
        }
        function message(value, kind = '') {
          const node = document.querySelector(`#${panelID} .cpdn-message`); if (!node) return;
          node.textContent = value || ''; node.className = `cpdn-message ${kind}`.trim(); node.hidden = !value;
        }
        function hide() {
          const panel = document.getElementById(panelID); if (!panel) return;
          const main = document.querySelector('main'); if (main) main.style.display = '';
          const link = document.getElementById(linkID); if (link) { link.className = link.dataset.baseClass || link.className; link.removeAttribute('aria-current'); }
          panel.remove();
        }
        function activate(link) {
          link = link || document.getElementById(linkID); if (!link) return;
          document.querySelectorAll('a[aria-current="page"],button[aria-current="page"]').forEach(item => { item.classList.forEach(name => { if (/active|selected|current/i.test(name)) item.classList.remove(name); }); item.removeAttribute('aria-current'); });
          link.className = link.dataset.activeClass || link.className; link.setAttribute('aria-current', 'page');
        }
        function panel(main) {
          let node = document.getElementById(panelID); if (node) return node;
          node = document.createElement('section'); node.id = panelID; node.className = `${main.className} cpa-provider-display-names`;
          node.innerHTML = '<div class="cpdn-shell"><div class="cpdn-heading"><div><h1>渠道名称</h1><p class="cpdn-desc">为每个 AI Provider 设置仅用于管理、模型测试与数据统计的显示名称；不会修改路由标识、模型别名或 API 密钥。</p></div><button class="cpdn-refresh" type="button">刷新</button></div><p class="cpdn-message">正在加载渠道…</p><div class="cpdn-card"><div class="cpdn-empty">正在读取配置…</div></div></div>';
          node.querySelector('.cpdn-refresh').addEventListener('click', load); return node;
        }
        function render() {
          const card = document.querySelector(`#${panelID} .cpdn-card`); if (!card) return;
          card.replaceChildren();
          if (!state.rows.length) { card.innerHTML = '<div class="cpdn-empty">尚未配置 API Provider。</div>'; return; }
          state.rows.forEach(row => {
            const node = document.createElement('div'); node.className = 'cpdn-row';
            const about = document.createElement('div'); const title = document.createElement('div'); title.className = 'cpdn-type'; title.textContent = row.type;
            const meta = document.createElement('div'); meta.className = 'cpdn-meta'; meta.textContent = row.context || `当前默认显示：${row.fallback}`; about.append(title, meta);
            const field = document.createElement('div'); field.className = 'cpdn-field'; const label = document.createElement('label'); label.textContent = '显示名称'; const input = document.createElement('input'); input.value = row.value; input.placeholder = `未设置（当前：${row.fallback}）`; input.maxLength = 120; label.append(input); field.append(label);
            const save = document.createElement('button'); save.type = 'button'; save.textContent = '保存'; save.addEventListener('click', async () => {
              save.disabled = true; const value = input.value.trim(); message('正在保存…');
              try {
                const response = await nativeFetch(row.endpoint, { method: 'PATCH', headers: authHeaders(), body: JSON.stringify({ index: row.index, value: { 'display-name': value } }) });
                const data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
                row.value = value; message(value ? '已保存，模型测试和数据统计会自动同步该名称。' : '已清除名称，展示将回退到原有默认值。', 'ok');
              } catch (error) { message(`保存失败：${error.message}`, 'error'); } finally { save.disabled = false; }
            });
            node.append(about, field, save); card.append(node);
          });
        }
        async function load() {
          if (!state.managementKey) { message('正在同步管理会话，请稍候后重试。', 'error'); return; }
          message('正在读取渠道配置…');
          try {
            const results = await Promise.all(providers.map(async provider => {
              const response = await nativeFetch(provider.endpoint, { headers: authHeaders() }); const data = await response.json().catch(() => ({}));
              if (!response.ok) throw new Error(`${provider.type}: ${data.error || `HTTP ${response.status}`}`);
              return (data[provider.key] || []).map((item, index) => ({ endpoint: provider.endpoint, index, type: provider.type, value: text(item['display-name']).trim(), fallback: fallbackName(provider, item, index), context: hostFrom(item['base-url']) || (provider.key === 'openai-compatibility' ? text(item.name).trim() : '') }));
            }));
            state.rows = results.flat(); render(); message('');
          } catch (error) { state.rows = []; render(); message(`无法读取渠道配置：${error.message}`, 'error'); }
        }
        function show(event) {
          event?.preventDefault(); const main = document.querySelector('main'); const host = main?.parentElement; if (!main || !host) return;
          main.style.display = 'none'; host.appendChild(panel(main)); activate(event?.currentTarget);
          if (state.managementKey) load(); else setTimeout(() => { if (document.getElementById(panelID)) load(); }, 700);
        }
        function mount() {
          if (document.getElementById(linkID)) return;
          const anchor = [...document.querySelectorAll('a,button')].find(item => {
            const href = item.getAttribute('href') || ''; const label = text(item.textContent).replace(/\s+/g, ' ').trim();
            return /(?:^|[#/])(providers|api-keys)(?:$|[?#/])/i.test(href) || /^(providers|ai providers|提供商|渠道|api keys|api 密钥)$/i.test(label);
          });
          if (!anchor?.parentElement) return;
          const link = anchor.cloneNode(true); link.id = linkID; link.dataset.activeClass = link.className; link.classList.forEach(name => { if (/active|selected|current/i.test(name)) link.classList.remove(name); }); link.removeAttribute('aria-current'); link.dataset.baseClass = link.className; link.setAttribute('aria-label', '渠道名称'); if (link.tagName === 'A') link.href = '#provider-display-names';
          const labels = [...link.querySelectorAll('span')].filter(element => !element.querySelector('svg')); if (labels.length) labels[0].textContent = '渠道名称'; else link.textContent = '渠道名称'; link.addEventListener('click', show); anchor.parentElement.insertBefore(link, anchor.nextSibling);
        }
        document.addEventListener('click', event => { const link = event.target.closest('a,button'); if (link && link.id !== linkID) hide(); }, true);
        window.addEventListener('hashchange', () => { if (location.hash === '#provider-display-names') show(); else hide(); });
        new MutationObserver(mount).observe(document.documentElement, { childList: true, subtree: true }); mount(); if (location.hash === '#provider-display-names') setTimeout(show, 700);
      })();
