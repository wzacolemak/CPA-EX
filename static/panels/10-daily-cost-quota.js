      (() => {
        const panelID = 'cpa-daily-cost-quota-api-keys';
        const endpoint = '/v0/management/daily-cost-quota';
        const state = { managementKey: '', apiKeys: [], labels: {} };
        const text = value => String(value ?? '');
        const mask = key => key.length <= 12 ? key : `${key.slice(0, 6)}…${key.slice(-4)}`;
        const displayKey = key => state.labels[key] || mask(key);

        const style = document.createElement('style');
        style.textContent = `
          #${panelID}{margin-top:16px;padding:16px;border:1px solid var(--border-color);border-radius:8px;background:var(--bg-secondary);color:var(--text-primary)}
          #${panelID} h3{margin:0 0 6px;font-size:16px;color:var(--text-primary)}#${panelID} .dq-hint{margin:0 0 12px;color:var(--text-secondary);font-size:13px;line-height:1.55}
          #${panelID} .dq-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 14px}#${panelID} label{display:flex;flex-direction:column;gap:5px;font-size:13px;font-weight:600}
          #${panelID} input,#${panelID} select{width:100%;box-sizing:border-box;min-height:34px;padding:6px 8px;border:1px solid var(--border-color);border-radius:6px;background:var(--bg-primary);color:var(--text-primary)}
          #${panelID} .dq-check{flex-direction:row;align-items:center;font-weight:500}#${panelID} .dq-check input{width:auto;min-height:auto}
          #${panelID} .dq-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:12px}#${panelID} button{padding:7px 11px;border:0;border-radius:6px;background:var(--primary-color);color:var(--primary-contrast);cursor:pointer}
          #${panelID} button.dq-secondary{background:var(--bg-tertiary);color:var(--text-primary)}#${panelID} button.dq-remove{padding:5px 8px;background:var(--error-color);color:#fff}#${panelID} table{width:100%;margin-top:10px;border-collapse:collapse;font-size:13px}
          #${panelID} th,#${panelID} td{padding:7px 4px;text-align:left;border-bottom:1px solid var(--border-color)}#${panelID} #dq-message{min-height:18px;font-size:13px}#${panelID} .dq-error{color:var(--error-color)}#${panelID} .dq-ok{color:var(--success-color)}
          #${panelID} fieldset{border:0;padding:0;margin:0}#${panelID} fieldset[disabled]{opacity:.55}@media(max-width:680px){#${panelID} .dq-grid{grid-template-columns:1fr}}
        `;
        document.head.appendChild(style);

        function panel() {
          let node = document.getElementById(panelID);
          if (node) return node;
          node = document.createElement('section');
          node.id = panelID;
          node.innerHTML = `
            <h3>近 24 小时计费额度</h3>
            <p class="dq-hint">为本页 API key 设置滚动 24 小时费用上限；费用读取自 CPA Usage Keeper 的原生 24h total_cost，不会在每天 00:00 重置。保存后自动热加载。</p>
            <p class="dq-hint" id="dq-session">正在复用 CPA 管理台的已登录会话…</p>
            <fieldset id="dq-settings" disabled>
              <div class="dq-grid">
                <label class="dq-check"><input id="dq-enabled" type="checkbox">启用每日费用额度</label>
                <label class="dq-check"><input id="dq-fail-open" type="checkbox">Keeper 不可用时放行</label>
                <label>Usage Keeper 地址<input id="dq-keeper-url" type="url" placeholder="http://cpa-usage-keeper:8080"></label>
                <label>刷新间隔（秒，0 = 默认 15）<input id="dq-refresh" type="number" min="0" max="3600" step="1"></label>
              </div>
              <table><thead><tr><th>API key</th><th>近 24 小时额度</th><th></th></tr></thead><tbody id="dq-limits"></tbody></table>
              <div class="dq-actions"><button type="button" class="dq-secondary" id="dq-add">添加额度</button><button type="button" id="dq-save">保存</button><span id="dq-message"></span></div>
            </fieldset>`;
          node.querySelector('#dq-add').addEventListener('click', () => addRow());
          node.querySelector('#dq-save').addEventListener('click', save);
          return node;
        }

        function findAPIKeysBlock() {
          const candidates = [...document.querySelectorAll('label,h1,h2,h3,h4,p,span,div')];
          const marker = candidates.find(el => {
            if (el.id === panelID || el.children.length) return false;
            const value = text(el.textContent).replace(/\s+/g, ' ').trim().toLowerCase();
            return value.includes('(api-keys)') && value.length < 120;
          });
          return marker ? (marker.closest('div') || marker) : null;
        }

        function mount() {
          const block = findAPIKeysBlock();
          const node = document.getElementById(panelID);
          if (!block) {
            if (node) node.remove();
            return;
          }
          const target = block.parentElement || block;
          const quotaPanel = panel();
          const inserted = quotaPanel.parentElement !== target;
          if (inserted) target.insertBefore(quotaPanel, block.nextSibling);
          if (state.managementKey && inserted) setTimeout(loadQuota, 0);
        }

        function authHeaders() {
          return { 'Authorization': `Bearer ${state.managementKey}`, 'Content-Type': 'application/json' };
        }

        function onManagementKey(key) {
          key = text(key).trim();
          if (!key || state.managementKey === key) return;
          state.managementKey = key;
          loadQuota();
        }

        // The React management app keeps the key in its own encrypted store.
        // Reuse the management Authorization header it already sends instead of
        // asking the operator to enter the same key again. The wrapper itself
        // lives in the shared watcher so the panels stop stacking their own.
        window.__cpaAuthWatch(onManagementKey);

        function message(value, ok) {
          const el = document.querySelector(`#${panelID} #dq-message`);
          if (!el) return;
          el.textContent = value || '';
          el.className = ok ? 'dq-ok' : 'dq-error';
        }

        function keyOptions(selected) {
          const select = document.createElement('select');
          state.apiKeys.forEach(key => {
            const option = document.createElement('option');
            option.value = key;
            option.textContent = displayKey(key);
            option.selected = key === selected;
            select.appendChild(option);
          });
          if (selected && !state.apiKeys.includes(selected)) {
            const option = document.createElement('option');
            option.value = selected;
            option.textContent = `未知 key (${mask(selected)})`;
            option.selected = true;
            select.prepend(option);
          }
          return select;
        }

        function addRow(limit = {}) {
          const body = document.querySelector(`#${panelID} #dq-limits`);
          if (!body) return;
          const row = document.createElement('tr');
          const keyCell = document.createElement('td'); const limitCell = document.createElement('td'); const actionCell = document.createElement('td');
          const select = keyOptions(limit.key || ''); select.className = 'dq-key'; keyCell.appendChild(select);
          const input = document.createElement('input'); input.className = 'dq-limit'; input.type = 'number'; input.min = '0'; input.step = '0.0001'; input.value = limit.limit ?? ''; input.placeholder = '例如 10.00'; limitCell.appendChild(input);
          const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'dq-remove'; remove.textContent = '删除'; remove.onclick = () => row.remove(); actionCell.appendChild(remove);
          row.append(keyCell, limitCell, actionCell); body.appendChild(row);
        }

        async function loadQuota() {
          if (!state.managementKey) return message('正在复用管理台已登录会话…');
          if (!document.getElementById(panelID)) return;
          try {
            const response = await fetch(endpoint, { headers: authHeaders() });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
            const quota = data['daily-cost-quota'] || {};
            state.apiKeys = data['api-keys'] || []; state.labels = data['api-key-labels'] || {};
            document.querySelector(`#${panelID} #dq-enabled`).checked = !!quota.enabled;
            document.querySelector(`#${panelID} #dq-fail-open`).checked = !!quota['fail-open'];
            document.querySelector(`#${panelID} #dq-keeper-url`).value = quota['keeper-base-url'] || '';
            document.querySelector(`#${panelID} #dq-refresh`).value = quota['refresh-seconds'] ?? 15;
            const rows = document.querySelector(`#${panelID} #dq-limits`); rows.replaceChildren();
            (quota.limits || []).forEach(addRow);
            document.querySelector(`#${panelID} #dq-settings`).disabled = false;
            const session = document.querySelector(`#${panelID} #dq-session`); if (session) session.remove();
            message('已读取当前设置。', true);
          } catch (error) { message(`会话同步失败：${error.message}`); }
        }

        async function save() {
          const rows = [...document.querySelectorAll(`#${panelID} #dq-limits tr`)];
          const limits = rows.map(row => ({ key: row.querySelector('.dq-key').value, raw: row.querySelector('.dq-limit').value }));
          if (limits.some(item => !item.key || !item.raw.trim() || !Number.isFinite(Number(item.raw)) || Number(item.raw) < 0)) return message('每行都需要选择 API key 并填写非负额度。');
          const refresh = Number(document.querySelector(`#${panelID} #dq-refresh`).value);
          if (!Number.isInteger(refresh) || refresh < 0 || refresh > 3600) return message('刷新间隔必须是 0 到 3600 的整数。');
          limits.forEach(item => { item.limit = Number(item.raw); delete item.raw; });
          const body = { enabled: document.querySelector(`#${panelID} #dq-enabled`).checked, 'fail-open': document.querySelector(`#${panelID} #dq-fail-open`).checked, 'keeper-base-url': document.querySelector(`#${panelID} #dq-keeper-url`).value.trim(), 'refresh-seconds': refresh, limits };
          try {
            const response = await fetch(endpoint, { method: 'PUT', headers: authHeaders(), body: JSON.stringify(body) });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
            message('已保存，配置正在热加载。', true);
          } catch (error) { message(`保存失败：${error.message}`); }
        }

        const observer = new MutationObserver(mount);
        observer.observe(document.documentElement, { childList: true, subtree: true });
        mount();
        setTimeout(loadQuota, 500);
      })();
