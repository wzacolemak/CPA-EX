      (() => {
        const panelID = 'cpa-usage-keeper-embedded';
        const linkID = 'cpa-usage-keeper-nav-link';
        const endpoint = '/v0/management/usage-keeper/embed-session';
        // The management UI can re-render its navigation while an embed
        // session request is in flight.  Keep this view single-instance so a
        // second click/re-render cannot append a second dashboard iframe.
        const state = { managementKey: '', opening: false, requestID: 0 };
        const text = value => String(value ?? '');

        const style = document.createElement('style');
        style.textContent = `
          #${panelID}{box-sizing:border-box;flex:1;min-height:0;display:flex;flex-direction:column}
          #${panelID} #uk-message{margin:8px 0;color:var(--text-secondary);font-size:13px}
          #${panelID} iframe{flex:1;min-height:720px;width:100%;border:0;border-radius:0;background:transparent}
          #${linkID}{cursor:pointer}@media(max-width:768px){#${panelID} iframe{min-height:calc(100vh - 130px)}}
        `;
        document.head.appendChild(style);

        // Key capture moved to the shared watcher (helper script at the top).
        const nativeFetch = window.fetch.bind(window);
        window.__cpaAuthWatch(key => { state.managementKey = key; });

        function panel() {
          let node = document.getElementById(panelID);
          if (node) return node;
          node = document.createElement('section'); node.id = panelID;
          node.innerHTML = '<p id="uk-message">正在加载…</p>';
          return node;
        }
        function hide() {
          const node = document.getElementById(panelID); if (!node) return;
          // Invalidate an in-flight request. Fetch cannot always be cancelled
          // here, but its completion must not recreate a panel we just left.
          state.requestID += 1;
          state.opening = false;
          const main = document.querySelector('main'); if (main) main.style.display = '';
          const link = document.getElementById(linkID); if (link) { link.className = link.dataset.baseClass || link.className; link.removeAttribute('aria-current'); }
          node.remove();
        }
        function activate(link) {
          link = link || document.getElementById(linkID); if (!link) return;
          document.querySelectorAll('a[aria-current="page"],button[aria-current="page"]').forEach(item => { item.classList.forEach(name => { if (/active|selected|current/i.test(name)) item.classList.remove(name); }); item.removeAttribute('aria-current'); });
          link.className = link.dataset.activeClass || link.className;
          link.setAttribute('aria-current', 'page');
        }
        async function show(event) {
          event?.preventDefault();
          const main = document.querySelector('main'); const host = main?.parentElement;
          if (!main || !host) return;
          const node = panel(); node.className = `${main.className} cpa-embedded-panel`; main.style.display = 'none'; host.appendChild(node); activate(event?.currentTarget);
          // A repeated click or a navigation re-render must reuse the already
          // loaded view instead of stacking another iframe below it.
          if (node.querySelector('iframe') || state.opening) return;
          const message = node.querySelector('#uk-message');
          if (!state.managementKey) { message.textContent = '尚未获取管理会话；请刷新管理面板后重试。'; return; }
          state.opening = true;
          const requestID = ++state.requestID;
          try {
            const response = await nativeFetch(endpoint, { method: 'POST', headers: { Authorization: `Bearer ${state.managementKey}` } });
            const data = await response.json().catch(() => ({}));
            if (!response.ok || !data.url) throw new Error(data.error || `HTTP ${response.status}`);
            if (requestID !== state.requestID || !document.getElementById(panelID)) return;
            const frame = document.createElement('iframe'); frame.title = '数据统计'; frame.src = data.url;
            frame.addEventListener('load', () => message.remove(), { once: true });
            node.appendChild(frame);
          } catch (error) {
            if (requestID === state.requestID && document.getElementById(panelID)) message.textContent = `无法打开用量看板：${error.message}`;
          } finally {
            if (requestID === state.requestID) state.opening = false;
          }
        }
        function mountLink() {
          if (document.getElementById(linkID)) return;
          // The bundled panel can run below a basename or a hash router, so
          // do not rely on a single literal href. The existing Logs item is
          // in the Observability group and is our stable insertion point.
          const logs = [...document.querySelectorAll('a,button')].find(item => {
            const href = item.getAttribute('href') || '';
            const label = text(item.textContent).replace(/\s+/g, ' ').trim();
            return /(?:^|[#/])logs(?:$|[?#/])/.test(href) || /^(logs|日志)$/i.test(label);
          });
          if (!logs || !logs.parentElement) return;
          const link = logs.cloneNode(true); link.id = linkID; link.dataset.activeClass = link.className; link.classList.forEach(name => { if (/active|selected|current/i.test(name)) link.classList.remove(name); }); link.removeAttribute('aria-current'); link.dataset.baseClass = link.className; link.setAttribute('aria-label', '数据统计');
          if (link.tagName === 'A') link.href = '#usage-keeper';
          const labels = [...link.querySelectorAll('span')].filter(el => !el.querySelector('svg'));
          if (labels.length) labels[0].textContent = '数据统计'; else link.textContent = '数据统计';
          link.addEventListener('click', show); logs.parentElement.insertBefore(link, logs.nextSibling);
        }
        document.addEventListener('click', event => {
          const link = event.target.closest('a,button');
          if (link && link.id !== linkID) hide();
        }, true);
        // Some bundled-panel versions navigate with buttons or replace the
        // <main> node directly.  If a new visible main appears, the embed is
        // stale and must be removed before it can occupy a second half-page.
        const reconcile = () => {
          const node = document.getElementById(panelID);
          const main = document.querySelector('main');
          if (node && main && main.style.display !== 'none' && location.hash !== '#usage-keeper') hide();
          mountLink();
        };
        new MutationObserver(reconcile).observe(document.documentElement, { childList: true, subtree: true });
        window.addEventListener('hashchange', () => {
          if (location.hash === '#usage-keeper') show(); else hide();
        });
        mountLink();
      })();
