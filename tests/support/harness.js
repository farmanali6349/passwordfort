/**
 * Shared harness: an `app`-shaped object and a document id helper, so view
 * modules can be rendered in Node without the real bootstrap.
 */

export function makeApp(store) {
  const navigations = [];
  return {
    store,
    route: 'vault',
    routeId: null,
    navigations,
    navigate(route, id = null) {
      navigations.push({ route, id });
      this.route = route;
      this.routeId = id;
    },
    selectEntry() {},
    refreshChrome() {},
    lock() {},
    openShortcuts() {},
    setTheme() {},
    setDensity() {},
    setMotion() {},
    currentView: null
  };
}

export function installDocumentId(document, id, tag = 'div') {
  const node = document.createElement(tag);
  node.setAttribute('id', id);
  document.body.append(node);
  document._byId?.set(id, node);
  return node;
}
