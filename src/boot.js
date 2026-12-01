// Runs before the app. If any script fails to load or start, say so instead of leaving a blank page.
addEventListener('error', e => {
  const script = e.target instanceof HTMLScriptElement;
  const startup = e.target === window && !document.querySelector('#challenges button');
  if (script || startup) document.getElementById('loadError').hidden = false;
}, true);
