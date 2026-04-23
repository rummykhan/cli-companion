// Clicking the toolbar icon opens the side panel for the active window.
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((err) => console.warn("[cli-companion] setPanelBehavior:", err));
