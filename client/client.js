/**
 * Ivangelion client half.
 * Applies the optional Ivan theme background without touching the composer
 * or registering message-action slots.
 */

window.__ModuleLoader__.load({
  id: 'ivangelion',
  factory: () => {
    const module = { exports: {} };
    module.exports.name = 'ivangelion';
    module.exports.inject = [];

    const log = (message) => {
      try { console.log('[ivangelion/client]', message); } catch {}
    };

    module.exports.apply = function(ctx) {
      ctx.effect(() => {
        let pollTimer = null;
        let currentTheme = null;

        const updateBackground = (themeName) => {
          let styleEl = document.getElementById('ivan-pet-bg');
          if (!styleEl) {
            styleEl = document.createElement('style');
            styleEl.id = 'ivan-pet-bg';
            document.head.appendChild(styleEl);
          }
          if (!themeName) { styleEl.textContent = ''; return; }
          const imageUrl = `/ivan-pet/theme/${themeName}.jpg`;
          styleEl.textContent = `
            .conversation, .main-view, .main-content, [class*="conversation"], [class*="session-view"], [class*="chat-container"] {
              background-image: url("${imageUrl}") !important;
              background-size: cover !important; background-position: center !important;
              background-repeat: no-repeat !important; background-attachment: fixed !important;
            }
          `;
        };

        const pollTheme = async () => {
          try {
            const response = await fetch('/ivan-pet/ui-theme', { cache: 'no-store' });
            if (!response.ok) return;
            const data = await response.json();
            const next = data?.name || null;
            if (next !== currentTheme) { currentTheme = next; updateBackground(next); }
          } catch (error) {
            log(`theme poll failed: ${error.message}`);
          }
        };

        pollTheme();
        pollTimer = window.setInterval(pollTheme, 30000);
        return () => {
          if (pollTimer) window.clearInterval(pollTimer);
          document.getElementById('ivan-pet-bg')?.remove();
        };
      }, 'ivangelion:client');
    };

    return module.exports;
  }
});
