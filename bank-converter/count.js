/* Visit counter (GoatCounter). Sends the page name, the site you came from, and "a file was saved" or "printed".
   Never sends file names, contents or anything typed. No cookies. Does nothing with Global Privacy Control on. Made with AI (Claude). */
(() => {
  const URL_ = 'https://lanternfold.goatcounter.com/count', SLUG = 'bank-converter', PAGE = '/lanternfold/bank-converter/';
  if (navigator.globalPrivacyControl) return;
  const send = (p, event) => { new Image().src = URL_ + '?p=' + encodeURIComponent(p) + (event ? '&e=true' : '&r=' + encodeURIComponent(document.referrer)) + '&rnd=' + Math.random().toString(36).slice(2); };
  send(PAGE);
  if (!SLUG) return;
  const saved = () => send(SLUG + '-saved', true), click = HTMLAnchorElement.prototype.click;
  // A link that isn't on the page gives no click event to the document, so it is caught here
  HTMLAnchorElement.prototype.click = function () { if (this.hasAttribute('download') && !this.isConnected) saved(); return click.call(this); };
  document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('a[download]'); if (a) saved(); }, true);
  addEventListener('beforeprint', () => send(SLUG + '-printed', true));
})();
