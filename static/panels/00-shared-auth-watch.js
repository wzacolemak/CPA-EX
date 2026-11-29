      // Shared management-key watcher for the embedded panels.
      //
      // Each panel used to install its own window.fetch / XMLHttpRequest wrapper
      // just to learn the management key from the SPA's own requests. Five
      // stacked wrappers then inspected every request in the page, and any
      // non-management Bearer (for example the provider key typed into "fetch
      // models") overwrote the captured key. Install the wrapper once, only look
      // at management API calls, and replay the last seen key to late panels.
      (() => {
        if (window.__cpaAuthWatch) return;
        const listeners = new Set();
        const bearer = value => {
          const match = /^Bearer\s+(.+)$/i.exec(String(value ?? '').trim());
          return match ? match[1].trim() : '';
        };
        const isManagement = url => /(^|\/)v[08]\/management\//.test(String(url ?? ''));
        const fromHeaders = headers => {
          if (!headers) return '';
          try {
            if (typeof Headers !== 'undefined' && headers instanceof Headers) return bearer(headers.get('Authorization'));
            if (Array.isArray(headers)) {
              for (const entry of headers) {
                if (String(entry?.[0] ?? '').toLowerCase() === 'authorization') return bearer(entry[1]);
              }
              return '';
            }
            return bearer(headers.Authorization ?? headers.authorization);
          } catch (error) { return ''; }
        };
        const publish = key => {
          if (!key || key === window.__cpaAuthKey) return;
          window.__cpaAuthKey = key;
          listeners.forEach(listener => {
            try { listener(key); } catch (error) { console.warn('[cpa] auth listener failed', error); }
          });
        };

        const rawFetch = window.fetch;
        const wrappedFetch = function (input, init) {
          const url = typeof input === 'string' ? input : (input && input.url) || '';
          if (isManagement(url)) publish(fromHeaders(init?.headers ?? (input instanceof Request ? input.headers : null)));
          return rawFetch.call(window, input, init);
        };
        Object.assign(wrappedFetch, rawFetch);
        window.fetch = wrappedFetch;

        const originalOpen = XMLHttpRequest.prototype.open;
        const originalSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;
        XMLHttpRequest.prototype.open = function (method, url) {
          this.__cpaRequestUrl = url;
          return originalOpen.apply(this, arguments);
        };
        XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
          if (String(name ?? '').toLowerCase() === 'authorization' && isManagement(this.__cpaRequestUrl)) publish(bearer(value));
          return originalSetRequestHeader.apply(this, arguments);
        };

        window.__cpaAuthWatch = listener => {
          listeners.add(listener);
          if (window.__cpaAuthKey) {
            try { listener(window.__cpaAuthKey); } catch (error) { console.warn('[cpa] auth listener failed', error); }
          }
          return () => listeners.delete(listener);
        };
      })();
