chrome.action.onClicked.addListener(async (tab) => {
  try {
    const tabId = tab && tab.id ? tab.id : undefined;
    const url = chrome.runtime.getURL(`panel.html${tabId ? `?tabId=${tabId}` : ''}`);
    await chrome.windows.create({
      url,
      type: 'popup',
      width: 1200,
      height: 800,
      focused: true
    });
  } catch (e) {
    console.error('Failed to open panel window', e);
  }
});
