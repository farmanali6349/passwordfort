/**
 * Minimal DOM stand-in for Node smoke tests.
 *
 * This is deliberately small: it implements just enough of Element, Node and
 * the event model for the app's own modules to run. It is not a browser and it
 * does not pretend to be. Its job is to catch a thrown exception or a bad API
 * call in code paths that would otherwise only run when a human clicks.
 */

class FakeNodeList extends Array {
  item(index) {
    return this[index] ?? null;
  }
}

class FakeClassList {
  constructor(owner) {
    this.owner = owner;
    this._set = new Set();
  }

  add(...names) {
    for (const name of names) if (name) this._set.add(name);
    this._sync();
  }

  remove(...names) {
    for (const name of names) this._set.delete(name);
    this._sync();
  }

  toggle(name, force) {
    const shouldAdd = force === undefined ? !this._set.has(name) : Boolean(force);
    if (shouldAdd) this._set.add(name);
    else this._set.delete(name);
    this._sync();
    return shouldAdd;
  }

  contains(name) {
    return this._set.has(name);
  }

  get value() {
    return Array.from(this._set).join(' ');
  }

  _sync() {
    this.owner._className = this.value;
  }
}

class FakeStyle {
  constructor() {
    this._props = new Map();
  }

  setProperty(name, value) {
    this._props.set(name, value);
  }

  getPropertyValue(name) {
    return this._props.get(name) ?? '';
  }

  removeProperty(name) {
    this._props.delete(name);
  }

  get cssText() {
    return Array.from(this._props, ([key, value]) => `${key}: ${value}`).join('; ');
  }

  set cssText(value) {
    this._props.clear();
    if (typeof value === 'string') {
      for (const part of value.split(';')) {
        const [key, ...rest] = part.split(':');
        if (key && rest.length) this._props.set(key.trim(), rest.join(':').trim());
      }
    }
  }
}

class FakeEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.bubbles = Boolean(init.bubbles);
    this.cancelable = init.cancelable !== false;
    this.defaultPrevented = false;
    this.target = null;
    this.currentTarget = null;
    this.key = init.key;
    this.shiftKey = Boolean(init.shiftKey);
    this.ctrlKey = Boolean(init.ctrlKey);
    this.metaKey = Boolean(init.metaKey);
    this.altKey = Boolean(init.altKey);
    this.dataTransfer = init.dataTransfer ?? null;
    this.files = init.files ?? null;
    this._stopped = false;
  }

  preventDefault() {
    this.defaultPrevented = true;
  }

  stopPropagation() {
    this._stopped = true;
  }

  stopImmediatePropagation() {
    this._stopped = 'immediate';
  }
}

class FakeNode {
  constructor(ownerDocument, nodeName) {
    this.ownerDocument = ownerDocument;
    this.nodeName = nodeName;
    this.nodeType = 1;
    this.parentNode = null;
    this.childNodes = [];
    this._listeners = new Map();
    this._attrs = new Map();
    this._className = '';
    this.style = new FakeStyle();
    this.dataset = {};
    this.classList = new FakeClassList(this);
  }

  get className() {
    return this._className;
  }

  set className(value) {
    this._className = String(value);
    this.classList._set = new Set(String(value).split(/\s+/).filter(Boolean));
  }

  get children() {
    return this.childNodes.filter((node) => node.nodeType === 1);
  }

  get firstChild() {
    return this.childNodes[0] ?? null;
  }

  get lastChild() {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }

  get isConnected() {
    let node = this;
    while (node.parentNode) node = node.parentNode;
    return node === this.ownerDocument;
  }

  append(...nodes) {
    for (const node of nodes.flat()) {
      if (node === null || node === undefined || node === false) continue;
      if (typeof node === 'object' && node instanceof FakeNode && node.nodeType === 11) {
        // Real DOM moves a fragment's children in, then empties the fragment.
        for (const child of node.childNodes.slice()) this.append(child);
        node.childNodes = [];
        continue;
      }
      const child = typeof node === 'object' && node instanceof FakeNode
        ? node
        : this.ownerDocument.createTextNode(String(node));
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.childNodes.push(child);
    }
  }

  appendChild(node) {
    this.append(node);
    return node;
  }

  prepend(...nodes) {
    const moved = nodes.flat().filter(Boolean).map((node) =>
      typeof node === 'object' && node instanceof FakeNode ? node : this.ownerDocument.createTextNode(String(node))
    );
    for (const child of moved) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
    }
    this.childNodes.unshift(...moved);
  }

  removeChild(node) {
    const index = this.childNodes.indexOf(node);
    if (index !== -1) {
      this.childNodes.splice(index, 1);
      node.parentNode = null;
    }
    return node;
  }

  remove() {
    this.parentNode?.removeChild(this);
  }

  replaceChildren(...nodes) {
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
    this.append(...nodes);
  }

  replaceWith() {
    this.remove();
  }

  setAttribute(name, value) {
    this._attrs.set(name, String(value));
    if (name === 'class') this.className = value;
    if (name.startsWith('data-')) this.dataset[name.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = String(value);
  }

  getAttribute(name) {
    return this._attrs.has(name) ? this._attrs.get(name) : null;
  }

  hasAttribute(name) {
    return this._attrs.has(name);
  }

  removeAttribute(name) {
    this._attrs.delete(name);
  }

  addEventListener(type, handler) {
    if (!this._listeners.has(type)) this._listeners.set(type, new Set());
    this._listeners.get(type).add(handler);
  }

  removeEventListener(type, handler) {
    this._listeners.get(type)?.delete(handler);
  }

  dispatchEvent(event) {
    event.target = event.target ?? this;
    let node = this;
    while (node) {
      event.currentTarget = node;
      const handlers = node._listeners?.get(event.type);
      if (handlers) for (const handler of Array.from(handlers)) handler.call(node, event);
      if (event._stopped === 'immediate') break;
      node = event.bubbles ? node.parentNode : null;
    }
    return !event.defaultPrevented;
  }

  click() {
    this.dispatchEvent(new FakeEvent('click', { bubbles: true }));
  }

  focus() {
    this.ownerDocument.activeElement = this;
  }

  blur() {
    if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body;
  }

  select() {}

  scrollIntoView() {}

  getClientRects() {
    return [{}];
  }

  getBoundingClientRect() {
    return { top: 0, left: 0, right: 200, bottom: 40, width: 200, height: 40 };
  }

  querySelectorAll(selector) {
    return queryWithin(this, selector);
  }

  querySelector(selector) {
    return queryWithin(this, selector)[0] ?? null;
  }

  contains(node) {
    let current = node;
    while (current) {
      if (current === this) return true;
      current = current.parentNode;
    }
    return false;
  }

  get textContent() {
    return this.childNodes
      .map((node) => (node.nodeType === 3 ? node._text : node.textContent))
      .join('');
  }

  set textContent(value) {
    this.childNodes = [];
    if (value !== '' && value !== null && value !== undefined) {
      const text = this.ownerDocument.createTextNode(String(value));
      text.parentNode = this;
      this.childNodes.push(text);
    }
  }

  get innerHTML() {
    return this.textContent;
  }

  set innerHTML(value) {
    this.textContent = value;
  }

  get value() {
    return this._value ?? '';
  }

  set value(next) {
    this._value = next;
  }

  get type() {
    return this._attrs.get('type') ?? '';
  }

  set type(next) {
    this.setAttribute('type', next);
  }

  get checked() {
    return Boolean(this._checked);
  }

  set checked(next) {
    this._checked = Boolean(next);
  }

  get disabled() {
    return Boolean(this._disabled);
  }

  set disabled(next) {
    this._disabled = Boolean(next);
  }
}

class FakeText extends FakeNode {
  constructor(ownerDocument, text) {
    super(ownerDocument, '#text');
    this.nodeType = 3;
    this._text = text;
  }

  get textContent() {
    return this._text;
  }

  set textContent(value) {
    this._text = String(value);
  }
}

class FakeDocument extends FakeNode {
  constructor() {
    super(null, '#document');
    this.ownerDocument = this;
    this.nodeType = 9;
    this.documentElement = new FakeNode(this, 'HTML');
    this.body = new FakeNode(this, 'BODY');
    this.head = new FakeNode(this, 'HEAD');
    this.documentElement.append(this.head, this.body);
    this.append(this.documentElement);
    this.activeElement = this.body;
    this._byId = new Map();
    this.documentElement.setAttribute('data-theme', 'dark');
    this.documentElement.setAttribute('data-density', 'comfortable');
    this.documentElement.setAttribute('data-motion', 'standard');
    this.visibilityState = 'visible';
  }

  createElement(tag) {
    return new FakeNode(this, tag.toUpperCase());
  }

  createElementNS(_ns, tag) {
    return new FakeNode(this, tag.toUpperCase());
  }

  createTextNode(text) {
    return new FakeText(this, String(text));
  }

  createDocumentFragment() {
    const fragment = new FakeNode(this, '#fragment');
    fragment.nodeType = 11;
    return fragment;
  }

  getElementById(id) {
    if (this._byId.has(id)) return this._byId.get(id);
    const all = this.querySelectorAll(`#${id}`);
    return all[0] ?? null;
  }

  registerId(id, node) {
    this._byId.set(id, node);
    node.setAttribute('id', id);
  }

  querySelectorAll(selector) {
    return queryWithin(this, selector);
  }

  querySelector(selector) {
    return queryWithin(this, selector)[0] ?? null;
  }

  addEventListener(type, handler) {
    super.addEventListener(type, handler);
  }
}

/**
 * A tiny selector engine. Supports the compound forms the app actually uses:
 *   #id, .class, tag, [attr], tag.class, and a comma-separated list of those.
 * Descendant combinators are not supported; nothing in the app relies on them
 * for behaviour, and a full engine would be false confidence.
 */
function matchesSimple(node, selector) {
  const parts = selector.trim().match(/(^[a-z0-9-]+)|(#[^.#\[\s]+)|(\.[^.#\[\s]+)|(\[[^\]]+\])/gi);
  if (!parts) return false;

  for (const part of parts) {
    if (part.startsWith('#')) {
      if (node.getAttribute('id') !== part.slice(1)) return false;
    } else if (part.startsWith('.')) {
      if (!node.classList.contains(part.slice(1))) return false;
    } else if (part.startsWith('[')) {
      const inner = part.slice(1, -1);
      const [name, rawValue] = inner.split('=');
      const attrName = name.trim();
      if (!node.hasAttribute(attrName)) return false;
      if (rawValue !== undefined) {
        const expected = rawValue.trim().replace(/^["']|["']$/g, '');
        if (node.getAttribute(attrName) !== expected) return false;
      }
    } else if (node.nodeName.toLowerCase() !== part.toLowerCase()) {
      return false;
    }
  }
  return true;
}

function queryWithin(root, selector) {
  const results = new FakeNodeList();
  if (typeof selector !== 'string') return results;

  const selectors = selector.split(',').map((part) => part.trim()).filter(Boolean);

  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType !== 1) continue;
      if (selectors.some((single) => matchesSimple(child, single))) results.push(child);
      walk(child);
    }
  };

  walk(root);
  return results;
}

export function createEnvironment() {
  const document = new FakeDocument();
  const storage = new Map();

  const localStorage = {
    get length() {
      return storage.size;
    },
    key(index) {
      return Array.from(storage.keys())[index] ?? null;
    },
    getItem(key) {
      return storage.has(key) ? storage.get(key) : null;
    },
    setItem(key, value) {
      storage.set(key, String(value));
    },
    removeItem(key) {
      storage.delete(key);
    },
    clear() {
      storage.clear();
    }
  };

  const sessionStore = new Map();
  const sessionStorage = {
    get length() {
      return sessionStore.size;
    },
    key: (index) => Array.from(sessionStore.keys())[index] ?? null,
    getItem: (key) => (sessionStore.has(key) ? sessionStore.get(key) : null),
    setItem: (key, value) => sessionStore.set(key, String(value)),
    removeItem: (key) => sessionStore.delete(key),
    clear: () => sessionStore.clear()
  };

  // Mirrors index.html: the mount point already carries the app-root class and
  // the static boot markup that stays visible until the app replaces it.
  const app = document.createElement('div');
  app.className = 'app-root';
  document.registerId('app', app);
  document.body.append(app);

  const boot = document.createElement('div');
  boot.className = 'boot';
  const bootImage = document.createElement('img');
  bootImage.className = 'boot__mark';
  const bootWordmark = document.createElement('p');
  bootWordmark.className = 'boot__wordmark';
  bootWordmark.textContent = 'Password Fort';
  boot.append(bootImage, bootWordmark);
  app.append(boot);

  const live = document.createElement('div');
  document.registerId('live-region', live);
  document.body.append(live);

  const toasts = document.createElement('div');
  document.registerId('toasts', toasts);
  document.body.append(toasts);

  const matches = () => false;

  const windowRef = {
    document,
    localStorage,
    sessionStorage,
    location: { href: 'http://localhost/', hash: '#/vault' },
    navigator: { clipboard: null, platform: 'Win32', userAgent: 'node' },
    matchMedia: () => ({ matches: matches(), addEventListener() {}, removeEventListener() {} }),
    requestAnimationFrame: (callback) => setTimeout(callback, 0),
    setTimeout,
    clearTimeout,
    addEventListener() {},
    removeEventListener() {},
    innerWidth: 1440,
    innerHeight: 900
  };

  return { document, window: windowRef, localStorage, sessionStorage, storage };
}

/**
 * Installs the fake environment on globalThis so browser-targeted modules can
 * be imported and exercised in Node.
 */
export function installEnvironment() {
  const env = createEnvironment();
  const globals = {
    window: env.window,
    document: env.document,
    localStorage: env.localStorage,
    sessionStorage: env.sessionStorage,
    navigator: env.window.navigator,
    location: env.window.location,
    requestAnimationFrame: env.window.requestAnimationFrame,
    matchMedia: env.window.matchMedia,
    Event: FakeEvent,
    Node: FakeNode,
    HTMLElement: FakeNode,
    Element: FakeNode
  };

  const previous = {};
  for (const [key, value] of Object.entries(globals)) {
    previous[key] = globalThis[key];
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }

  return {
    ...env,
    restore() {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete globalThis[key];
        else Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
      }
    }
  };
}

export { FakeEvent, FakeNode, FakeDocument };
