(function (root) {
  const tr = typeof module !== 'undefined' ? require('./i18n.js').text : root.asterI18n.text;
  function normalize(value) {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !['/', '/owa', '/owa/'].includes(url.pathname)) throw new Error(tr('Укажите адрес сервера без логина и параметров, например mail.company.ru/owa/. Разрешён только HTTPS.'));
    return url.origin;
  }
  function address(protocol, value) {
    if (!['https', 'custom'].includes(protocol)) throw new Error(tr('Выберите протокол подключения'));
    const input = String(value || '').trim();
    if (!input) throw new Error(tr('Укажите адрес OWA-сервера'));
    const full = /^[a-z][a-z\d+.-]*:\/\//i.test(input);
    if (protocol === 'custom' && !full) throw new Error(tr('В режиме полного URL укажите https://'));
    const url = new URL(full ? input : `${protocol}://${input}`);
    if (protocol !== 'custom' && url.protocol !== `${protocol}:`) throw new Error(tr('Протокол в адресе не совпадает с выбранным'));
    return { server: normalize(url.href), allowHttp: false };
  }
  const sections = { mail: '/mail', calendar: '/calendar', contacts: '/people', rules: '/options/inboxrules', autoReplies: '/options/automaticreplies' };
  function owaUrl(server, section) {
    if (!Object.hasOwn(sections, section)) throw new Error(tr('Раздел OWA недоступен.'));
    return new URL(`/owa/#path=${sections[section]}`, normalize(server)).href;
  }
  const api = { normalize, address, owaUrl };
  if (typeof module !== 'undefined') module.exports = api; else root.asterServer = api;
})(typeof window === 'undefined' ? {} : window);
