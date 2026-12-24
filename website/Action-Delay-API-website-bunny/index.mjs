var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn2, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn2 && (res = (0, fn2[__getOwnPropNames(fn2)[0]])(fn2 = 0)), res;
  } catch (e4) {
    throw err = [e4], e4;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// dist/server/chunks/rolldown-runtime_nwr4M8im.mjs
var __create, __defProp2, __getOwnPropDesc, __getOwnPropNames2, __getProtoOf, __hasOwnProp, __commonJSMin, __exportAll, __copyProps, __toESM;
var init_rolldown_runtime_nwr4M8im = __esm({
  "dist/server/chunks/rolldown-runtime_nwr4M8im.mjs"() {
    "use strict";
    __create = Object.create;
    __defProp2 = Object.defineProperty;
    __getOwnPropDesc = Object.getOwnPropertyDescriptor;
    __getOwnPropNames2 = Object.getOwnPropertyNames;
    __getProtoOf = Object.getPrototypeOf;
    __hasOwnProp = Object.prototype.hasOwnProperty;
    __commonJSMin = (cb, mod) => () => (mod || (cb((mod = { exports: {} }).exports, mod, mod.exports), cb = null), mod.exports);
    __exportAll = (all, flags) => {
      let target = Object.setPrototypeOf({}, null);
      for (var name in all) __defProp2(target, name, {
        get: all[name],
        enumerable: true
      });
      if (!(flags & 1)) __defProp2(target, Symbol.toStringTag, { value: "Module" });
      return flags & 2 ? target : Object.preventExtensions(target);
    };
    __copyProps = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from)) if (!__hasOwnProp.call(to, key) && key !== except) {
          desc = __getOwnPropDesc(from, key);
          __defProp2(to, key, {
            get: desc && desc.get && !desc.configurable ? desc.get : () => from[key],
            enumerable: !desc || desc.enumerable
          });
        }
      }
      return to;
    };
    __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule || !__hasOwnProp.call(mod, "default") ? __defProp2(target, "default", {
      value: mod,
      enumerable: true
    }) : target, mod));
  }
});

// dist/server/chunks/sequence_B9v7HEpr.mjs
function normalizeLF(code) {
  return code.replace(/\r\n|\r(?!\n)|\n/g, "\n");
}
function codeFrame(src, loc) {
  if (!loc || loc.line === void 0 || loc.column === void 0) return "";
  const lines = normalizeLF(src).split("\n").map((ln2) => ln2.replace(/\t/g, "  "));
  const visibleLines = [];
  for (let n3 = -2; n3 <= 2; n3++) if (lines[loc.line + n3]) visibleLines.push(loc.line + n3);
  let gutterWidth = 0;
  for (const lineNo of visibleLines) {
    let w4 = `> ${lineNo}`;
    if (w4.length > gutterWidth) gutterWidth = w4.length;
  }
  let output = "";
  for (const lineNo of visibleLines) {
    const isFocusedLine = lineNo === loc.line - 1;
    output += isFocusedLine ? "> " : "  ";
    output += `${lineNo + 1} | ${lines[lineNo]}
`;
    if (isFocusedLine) output += `${Array.from({ length: gutterWidth }).join(" ")}  | ${Array.from({ length: loc.column }).join(" ")}^
`;
  }
  return output;
}
function isAstroError(e4) {
  return e4 != null && (e4 instanceof AstroError || AstroError.is(e4));
}
function encodeHexUpperCase(data) {
  let result = "";
  for (let i5 = 0; i5 < data.length; i5++) {
    result += alphabetUpperCase[data[i5] >> 4];
    result += alphabetUpperCase[data[i5] & 15];
  }
  return result;
}
function decodeHex(data) {
  if (data.length % 2 !== 0) throw new Error("Invalid hex string");
  const result = new Uint8Array(data.length / 2);
  for (let i5 = 0; i5 < data.length; i5 += 2) {
    if (!(data[i5] in decodeMap)) throw new Error("Invalid character");
    if (!(data[i5 + 1] in decodeMap)) throw new Error("Invalid character");
    result[i5 / 2] |= decodeMap[data[i5]] << 4;
    result[i5 / 2] |= decodeMap[data[i5 + 1]];
  }
  return result;
}
function encodeBase64(bytes) {
  return encodeBase64_internal(bytes, base64Alphabet, EncodingPadding.Include);
}
function encodeBase64_internal(bytes, alphabet, padding) {
  let result = "";
  for (let i5 = 0; i5 < bytes.byteLength; i5 += 3) {
    let buffer2 = 0;
    let bufferBitSize = 0;
    for (let j5 = 0; j5 < 3 && i5 + j5 < bytes.byteLength; j5++) {
      buffer2 = buffer2 << 8 | bytes[i5 + j5];
      bufferBitSize += 8;
    }
    for (let j5 = 0; j5 < 4; j5++) if (bufferBitSize >= 6) {
      result += alphabet[buffer2 >> bufferBitSize - 6 & 63];
      bufferBitSize -= 6;
    } else if (bufferBitSize > 0) {
      result += alphabet[buffer2 << 6 - bufferBitSize & 63];
      bufferBitSize = 0;
    } else if (padding === EncodingPadding.Include) result += "=";
  }
  return result;
}
function decodeBase64(encoded) {
  return decodeBase64_internal(encoded, base64DecodeMap, DecodingPadding.Required);
}
function decodeBase64_internal(encoded, decodeMap2, padding) {
  const result = new Uint8Array(Math.ceil(encoded.length / 4) * 3);
  let totalBytes = 0;
  for (let i5 = 0; i5 < encoded.length; i5 += 4) {
    let chunk = 0;
    let bitsRead = 0;
    for (let j5 = 0; j5 < 4; j5++) {
      if (padding === DecodingPadding.Required && encoded[i5 + j5] === "=") continue;
      if (padding === DecodingPadding.Ignore && (i5 + j5 >= encoded.length || encoded[i5 + j5] === "=")) continue;
      if (j5 > 0 && encoded[i5 + j5 - 1] === "=") throw new Error("Invalid padding");
      if (!(encoded[i5 + j5] in decodeMap2)) throw new Error("Invalid character");
      chunk |= decodeMap2[encoded[i5 + j5]] << (3 - j5) * 6;
      bitsRead += 6;
    }
    if (bitsRead < 24) {
      let unused;
      if (bitsRead === 12) unused = chunk & 65535;
      else if (bitsRead === 18) unused = chunk & 255;
      else throw new Error("Invalid padding");
      if (unused !== 0) throw new Error("Invalid padding");
    }
    const byteLength = Math.floor(bitsRead / 8);
    for (let i6 = 0; i6 < byteLength; i6++) {
      result[totalBytes] = chunk >> 16 - i6 * 8 & 255;
      totalBytes++;
    }
  }
  return result.slice(0, totalBytes);
}
function normalizeCspResourceEntry(entry) {
  if (typeof entry === "string") return {
    resource: entry,
    kind: "default"
  };
  return {
    resource: entry.resource,
    kind: entry.kind ?? "default"
  };
}
function normalizeCspHashEntry(entry) {
  if (typeof entry === "string") return {
    hash: entry,
    kind: "default"
  };
  return {
    hash: entry.hash,
    kind: entry.kind ?? "default"
  };
}
function partitionByKind(directive) {
  const groups = {
    default: {
      resources: [],
      hashes: []
    },
    element: {
      resources: [],
      hashes: []
    },
    attribute: {
      resources: [],
      hashes: []
    }
  };
  for (const entry of directive.resources) {
    const { resource, kind } = normalizeCspResourceEntry(entry);
    groups[kind].resources.push(resource);
  }
  for (const entry of directive.hashes) {
    const { hash, kind } = normalizeCspHashEntry(entry);
    groups[kind].hashes.push(hash);
  }
  return groups;
}
async function decodeKey(encoded) {
  const bytes = decodeBase64(encoded);
  return crypto.subtle.importKey("raw", bytes.buffer, ALGORITHM, true, ["encrypt", "decrypt"]);
}
async function encryptString(key, raw, additionalData) {
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH / 2));
  const data = encoder$1.encode(raw);
  const params = {
    name: ALGORITHM,
    iv
  };
  if (additionalData) params.additionalData = encoder$1.encode(additionalData);
  const buffer2 = await crypto.subtle.encrypt(params, key, data);
  return encodeHexUpperCase(iv) + encodeBase64(new Uint8Array(buffer2));
}
async function decryptString(key, encoded, additionalData) {
  const iv = decodeHex(encoded.slice(0, IV_LENGTH));
  const dataArray = decodeBase64(encoded.slice(IV_LENGTH));
  const params = {
    name: ALGORITHM,
    iv
  };
  if (additionalData) params.additionalData = encoder$1.encode(additionalData);
  const decryptedBuffer = await crypto.subtle.decrypt(params, key, dataArray);
  return decoder$1.decode(decryptedBuffer);
}
async function generateCspDigest(data, algorithm) {
  const hashBuffer = await crypto.subtle.digest(algorithm, encoder$1.encode(data));
  const hash = encodeBase64(new Uint8Array(hashBuffer));
  return `${ALGORITHMS[algorithm]}${hash}`;
}
function resolvePortableKey(has, specifier) {
  const normalized = specifier.replaceAll("\\", "/");
  const start2 = /^[A-Za-z]:/.test(normalized) ? 2 : 0;
  if (normalized[start2] !== "/") return;
  let candidate = normalized.slice(start2);
  while (candidate.length > 1) {
    const slash2 = candidate.indexOf("/", 1);
    if (slash2 === -1) return;
    candidate = candidate.slice(slash2);
    if (has(candidate)) return candidate;
  }
}
function appendForwardSlash(path) {
  return path.endsWith("/") ? path : path + "/";
}
function prependForwardSlash(path) {
  return path[0] === "/" ? path : "/" + path;
}
function collapseDuplicateLeadingSlashes(path) {
  if (!path) return path;
  return path.replace(MANY_LEADING_SLASHES, "/");
}
function collapseDuplicateSlashes(path) {
  if (!path) return path;
  return path.replace(MANY_SLASHES, "/");
}
function collapseDuplicateTrailingSlashes(path, trailingSlash) {
  if (!path) return path;
  return path.replace(MANY_TRAILING_SLASHES, trailingSlash ? "/" : "") || "/";
}
function removeTrailingForwardSlash(path) {
  return path.endsWith("/") ? path.slice(0, path.length - 1) : path;
}
function removeLeadingForwardSlash(path) {
  return path.startsWith("/") ? path.substring(1) : path;
}
function trimSlashes(path) {
  return path.replace(/^\/|\/$/g, "");
}
function isString(path) {
  return typeof path === "string" || path instanceof String;
}
function isInternalPath(path) {
  const prefix = path.slice(0, 2).replace(/\\/g, "/");
  return INTERNAL_PREFIXES.has(prefix) && !JUST_SLASHES.test(path);
}
function joinPaths(...paths) {
  return paths.filter(isString).map((path, i5) => {
    if (i5 === 0) return removeTrailingForwardSlash(path);
    else if (i5 === paths.length - 1) return removeLeadingForwardSlash(path);
    else return trimSlashes(path);
  }).join("/");
}
function removeQueryString(path) {
  const index = path.lastIndexOf("?");
  return index > 0 ? path.substring(0, index) : path;
}
function isRemotePath(src) {
  if (!src) return false;
  const trimmed = src.trim();
  if (!trimmed) return false;
  let decoded = trimmed;
  let previousDecoded = "";
  let maxIterations = 10;
  while (decoded !== previousDecoded && maxIterations > 0) {
    previousDecoded = decoded;
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      break;
    }
    maxIterations--;
  }
  if (/^[a-zA-Z]:/.test(decoded)) return false;
  if (decoded[0] === "/" && /^\/[\w.@-]/.test(decoded)) return false;
  if (decoded[0] === "\\") return true;
  if (decoded.startsWith("//")) return true;
  try {
    const url = new URL(decoded, "http://n");
    if (url.username || url.password) return true;
    if (decoded.includes("@") && !url.pathname.includes("@") && !url.search.includes("@")) return true;
    if (url.origin !== "http://n") {
      if (url.protocol.toLowerCase() === "file:") return false;
      return true;
    }
    if (URL.canParse(decoded)) return true;
    return false;
  } catch {
    return true;
  }
}
function slash(path) {
  return path.replace(/\\/g, "/");
}
function fileExtension(path) {
  const ext = path.split(".").pop();
  return ext !== path ? `.${ext}` : "";
}
function stripRequestBase(pathname, base) {
  pathname = collapseDuplicateLeadingSlashes(pathname);
  const baseWithoutTrailingSlash = removeTrailingForwardSlash(base);
  if (pathname === baseWithoutTrailingSlash) return "/";
  if (pathname.startsWith(baseWithoutTrailingSlash + "/")) return pathname.slice(baseWithoutTrailingSlash.length);
  return pathname;
}
function hasFileExtension(path) {
  return WITH_FILE_EXT.test(path);
}
function defineMiddleware(fn2) {
  return fn2;
}
function shouldAppendForwardSlash(trailingSlash, buildFormat) {
  switch (trailingSlash) {
    case "always":
      return true;
    case "never":
      return false;
    case "ignore":
      switch (buildFormat) {
        case "directory":
          return true;
        case "preserve":
        case "file":
          return false;
      }
  }
}
function pathHasLocale(path, locales) {
  const segments = path.split("/").map(normalizeThePath);
  for (const segment of segments) for (const locale of locales) if (typeof locale === "string") {
    if (normalizeTheLocale(segment) === normalizeTheLocale(locale)) return true;
  } else if (segment === locale.path) return true;
  return false;
}
function normalizeTheLocale(locale) {
  return locale.replaceAll("_", "-").toLowerCase();
}
function normalizeThePath(path) {
  return path.endsWith(".html") ? path.slice(0, -5) : path;
}
function isLocalizedErrorRoute(route, status, locales) {
  if (!locales) return false;
  const suffix = `/${status}`;
  if (!route.endsWith(suffix)) return false;
  const localeSegment = route.slice(0, -suffix.length);
  if (!localeSegment || localeSegment.includes("/", 1)) return false;
  return pathHasLocale(localeSegment, locales);
}
function getErrorRoutePath(pathname, status, routes, locales, appendTrailingSlash = false) {
  const suffix = appendTrailingSlash ? "/" : "";
  if (locales) {
    const firstSegment = pathname.split("/").find(Boolean);
    if (firstSegment && pathHasLocale(`/${firstSegment}`, locales)) {
      const localized = `/${firstSegment}/${status}`;
      if (routes.some((route) => route.route === localized)) return `${localized}${suffix}`;
    }
  }
  return `/${status}${suffix}`;
}
function isRoute404(route) {
  return ROUTE404_RE.test(route);
}
function isRoute500(route) {
  return ROUTE500_RE.test(route);
}
function isRoute3xx(route) {
  return ROUTE3XX_RE.test(route);
}
function routeIsRedirect(route) {
  return route?.type === "redirect";
}
function routeIsFallback(route) {
  return route?.type === "fallback";
}
function getFallbackRoute(route, routeList) {
  const fallbackRoute = routeList.find((r4) => {
    if (route.route === "/" && r4.routeData.route === "/") return true;
    return r4.routeData.fallbackRoutes.find((f5) => {
      return f5.route === route.route;
    });
  });
  if (!fallbackRoute) throw new Error(`No fallback route found for route ${route.route}`);
  return fallbackRoute.routeData;
}
function getCustom404Route(manifestData) {
  return manifestData.routes.find((r4) => isRoute404(r4.route));
}
function getCustom500Route(manifestData) {
  return manifestData.routes.find((r4) => isRoute500(r4.route));
}
function isFallbackRouteMatch(routeData, pathname) {
  if (routeData.pattern.test(pathname)) return false;
  return routeData.fallbackRoutes.some((fallbackRoute) => fallbackRoute.pattern.test(pathname));
}
function getDefaultStatusCode(manifest2, routeData, pathname) {
  if (isFallbackRouteMatch(routeData, pathname)) return 302;
  const route = removeTrailingForwardSlash(routeData.route);
  const locales = manifest2.i18n?.locales;
  if (isRoute404(route) || isLocalizedErrorRoute(route, 404, locales)) return 404;
  if (isRoute500(route) || isLocalizedErrorRoute(route, 500, locales)) return 500;
  return 200;
}
function routeHasHtmlExtension(route) {
  return route.segments.some((segment) => segment.some((part) => !part.dynamic && part.content.includes(".html")));
}
function getAssetsPrefix(fileExtension2, assetsPrefix) {
  let prefix = "";
  if (!assetsPrefix) prefix = "";
  else if (typeof assetsPrefix === "string") prefix = assetsPrefix;
  else prefix = assetsPrefix[fileExtension2.slice(1)] || assetsPrefix.fallback;
  return prefix;
}
function splitAssetPath(path) {
  const parsed = new URL(path, URL_PARSE_BASE);
  return {
    pathname: !URL.canParse(path) && !path.startsWith("/") ? parsed.pathname.slice(1) : parsed.pathname,
    suffix: `${parsed.search}${parsed.hash}`
  };
}
function appendQueryParams(path, queryParams) {
  const queryString = queryParams.toString();
  if (!queryString) return path;
  const hashIndex = path.indexOf("#");
  const basePath = hashIndex === -1 ? path : path.slice(0, hashIndex);
  const hash = hashIndex === -1 ? "" : path.slice(hashIndex);
  return `${basePath}${basePath.includes("?") ? "&" : "?"}${queryString}${hash}`;
}
function createAssetLink(href, base, assetsPrefix, queryParams) {
  const { pathname, suffix } = splitAssetPath(href);
  let url = "";
  if (assetsPrefix) url = joinPaths(getAssetsPrefix(fileExtension(pathname), assetsPrefix), slash(pathname)) + suffix;
  else if (base) url = prependForwardSlash(joinPaths(base, slash(pathname))) + suffix;
  else url = href;
  if (queryParams) url = appendQueryParams(url, queryParams);
  return url;
}
function createStylesheetElement(stylesheet, base, assetsPrefix, queryParams) {
  if (stylesheet.type === "inline") return {
    props: {},
    children: stylesheet.content
  };
  else return {
    props: {
      rel: "stylesheet",
      href: createAssetLink(stylesheet.src, base, assetsPrefix, queryParams)
    },
    children: ""
  };
}
function createStylesheetElementSet(stylesheets, base, assetsPrefix, queryParams) {
  return new Set(stylesheets.map((s5) => createStylesheetElement(s5, base, assetsPrefix, queryParams)));
}
function createModuleScriptElement(script, base, assetsPrefix, queryParams) {
  if (script.type === "external") return createModuleScriptElementWithSrc(script.value, base, assetsPrefix, queryParams);
  else return {
    props: { type: "module" },
    children: script.value
  };
}
function createModuleScriptElementWithSrc(src, base, assetsPrefix, queryParams) {
  return {
    props: {
      type: "module",
      src: createAssetLink(src, base, assetsPrefix, queryParams)
    },
    children: ""
  };
}
function createManifestMemo(derive) {
  const cache = /* @__PURE__ */ new WeakMap();
  return {
    get(manifest2) {
      if (cache.has(manifest2)) return cache.get(manifest2);
      const value = derive(manifest2);
      cache.set(manifest2, value);
      return value;
    },
    has(manifest2) {
      return cache.has(manifest2);
    },
    set(manifest2, value) {
      cache.set(manifest2, value);
    },
    invalidate(manifest2) {
      cache.delete(manifest2);
    }
  };
}
function createAsyncManifestMemo(derive) {
  const cache = /* @__PURE__ */ new WeakMap();
  const start2 = (manifest2) => {
    const promise = derive(manifest2);
    cache.set(manifest2, promise);
    promise.catch(() => {
      if (cache.get(manifest2) === promise) cache.delete(manifest2);
    });
    return promise;
  };
  return {
    get(manifest2) {
      const shared = cache.get(manifest2);
      if (!shared) return start2(manifest2);
      return shared.catch(() => {
        if (cache.get(manifest2) === shared) cache.delete(manifest2);
        return start2(manifest2);
      });
    },
    invalidate(manifest2) {
      cache.delete(manifest2);
    }
  };
}
function isPromise(value) {
  return typeof value === "object" && value !== null && typeof value.then === "function";
}
async function* streamAsyncIterator(stream) {
  const reader = stream.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    reader.releaseLock();
  }
}
function entityFor(code) {
  switch (code) {
    case 38:
      return "&amp;";
    case 60:
      return "&lt;";
    case 62:
      return "&gt;";
    case 39:
      return "&#39;";
    default:
      return "&quot;";
  }
}
function escapeHTML(value) {
  ESCAPABLE.lastIndex = 0;
  if (!ESCAPABLE.test(value)) return value;
  let output = "";
  let last = 0;
  do {
    const index = ESCAPABLE.lastIndex - 1;
    if (last !== index) output += value.slice(last, index);
    output += entityFor(value.charCodeAt(index));
    last = index + 1;
  } while (ESCAPABLE.test(value));
  return last === value.length ? output : output + value.slice(last);
}
function stringifyForScript(value) {
  return JSON.stringify(value)?.replace(/</g, "\\u003c");
}
function escapeStyleText(value) {
  return value.replaceAll("<", "\\3C ");
}
function isHTMLString(value) {
  return typeof value === "object" && value !== null && value[htmlStringSymbol] === true;
}
function markHTMLBytes(bytes) {
  return new HTMLBytes(bytes);
}
function hasGetReader(obj) {
  return typeof obj.getReader === "function";
}
async function* unescapeChunksAsync(iterable) {
  if (hasGetReader(iterable)) for await (const chunk of streamAsyncIterator(iterable)) yield unescapeHTML(chunk);
  else for await (const chunk of iterable) yield unescapeHTML(chunk);
}
function* unescapeChunks(iterable) {
  for (const chunk of iterable) yield unescapeHTML(chunk);
}
function unescapeHTML(str) {
  if (!!str && typeof str === "object") {
    if (str instanceof Uint8Array) return markHTMLBytes(str);
    else if (str instanceof Response && str.body) return unescapeChunksAsync(str.body);
    else if (typeof str.then === "function") return Promise.resolve(str).then((value) => {
      return unescapeHTML(value);
    });
    else if (str[/* @__PURE__ */ Symbol.for("astro:slot-string")]) return str;
    else if (Symbol.iterator in str) return unescapeChunks(str);
    else if (Symbol.asyncIterator in str || hasGetReader(str)) return unescapeChunksAsync(str);
  }
  return markHTMLString(str);
}
function isVNode(vnode) {
  return vnode && typeof vnode === "object" && vnode["astro:jsx"];
}
function r(e4) {
  var t4, f5, n3 = "";
  if ("string" == typeof e4 || "number" == typeof e4) n3 += e4;
  else if ("object" == typeof e4) if (Array.isArray(e4)) {
    var o5 = e4.length;
    for (t4 = 0; t4 < o5; t4++) e4[t4] && (f5 = r(e4[t4])) && (n3 && (n3 += " "), n3 += f5);
  } else for (f5 in e4) e4[f5] && (n3 && (n3 += " "), n3 += f5);
  return n3;
}
function clsx() {
  for (var e4, t4, f5 = 0, n3 = "", o5 = arguments.length; f5 < o5; f5++) (e4 = arguments[f5]) && (t4 = r(e4)) && (n3 && (n3 += " "), n3 += t4);
  return n3;
}
function sanitizeElementName(tag) {
  const name = ELEMENT_NAME.exec(tag)?.[0];
  if (name !== void 0 && name.length === tag.length) return tag;
  const trimmed = ELEMENT_NAME.exec(tag.trim())?.[0];
  if (!trimmed) throw new Error(`Invalid element name: ${JSON.stringify(tag)}`);
  return trimmed;
}
function defineScriptVars(vars) {
  let output = "";
  for (const [key, value] of Object.entries(vars)) output += `const ${toIdent(key)} = ${stringifyForScript(value)};
`;
  return markHTMLString(output);
}
function formatList(values) {
  if (values.length === 1) return values[0];
  return `${values.slice(0, -1).join(", ")} or ${values[values.length - 1]}`;
}
function isCustomElement(tagName) {
  return tagName.includes("-");
}
function handleBooleanAttribute(key, value, shouldEscape, tagName) {
  if (key === "popover") return markHTMLString(value ? ` ${key}` : "");
  if (tagName && isCustomElement(tagName)) return markHTMLString(` ${key}="${toAttributeString(value, shouldEscape)}"`);
  return markHTMLString(value ? ` ${key}` : "");
}
function classifyAttribute(key) {
  if (INVALID_ATTR_NAME_CHAR.test(key)) return ATTRIBUTE_KIND.INVALID_NAME;
  if (STATIC_DIRECTIVES.has(key)) return ATTRIBUTE_KIND.STATIC_DIRECTIVE;
  if (key === "class:list") return ATTRIBUTE_KIND.CLASS_LIST;
  if (key === "style") return ATTRIBUTE_KIND.STYLE;
  if (key === "className") return ATTRIBUTE_KIND.CLASS_NAME;
  if (htmlBooleanAttributes.test(key)) return ATTRIBUTE_KIND.BOOLEAN;
  if (key === "popover" || key === "download" || key === "hidden") return ATTRIBUTE_KIND.BOOLEAN_IF_BOOLEAN;
  return ATTRIBUTE_KIND.ORDINARY;
}
function addAttribute(value, key, shouldEscape = true, tagName = "") {
  if (value == null) return "";
  switch (classifyAttribute(key)) {
    case ATTRIBUTE_KIND.INVALID_NAME:
      return "";
    case ATTRIBUTE_KIND.STATIC_DIRECTIVE:
      console.warn(`[astro] The "${key}" directive cannot be applied dynamically at runtime. It will not be rendered as an attribute.

Make sure to use the static attribute syntax (\`${key}={value}\`) instead of the dynamic spread syntax (\`{...{ "${key}": value }}\`).`);
      return "";
    case ATTRIBUTE_KIND.CLASS_LIST: {
      const listValue = toAttributeString(clsx(value), shouldEscape);
      if (listValue === "") return "";
      return markHTMLString(` class="${listValue}"`);
    }
    case ATTRIBUTE_KIND.STYLE:
      if (!(value instanceof HTMLString)) {
        if (Array.isArray(value) && value.length === 2) return markHTMLString(` style="${toAttributeString(`${toStyleString(value[0])};${value[1]}`, shouldEscape)}"`);
        if (typeof value === "object") return markHTMLString(` style="${toAttributeString(toStyleString(value), shouldEscape)}"`);
      }
      break;
    case ATTRIBUTE_KIND.CLASS_NAME:
      return markHTMLString(` class="${toAttributeString(value, shouldEscape)}"`);
    case ATTRIBUTE_KIND.BOOLEAN:
      return handleBooleanAttribute(key, value, shouldEscape, tagName);
    case ATTRIBUTE_KIND.BOOLEAN_IF_BOOLEAN:
      if (typeof value === "boolean") return handleBooleanAttribute(key, value, shouldEscape, tagName);
      break;
    case ATTRIBUTE_KIND.ORDINARY:
  }
  if (value === "") return markHTMLString(` ${key}`);
  return markHTMLString(` ${key}="${toAttributeString(value, shouldEscape)}"`);
}
function spreadElementAttributes(values) {
  let output = "";
  for (const key of Object.keys(values)) {
    if (key === "children") continue;
    output += addAttribute(values[key], key, true);
  }
  return output;
}
function internalSpreadAttributes(values, shouldEscape = true, tagName) {
  let output = "";
  for (const key of Object.keys(values)) output += addAttribute(values[key], key, shouldEscape, tagName);
  return markHTMLString(output);
}
function renderElement$1(name, { props: _props, children = "" }, shouldEscape = true) {
  const { lang: _4, "data-astro-id": astroId, "define:vars": defineVars, ...props } = _props;
  if (defineVars) {
    if (name === "style") {
      delete props["is:global"];
      delete props["is:scoped"];
    }
    if (name === "script") {
      delete props.hoist;
      children = defineScriptVars(defineVars) + "\n" + children;
    }
  }
  if ((children == null || children === "") && voidElementNames.test(name)) return `<${name}${internalSpreadAttributes(props, shouldEscape, name)}>`;
  return `<${name}${internalSpreadAttributes(props, shouldEscape, name)}>${children}</${name}>`;
}
function createBufferedRenderer(destination, renderFunction) {
  return new BufferedRenderer(destination, renderFunction);
}
function promiseWithResolvers() {
  let resolve, reject;
  return {
    promise: new Promise((_resolve, _reject) => {
      resolve = _resolve;
      reject = _reject;
    }),
    resolve,
    reject
  };
}
function isPropagatingHint(hint) {
  return hint === "self" || hint === "in-tree";
}
function isAstroComponentFactory(obj) {
  return obj == null ? false : obj.isAstroComponentFactory === true;
}
function determineIfNeedsHydrationScript(result) {
  if (result._metadata.templateDepth > 0) return !result._metadata.hasHydrationScript;
  if (result._metadata.hasHydrationScript) return false;
  return result._metadata.hasHydrationScript = true;
}
function determinesIfNeedsDirectiveScript(result, directive) {
  if (result._metadata.templateDepth > 0) return !result._metadata.hasDirectives.has(directive);
  if (result._metadata.hasDirectives.has(directive)) return false;
  result._metadata.hasDirectives.add(directive);
  return true;
}
function getDirectiveScriptText(result, directive) {
  const clientDirective = result.clientDirectives.get(directive);
  if (!clientDirective) throw new Error(`Unknown directive: ${directive}`);
  return clientDirective;
}
function getPrescripts(result, type, directive) {
  switch (type) {
    case "both":
      return `<style>${ISLAND_STYLES}</style><script>${getDirectiveScriptText(result, directive)}</script><script>${process.env.NODE_ENV === "development" ? astro_island_prebuilt_dev_default : astro_island_prebuilt_default}</script>`;
    case "directive":
      return `<script>${getDirectiveScriptText(result, directive)}</script>`;
  }
}
async function collectPropagatedHeadParts(input) {
  const collectedHeadParts = [];
  const pendingSlotEvaluations = input.awaitPendingSlots === false ? [] : input.result._metadata?.pendingSlotEvaluations ?? [];
  const drainPendingSlots = async () => {
    while (pendingSlotEvaluations.length > 0) {
      const batch = pendingSlotEvaluations.splice(0, pendingSlotEvaluations.length);
      await Promise.all(batch);
    }
  };
  await drainPendingSlots();
  for (const propagator of input.propagators) {
    const returnValue = await propagator.init(input.result);
    if (input.isHeadAndContent(returnValue) && returnValue.head) collectedHeadParts.push(returnValue.head);
    await drainPendingSlots();
  }
  return collectedHeadParts;
}
function shouldRenderHeadInstruction(state) {
  return !state.hasRenderedHead && !state.partial;
}
function shouldRenderMaybeHeadInstruction(state) {
  return !state.hasRenderedHead && !state.headInTree && !state.partial;
}
function shouldRenderInstruction$1(type, state) {
  return type === "head" ? shouldRenderHeadInstruction(state) : shouldRenderMaybeHeadInstruction(state);
}
function isHeadAndContent(obj) {
  return typeof obj === "object" && obj !== null && !!obj[headAndContentSym];
}
function createThinHead() {
  return { [headAndContentSym]: true };
}
function registerIfPropagating(result, factory, instance) {
  if (factory.propagation === "self" || factory.propagation === "in-tree") {
    result._metadata.propagators.add(instance);
    return;
  }
  if (factory.moduleId) {
    if (isPropagatingHint(result.componentMetadata.get(factory.moduleId)?.propagation ?? "none")) result._metadata.propagators.add(instance);
  }
}
async function bufferPropagatedHead(result, options = {}) {
  const collected = await collectPropagatedHeadParts({
    propagators: result._metadata.propagators,
    result,
    isHeadAndContent,
    awaitPendingSlots: options.awaitPendingSlots
  });
  result._metadata.extraHead.push(...collected);
}
function shouldRenderInstruction(type, state) {
  return shouldRenderInstruction$1(type, state);
}
function getInstructionRenderState(result) {
  return {
    hasRenderedHead: result._metadata.hasRenderedHead,
    headInTree: result._metadata.headInTree,
    partial: result.partial
  };
}
function renderCspContent(result) {
  const { scriptDirective, styleDirective, directives } = result;
  const script = partitionByKind(scriptDirective);
  const style = partitionByKind(styleDirective);
  const finalScriptHashes = /* @__PURE__ */ new Set();
  for (const scriptHash of script.default.hashes) finalScriptHashes.add(`'${scriptHash}'`);
  for (const scriptHash of result._metadata.extraScriptHashes) finalScriptHashes.add(`'${scriptHash}'`);
  const finalStyleHashes = /* @__PURE__ */ new Set();
  for (const styleHash of style.default.hashes) finalStyleHashes.add(`'${styleHash}'`);
  for (const styleHash of result._metadata.extraStyleHashes) finalStyleHashes.add(`'${styleHash}'`);
  let directivesContent;
  if (directives.length > 0) directivesContent = directives.join(";") + ";";
  const scriptResources = script.default.resources.length > 0 ? script.default.resources.join(" ") : "'self'";
  const styleResources = style.default.resources.length > 0 ? style.default.resources.join(" ") : "'self'";
  const scriptElementDefaultResource = script.default.resources.length > 0 ? "" : "'self'";
  const styleElementDefaultResource = style.default.resources.length > 0 ? "" : "'self'";
  const scriptElemActive = isEnabled(script.element);
  const styleElemActive = isEnabled(style.element);
  const strictDynamicSuffix = scriptDirective.strictDynamic ? ` 'strict-dynamic'` : "";
  const scriptDefaultHasUnsafeInline = hasUnsafeInline(script.default.resources);
  const styleDefaultHasUnsafeInline = hasUnsafeInline(style.default.resources);
  const scriptSrc = `script-src ${scriptResources} ${[...scriptElemActive || scriptDefaultHasUnsafeInline ? [] : [...finalScriptHashes], ...scriptDirective.strictDynamic ? [`'strict-dynamic'`] : []].join(" ")};`;
  const styleSrc = `style-src ${styleResources} ${(styleElemActive || styleDefaultHasUnsafeInline ? [] : [...finalStyleHashes]).join(" ")};`;
  const scriptSrcElem = scriptElemActive ? renderSpecificDirective("script-src-elem", script.element.resources, scriptElementDefaultResource, finalScriptHashes, script.element.hashes, strictDynamicSuffix) : void 0;
  const scriptSrcAttr = isEnabled(script.attribute) ? renderSpecificDirective("script-src-attr", script.attribute.resources, "'none'", void 0, script.attribute.hashes) : void 0;
  const styleSrcElem = styleElemActive ? renderSpecificDirective("style-src-elem", style.element.resources, styleElementDefaultResource, finalStyleHashes, style.element.hashes) : void 0;
  const styleSrcAttr = isEnabled(style.attribute) ? renderSpecificDirective("style-src-attr", style.attribute.resources, "'none'", void 0, style.attribute.hashes) : void 0;
  return [
    directivesContent,
    scriptSrc,
    scriptSrcElem,
    scriptSrcAttr,
    styleSrc,
    styleSrcElem,
    styleSrcAttr
  ].filter(Boolean).join(" ");
}
function hasUnsafeInline(resources) {
  return resources.includes("'unsafe-inline'");
}
function isEnabled(sources) {
  return sources.resources.length > 0 || sources.hashes.length > 0;
}
function renderSpecificDirective(name, resources, defaultResource, sharedHashes, ownHashes, suffix = "") {
  const unsafeInline = hasUnsafeInline(resources);
  const hashes = new Set(unsafeInline ? void 0 : sharedHashes);
  if (!unsafeInline) for (const hash of ownHashes) hashes.add(`'${hash}'`);
  let finalResources;
  if (resources.length > 0) finalResources = resources.map((r4) => `${r4}`).join(" ");
  else if (defaultResource === "'none'" && hashes.size > 0) finalResources = "";
  else finalResources = defaultResource;
  return `${name} ${[finalResources, ...hashes].filter(Boolean).join(" ")}${suffix};`;
}
function createRenderInstruction(instruction) {
  instruction[RenderInstructionSymbol] = true;
  return instruction;
}
function isRenderInstruction(chunk) {
  return chunk && typeof chunk === "object" && chunk[RenderInstructionSymbol];
}
function isScriptInstruction(chunk) {
  return chunk && typeof chunk === "object" && "type" in chunk && chunk.type === "script";
}
function stablePropsKey(props) {
  const keys = Object.keys(props).sort();
  let result = "{";
  for (let i5 = 0; i5 < keys.length; i5++) {
    if (i5 > 0) result += ",";
    result += JSON.stringify(keys[i5]) + ":" + JSON.stringify(props[keys[i5]]);
  }
  result += "}";
  return result;
}
function deduplicateElements(elements) {
  if (elements.length <= 1) return elements;
  const seen = /* @__PURE__ */ new Set();
  return elements.filter((item) => {
    const key = stablePropsKey(item.props) + item.children;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function renderCspMetaTag(result) {
  return renderElement$1("meta", {
    props: {
      "http-equiv": "content-security-policy",
      content: renderCspContent(result)
    },
    children: ""
  }, false);
}
function renderImportMap(result) {
  if (!result.importMapContent) return "";
  const importMap = renderElement$1("script", {
    props: { type: "importmap" },
    children: result.importMapContent
  }, false);
  result.importMapContent = void 0;
  return importMap;
}
function renderAllHeadContent(result) {
  result._metadata.hasRenderedHead = true;
  let content = "";
  if (result.shouldInjectCspMetaTags && result.cspDestination === "meta") content += result._metadata.cspMetaPlaceholder ?? renderCspMetaTag(result);
  content += renderImportMap(result);
  const styles = deduplicateElements(Array.from(result.styles)).map((style) => style.props.rel === "stylesheet" ? renderElement$1("link", style) : renderElement$1("style", style));
  result.styles.clear();
  const scripts = deduplicateElements(Array.from(result.scripts)).map((script) => {
    if (result.userAssetsBase) script.props.src = (result.base === "/" ? "" : result.base) + result.userAssetsBase + script.props.src;
    return renderElement$1("script", script, false);
  });
  const links = deduplicateElements(Array.from(result.links)).map((link) => renderElement$1("link", link, false));
  const sep = result.compressHTML === true || result.compressHTML === "jsx" ? "" : "\n";
  content += styles.join(sep) + links.join(sep) + scripts.join(sep);
  if (result.speculationRulesContent) content += renderElement$1("script", {
    props: { type: "speculationrules" },
    children: result.speculationRulesContent
  }, false);
  content += result._metadata.extraHead.join("");
  return markHTMLString(content);
}
function renderHead() {
  return HEAD_INSTRUCTION;
}
function maybeRenderHead() {
  return MAYBE_HEAD_INSTRUCTION;
}
function markHtmlParts(htmlParts) {
  let marked = markedHtmlParts.get(htmlParts);
  if (marked === void 0) {
    marked = new Array(htmlParts.length);
    for (let i5 = 0; i5 < htmlParts.length; i5++) marked[i5] = htmlParts[i5] ? markHTMLString(htmlParts[i5]) : htmlParts[i5];
    markedHtmlParts.set(htmlParts, marked);
  }
  return marked;
}
function isRenderTemplateResult(obj) {
  return typeof obj === "object" && obj !== null && !!obj[renderTemplateResultSym];
}
function renderTemplate(htmlParts, ...expressions) {
  return new RenderTemplateResult(htmlParts, expressions);
}
function isSlotString(str) {
  return !!str[slotString];
}
function mergeSlotInstructions(target, source) {
  if (source.instructions?.length) {
    target ??= [];
    target.push(...source.instructions);
  }
  return target;
}
function renderSlot(result, slotted, fallback) {
  if (!slotted && fallback) return renderSlot(result, fallback);
  return new SlotRenderInstance(result, slotted);
}
async function renderSlotToString(result, slotted, fallback) {
  let content = "";
  let instructions = null;
  const chunks = [];
  await renderSlot(result, slotted, fallback).render({ write(chunk) {
    if (chunk instanceof SlotString) {
      content += chunk;
      if (chunk.chunks.length) chunks.push(...chunk.chunks);
      instructions = mergeSlotInstructions(instructions, chunk);
    } else if (chunk instanceof Response) return;
    else if (typeof chunk === "object" && "type" in chunk && typeof chunk.type === "string") {
      if (isScriptInstruction(chunk)) chunks.push(chunk);
      else {
        if (instructions === null) instructions = [];
        instructions.push(chunk);
      }
    } else {
      const str = chunkToString(result, chunk);
      content += str;
      chunks.push(str);
    }
  } });
  return markHTMLString(new SlotString(content, instructions, chunks));
}
async function renderSlots(result, slots = {}) {
  let slotInstructions = null;
  let children = {};
  if (slots) await Promise.all(Object.entries(slots).map(([key, value]) => renderSlotToString(result, value).then((output) => {
    if (output.instructions) {
      if (slotInstructions === null) slotInstructions = [];
      slotInstructions.push(...output.instructions);
    }
    if (output.chunks) {
      for (const part of output.chunks) if (typeof part !== "string") {
        if (slotInstructions === null) slotInstructions = [];
        slotInstructions.push(part);
      }
    }
    children[key] = output;
  })));
  return {
    slotInstructions,
    children
  };
}
function createSlotValueFromString(content) {
  return function() {
    return renderTemplate`${unescapeHTML(content)}`;
  };
}
function renderChild(destination, child) {
  if (typeof child === "string") {
    destination.write(markHTMLString(escapeHTML(child)));
    return;
  }
  if (isRenderInstruction(child)) {
    destination.write(child);
    return;
  }
  if (isPromise(child)) return child.then((x4) => renderChild(destination, x4));
  if (isRenderInstance(child)) return child.render(destination);
  if (child instanceof SlotString) {
    destination.write(child);
    return;
  }
  if (isHTMLString(child)) {
    destination.write(child);
    return;
  }
  if (!child && child !== 0) return;
  if (Array.isArray(child)) return renderArray(destination, child);
  if (typeof child === "function") return renderChild(destination, child());
  if (ArrayBuffer.isView(child)) {
    destination.write(child);
    return;
  }
  if (typeof child === "object" && (Symbol.asyncIterator in child || Symbol.iterator in child)) {
    if (Symbol.asyncIterator in child) return renderAsyncIterable(destination, child);
    return renderIterable(destination, child);
  }
  if (child instanceof Response) {
    destination.write(child);
    return;
  }
  destination.write(markHTMLString(escapeHTML(String(child))));
}
function renderArray(destination, children) {
  for (let i5 = 0; i5 < children.length; i5++) {
    const result = renderChild(destination, children[i5]);
    if (isPromise(result)) {
      if (i5 + 1 >= children.length) return result;
      const remaining = children.length - i5 - 1;
      const flushers = new Array(remaining);
      for (let j5 = 0; j5 < remaining; j5++) flushers[j5] = createBufferedRenderer(destination, (bufferDestination) => {
        return renderChild(bufferDestination, children[i5 + 1 + j5]);
      });
      return result.then(() => {
        let k4 = 0;
        const iterate = () => {
          while (k4 < flushers.length) {
            const flushResult = flushers[k4++].flush();
            if (isPromise(flushResult)) return flushResult.then(iterate);
          }
        };
        return iterate();
      });
    }
  }
}
function renderIterable(destination, children) {
  const iterator = children[Symbol.iterator]();
  const iterate = () => {
    for (; ; ) {
      const { value, done } = iterator.next();
      if (done) break;
      const result = renderChild(destination, value);
      if (isPromise(result)) return result.then(iterate);
    }
  };
  return iterate();
}
async function renderAsyncIterable(destination, children) {
  for await (const value of children) await renderChild(destination, value);
}
function containsServerDirective(props) {
  return "server:component-directive" in props;
}
function createSearchParams(encryptedComponentExport, encryptedProps, slots) {
  const params = new URLSearchParams();
  params.set("e", encryptedComponentExport);
  params.set("p", encryptedProps);
  params.set("s", slots);
  return params;
}
function isWithinURLLimit(pathname, params) {
  return (pathname + "?" + params.toString()).length < 2048;
}
function stringifyChunk(result, chunk) {
  if (typeof chunk === "string") return chunk;
  if (isRenderInstruction(chunk)) {
    const instruction = chunk;
    switch (instruction.type) {
      case "directive": {
        const { hydration } = instruction;
        const needsHydrationScript = hydration && determineIfNeedsHydrationScript(result);
        const needsDirectiveScript = hydration && determinesIfNeedsDirectiveScript(result, hydration.directive);
        if (needsHydrationScript) return markHTMLString(getPrescripts(result, "both", hydration.directive));
        else if (needsDirectiveScript) return markHTMLString(getPrescripts(result, "directive", hydration.directive));
        else return "";
      }
      case "head":
        if (!shouldRenderInstruction("head", getInstructionRenderState(result))) return "";
        return renderAllHeadContent(result);
      case "maybe-head":
        if (!shouldRenderInstruction("maybe-head", getInstructionRenderState(result))) return "";
        return renderAllHeadContent(result);
      case "renderer-hydration-script": {
        const { rendererSpecificHydrationScripts } = result._metadata;
        const { rendererName } = instruction;
        if (result._metadata.templateDepth > 0) return instruction.render();
        if (!rendererSpecificHydrationScripts.has(rendererName)) {
          rendererSpecificHydrationScripts.add(rendererName);
          return instruction.render();
        }
        return "";
      }
      case "server-island-runtime":
        if (result._metadata.templateDepth > 0) return renderServerIslandRuntime();
        if (result._metadata.hasRenderedServerIslandRuntime) return "";
        result._metadata.hasRenderedServerIslandRuntime = true;
        return renderServerIslandRuntime();
      case "script": {
        const { id, content } = instruction;
        if (result._metadata.templateDepth > 0) return content;
        if (result._metadata.renderedScripts.has(id)) return "";
        result._metadata.renderedScripts.add(id);
        return renderImportMap(result) + content;
      }
      case "template-enter":
        result._metadata.templateDepth++;
        return "";
      case "template-exit":
        if (result._metadata.templateDepth <= 0) throw new Error("Unexpected template-exit instruction without a matching template-enter. This may indicate that the compiler emitted unbalanced template boundaries, or that a component manually injected a template-exit render instruction.");
        result._metadata.templateDepth--;
        return "";
      default:
        throw new Error(`Unknown chunk type: ${chunk.type}`);
    }
  } else if (chunk instanceof Response) return "";
  else if (isSlotString(chunk)) {
    let out = "";
    const c4 = chunk;
    if (c4.instructions) for (const instr of c4.instructions) out += stringifyChunk(result, instr);
    if (c4.chunks.length) for (const part of c4.chunks) out += typeof part === "string" ? part : stringifyChunk(result, part);
    else out += chunk.toString();
    return out;
  }
  return chunk.toString();
}
function chunkToString(result, chunk) {
  if (ArrayBuffer.isView(chunk)) return decoder.decode(chunk);
  else return stringifyChunk(result, chunk);
}
function chunkToByteArray(result, chunk) {
  if (ArrayBuffer.isView(chunk)) return chunk;
  else {
    const stringified = stringifyChunk(result, chunk);
    return encoder.encode(stringified.toString());
  }
}
function chunkToByteArrayOrString(result, chunk) {
  if (ArrayBuffer.isView(chunk)) return chunk;
  else return stringifyChunk(result, chunk).toString();
}
function isRenderInstance(obj) {
  return typeof obj === "object" && obj !== null && typeof obj.render === "function";
}
function serializeArray(value, metadata = {}, parents = /* @__PURE__ */ new WeakSet()) {
  if (parents.has(value)) throw new Error(`Cyclic reference detected while serializing props for <${metadata.displayName} client:${metadata.hydrate}>!

Cyclic references cannot be safely serialized for client-side usage. Please remove the cyclic reference.`);
  parents.add(value);
  const serialized = Array.from({ length: value.length }, (_4, index) => {
    return convertToSerializedForm(value[index], metadata, parents);
  });
  parents.delete(value);
  return serialized;
}
function serializeObject(value, metadata = {}, parents = /* @__PURE__ */ new WeakSet()) {
  if (parents.has(value)) throw new Error(`Cyclic reference detected while serializing props for <${metadata.displayName} client:${metadata.hydrate}>!

Cyclic references cannot be safely serialized for client-side usage. Please remove the cyclic reference.`);
  parents.add(value);
  const serialized = Object.fromEntries(Object.entries(value).map(([k4, v4]) => {
    return [k4, convertToSerializedForm(v4, metadata, parents)];
  }));
  parents.delete(value);
  return serialized;
}
function convertToSerializedForm(value, metadata = {}, parents = /* @__PURE__ */ new WeakSet()) {
  switch (Object.prototype.toString.call(value)) {
    case "[object Date]":
      return [PROP_TYPE.Date, value.toISOString()];
    case "[object RegExp]":
      return [PROP_TYPE.RegExp, value.source];
    case "[object Map]":
      return [PROP_TYPE.Map, serializeArray(Array.from(value), metadata, parents)];
    case "[object Set]":
      return [PROP_TYPE.Set, serializeArray(Array.from(value), metadata, parents)];
    case "[object BigInt]":
      return [PROP_TYPE.BigInt, value.toString()];
    case "[object URL]":
      return [PROP_TYPE.URL, value.toString()];
    case "[object Array]":
      return [PROP_TYPE.JSON, serializeArray(value, metadata, parents)];
    case "[object Uint8Array]":
      return [PROP_TYPE.Uint8Array, Array.from(value)];
    case "[object Uint16Array]":
      return [PROP_TYPE.Uint16Array, Array.from(value)];
    case "[object Uint32Array]":
      return [PROP_TYPE.Uint32Array, Array.from(value)];
    default:
      if (value !== null && typeof value === "object") return [PROP_TYPE.Value, serializeObject(value, metadata, parents)];
      if (value === Number.POSITIVE_INFINITY) return [PROP_TYPE.Infinity, 1];
      if (value === Number.NEGATIVE_INFINITY) return [PROP_TYPE.Infinity, -1];
      if (value === void 0) return [PROP_TYPE.Value];
      return [PROP_TYPE.Value, value];
  }
}
function serializeProps(props, metadata) {
  return JSON.stringify(serializeObject(props, metadata));
}
function extractDirectives(inputProps, clientDirectives) {
  let extracted = {
    isPage: false,
    hydration: null,
    props: {},
    propsWithoutTransitionAttributes: {}
  };
  for (const key of Object.keys(inputProps)) {
    const value = inputProps[key];
    if (key.startsWith("server:")) {
      if (key === "server:root") extracted.isPage = true;
    }
    if (key.startsWith("client:")) {
      if (!extracted.hydration) extracted.hydration = {
        directive: "",
        value: "",
        componentUrl: "",
        componentExport: { value: "" }
      };
      switch (key) {
        case "client:component-path":
          extracted.hydration.componentUrl = value;
          break;
        case "client:component-export":
          extracted.hydration.componentExport.value = value;
          break;
        case "client:component-hydration":
          break;
        case "client:display-name":
          break;
        default:
          extracted.hydration.directive = key.split(":")[1];
          extracted.hydration.value = value;
          if (!clientDirectives.has(extracted.hydration.directive)) {
            const hydrationMethods = Array.from(clientDirectives.keys()).map((d4) => `client:${d4}`).join(", ");
            throw new Error(`Error: invalid hydration directive "${key}". Supported hydration methods: ${hydrationMethods}`);
          }
          if (extracted.hydration.directive === "media" && typeof extracted.hydration.value !== "string") throw new AstroError(MissingMediaQueryDirective);
      }
    } else {
      extracted.props[key] = value;
      if (!transitionDirectivesToCopyOnIsland.has(key)) extracted.propsWithoutTransitionAttributes[key] = value;
    }
  }
  for (const sym of Object.getOwnPropertySymbols(inputProps)) {
    extracted.props[sym] = inputProps[sym];
    extracted.propsWithoutTransitionAttributes[sym] = inputProps[sym];
  }
  return extracted;
}
async function generateHydrateScript(scriptOptions, metadata) {
  const { renderer: renderer2, result, astroId, props, attrs } = scriptOptions;
  const { hydrate, componentUrl, componentExport } = metadata;
  if (!componentExport.value) throw new AstroError({
    ...NoMatchingImport,
    message: NoMatchingImport.message(metadata.displayName)
  });
  const island = {
    children: "",
    props: { uid: astroId }
  };
  if (attrs) for (const [key, value] of Object.entries(attrs)) island.props[key] = escapeHTML(String(value));
  island.props["component-url"] = await result.resolve(decodeURI(componentUrl));
  if (renderer2.clientEntrypoint) {
    island.props["component-export"] = componentExport.value;
    island.props["renderer-url"] = await result.resolve(decodeURI(renderer2.clientEntrypoint.toString()));
    island.props["props"] = escapeHTML(serializeProps(props, metadata));
  }
  island.props["ssr"] = "";
  island.props["client"] = hydrate;
  let beforeHydrationUrl = await result.resolve("astro:scripts/before-hydration.js");
  if (beforeHydrationUrl.length) island.props["before-hydration-url"] = beforeHydrationUrl;
  island.props["opts"] = escapeHTML(JSON.stringify({
    name: metadata.displayName,
    value: metadata.hydrateArgs || ""
  }));
  transitionDirectivesToCopyOnIsland.forEach((name) => {
    if (typeof props[name] !== "undefined") island.props[name] = escapeHTML(String(props[name]));
  });
  return island;
}
function bitwise(str) {
  let hash = 0;
  if (str.length === 0) return hash;
  for (let i5 = 0; i5 < str.length; i5++) {
    const ch = str.charCodeAt(i5);
    hash = (hash << 5) - hash + ch;
    hash = hash & hash;
  }
  return hash;
}
function shorthash(text) {
  let num;
  let result = "";
  let integer = bitwise(text);
  const sign = integer < 0 ? "Z" : "";
  integer = Math.abs(integer);
  while (integer >= binary) {
    num = integer % binary;
    integer = Math.floor(integer / binary);
    result = dictionary[num] + result;
  }
  if (integer > 0) result = dictionary[integer] + result;
  return sign + result;
}
function validateComponentProps(props, clientDirectives, displayName2) {
  if (props != null) {
    for (const prop in props) if (prop.startsWith(CLIENT_DIRECTIVE_PREFIX) && clientDirectives.has(prop.slice(7))) console.warn(`You are attempting to render <${displayName2} ${prop} />, but ${displayName2} is an Astro component. Astro components do not render in the client and should not have a hydration directive. Please use a framework component for client rendering.`);
  }
}
function createAstroComponentInstance(result, displayName2, factory, props, slots = {}) {
  validateComponentProps(props, result.clientDirectives, displayName2);
  const instance = new AstroComponentInstance(result, props, slots, factory);
  registerIfPropagating(result, factory, instance);
  return instance;
}
function isAstroComponentInstance(obj) {
  return typeof obj === "object" && obj !== null && !!obj[astroComponentInstanceSym];
}
async function renderStreaming(root, result, destination) {
  const stack = [root];
  const openTagCache = /* @__PURE__ */ new Map();
  const closeTagCache = /* @__PURE__ */ new Map();
  const closeTagFor = (type) => {
    let tag = closeTagCache.get(type);
    if (tag === void 0) {
      tag = new HTMLString(`</${type}>`);
      closeTagCache.set(type, tag);
    }
    return tag;
  };
  const streamingState = new StreamingRenderState();
  let firstAsyncRender = null;
  const bufferedTail = [];
  const flushBufferedStaticOutput = () => {
    if (streamingState.bufferedStaticOutput) {
      bufferedTail.push(streamingState.bufferedStaticOutput);
      streamingState.bufferedStaticOutput = "";
    }
  };
  const renderDynamic = (node) => (d4) => {
    if (isVNode(node)) return renderJSX(result, node).then((out) => renderChild(d4, out));
    return renderChild(d4, node);
  };
  const handleVNode = (vnode) => {
    const type = vnode.type;
    if (!type) throw new Error(`Unable to render ${result.pathname} because it contains an undefined Component!
Did you forget to import the component or is it possible there is a typo?`);
    if (type === Fragment) {
      stack.push(vnode.props?.children);
      return;
    }
    if (isAstroComponentFactory(type)) {
      const props = {};
      const slots = {};
      for (const [key, value] of Object.entries(vnode.props ?? {})) if (key === "children" || value && typeof value === "object" && value["$$slot"]) slots[key === "children" ? "default" : key] = () => renderJSX(result, value);
      else props[key] = value;
      const displayName2 = type.name || "Anonymous";
      if (containsServerDirective(props)) {
        const island = new ServerIslandComponent(result, props, slots, displayName2);
        result._metadata.propagators.add(island);
        stack.push(island);
        return;
      }
      stack.push(createAstroComponentInstance(result, displayName2, type, props, slots));
      return;
    }
    if (typeof type === "string" && type !== ClientOnlyPlaceholder$1) {
      const tag = sanitizeElementName(type);
      const props = vnode.props;
      let hasAttrs = false;
      if (props) {
        for (const key in props) if (key !== "children") {
          hasAttrs = true;
          break;
        }
      }
      const children = props?.children;
      const isVoid = (children == null || children === "") && voidElementNames.test(tag);
      if (!hasAttrs) {
        const key = isVoid ? `${tag}/` : tag;
        let openTag = openTagCache.get(key);
        if (openTag === void 0) {
          openTag = isVoid ? `<${tag}/>` : `<${tag}>`;
          openTagCache.set(key, openTag);
        }
        streamingState.appendStatic(openTag);
        if (!isVoid) stack.push(closeTagFor(tag));
      } else {
        const attrs = spreadElementAttributes(props);
        if (isVoid) {
          streamingState.appendStatic(`<${tag}${attrs}/>`);
          return;
        }
        streamingState.appendStatic(`<${tag}${attrs}>`);
        stack.push(closeTagFor(tag));
      }
      if (!isVoid && children != null && children !== "") {
        if (typeof children === "string" && tag === "style") stack.push(markHTMLString(escapeStyleText(children)));
        else stack.push(children);
      }
      return;
    }
    if (typeof type === "function" && vnode.props?.["server:root"]) {
      stack.push(type(vnode.props ?? {}));
      return;
    }
    stack.push(renderJSX(result, vnode));
  };
  while (stack.length > 0) {
    const node = stack.pop();
    if (node == null || node === false) continue;
    if (node instanceof TemplateFrame) {
      const htmlParts = node.templateResult.htmlParts;
      const expressions = node.templateResult.expressions;
      let i5 = node.cursor;
      while (i5 < htmlParts.length) {
        if (htmlParts[i5]) streamingState.appendStatic(htmlParts[i5]);
        if (i5 >= expressions.length) break;
        const expression = expressions[i5];
        i5++;
        if (expression == null || expression === false) continue;
        const expressionType = typeof expression;
        if (expressionType === "string") {
          streamingState.appendStatic(escapeHTML(expression));
          continue;
        }
        if (expressionType === "number" || expressionType === "bigint" || expressionType === "boolean") {
          streamingState.appendStatic(String(expression));
          continue;
        }
        if (expression instanceof HTMLString || isHTMLString(expression)) {
          if (!(expression instanceof SlotString)) {
            streamingState.appendStatic(expression.toString());
            continue;
          }
        }
        node.storeCursor(i5);
        stack.push(node);
        stack.push(isPromise(expression) ? node.templateResult.catchExpressionError(i5 - 1, expression) : expression);
        break;
      }
      continue;
    }
    const nodeType = typeof node;
    if (nodeType === "string") {
      streamingState.appendStatic(escapeHTML(node));
      continue;
    }
    if (nodeType === "number" || nodeType === "bigint" || nodeType === "boolean") {
      streamingState.appendStatic(String(node));
      continue;
    }
    if (node instanceof HTMLString || isHTMLString(node)) {
      if (!(node instanceof SlotString)) {
        streamingState.appendStatic(node.toString());
        continue;
      }
    }
    if (Array.isArray(node)) {
      for (let i5 = node.length - 1; i5 >= 0; i5--) stack.push(node[i5]);
      continue;
    }
    if (isRenderTemplateResult(node)) {
      stack.push(new TemplateFrame(node));
      continue;
    }
    if (isVNode(node)) {
      handleVNode(node);
      continue;
    }
    if (node instanceof SlotRenderInstance) {
      stack.push(node.evaluate());
      continue;
    }
    if (isAstroComponentInstance(node)) {
      const returnValue = node.init(result);
      if (!isPromise(returnValue)) {
        stack.push(isHeadAndContent(returnValue) ? returnValue.content : returnValue);
        continue;
      }
    }
    if (!streamingState.isBuffering) {
      if (streamingState.pendingStaticOutput) {
        destination.write(streamingState.pendingStaticOutput);
        streamingState.pendingStaticOutput = "";
      }
      const rendered = renderDynamic(node)(destination);
      if (isPromise(rendered)) {
        streamingState.isBuffering = true;
        firstAsyncRender = rendered;
      }
    } else {
      flushBufferedStaticOutput();
      bufferedTail.push(createBufferedRenderer(destination, renderDynamic(node)));
    }
  }
  if (!streamingState.isBuffering) {
    if (streamingState.pendingStaticOutput) destination.write(streamingState.pendingStaticOutput);
    return;
  }
  await firstAsyncRender;
  flushBufferedStaticOutput();
  for (const segment of bufferedTail) if (typeof segment === "string") destination.write(segment);
  else {
    const flushResult = segment.flush();
    if (isPromise(flushResult)) await flushResult;
  }
}
function reportStreamError(result, err) {
  if (result.cancelled || !result.logger) return;
  const error2 = err;
  result.logger.error(error2?.stack || error2?.message || String(err));
  if (typeof err === "object" && err !== null) Reflect.set(err, /* @__PURE__ */ Symbol.for("astro.streamErrorLogged"), true);
}
async function renderStreamToString(result, templateResult, isPage) {
  let str = "";
  let renderedFirstPageChunk = false;
  if (isPage) await bufferHeadContent(result);
  await renderStreaming(templateResult, result, { write(chunk) {
    if (isPage && !renderedFirstPageChunk) {
      renderedFirstPageChunk = true;
      if (!result.partial && !DOCTYPE_EXP.test(String(chunk))) {
        const doctype = result.compressHTML ? "<!DOCTYPE html>" : "<!DOCTYPE html>\n";
        str += doctype;
      }
    }
    if (chunk instanceof Response) return;
    str += chunkToString(result, chunk);
  } });
  return str;
}
async function renderStreamToStream(result, templateResult, isPage, route) {
  let renderedFirstPageChunk = false;
  if (isPage) await bufferHeadContent(result);
  return new ReadableStream({
    start(controller) {
      const destination = { write(chunk) {
        if (isPage && !renderedFirstPageChunk) {
          renderedFirstPageChunk = true;
          if (!result.partial && !DOCTYPE_EXP.test(String(chunk))) {
            const doctype = result.compressHTML ? "<!DOCTYPE html>" : "<!DOCTYPE html>\n";
            controller.enqueue(encoder.encode(doctype));
          }
        }
        if (chunk instanceof Response) throw new AstroError({ ...ResponseSentError });
        const bytes = chunkToByteArray(result, chunk);
        controller.enqueue(bytes);
      } };
      (async () => {
        try {
          await renderStreaming(templateResult, result, destination);
          controller.close();
        } catch (e4) {
          if (AstroError.is(e4) && !e4.loc) e4.setLocation({ file: route?.component });
          reportStreamError(result, e4);
          setTimeout(() => controller.error(e4), 0);
        }
      })();
    },
    cancel() {
      result.cancelled = true;
    }
  });
}
async function renderStreamToAsyncIterable(result, templateResult, isPage, _route) {
  let renderedFirstPageChunk = false;
  let error2 = null;
  let next = null;
  const buffer2 = [];
  let hasBytes = false;
  let lastIsString = false;
  let renderingComplete = false;
  if (isPage) await bufferHeadContent(result);
  const iterator = {
    async next() {
      if (result.cancelled) return {
        done: true,
        value: void 0
      };
      if (next !== null) await next.promise;
      else if (!renderingComplete && !buffer2.length) {
        next = promiseWithResolvers();
        await next.promise;
      }
      if (!renderingComplete) next = promiseWithResolvers();
      if (error2) throw error2;
      let mergedArray;
      if (!hasBytes) {
        let text = "";
        for (let i5 = 0, len = buffer2.length; i5 < len; i5++) text += buffer2[i5];
        mergedArray = encoder.encode(text);
      } else {
        let length = 0;
        let stringToEncode = "";
        for (let i5 = 0, len = buffer2.length; i5 < len; i5++) {
          const bufferEntry = buffer2[i5];
          if (typeof bufferEntry === "string") {
            const nextIsString = i5 + 1 < len && typeof buffer2[i5 + 1] === "string";
            stringToEncode += bufferEntry;
            if (!nextIsString) {
              const encoded = encoder.encode(stringToEncode);
              length += encoded.length;
              stringToEncode = "";
              buffer2[i5] = encoded;
            } else buffer2[i5] = "";
          } else length += bufferEntry.length;
        }
        mergedArray = new Uint8Array(length);
        let offset = 0;
        for (let i5 = 0, len = buffer2.length; i5 < len; i5++) {
          const item = buffer2[i5];
          if (item === "") continue;
          mergedArray.set(item, offset);
          offset += item.length;
        }
      }
      buffer2.length = 0;
      hasBytes = false;
      lastIsString = false;
      return {
        done: mergedArray.length === 0 && renderingComplete,
        value: mergedArray
      };
    },
    async return() {
      result.cancelled = true;
      return {
        done: true,
        value: void 0
      };
    }
  };
  const destination = { write(chunk) {
    if (isPage && !renderedFirstPageChunk) {
      renderedFirstPageChunk = true;
      if (!result.partial && !DOCTYPE_EXP.test(String(chunk))) {
        const doctype = result.compressHTML ? "<!DOCTYPE html>" : "<!DOCTYPE html>\n";
        buffer2.push(doctype);
        lastIsString = true;
      }
    }
    if (chunk instanceof Response) throw new AstroError(ResponseSentError);
    const bytes = chunkToByteArrayOrString(result, chunk);
    if (bytes.length > 0) {
      if (typeof bytes === "string") {
        if (lastIsString) buffer2[buffer2.length - 1] = buffer2[buffer2.length - 1] + bytes;
        else {
          buffer2.push(bytes);
          lastIsString = true;
        }
      } else {
        buffer2.push(bytes);
        hasBytes = true;
        lastIsString = false;
      }
      next?.resolve();
    } else if (buffer2.length > 0) next?.resolve();
  } };
  toPromise(() => renderStreaming(templateResult, result, destination)).catch((err) => {
    reportStreamError(result, err);
    error2 = err;
  }).finally(() => {
    renderingComplete = true;
    next?.resolve();
  });
  return { [Symbol.asyncIterator]() {
    return iterator;
  } };
}
async function renderToString(result, componentFactory, props, children, isPage = false, route) {
  const templateResult = await callComponentAsTemplateResultOrResponse(result, componentFactory, props, children, route);
  if (templateResult instanceof Response) return templateResult;
  return await renderStreamToString(result, templateResult, isPage);
}
async function renderToReadableStream(result, componentFactory, props, children, isPage = false, route) {
  const templateResult = await callComponentAsTemplateResultOrResponse(result, componentFactory, props, children, route);
  if (templateResult instanceof Response) return templateResult;
  return await renderStreamToStream(result, templateResult, isPage, route);
}
async function callComponentAsTemplateResultOrResponse(result, componentFactory, props, children, route) {
  const factoryResult = await componentFactory(result, props, children);
  if (factoryResult instanceof Response) return factoryResult;
  else if (isHeadAndContent(factoryResult)) {
    if (!isRenderTemplateResult(factoryResult.content)) throw new AstroError({
      ...OnlyResponseCanBeReturned,
      message: OnlyResponseCanBeReturned.message(route?.route, typeof factoryResult),
      location: { file: route?.component }
    });
    return factoryResult.content;
  } else if (!isRenderTemplateResult(factoryResult)) throw new AstroError({
    ...OnlyResponseCanBeReturned,
    message: OnlyResponseCanBeReturned.message(route?.route, typeof factoryResult),
    location: { file: route?.component }
  });
  return factoryResult;
}
async function bufferHeadContent(result) {
  await bufferPropagatedHead(result);
}
async function renderToAsyncIterable(result, componentFactory, props, children, isPage = false, route) {
  const templateResult = await callComponentAsTemplateResultOrResponse(result, componentFactory, props, children, route);
  if (templateResult instanceof Response) return templateResult;
  return await renderStreamToAsyncIterable(result, templateResult, isPage, route);
}
function toPromise(fn2) {
  try {
    const result = fn2();
    return isPromise(result) ? result : Promise.resolve(result);
  } catch (err) {
    return Promise.reject(err);
  }
}
function componentIsHTMLElement(Component) {
  return typeof HTMLElement !== "undefined" && HTMLElement.isPrototypeOf(Component);
}
async function renderHTMLElement(result, constructor, props, slots) {
  const name = getHTMLElementName(constructor);
  let attrHTML = "";
  for (const attr in props) {
    if (INVALID_ATTR_NAME_CHAR.test(attr)) continue;
    attrHTML += ` ${attr}="${toAttributeString(await props[attr])}"`;
  }
  return markHTMLString(`<${name}${attrHTML}>${await renderSlotToString(result, slots?.default)}</${name}>`);
}
function getHTMLElementName(constructor) {
  const definedName = customElements.getName(constructor);
  if (definedName) return definedName;
  return constructor.name.replace(/^HTML|Element$/g, "").replace(/[A-Z]/g, "-$&").toLowerCase().replace(/^-/, "html-");
}
function guessRenderers(componentUrl) {
  switch (componentUrl?.split(".").pop()) {
    case "svelte":
      return ["@astrojs/svelte"];
    case "vue":
      return ["@astrojs/vue"];
    case "jsx":
    case "tsx":
      return [
        "@astrojs/react",
        "@astrojs/preact",
        "@astrojs/solid-js",
        "@astrojs/vue (jsx)"
      ];
    case void 0:
    default:
      return [
        "@astrojs/react",
        "@astrojs/preact",
        "@astrojs/solid-js",
        "@astrojs/vue",
        "@astrojs/svelte"
      ];
  }
}
function isFragmentComponent(Component) {
  return Component === Fragment;
}
function isHTMLComponent(Component) {
  return Component && Component["astro:html"] === true;
}
function removeStaticAstroSlot(html, supportsAstroStaticSlot = true) {
  const exp = supportsAstroStaticSlot ? ASTRO_STATIC_SLOT_EXP : ASTRO_SLOT_EXP;
  return html.replace(exp, "");
}
async function renderFrameworkComponent(result, displayName2, Component, _props, slots = {}) {
  if (!Component && "client:only" in _props === false) throw new Error(`Unable to render ${displayName2} because it is ${Component}!
Did you forget to import the component or is it possible there is a typo?`);
  const { renderers: renderers2, clientDirectives } = result;
  const metadata = {
    astroStaticSlot: true,
    displayName: displayName2
  };
  const { hydration, isPage, props, propsWithoutTransitionAttributes } = extractDirectives(_props, clientDirectives);
  let html = "";
  let attrs = void 0;
  if (hydration) {
    metadata.hydrate = hydration.directive;
    metadata.hydrateArgs = hydration.value;
    metadata.componentExport = hydration.componentExport;
    metadata.componentUrl = hydration.componentUrl;
  }
  const probableRendererNames = guessRenderers(metadata.componentUrl);
  const validRenderers = renderers2.filter((r4) => r4.name !== "astro:jsx");
  const { children, slotInstructions } = await renderSlots(result, slots);
  let renderer2;
  if (metadata.hydrate !== "only") {
    let isTagged = false;
    try {
      isTagged = Component && Component[Renderer];
    } catch {
    }
    if (isTagged) {
      const rendererName = Component[Renderer];
      renderer2 = renderers2.find(({ name }) => name === rendererName);
    }
    if (!renderer2) {
      let error2;
      for (const r4 of renderers2) try {
        if (await r4.ssr.check.call({
          result,
          options: r4.options
        }, Component, props, children, metadata)) {
          renderer2 = r4;
          break;
        }
      } catch (e4) {
        error2 ??= e4;
      }
      if (!renderer2 && error2) throw error2;
    }
    if (!renderer2 && typeof HTMLElement === "function" && componentIsHTMLElement(Component)) {
      const output = await renderHTMLElement(result, Component, _props, slots);
      return { render(destination) {
        destination.write(output);
      } };
    }
  } else {
    if (metadata.hydrateArgs) {
      const rendererName = rendererAliases.has(metadata.hydrateArgs) ? rendererAliases.get(metadata.hydrateArgs) : metadata.hydrateArgs;
      if (clientOnlyValues.has(rendererName)) renderer2 = renderers2.find(({ name }) => name === `@astrojs/${rendererName}` || name === rendererName);
    }
    if (!renderer2 && validRenderers.length === 1) renderer2 = validRenderers[0];
    if (!renderer2) {
      const extname = metadata.componentUrl?.split(".").pop();
      renderer2 = renderers2.find(({ name }) => name === `@astrojs/${extname}` || name === extname);
    }
    if (!renderer2 && metadata.hydrateArgs) {
      const rendererName = metadata.hydrateArgs;
      if (typeof rendererName === "string") renderer2 = renderers2.find(({ name }) => name === rendererName);
    }
  }
  let componentServerRenderEndTime;
  if (!renderer2) {
    if (metadata.hydrate === "only") {
      const rendererName = rendererAliases.has(metadata.hydrateArgs) ? rendererAliases.get(metadata.hydrateArgs) : metadata.hydrateArgs;
      if (clientOnlyValues.has(rendererName)) {
        const plural = validRenderers.length > 1;
        throw new AstroError({
          ...NoMatchingRenderer,
          message: NoMatchingRenderer.message(metadata.displayName, metadata?.componentUrl?.split(".").pop(), plural, validRenderers.length),
          hint: NoMatchingRenderer.hint(formatList(probableRendererNames.map((r4) => "`" + r4 + "`")))
        });
      } else throw new AstroError({
        ...NoClientOnlyHint,
        message: NoClientOnlyHint.message(metadata.displayName),
        hint: NoClientOnlyHint.hint(probableRendererNames.map((r4) => r4.replace("@astrojs/", "")).join("|"))
      });
    } else if (typeof Component !== "string") {
      const matchingRenderers = validRenderers.filter((r4) => probableRendererNames.includes(r4.name));
      const plural = validRenderers.length > 1;
      if (matchingRenderers.length === 0) throw new AstroError({
        ...NoMatchingRenderer,
        message: NoMatchingRenderer.message(metadata.displayName, metadata?.componentUrl?.split(".").pop(), plural, validRenderers.length),
        hint: NoMatchingRenderer.hint(formatList(probableRendererNames.map((r4) => "`" + r4 + "`")))
      });
      else if (matchingRenderers.length === 1) {
        renderer2 = matchingRenderers[0];
        ({ html, attrs } = await renderer2.ssr.renderToStaticMarkup.call({
          result,
          options: renderer2.options
        }, Component, propsWithoutTransitionAttributes, children, metadata));
      } else throw new Error(`Unable to render ${metadata.displayName}!

This component likely uses ${formatList(probableRendererNames)},
but Astro encountered an error during server-side rendering.

Please ensure that ${metadata.displayName}:
1. Does not unconditionally access browser-specific globals like \`window\` or \`document\`.
   If this is unavoidable, use the \`client:only\` hydration directive.
2. Does not conditionally return \`null\` or \`undefined\` when rendered on the server.
3. If using multiple JSX frameworks at the same time (e.g. React + Preact), pass the correct \`include\`/\`exclude\` options to integrations.

If you're still stuck, please open an issue on GitHub or join us at https://astro.build/chat.`);
    }
  } else if (metadata.hydrate === "only") html = await renderSlotToString(result, slots?.fallback);
  else {
    const componentRenderStartTime = performance.now();
    ({ html, attrs } = await renderer2.ssr.renderToStaticMarkup.call({
      result,
      options: renderer2.options
    }, Component, propsWithoutTransitionAttributes, children, metadata));
    if (process.env.NODE_ENV === "development") componentServerRenderEndTime = performance.now() - componentRenderStartTime;
  }
  if (!html && typeof Component === "string") {
    const Tag = sanitizeElementName(Component);
    const childSlots = Object.values(children).join("");
    const renderTemplateResult = renderTemplate`<${Tag}${internalSpreadAttributes(props, true, Tag)}${markHTMLString(childSlots === "" && voidElementNames.test(Tag) ? `/>` : `>${childSlots}</${Tag}>`)}`;
    html = "";
    await renderTemplateResult.render({ write(chunk) {
      if (chunk instanceof Response) return;
      html += chunkToString(result, chunk);
    } });
  }
  if (!hydration) return { render(destination) {
    if (slotInstructions) for (const instruction of slotInstructions) destination.write(instruction);
    if (isPage || renderer2?.name === "astro:jsx") destination.write(html);
    else if (html && html.length > 0) {
      const output = renderer2 ? removeStaticAstroSlot(html, renderer2.ssr?.supportsAstroStaticSlot) : html;
      destination.write(markHTMLString(output));
    }
  } };
  const astroId = shorthash(`<!--${metadata.componentExport.value}:${metadata.componentUrl}-->
${html}
${serializeProps(props, metadata)}`);
  const island = await generateHydrateScript({
    renderer: renderer2,
    result,
    astroId,
    props,
    attrs
  }, metadata);
  if (componentServerRenderEndTime && process.env.NODE_ENV === "development") island.props["server-render-time"] = componentServerRenderEndTime;
  let unrenderedSlots = [];
  if (html) {
    if (Object.keys(children).length > 0) for (const key of Object.keys(children)) {
      let tagName = renderer2?.ssr?.supportsAstroStaticSlot ? !!metadata.hydrate ? "astro-slot" : "astro-static-slot" : "astro-slot";
      let expectedHTML = key === "default" ? `<${tagName}>` : `<${tagName} name="${escapeHTML(key)}">`;
      if (!html.includes(expectedHTML)) unrenderedSlots.push(key);
    }
  } else unrenderedSlots = Object.keys(children);
  const template2 = unrenderedSlots.length > 0 ? unrenderedSlots.map((key) => `<template data-astro-template${key !== "default" ? `="${escapeHTML(key)}"` : ""}>${children[key]}</template>`).join("") : "";
  island.children = `${html ?? ""}${template2}`;
  if (island.children) {
    island.props["await-children"] = "";
    island.children += `<!--astro:end-->`;
  }
  return { render(destination) {
    if (slotInstructions) for (const instruction of slotInstructions) destination.write(instruction);
    destination.write(createRenderInstruction({
      type: "directive",
      hydration
    }));
    if (hydration.directive !== "only" && renderer2?.ssr.renderHydrationScript) destination.write(createRenderInstruction({
      type: "renderer-hydration-script",
      rendererName: renderer2.name,
      render: renderer2.ssr.renderHydrationScript
    }));
    const renderedElement = renderElement$1("astro-island", island, false);
    destination.write(markHTMLString(renderedElement));
  } };
}
function renderFragmentComponent(result, slots = {}) {
  const preRendered = (0, slots?.default)?.(result);
  return { render(destination) {
    if (preRendered == null) return;
    return renderChild(destination, preRendered);
  } };
}
async function renderHTMLComponent(result, Component, _props, slots = {}) {
  const { slotInstructions, children } = await renderSlots(result, slots);
  const html = Component({ slots: children });
  const hydrationHtml = slotInstructions ? slotInstructions.map((instr) => chunkToString(result, instr)).join("") : "";
  return { render(destination) {
    destination.write(markHTMLString(hydrationHtml + html));
  } };
}
function renderAstroComponent(result, displayName2, Component, props, slots = {}) {
  if (containsServerDirective(props)) {
    const serverIslandComponent = new ServerIslandComponent(result, props, slots, displayName2);
    result._metadata.propagators.add(serverIslandComponent);
    return serverIslandComponent;
  }
  return createAstroComponentInstance(result, displayName2, Component, props, slots);
}
function renderComponent(result, displayName2, Component, props, slots = {}) {
  if (isAstroComponentFactory(Component)) return renderAstroComponent(result, displayName2, Component, normalizeProps(props), slots);
  if (isPromise(Component)) return Component.catch(handleCancellation).then((x4) => {
    return renderComponent(result, displayName2, x4, props, slots);
  });
  if (isFragmentComponent(Component)) return renderFragmentComponent(result, slots);
  props = normalizeProps(props);
  if (isHTMLComponent(Component)) return renderHTMLComponent(result, Component, props, slots).catch(handleCancellation);
  return renderFrameworkComponent(result, displayName2, Component, props, slots).catch(handleCancellation);
  function handleCancellation(e4) {
    if (result.cancelled) return { render() {
    } };
    throw e4;
  }
}
function normalizeProps(props) {
  if (props["class:list"] !== void 0) {
    const value = props["class:list"];
    delete props["class:list"];
    props["class"] = clsx(props["class"], value);
    if (props["class"] === "") delete props["class"];
  }
  return props;
}
async function renderComponentToString(result, displayName2, Component, props, slots = {}, isPage = false, route) {
  let str = "";
  let renderedFirstPageChunk = false;
  let head = "";
  if (isPage && !result.partial && nonAstroPageNeedsHeadInjection(Component)) head += chunkToString(result, maybeRenderHead());
  try {
    const destination = { write(chunk) {
      if (isPage && !result.partial && !renderedFirstPageChunk) {
        renderedFirstPageChunk = true;
        if (!/<!doctype html/i.test(String(chunk))) {
          const doctype = result.compressHTML ? "<!DOCTYPE html>" : "<!DOCTYPE html>\n";
          str += doctype + head;
        }
      }
      if (chunk instanceof Response) return;
      str += chunkToString(result, chunk);
    } };
    const renderInstance = await renderComponent(result, displayName2, Component, props, slots);
    if (containsServerDirective(props)) await bufferPropagatedHead(result, { awaitPendingSlots: false });
    await renderInstance.render(destination);
  } catch (e4) {
    if (AstroError.is(e4) && !e4.loc) e4.setLocation({ file: route?.component });
    throw e4;
  }
  return str;
}
function nonAstroPageNeedsHeadInjection(pageComponent) {
  return !!pageComponent?.[needsHeadRenderingSymbol];
}
async function renderJSX(result, vnode) {
  switch (true) {
    case vnode instanceof HTMLString:
      if (vnode.toString().trim() === "") return "";
      return vnode;
    case typeof vnode === "string":
      return markHTMLString(escapeHTML(vnode));
    case typeof vnode === "function":
      return vnode;
    case (!vnode && vnode !== 0):
      return "";
    case Array.isArray(vnode): {
      const renderedItems = await Promise.all(vnode.map((v4) => renderJSX(result, v4)));
      let instructions = null;
      let content = "";
      const chunks = [];
      let hasUnresolvedChunks = false;
      for (const item of renderedItems) {
        content += item;
        if (item instanceof SlotString) {
          instructions = mergeSlotInstructions(instructions, item);
          if (item.chunks.length) {
            chunks.push(...item.chunks);
            hasUnresolvedChunks ||= item.chunks.some((part) => typeof part !== "string");
            continue;
          }
        }
        chunks.push(`${item}`);
      }
      if (instructions || hasUnresolvedChunks) return markHTMLString(new SlotString(content, instructions, hasUnresolvedChunks ? chunks : []));
      return markHTMLString(content);
    }
  }
  return renderJSXVNode(result, vnode);
}
async function renderJSXVNode(result, vnode) {
  if (isVNode(vnode)) {
    switch (true) {
      case !vnode.type:
        throw new Error(`Unable to render ${result.pathname} because it contains an undefined Component!
Did you forget to import the component or is it possible there is a typo?`);
      case vnode.type === /* @__PURE__ */ Symbol.for("astro:fragment"):
        return renderJSX(result, vnode.props.children);
      case isAstroComponentFactory(vnode.type): {
        let props = {};
        let slots = {};
        for (const [key, value] of Object.entries(vnode.props ?? {})) if (key === "children" || value && typeof value === "object" && value["$$slot"]) slots[key === "children" ? "default" : key] = () => renderJSX(result, value);
        else props[key] = value;
        if (!containsServerDirective(props)) return renderComponentToSlotString(result, vnode.type.name, vnode.type, props, slots);
        return markHTMLString(await renderComponentToString(result, vnode.type.name, vnode.type, props, slots));
      }
      case (!vnode.type && vnode.type !== 0):
        return "";
      case (typeof vnode.type === "string" && vnode.type !== ClientOnlyPlaceholder && !vnode.type.includes("-")):
        return markHTMLString(await renderElement(result, vnode.type, vnode.props ?? {}));
    }
    if (vnode.type) {
      let extractSlots2 = function(child) {
        if (Array.isArray(child)) return child.map((c4) => extractSlots2(c4));
        if (!isVNode(child)) {
          _slots.default.push(child);
          return;
        }
        if ("slot" in child.props && !isCustomElement2) {
          _slots[child.props.slot] = [..._slots[child.props.slot] ?? [], child];
          delete child.props.slot;
          return;
        }
        _slots.default.push(child);
      };
      var extractSlots = extractSlots2;
      if (typeof vnode.type === "function" && vnode.props["server:root"]) return await renderJSX(result, await vnode.type(vnode.props ?? {}));
      if (typeof vnode.type === "function") {
        if (vnode.props[hasTriedRenderComponentSymbol]) {
          delete vnode.props[hasTriedRenderComponentSymbol];
          const output = await vnode.type(vnode.props ?? {});
          if (output?.["astro:jsx"] || !output) return await renderJSXVNode(result, output);
          else return;
        } else vnode.props[hasTriedRenderComponentSymbol] = true;
      }
      const { children = null, ...props } = vnode.props ?? {};
      const _slots = { default: [] };
      const isCustomElement2 = typeof vnode.type === "string" && vnode.type.includes("-");
      extractSlots2(children);
      for (const [key, value] of Object.entries(props)) if (value?.["$$slot"]) {
        _slots[key] = value;
        delete props[key];
      }
      const slotPromises = [];
      const slots = {};
      for (const [key, value] of Object.entries(_slots)) slotPromises.push(renderJSX(result, value).then((output) => {
        if (output.toString().trim().length === 0) return;
        slots[key] = () => output;
      }));
      await Promise.all(slotPromises);
      if (vnode.type === ClientOnlyPlaceholder && vnode.props["client:only"]) return renderComponentToSlotString(result, vnode.props["client:display-name"] ?? "", null, props, slots);
      return renderComponentToSlotString(result, typeof vnode.type === "function" ? vnode.type.name : vnode.type, vnode.type, props, slots);
    }
  }
  return markHTMLString(escapeHTML(`${vnode}`));
}
async function renderComponentToSlotString(result, displayName2, Component, props, slots) {
  let content = "";
  const chunks = [];
  const append = (part) => {
    if (isRenderInstruction(part) && isDeferredInstruction(part) && result._metadata.templateDepth === 0) chunks.push(part);
    else {
      const str = String(chunkToString(result, part));
      content += str;
      chunks.push(str);
    }
  };
  await (await renderComponent(result, displayName2, Component, props, slots)).render({ write(chunk) {
    if (chunk instanceof Response) return;
    if (chunk instanceof SlotString) {
      for (const instruction of chunk.instructions ?? []) append(instruction);
      if (chunk.chunks.length) for (const part of chunk.chunks) append(part);
      else append(chunk.toString());
    } else append(chunk);
  } });
  return new SlotString(content, null, chunks);
}
function isDeferredInstruction(chunk) {
  return chunk.type === "directive" || chunk.type === "renderer-hydration-script" || chunk.type === "server-island-runtime";
}
async function renderElement(result, type, { children, ...props }) {
  const tag = sanitizeElementName(type);
  if ((children == null || children === "") && voidElementNames.test(tag)) return markHTMLString(`<${tag}${spreadAttributes(props)}/>`);
  const inner = children == null ? "" : await renderJSX(result, prerenderElementChildren(tag, children));
  const open = `<${tag}${spreadAttributes(props)}>`;
  const close = `</${tag}>`;
  const html = `${open}${inner}${close}`;
  return inner instanceof SlotString ? markHTMLString(new SlotString(html, inner.instructions, inner.chunks.length ? [
    open,
    ...inner.chunks,
    close
  ] : [])) : markHTMLString(html);
}
function prerenderElementChildren(tag, children) {
  if (typeof children === "string" && tag === "style") return markHTMLString(escapeStyleText(children));
  return children;
}
function setCspMetaPlaceholder(result) {
  if (result.shouldInjectCspMetaTags && result.cspDestination === "meta") result._metadata.cspMetaPlaceholder = `<!--astro-csp-meta-${crypto.randomUUID()}-->`;
  return result._metadata.cspMetaPlaceholder;
}
function replaceCspMetaPlaceholder(result, placeholder, html) {
  return placeholder ? html.replace(placeholder, () => renderCspMetaTag(result)) : html;
}
async function renderPage(result, componentFactory, props, children, streaming, route) {
  if (!isAstroComponentFactory(componentFactory)) {
    const nonAstroMeta = result.componentMetadata.get(componentFactory.moduleId);
    result._metadata.headInTree = nonAstroMeta?.containsHead ?? false;
    result._metadata.routeHasPropagation = isPropagatingHint(nonAstroMeta?.propagation ?? "none");
    const pageProps = {
      ...props ?? {},
      "server:root": true
    };
    const cspMetaPlaceholder = setCspMetaPlaceholder(result);
    let str = await renderComponentToString(result, componentFactory.name, componentFactory, pageProps, {}, true, route);
    str = replaceCspMetaPlaceholder(result, cspMetaPlaceholder, str);
    const bytes = encoder.encode(str);
    const headers2 = new Headers([["Content-Type", "text/html"], ["Content-Length", bytes.byteLength.toString()]]);
    if (result.shouldInjectCspMetaTags && (result.cspDestination === "header" || result.cspDestination === "adapter")) headers2.set("content-security-policy", renderCspContent(result));
    return new Response(bytes, {
      headers: headers2,
      status: result.response.status
    });
  }
  const pageMeta = result.componentMetadata.get(componentFactory.moduleId);
  result._metadata.headInTree = pageMeta?.containsHead ?? false;
  result._metadata.routeHasPropagation = isPropagatingHint(pageMeta?.propagation ?? "none");
  let body;
  if (streaming) {
    if (isNode && !isDeno) {
      const nodeBody = await renderToAsyncIterable(result, componentFactory, props, children, true, route);
      if (isWorkerd && !(nodeBody instanceof Response)) body = ReadableStream.from(nodeBody);
      else body = nodeBody;
    } else body = await renderToReadableStream(result, componentFactory, props, children, true, route);
  } else {
    const cspMetaPlaceholder = setCspMetaPlaceholder(result);
    body = await renderToString(result, componentFactory, props, children, true, route);
    if (typeof body === "string") body = replaceCspMetaPlaceholder(result, cspMetaPlaceholder, body);
  }
  if (body instanceof Response) return body;
  const init = result.response;
  const headers = new Headers(init.headers);
  if (result.shouldInjectCspMetaTags && (result.cspDestination === "header" || result.cspDestination === "adapter")) headers.set("content-security-policy", renderCspContent(result));
  if (!streaming && typeof body === "string") {
    body = encoder.encode(body);
    headers.set("Content-Length", body.byteLength.toString());
  }
  let status = init.status;
  let statusText = init.statusText;
  if (route?.route && isRoute404(route.route)) {
    status = 404;
    if (statusText === "OK") statusText = "Not Found";
  } else if (route?.route && isRoute500(route.route)) {
    status = 500;
    if (statusText === "OK") statusText = "Internal Server Error";
  }
  if (status) return new Response(body, {
    ...init,
    headers,
    status,
    statusText
  });
  else return new Response(body, {
    ...init,
    headers
  });
}
function templateEnter(_result) {
  return TEMPLATE_ENTER;
}
function templateExit(_result) {
  return TEMPLATE_EXIT;
}
function spreadAttributes(values = {}, _name, { class: scopedClassName } = {}) {
  let output = "";
  if (scopedClassName) {
    values = { ...values };
    if (typeof values.class !== "undefined") values.class += ` ${scopedClassName}`;
    else if (typeof values["class:list"] !== "undefined") values["class:list"] = [values["class:list"], scopedClassName];
    else values.class = scopedClassName;
  }
  for (const key of Object.keys(values)) output += addAttribute(values[key], key, true, _name);
  return markHTMLString(output);
}
async function renderEndpoint(mod, context, isPrerendered, logger, state) {
  const { request, url } = context;
  const method = request.method.toUpperCase();
  let handler = mod[method] ?? mod["ALL"];
  if (!handler && method === "HEAD" && mod["GET"]) handler = mod["GET"];
  if (isPrerendered && !["GET", "HEAD"].includes(method)) logger.warn("router", `${url.pathname} ${s.bold(method)} requests are not available in static endpoints. Mark this page as server-rendered (\`export const prerender = false;\`) or update your config to \`output: 'server'\` to make all your pages server-rendered by default.`);
  if (handler === void 0) {
    logger.warn("router", `No API Route handler exists for the method "${method}" for the route "${url.pathname}".
Found handlers: ${Object.keys(mod).map((exp) => JSON.stringify(exp)).join(", ")}
` + ("all" in mod ? `One of the exported handlers is "all" (lowercase), did you mean to export 'ALL'?
` : ""));
    return new Response(null, { status: 404 });
  }
  if (typeof handler !== "function") {
    logger.error("router", `The route "${url.pathname}" exports a value for the method "${method}", but it is of the type ${typeof handler} instead of a function.`);
    return new Response(null, { status: 500 });
  }
  let response = await handler.call(mod, context);
  if (!response || response instanceof Response === false) throw new AstroError(EndpointDidNotReturnAResponse);
  if (state && REROUTABLE_STATUS_CODES.includes(response.status)) state.skipErrorReroute = true;
  if (method === "HEAD") return new Response(null, response);
  return response;
}
async function readBodyWithLimit(request, limit) {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(contentLength) && contentLength > limit) throw new BodySizeLimitError(limit);
  }
  if (!request.body) return /* @__PURE__ */ new Uint8Array();
  const reader = request.body.getReader();
  const chunks = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      received += value.byteLength;
      if (received > limit) throw new BodySizeLimitError(limit);
      chunks.push(value);
    }
  }
  const buffer2 = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    buffer2.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return buffer2;
}
function getServerIslandRoute(prefix) {
  return `${prefix}[name]`;
}
function badRequest(reason) {
  return new Response(null, {
    status: 400,
    statusText: "Bad request: " + reason
  });
}
async function getRequestData(request, bodySizeLimit = DEFAULT_BODY_SIZE_LIMIT) {
  switch (request.method) {
    case "GET": {
      const params = new URL(request.url).searchParams;
      if (!params.has("s") || !params.has("e") || !params.has("p")) return badRequest("Missing required query parameters.");
      const encryptedSlots = params.get("s");
      return {
        encryptedComponentExport: params.get("e"),
        encryptedProps: params.get("p"),
        encryptedSlots
      };
    }
    case "POST":
      try {
        const body = await readBodyWithLimit(request, bodySizeLimit);
        const raw = new TextDecoder().decode(body);
        const data = JSON.parse(raw);
        if (Object.hasOwn(data, "slots") && typeof data.slots === "object") return badRequest("Plaintext slots are not allowed. Slots must be encrypted.");
        if (Object.hasOwn(data, "componentExport") && typeof data.componentExport === "string") return badRequest("Plaintext componentExport is not allowed. componentExport must be encrypted.");
        return data;
      } catch (e4) {
        if (e4 instanceof BodySizeLimitError) return new Response(null, {
          status: 413,
          statusText: e4.message
        });
        if (e4 instanceof SyntaxError) return badRequest("Request format is invalid.");
        throw e4;
      }
    default:
      return new Response(null, { status: 405 });
  }
}
function createEndpoint(manifest2) {
  const page20 = async (result) => {
    const params = result.params;
    if (!params.name) return new Response(null, {
      status: 400,
      statusText: "Bad request"
    });
    const componentId = params.name;
    const data = await getRequestData(result.request, manifest2.serverIslandBodySizeLimit);
    if (data instanceof Response) return data;
    let imp = (await (await manifest2.serverIslandMappings?.())?.serverIslandMap)?.get(componentId);
    if (!imp) return new Response(null, {
      status: 404,
      statusText: "Not found"
    });
    const key = await manifest2.key;
    let componentExport;
    try {
      componentExport = await decryptString(key, data.encryptedComponentExport, `export:${componentId}`);
    } catch (_e) {
      return badRequest("Encrypted componentExport value is invalid.");
    }
    const encryptedProps = data.encryptedProps;
    let props = {};
    if (encryptedProps !== "") try {
      const propString = await decryptString(key, encryptedProps, `props:${componentId}`);
      props = JSON.parse(propString);
    } catch (_e) {
      return badRequest("Encrypted props value is invalid.");
    }
    let decryptedSlots = {};
    const encryptedSlots = data.encryptedSlots;
    if (encryptedSlots !== "") try {
      const slotsString = await decryptString(key, encryptedSlots, `slots:${componentId}`);
      decryptedSlots = JSON.parse(slotsString);
    } catch (_e) {
      return badRequest("Encrypted slots value is invalid.");
    }
    let Component = (await imp())[componentExport];
    const slots = {};
    for (const prop in decryptedSlots) slots[prop] = createSlotValueFromString(decryptedSlots[prop]);
    result.response.headers.set("X-Robots-Tag", "noindex");
    if (isAstroComponentFactory(Component)) {
      const ServerIsland = Component;
      Component = function(...args) {
        return ServerIsland.apply(this, args);
      };
      Object.assign(Component, ServerIsland);
      Component.propagation = "self";
    }
    result._metadata.routeHasPropagation = true;
    const renderPropagatedHead = () => markHTMLString(result._metadata.extraHead.join(""));
    return renderTemplate`${renderPropagatedHead}${renderComponent(result, "Component", Component, props, slots)}`;
  };
  page20.isAstroComponentFactory = true;
  return {
    default: page20,
    partial: true
  };
}
function template({ title, pathname, statusCode = 404, tabTitle, body }) {
  return `<!doctype html>
<html lang="en">
	<head>
		<meta charset="utf-8">
		<title>${tabTitle}</title>
		<style>
			:root {
				--gray-10: hsl(258, 7%, 10%);
				--gray-20: hsl(258, 7%, 20%);
				--gray-30: hsl(258, 7%, 30%);
				--gray-40: hsl(258, 7%, 40%);
				--gray-50: hsl(258, 7%, 50%);
				--gray-60: hsl(258, 7%, 60%);
				--gray-70: hsl(258, 7%, 70%);
				--gray-80: hsl(258, 7%, 80%);
				--gray-90: hsl(258, 7%, 90%);
				--black: #13151A;
				--accent-light: #E0CCFA;
			}

			* {
				box-sizing: border-box;
			}

			html {
				background: var(--black);
				color-scheme: dark;
				accent-color: var(--accent-light);
			}

			body {
				background-color: var(--gray-10);
				color: var(--gray-80);
				font-family: ui-monospace, Menlo, Monaco, "Cascadia Mono", "Segoe UI Mono", "Roboto Mono", "Oxygen Mono", "Ubuntu Monospace", "Source Code Pro", "Fira Mono", "Droid Sans Mono", "Courier New", monospace;
				line-height: 1.5;
				margin: 0;
			}

			a {
				color: var(--accent-light);
			}

			.center {
				display: flex;
				flex-direction: column;
				justify-content: center;
				align-items: center;
				height: 100vh;
				width: 100vw;
			}

			h1 {
				margin-bottom: 8px;
				color: white;
				font-family: system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol";
				font-weight: 700;
				margin-top: 1rem;
				margin-bottom: 0;
			}

			.statusCode {
				color: var(--accent-light);
			}

			.astro-icon {
				height: 124px;
				width: 124px;
			}

			pre, code {
				padding: 2px 8px;
				background: rgba(0,0,0, 0.25);
				border: 1px solid rgba(255,255,255, 0.25);
				border-radius: 4px;
				font-size: 1.2em;
				margin-top: 0;
				max-width: 60em;
			}
		</style>
	</head>
	<body>
		<main class="center">
			<svg class="astro-icon" xmlns="http://www.w3.org/2000/svg" width="64" height="80" viewBox="0 0 64 80" fill="none"> <path d="M20.5253 67.6322C16.9291 64.3531 15.8793 57.4632 17.3776 52.4717C19.9755 55.6188 23.575 56.6157 27.3035 57.1784C33.0594 58.0468 38.7122 57.722 44.0592 55.0977C44.6709 54.7972 45.2362 54.3978 45.9045 53.9931C46.4062 55.4451 46.5368 56.9109 46.3616 58.4028C45.9355 62.0362 44.1228 64.8429 41.2397 66.9705C40.0868 67.8215 38.8669 68.5822 37.6762 69.3846C34.0181 71.8508 33.0285 74.7426 34.403 78.9491C34.4357 79.0516 34.4649 79.1541 34.5388 79.4042C32.6711 78.5705 31.3069 77.3565 30.2674 75.7604C29.1694 74.0757 28.6471 72.2121 28.6196 70.1957C28.6059 69.2144 28.6059 68.2244 28.4736 67.257C28.1506 64.8985 27.0406 63.8425 24.9496 63.7817C22.8036 63.7192 21.106 65.0426 20.6559 67.1268C20.6215 67.2865 20.5717 67.4446 20.5218 67.6304L20.5253 67.6322Z" fill="white"/> <path d="M20.5253 67.6322C16.9291 64.3531 15.8793 57.4632 17.3776 52.4717C19.9755 55.6188 23.575 56.6157 27.3035 57.1784C33.0594 58.0468 38.7122 57.722 44.0592 55.0977C44.6709 54.7972 45.2362 54.3978 45.9045 53.9931C46.4062 55.4451 46.5368 56.9109 46.3616 58.4028C45.9355 62.0362 44.1228 64.8429 41.2397 66.9705C40.0868 67.8215 38.8669 68.5822 37.6762 69.3846C34.0181 71.8508 33.0285 74.7426 34.403 78.9491C34.4357 79.0516 34.4649 79.1541 34.5388 79.4042C32.6711 78.5705 31.3069 77.3565 30.2674 75.7604C29.1694 74.0757 28.6471 72.2121 28.6196 70.1957C28.6059 69.2144 28.6059 68.2244 28.4736 67.257C28.1506 64.8985 27.0406 63.8425 24.9496 63.7817C22.8036 63.7192 21.106 65.0426 20.6559 67.1268C20.6215 67.2865 20.5717 67.4446 20.5218 67.6304L20.5253 67.6322Z" fill="url(#paint0_linear_738_686)"/> <path d="M0 51.6401C0 51.6401 10.6488 46.4654 21.3274 46.4654L29.3786 21.6102C29.6801 20.4082 30.5602 19.5913 31.5538 19.5913C32.5474 19.5913 33.4275 20.4082 33.7289 21.6102L41.7802 46.4654C54.4274 46.4654 63.1076 51.6401 63.1076 51.6401C63.1076 51.6401 45.0197 2.48776 44.9843 2.38914C44.4652 0.935933 43.5888 0 42.4073 0H20.7022C19.5206 0 18.6796 0.935933 18.1251 2.38914C18.086 2.4859 0 51.6401 0 51.6401Z" fill="white"/> <defs> <linearGradient id="paint0_linear_738_686" x1="31.554" y1="75.4423" x2="39.7462" y2="48.376" gradientUnits="userSpaceOnUse"> <stop stop-color="#D83333"/> <stop offset="1" stop-color="#F041FF"/> </linearGradient> </defs> </svg>
			<h1>${statusCode ? `<span class="statusCode">${statusCode}: </span> ` : ""}<span class="statusMessage">${title}</span></h1>
			${body || `
				<pre>Path: ${escape(pathname)}</pre>
			`}
			</main>
	</body>
</html>`;
}
async function default404Page({ pathname }) {
  return new Response(template({
    statusCode: 404,
    title: "Not found",
    tabTitle: "404: Not Found",
    pathname
  }), {
    status: 404,
    headers: { "Content-Type": "text/html" }
  });
}
function createDefaultRoutes(manifest2) {
  const root = manifest2.rootDir;
  return [{
    instance: default404Instance,
    matchesComponent: (filePath) => filePath.href === new URL(DEFAULT_404_COMPONENT, root).href,
    route: DEFAULT_404_ROUTE.route,
    component: DEFAULT_404_COMPONENT
  }, {
    instance: createEndpoint(manifest2),
    matchesComponent: (filePath) => filePath.href === new URL(SERVER_ISLAND_COMPONENT, root).href,
    route: getServerIslandRoute(manifest2.serverIslandRoutePrefix),
    component: SERVER_ISLAND_COMPONENT
  }];
}
function getDefaultRoutes(manifest2) {
  return defaultRoutesMemo.get(manifest2);
}
function log(opts, level2, label, message, newLine = true) {
  const logLevel = opts.level;
  const dest = opts.destination;
  const event = {
    label,
    level: level2,
    message,
    newLine
  };
  if (!isLogLevelEnabled(logLevel, level2)) return;
  dest.write(event);
}
function isLogLevelEnabled(configuredLogLevel, level2) {
  return levels[configuredLogLevel] <= levels[level2];
}
function info(opts, label, message, newLine = true) {
  return log(opts, "info", label, message, newLine);
}
function warn(opts, label, message, newLine = true) {
  return log(opts, "warn", label, message, newLine);
}
function error(opts, label, message, newLine = true) {
  return log(opts, "error", label, message, newLine);
}
function debug(...args) {
  if ("_astroGlobalDebug" in globalThis) globalThis._astroGlobalDebug(...args);
}
function getEventPrefix({ level: level2, label }) {
  const timestamp = `${dateTimeFormat.format(/* @__PURE__ */ new Date())}`;
  const prefix = [];
  if (level2 === "error" || level2 === "warn") {
    prefix.push(s.bold(timestamp));
    prefix.push(`[${level2.toUpperCase()}]`);
  } else prefix.push(timestamp);
  if (label) prefix.push(`[${label}]`);
  if (level2 === "error") return s.red(prefix.join(" "));
  if (level2 === "warn") return s.yellow(prefix.join(" "));
  if (prefix.length === 1) return s.dim(prefix[0]);
  return s.dim(prefix[0]) + " " + s.blue(prefix.splice(1).join(" "));
}
function astroToRuntimeLogger(logger) {
  return {
    info(msg) {
      logger.info(null, msg);
    },
    warn(msg) {
      logger.warn(null, msg);
    },
    error(msg) {
      logger.error(null, msg);
    }
  };
}
function matchesLevel(messageLevel, configuredLevel) {
  return levels[messageLevel] >= levels[configuredLevel];
}
function consoleLogDestination(config = {}) {
  const { level: level2 = "info" } = config;
  return { write(event) {
    let dest = console.error;
    if (levels[event.level] < levels["error"]) dest = console.info;
    if (!matchesLevel(event.level, level2)) return;
    if (event.label === "SKIP_FORMAT") dest(event.message);
    else dest(getEventPrefix(event) + " " + event.message);
  } };
}
function createConsoleLogger({ level: level2 }) {
  return new AstroLogger({
    level: level2,
    destination: consoleLogDestination()
  });
}
function getLogger(manifest2) {
  let logger = loggers.get(manifest2);
  if (!logger) {
    logger = createConsoleLogger({ level: manifest2.logLevel });
    loggers.set(manifest2, logger);
  }
  return logger;
}
function getResolvedLogger(manifest2) {
  return resolvedLogger.get(manifest2);
}
function createRewriteRouteValidator(manifest2, getComponentByRoute2) {
  return async (route, pathname) => {
    try {
      await getProps({
        mod: await getComponentByRoute2(manifest2, route),
        routeData: route,
        routeCache: getRouteCache(manifest2),
        pathname,
        logger: getLogger(manifest2),
        serverLike: manifest2.serverLike,
        base: manifest2.base,
        trailingSlash: manifest2.trailingSlash
      });
      return true;
    } catch (e4) {
      if (isAstroError(e4) && e4.title === NoMatchingStaticPathFound.title) return false;
      throw e4;
    }
  };
}
function createRequest({ url, headers, method = "GET", body = void 0, logger, isPrerendered = false, routePattern, init }) {
  const headersObj = isPrerendered ? void 0 : headers instanceof Headers ? headers : new Headers(Object.entries(headers).filter(([name]) => !name.startsWith(":")));
  if (typeof url === "string") url = new URL(url);
  if (isPrerendered) url.search = "";
  const request = new Request(url, {
    method,
    headers: headersObj,
    body: isPrerendered ? null : body,
    ...init
  });
  if (isPrerendered) {
    let _headers = request.headers;
    const { value, writable, ...headersDesc } = Object.getOwnPropertyDescriptor(request, "headers") || {};
    Object.defineProperty(request, "headers", {
      ...headersDesc,
      get() {
        logger.warn(null, `\`Astro.request.headers\` was used when rendering the route \`${routePattern}'\`. \`Astro.request.headers\` is not available on prerendered pages. If you need access to request headers, make sure that the page is server-rendered using \`export const prerender = false;\` or by setting \`output\` to \`"server"\` in your Astro config to make all your pages server-rendered by default.`);
        return _headers;
      },
      set(newHeaders) {
        _headers = newHeaders;
      }
    });
  }
  return request;
}
function validateAndDecodePathname(pathname) {
  let decoded;
  try {
    decoded = decodeURI(pathname);
  } catch (_e) {
    throw new Error("Invalid URL encoding");
  }
  let iterations = 0;
  while (decoded !== pathname) {
    if (iterations >= MAX_DECODE_ITERATIONS) throw new MultiLevelEncodingError();
    pathname = decoded;
    try {
      decoded = decodeURI(pathname);
    } catch {
      break;
    }
    iterations++;
  }
  return decoded;
}
async function findRouteToRewrite({ payload, routes, request, trailingSlash, buildFormat, base, outDir, validate }) {
  let newUrl = void 0;
  if (payload instanceof URL) newUrl = payload;
  else if (payload instanceof Request) newUrl = new URL(payload.url);
  else newUrl = new URL(collapseDuplicateSlashes(payload), new URL(request.url).origin);
  const { pathname, resolvedUrlPathname } = normalizeRewritePathname(newUrl.pathname, base, trailingSlash, buildFormat);
  newUrl.pathname = resolvedUrlPathname;
  const decodedPathname = validateAndDecodePathname(pathname);
  if (isRoute404(decodedPathname)) {
    const errorRoute = routes.find((route) => isRoute404(route.route));
    if (errorRoute) return {
      routeData: errorRoute,
      newUrl,
      pathname: decodedPathname
    };
  }
  if (isRoute500(decodedPathname)) {
    const errorRoute = routes.find((route) => isRoute500(route.route));
    if (errorRoute) return {
      routeData: errorRoute,
      newUrl,
      pathname: decodedPathname
    };
  }
  let foundRoute;
  let firstValidationError = null;
  for (const route of routes) if (route.pattern.test(decodedPathname)) {
    if (route.params && route.params.length !== 0) {
      if (route.distURL && route.distURL.length !== 0) {
        if (!route.distURL.find((url) => url.href.replace(outDir.toString(), "").replace(/(?:\/index\.html|\.html)$/, "") === trimSlashes(pathname))) continue;
      } else {
        let ownsPathname;
        try {
          ownsPathname = await validate(route, decodedPathname);
        } catch (error2) {
          firstValidationError ??= error2;
          continue;
        }
        if (!ownsPathname) continue;
      }
    }
    foundRoute = route;
    break;
  }
  if (foundRoute) return {
    routeData: foundRoute,
    newUrl,
    pathname: decodedPathname
  };
  else if (firstValidationError) throw firstValidationError;
  else {
    const custom404 = routes.find((route) => isRoute404(route.route));
    if (custom404) return {
      routeData: custom404,
      newUrl,
      pathname
    };
    else return {
      routeData: DEFAULT_404_ROUTE,
      newUrl,
      pathname
    };
  }
}
function copyRequest(newUrl, oldRequest, isPrerendered, logger, routePattern) {
  const canHaveBody = oldRequest.method !== "GET" && oldRequest.method !== "HEAD";
  if (canHaveBody && oldRequest.bodyUsed) throw new AstroError(RewriteWithBodyUsed);
  return createRequest({
    url: newUrl,
    method: oldRequest.method,
    body: canHaveBody ? oldRequest.body : void 0,
    isPrerendered,
    logger,
    headers: isPrerendered ? {} : oldRequest.headers,
    routePattern,
    init: {
      referrer: oldRequest.referrer,
      referrerPolicy: oldRequest.referrerPolicy,
      mode: oldRequest.mode,
      credentials: oldRequest.credentials,
      cache: oldRequest.cache,
      redirect: oldRequest.redirect,
      integrity: oldRequest.integrity,
      signal: oldRequest.signal,
      keepalive: oldRequest.keepalive,
      duplex: "half"
    }
  });
}
function setOriginPathname(request, pathname, trailingSlash, buildFormat) {
  if (!pathname) pathname = "/";
  const shouldAppendSlash = shouldAppendForwardSlash(trailingSlash, buildFormat);
  let finalPathname;
  if (pathname === "/") finalPathname = "/";
  else if (shouldAppendSlash) finalPathname = appendForwardSlash(pathname);
  else finalPathname = removeTrailingForwardSlash(pathname);
  Reflect.set(request, originPathnameSymbol, encodeURIComponent(finalPathname));
}
function getOriginPathname(request) {
  const origin = Reflect.get(request, originPathnameSymbol);
  if (origin) return decodeURIComponent(origin);
  return new URL(request.url).pathname;
}
function normalizeRewritePathname(urlPathname, base, trailingSlash, buildFormat) {
  let pathname = collapseDuplicateSlashes(urlPathname);
  const shouldAppendSlash = shouldAppendForwardSlash(trailingSlash, buildFormat);
  if (base !== "/") {
    if (urlPathname === base || urlPathname === removeTrailingForwardSlash(base)) pathname = "/";
    else if (urlPathname.startsWith(base)) {
      pathname = shouldAppendSlash ? appendForwardSlash(urlPathname) : removeTrailingForwardSlash(urlPathname);
      pathname = pathname.slice(base.length);
    }
  }
  pathname = prependForwardSlash(pathname);
  if (buildFormat === "file") pathname = pathname.replace(/\.html$/, "");
  let resolvedUrlPathname;
  if (base !== "/" && (pathname === "" || pathname === "/") && !shouldAppendSlash) resolvedUrlPathname = removeTrailingForwardSlash(base);
  else resolvedUrlPathname = joinPaths(...[base, pathname].filter(Boolean));
  return {
    pathname,
    resolvedUrlPathname
  };
}
async function getModuleForRoute(manifest2, route) {
  for (const defaultRoute of getDefaultRoutes(manifest2)) if (route.component === defaultRoute.component) return { page: () => Promise.resolve(defaultRoute.instance) };
  let routeToProcess = route;
  if (routeIsRedirect(route)) {
    if (route.redirectRoute) routeToProcess = route.redirectRoute;
    else return RedirectSinglePageBuiltModule;
  } else if (routeIsFallback(route)) routeToProcess = getFallbackRoute(route, manifest2.routes);
  if (manifest2.pageMap) {
    const importComponentInstance = manifest2.pageMap.get(routeToProcess.component);
    if (!importComponentInstance) throw new Error(`Unexpectedly unable to find a component instance for route ${route.route}`);
    return await importComponentInstance();
  } else if (manifest2.pageModule) return manifest2.pageModule;
  throw new Error("Astro couldn't find the correct page to render, probably because it wasn't correctly mapped for SSR usage. This is an internal error, please file an issue.");
}
async function getComponentByRoute(manifest2, routeData) {
  return (await getModuleForRoute(manifest2, routeData)).page();
}
function getEnvironment(manifest2) {
  return environments.get(manifest2) ?? productionEnvironment;
}
function sanitizeParams(params) {
  return Object.fromEntries(Object.entries(params).map(([key, value]) => {
    if (typeof value === "string") return [key, value.normalize().replace(/#/g, "%23").replace(/\?/g, "%3F")];
    return [key, value];
  }));
}
function getParameter(part, params) {
  if (part.spread) return params[part.content.slice(3)] ?? "";
  if (part.dynamic) {
    if (params[part.content] === void 0) throw new TypeError(`Missing parameter: ${part.content}`);
    return params[part.content];
  }
  return part.content.normalize().replace(/\?/g, "%3F").replace(/#/g, "%23").replace(/%5B/g, "[").replace(/%5D/g, "]");
}
function getSegment(segment, params) {
  const segmentPath = segment.map((part) => getParameter(part, params)).join("");
  return segmentPath ? collapseDuplicateLeadingSlashes("/" + segmentPath) : "";
}
function getRouteGenerator(segments, addTrailingSlash) {
  return (params = {}) => {
    const sanitizedParams = sanitizeParams(params ?? {});
    let trailing = "";
    if (addTrailingSlash === "always" && segments.length) trailing = "/";
    return segments.map((segment) => getSegment(segment, sanitizedParams)).join("") + trailing || "/";
  };
}
function validateGetStaticPathsParameter([key, value], route) {
  if (!VALID_PARAM_TYPES.includes(typeof value)) throw new AstroError({
    ...GetStaticPathsInvalidRouteParam,
    message: GetStaticPathsInvalidRouteParam.message(key, value, typeof value),
    location: { file: route }
  });
}
function stringifyParams(params, route, trailingSlash) {
  if (route.type === "endpoint" && hasFileExtension(route.route)) trailingSlash = "never";
  const validatedParams = {};
  for (const [key, value] of Object.entries(params)) {
    validateGetStaticPathsParameter([key, value], route.component);
    if (value !== void 0) validatedParams[key] = trimSlashes(value);
  }
  return getRouteGenerator(route.segments, trailingSlash)(validatedParams);
}
function validateDynamicRouteModule(mod, { ssr, route }) {
  if ((!ssr || route.prerender) && route.origin !== "internal" && !mod.getStaticPaths) throw new AstroError({
    ...GetStaticPathsRequired,
    location: { file: route.component }
  });
}
function validateGetStaticPathsResult(result, route) {
  if (!Array.isArray(result)) throw new AstroError({
    ...InvalidGetStaticPathsReturn,
    message: InvalidGetStaticPathsReturn.message(typeof result),
    location: { file: route.component }
  });
  result.forEach((pathObject) => {
    if (typeof pathObject === "object" && Array.isArray(pathObject) || pathObject === null) throw new AstroError({
      ...InvalidGetStaticPathsEntry,
      message: InvalidGetStaticPathsEntry.message(Array.isArray(pathObject) ? "array" : typeof pathObject)
    });
    if (pathObject.params === void 0 || pathObject.params === null || pathObject.params && Object.keys(pathObject.params).length === 0) throw new AstroError({
      ...GetStaticPathsExpectedParams,
      location: { file: route.component }
    });
  });
}
function generatePaginateFunction(routeMatch, base, trailingSlash) {
  return function paginateUtility(data, args = {}) {
    const generate = getRouteGenerator(routeMatch.segments, trailingSlash);
    let { pageSize: _pageSize, params: _params, props: _props, format: _format } = args;
    const pageSize = _pageSize || 10;
    const paramName = "page";
    const additionalParams = _params || {};
    const additionalProps = _props || {};
    const formatUrl = _format || ((url) => url);
    let includesFirstPageNumber;
    if (routeMatch.params.includes(`...${paramName}`)) includesFirstPageNumber = false;
    else if (routeMatch.params.includes(`${paramName}`)) includesFirstPageNumber = true;
    else throw new AstroError({
      ...PageNumberParamNotFound,
      message: PageNumberParamNotFound.message(paramName)
    });
    const lastPage = Math.max(1, Math.ceil(data.length / pageSize));
    return [...Array(lastPage).keys()].map((num) => {
      const pageNum = num + 1;
      const start2 = pageSize === Number.POSITIVE_INFINITY ? 0 : (pageNum - 1) * pageSize;
      const end = Math.min(start2 + pageSize, data.length);
      const params = {
        ...additionalParams,
        [paramName]: includesFirstPageNumber || pageNum > 1 ? String(pageNum) : void 0
      };
      const current = formatUrl(addRouteBase(generate({ ...params }), base));
      const next = pageNum === lastPage ? void 0 : formatUrl(addRouteBase(generate({
        ...params,
        page: String(pageNum + 1)
      }), base));
      const prev = pageNum === 1 ? void 0 : formatUrl(addRouteBase(generate({
        ...params,
        page: !includesFirstPageNumber && pageNum - 1 === 1 ? void 0 : String(pageNum - 1)
      }), base));
      const first = pageNum === 1 ? void 0 : formatUrl(addRouteBase(generate({
        ...params,
        page: includesFirstPageNumber ? "1" : void 0
      }), base));
      const last = pageNum === lastPage ? void 0 : formatUrl(addRouteBase(generate({
        ...params,
        page: String(lastPage)
      }), base));
      return {
        params,
        props: {
          ...additionalProps,
          page: {
            data: data.slice(start2, end),
            start: start2,
            end: end - 1,
            size: pageSize,
            total: data.length,
            currentPage: pageNum,
            lastPage,
            url: {
              current,
              next,
              prev,
              first,
              last
            }
          }
        }
      };
    });
  };
}
function addRouteBase(route, base) {
  let routeWithBase = joinPaths(base, route);
  if (routeWithBase === "") routeWithBase = "/";
  return routeWithBase;
}
async function callGetStaticPaths({ mod, route, routeCache, ssr, base, trailingSlash }) {
  const cached = routeCache.get(route);
  if (!mod) throw new Error("This is an error caused by Astro and not your code. Please file an issue.");
  if (cached?.staticPaths && cached.mod === mod) return cached.staticPaths;
  validateDynamicRouteModule(mod, {
    ssr,
    route
  });
  if (ssr && !route.prerender || route.origin === "internal") {
    const entry = Object.assign([], { keyed: /* @__PURE__ */ new Map() });
    routeCache.set(route, {
      ...cached,
      mod,
      staticPaths: entry
    });
    return entry;
  }
  const keyedStaticPaths = await computeStaticPaths(mod, route, base, trailingSlash);
  routeCache.set(route, {
    mod,
    staticPaths: keyedStaticPaths
  });
  return keyedStaticPaths;
}
function completeStaticPaths({ route, routeCache, base, trailingSlash }) {
  const cached = routeCache.get(route);
  if (!cached?.partial) return void 0;
  cached.complete ??= computeStaticPaths(cached.mod, route, base, trailingSlash).then((staticPaths) => {
    routeCache.set(route, {
      mod: cached.mod,
      staticPaths
    });
    return staticPaths;
  });
  return cached.complete;
}
async function computeStaticPaths(mod, route, base, trailingSlash) {
  let staticPaths = [];
  if (!mod.getStaticPaths) throw new Error("Unexpected Error.");
  staticPaths = await mod.getStaticPaths({
    paginate: generatePaginateFunction(route, base, trailingSlash),
    routePattern: route.route
  });
  validateGetStaticPathsResult(staticPaths, route);
  const keyedStaticPaths = Object.assign(staticPaths.slice(), { keyed: /* @__PURE__ */ new Map() });
  for (const sp of keyedStaticPaths) {
    const paramsKey = stringifyParams(sp.params, route, trailingSlash);
    keyedStaticPaths.keyed.set(paramsKey, sp);
  }
  return keyedStaticPaths;
}
function getRouteCache(manifest2) {
  return routeCaches.get(manifest2);
}
function findPathItemByKey(staticPaths, params, route, logger, trailingSlash) {
  const paramsKey = stringifyParams(params, route, trailingSlash);
  const matchedStaticPath = staticPaths.keyed.get(paramsKey);
  if (matchedStaticPath) return matchedStaticPath;
  logger.debug("router", `findPathItemByKey() - Unexpected cache miss looking for ${paramsKey}`);
}
async function getProps(opts) {
  const { logger, mod, routeData: route, routeCache, pathname, serverLike, base, trailingSlash } = opts;
  if (!route || route.pathname) return {};
  if (routeIsRedirect(route) || routeIsFallback(route) || route.component === "astro-default-404.astro") return {};
  const getStaticPathsOptions = {
    mod,
    route,
    routeCache,
    ssr: serverLike,
    base,
    trailingSlash
  };
  const staticPaths = await callGetStaticPaths(getStaticPathsOptions);
  const params = getParams(route, pathname);
  let matchedStaticPath = findPathItemByKey(staticPaths, params, route, logger, trailingSlash);
  if (!matchedStaticPath) {
    const allStaticPaths = await completeStaticPaths(getStaticPathsOptions);
    if (allStaticPaths) matchedStaticPath = findPathItemByKey(allStaticPaths, params, route, logger, trailingSlash);
  }
  if (!matchedStaticPath && route.origin !== "internal" && (serverLike ? route.prerender : true)) throw new AstroError({
    ...NoMatchingStaticPathFound,
    message: NoMatchingStaticPathFound.message(pathname),
    hint: NoMatchingStaticPathFound.hint([route.component])
  });
  if (mod) validatePrerenderEndpointCollision(route, mod, params);
  return matchedStaticPath?.props ? { ...matchedStaticPath.props } : {};
}
function getParams(route, pathname) {
  if (!route.params.length) return {};
  const hasHtmlSuffix = pathname.endsWith(".html") && !routeHasHtmlExtension(route);
  const path = hasHtmlSuffix && route.type === "page" ? pathname.slice(0, -5) : pathname;
  const allPatterns = [route, ...route.fallbackRoutes].map((r4) => r4.pattern);
  let paramsMatch = allPatterns.map((pattern) => pattern.exec(path)).find((x4) => x4);
  if (!paramsMatch && hasHtmlSuffix && route.type !== "page") {
    const strippedPath = pathname.endsWith("/index.html") ? pathname.slice(0, -11) || "/" : pathname.slice(0, -5);
    paramsMatch = allPatterns.map((pattern) => pattern.exec(strippedPath)).find((x4) => x4);
  }
  if (!paramsMatch) return {};
  const params = {};
  route.params.forEach((key, i5) => {
    if (key.startsWith("...")) params[key.slice(3)] = paramsMatch[i5 + 1] ? paramsMatch[i5 + 1] : void 0;
    else params[key] = paramsMatch[i5 + 1];
  });
  return params;
}
function validatePrerenderEndpointCollision(route, mod, params) {
  if (route.type === "endpoint" && mod.getStaticPaths) {
    const lastSegment = route.segments[route.segments.length - 1];
    const paramValues = Object.values(params);
    const lastParam = paramValues[paramValues.length - 1];
    if (lastSegment.length === 1 && lastSegment[0].dynamic && lastParam === void 0) throw new AstroError({
      ...PrerenderDynamicEndpointPathCollide,
      message: PrerenderDynamicEndpointPathCollide.message(route.route),
      hint: PrerenderDynamicEndpointPathCollide.hint(route.component),
      location: { file: route.component }
    });
  }
}
function sequence(...handlers2) {
  const filtered = handlers2.filter((h4) => !!h4);
  const length = filtered.length;
  if (!length) return defineMiddleware((_context, next) => {
    return next();
  });
  return defineMiddleware((context, next) => {
    let carriedPayload = void 0;
    return applyHandle(0, context);
    function applyHandle(i5, handleContext) {
      return (0, filtered[i5])(handleContext, async (payload) => {
        if (i5 < length - 1) {
          if (payload) {
            const oldPathname = handleContext.url.pathname;
            const state = Reflect.get(handleContext, fetchStateSymbol);
            if (!state) throw new Error("FetchState not found on APIContext. `next(payload)` rewrites require a context created through Astro's request pipeline.");
            const manifest2 = state.manifest;
            const { routeData, pathname } = await getEnvironment(manifest2).tryRewrite(manifest2, payload, handleContext.request);
            let newRequest;
            if (payload instanceof Request) newRequest = payload;
            else {
              const request = handleContext.request.method === "GET" || handleContext.request.method === "HEAD" ? handleContext.request : handleContext.request.clone();
              newRequest = copyRequest(payload instanceof URL ? payload : new URL(payload, handleContext.url.origin), request, false, state.logger, routeData.route);
            }
            if (manifest2.serverLike === true && handleContext.isPrerendered === false && routeData.prerender === true) throw new AstroError({
              ...ForbiddenRewrite,
              message: ForbiddenRewrite.message(handleContext.url.pathname, pathname, routeData.component),
              hint: ForbiddenRewrite.hint(routeData.component)
            });
            carriedPayload = payload;
            handleContext.request = newRequest;
            handleContext.url = new URL(newRequest.url);
            handleContext.params = getParams(routeData, pathname);
            handleContext.routePattern = routeData.route;
            setOriginPathname(handleContext.request, oldPathname, manifest2.trailingSlash, manifest2.buildFormat);
          }
          return applyHandle(i5 + 1, handleContext);
        } else return next(payload ?? carriedPayload);
      });
    }
  });
}
var ClientAddressNotAvailable, PrerenderClientAddressNotAvailable, StaticClientAddressNotAvailable, NoMatchingStaticPathFound, OnlyResponseCanBeReturned, MissingMediaQueryDirective, NoMatchingRenderer, NoClientOnlyHint, InvalidGetStaticPathsEntry, InvalidGetStaticPathsReturn, GetStaticPathsExpectedParams, GetStaticPathsInvalidRouteParam, GetStaticPathsRequired, ReservedSlotName, NoMatchingImport, InvalidComponentArgs, PageNumberParamNotFound, InvalidImageService, MissingImageDimension, FailedToFetchRemoteImageDimensions, RemoteImageNotAllowed, UnsupportedImageFormat, UnsupportedImageConversion, PrerenderDynamicEndpointPathCollide, ExpectedImage, IncompatibleDescriptorOptions, NoImageMetadata, ResponseSentError, MiddlewareNoDataOrNextCalled, MiddlewareNotAResponse, EndpointDidNotReturnAResponse, LocalsNotAnObject, LocalsReassigned, AstroResponseHeadersReassigned, LocalImageUsedWrongly, RewriteWithBodyUsed, ForbiddenRewrite, MissingGetFontFileRequestUrl, UnavailableAstroGlobal, NoManifestAvailable, ActionsReturnedInvalidDataError, ActionNotFoundError, CacheNotEnabled, AstroError, alphabetUpperCase, decodeMap, EncodingPadding$1, DecodingPadding$1, base64Alphabet, EncodingPadding, DecodingPadding, base64DecodeMap, ALGORITHMS, ALGORITHM, encoder$1, decoder$1, IV_LENGTH, MANY_LEADING_SLASHES, MANY_SLASHES, MANY_TRAILING_SLASHES, INTERNAL_PREFIXES, JUST_SLASHES, WITH_FILE_EXT, ASTRO_GENERATOR, ASTRO_ERROR_HEADER, DEFAULT_404_COMPONENT, REDIRECT_STATUS_CODES, REROUTABLE_STATUS_CODES, STATUS_CODE_PAGES, clientAddressSymbol, originPathnameSymbol, fetchStateSymbol, responseSentSymbol, e, t, n, r$1, i, a, o, s, ROUTE404_RE, ROUTE500_RE, ROUTE3XX_RE, RedirectComponentInstance, RedirectSinglePageBuiltModule, URL_PARSE_BASE, ESCAPABLE, HTMLBytes, htmlStringSymbol, HTMLString, markHTMLString, voidElementNames, htmlBooleanAttributes, AMPERSAND_REGEX, DOUBLE_QUOTE_REGEX, STATIC_DIRECTIVES, INVALID_ATTR_NAME_CHAR, ELEMENT_NAME, toIdent, toAttributeString, kebab, toStyleString, ATTRIBUTE_KIND, noop, BufferedRenderer, isNode, isDeno, isWorkerd, astro_island_prebuilt_default, astro_island_prebuilt_dev_default, ISLAND_STYLES, headAndContentSym, RenderInstructionSymbol, HEAD_INSTRUCTION, MAYBE_HEAD_INSTRUCTION, renderTemplateResultSym, markedHtmlParts, RenderTemplateResult, slotString, SlotString, SlotRenderInstance, SERVER_ISLAND_START, internalProps, ServerIslandComponent, renderServerIslandRuntime, SERVER_ISLAND_REPLACER, Fragment, Renderer, encoder, decoder, PROP_TYPE, transitionDirectivesToCopyOnIsland, dictionary, binary, astroComponentInstanceSym, CLIENT_DIRECTIVE_PREFIX, AstroComponentInstance, ClientOnlyPlaceholder$1, TemplateFrame, StreamingRenderState, DOCTYPE_EXP, needsHeadRenderingSymbol, rendererAliases, clientOnlyValues, ASTRO_SLOT_EXP, ASTRO_STATIC_SLOT_EXP, ClientOnlyPlaceholder, hasTriedRenderComponentSymbol, TEMPLATE_ENTER, TEMPLATE_EXIT, BodySizeLimitError, SERVER_ISLAND_COMPONENT, DEFAULT_BODY_SIZE_LIMIT, replace, ca, esca, pe, escape, DEFAULT_404_ROUTE, default404Instance, defaultRoutesMemo, dateTimeFormat, levels, AstroLogger, AstroIntegrationLogger, loggers, resolvedLogger, MultiLevelEncodingError, MAX_DECODE_ITERATIONS, productionEnvironment, environments, VALID_PARAM_TYPES, RouteCache, routeCaches;
var init_sequence_B9v7HEpr = __esm({
  "dist/server/chunks/sequence_B9v7HEpr.mjs"() {
    "use strict";
    ClientAddressNotAvailable = {
      name: "ClientAddressNotAvailable",
      title: "`Astro.clientAddress` is not available in current adapter.",
      message: (adapterName) => `\`Astro.clientAddress\` is not available in the \`${adapterName}\` adapter. File an issue with the adapter to add support.`
    };
    PrerenderClientAddressNotAvailable = {
      name: "PrerenderClientAddressNotAvailable",
      title: "`Astro.clientAddress` cannot be used inside prerendered routes.",
      message: (name) => `\`Astro.clientAddress\` cannot be used inside prerendered route ${name}.`
    };
    StaticClientAddressNotAvailable = {
      name: "StaticClientAddressNotAvailable",
      title: "`Astro.clientAddress` is not available in prerendered pages.",
      message: "`Astro.clientAddress` is only available on pages that are server-rendered.",
      hint: "See https://docs.astro.build/en/guides/on-demand-rendering/ for more information on how to enable SSR."
    };
    NoMatchingStaticPathFound = {
      name: "NoMatchingStaticPathFound",
      title: "No static path found for requested path.",
      message: (pathName) => `A \`getStaticPaths()\` route pattern was matched, but no matching static path was found for requested path \`${pathName}\`.`,
      hint: (possibleRoutes) => `Possible dynamic routes being matched: ${possibleRoutes.join(", ")}.`
    };
    OnlyResponseCanBeReturned = {
      name: "OnlyResponseCanBeReturned",
      title: "Invalid type returned by Astro page.",
      message: (route, returnedValue) => `Route \`${route ? route : ""}\` returned a \`${returnedValue}\`. Only a [Response](https://developer.mozilla.org/en-US/docs/Web/API/Response) can be returned from Astro files.`,
      hint: "See https://docs.astro.build/en/guides/on-demand-rendering/#response for more information."
    };
    MissingMediaQueryDirective = {
      name: "MissingMediaQueryDirective",
      title: "Missing value for `client:media` directive.",
      message: 'Media query not provided for `client:media` directive. A media query similar to `client:media="(max-width: 600px)"` must be provided.'
    };
    NoMatchingRenderer = {
      name: "NoMatchingRenderer",
      title: "No matching renderer found.",
      message: (componentName, componentExtension, plural, validRenderersCount) => `Unable to render \`${componentName}\`.

${validRenderersCount > 0 ? `There ${plural ? "are" : "is"} ${validRenderersCount} renderer${plural ? "s" : ""} configured in your \`astro.config.mjs\` file,
but ${plural ? "none were" : "it was not"} able to server-side render \`${componentName}\`.` : `No valid renderer was found ${componentExtension ? `for the \`.${componentExtension}\` file extension.` : `for this file extension.`}`}`,
      hint: (probableRenderers) => `Did you mean to enable the ${probableRenderers} integration?

See https://docs.astro.build/en/guides/framework-components/ for more information on how to install and configure integrations.`
    };
    NoClientOnlyHint = {
      name: "NoClientOnlyHint",
      title: "Missing hint on client:only directive.",
      message: (componentName) => `Unable to render \`${componentName}\`. When using the \`client:only\` hydration strategy, Astro needs a hint to use the correct renderer.`,
      hint: (probableRenderers) => `Did you mean to pass \`client:only="${probableRenderers}"\`? See https://docs.astro.build/en/reference/directives-reference/#clientonly for more information on \`client:only\`.`
    };
    InvalidGetStaticPathsEntry = {
      name: "InvalidGetStaticPathsEntry",
      title: "Invalid entry inside `getStaticPaths()`'s return value.",
      message: (entryType) => `Invalid entry returned by \`getStaticPaths()\`. Expected an object, got \`${entryType}\`.`,
      hint: "If you're using a `.map` call, you might be looking for `.flatMap()` instead. See https://docs.astro.build/en/reference/routing-reference/#getstaticpaths for more information on `getStaticPaths()`."
    };
    InvalidGetStaticPathsReturn = {
      name: "InvalidGetStaticPathsReturn",
      title: "Invalid value returned by `getStaticPaths()`.",
      message: (returnType) => `Invalid type returned by \`getStaticPaths()\`. Expected an \`array\`, got \`${returnType}\`.`,
      hint: "See https://docs.astro.build/en/reference/routing-reference/#getstaticpaths for more information on `getStaticPaths()`."
    };
    GetStaticPathsExpectedParams = {
      name: "GetStaticPathsExpectedParams",
      title: "Missing params property on `getStaticPaths()` route.",
      message: "Missing or empty required `params` property on `getStaticPaths()` route.",
      hint: "See https://docs.astro.build/en/reference/routing-reference/#getstaticpaths for more information on `getStaticPaths()`."
    };
    GetStaticPathsInvalidRouteParam = {
      name: "GetStaticPathsInvalidRouteParam",
      title: "Invalid route parameter returned by `getStaticPaths()`.",
      message: (key, value, valueType) => `Invalid \`getStaticPaths()\` route parameter for \`${key}\`. Expected a string or undefined, received \`${valueType}\` (\`${value}\`).`,
      hint: "See https://docs.astro.build/en/reference/routing-reference/#getstaticpaths for more information on `getStaticPaths()`."
    };
    GetStaticPathsRequired = {
      name: "GetStaticPathsRequired",
      title: "`getStaticPaths()` function required for dynamic routes.",
      message: "`getStaticPaths()` function is required for dynamic routes. Make sure that you `export` a `getStaticPaths()` function from your dynamic route.",
      hint: `See https://docs.astro.build/en/guides/routing/#dynamic-routes for more information on dynamic routes.

	If you meant for this route to be server-rendered, set \`export const prerender = false;\` in the page.`
    };
    ReservedSlotName = {
      name: "ReservedSlotName",
      title: "Invalid slot name.",
      message: (slotName2) => `Unable to create a slot named \`${slotName2}\`. \`${slotName2}\` is a reserved slot name. Please update the name of this slot.`
    };
    NoMatchingImport = {
      name: "NoMatchingImport",
      title: "No import found for component.",
      message: (componentName) => `Could not render \`${componentName}\`. No matching import has been found for \`${componentName}\`.`,
      hint: "Please make sure the component is properly imported."
    };
    InvalidComponentArgs = {
      name: "InvalidComponentArgs",
      title: "Invalid component arguments.",
      message: (name) => `Invalid arguments passed to${name ? ` <${name}>` : ""} component.`,
      hint: "Astro components cannot be rendered directly via function call, such as `Component()` or `{items.map(Component)}`."
    };
    PageNumberParamNotFound = {
      name: "PageNumberParamNotFound",
      title: "Page number param not found.",
      message: (paramName) => `[paginate()] page number param \`${paramName}\` not found in your filepath.`,
      hint: "Rename your file to `[page].astro` or `[...page].astro`."
    };
    InvalidImageService = {
      name: "InvalidImageService",
      title: "Error while loading image service.",
      message: "There was an error loading the configured image service. Please see the stack trace for more information."
    };
    MissingImageDimension = {
      name: "MissingImageDimension",
      title: "Missing image dimensions.",
      message: (missingDimension, imageURL) => `Missing ${missingDimension === "both" ? "width and height attributes" : `${missingDimension} attribute`} for ${imageURL}. When using remote images, both dimensions are required in order to avoid CLS.`,
      hint: "If your image is inside your `src` folder, you probably meant to import it instead. See [the Imports guide for more information](https://docs.astro.build/en/guides/imports/#other-assets). You can also use `inferSize={true}` for remote images to get the original dimensions."
    };
    FailedToFetchRemoteImageDimensions = {
      name: "FailedToFetchRemoteImageDimensions",
      title: "Failed to retrieve remote image dimensions.",
      message: (imageURL) => `Failed to get the dimensions for ${imageURL}.`,
      hint: "Verify your remote image URL is accurate, and that you are not using `inferSize` with a file located in your `public/` folder."
    };
    RemoteImageNotAllowed = {
      name: "RemoteImageNotAllowed",
      title: "Remote image is not allowed.",
      message: (imageURL) => `Remote image ${imageURL} is not allowed by your image configuration.`,
      hint: "Update `image.domains` or `image.remotePatterns`, or remove `inferSize` for this image."
    };
    UnsupportedImageFormat = {
      name: "UnsupportedImageFormat",
      title: "Unsupported image format.",
      message: (format, imagePath, supportedFormats) => `Received unsupported format \`${format}\` from \`${imagePath}\`. Currently only ${supportedFormats.join(", ")} are supported by our image services.`,
      hint: "Using an `img` tag directly instead of the `Image` component might be what you're looking for."
    };
    UnsupportedImageConversion = {
      name: "UnsupportedImageConversion",
      title: "Unsupported image conversion.",
      message: "Converting between vector (such as SVGs) and raster (such as PNGs and JPEGs) images is not currently supported."
    };
    PrerenderDynamicEndpointPathCollide = {
      name: "PrerenderDynamicEndpointPathCollide",
      title: "Prerendered dynamic endpoint has path collision.",
      message: (pathname) => `Could not render \`${pathname}\` with an \`undefined\` param as the generated path will collide during prerendering. Prevent passing \`undefined\` as \`params\` for the endpoint's \`getStaticPaths()\` function, or add an additional extension to the endpoint's filename.`,
      hint: (filename) => `Rename \`${filename}\` to \`${filename.replace(/\.(?:js|ts)/, (m4) => `.json` + m4)}\``
    };
    ExpectedImage = {
      name: "ExpectedImage",
      title: "Expected src to be an image.",
      message: (src, typeofOptions, fullOptions) => `Expected \`src\` property for \`getImage\` or \`<Image />\` to be either an ESM imported image or a string with the path of a remote image. Received \`${src}\` (type: \`${typeofOptions}\`).

Full serialized options received: \`${fullOptions}\`.`,
      hint: "This error can often happen because of a wrong path. Make sure the path to your image is correct. If you're passing an async function, make sure to call and await it."
    };
    IncompatibleDescriptorOptions = {
      name: "IncompatibleDescriptorOptions",
      title: "Cannot set both `densities` and `widths`.",
      message: "Only one of `densities` or `widths` can be specified. In most cases, you'll probably want to use only `widths` if you require specific widths.",
      hint: "Those attributes are used to construct a `srcset` attribute, which cannot have both `x` and `w` descriptors."
    };
    NoImageMetadata = {
      name: "NoImageMetadata",
      title: "Could not process image metadata.",
      message: (imagePath) => `Could not process image metadata${imagePath ? ` for \`${imagePath}\`` : ""}.`,
      hint: "This is often caused by a corrupted or malformed image. Re-exporting the image from your image editor may fix this issue."
    };
    ResponseSentError = {
      name: "ResponseSentError",
      title: "Unable to set response.",
      message: "The response has already been sent to the browser and cannot be altered."
    };
    MiddlewareNoDataOrNextCalled = {
      name: "MiddlewareNoDataOrNextCalled",
      title: "The middleware didn't return a `Response`.",
      message: "Make sure your middleware returns a `Response` object, either directly or by returning the `Response` from calling the `next` function."
    };
    MiddlewareNotAResponse = {
      name: "MiddlewareNotAResponse",
      title: "The middleware returned something that is not a `Response` object.",
      message: "Any data returned from middleware must be a valid `Response` object."
    };
    EndpointDidNotReturnAResponse = {
      name: "EndpointDidNotReturnAResponse",
      title: "The endpoint did not return a `Response`.",
      message: "An endpoint must return either a `Response`, or a `Promise` that resolves with a `Response`."
    };
    LocalsNotAnObject = {
      name: "LocalsNotAnObject",
      title: "Value assigned to `locals` is not accepted.",
      message: "`locals` can only be assigned to an object. Other values like numbers, strings, etc. are not accepted.",
      hint: "If you tried to remove some information from the `locals` object, try to use `delete` or set the property to `undefined`."
    };
    LocalsReassigned = {
      name: "LocalsReassigned",
      title: "`locals` must not be reassigned.",
      message: "`locals` cannot be assigned directly.",
      hint: "Set a `locals` property instead."
    };
    AstroResponseHeadersReassigned = {
      name: "AstroResponseHeadersReassigned",
      title: "`Astro.response.headers` must not be reassigned.",
      message: "Individual headers can be added to and removed from `Astro.response.headers`, but it must not be replaced with another instance of `Headers` altogether.",
      hint: "Consider using `Astro.response.headers.add()`, and `Astro.response.headers.delete()`."
    };
    LocalImageUsedWrongly = {
      name: "LocalImageUsedWrongly",
      title: "Local images must be imported.",
      message: (imageFilePath) => `\`Image\`'s and \`getImage\`'s \`src\` parameter must be an imported image or a URL, it cannot be a string filepath. Received \`${imageFilePath}\`.`,
      hint: "If you want to use an image from your `src` folder, you need to either import it or if the image is coming from a content collection, use the [image() schema helper](https://docs.astro.build/en/guides/images/#images-in-content-collections). See https://docs.astro.build/en/reference/modules/astro-assets/#src-required for more information on the `src` property."
    };
    RewriteWithBodyUsed = {
      name: "RewriteWithBodyUsed",
      title: "Cannot use `Astro.rewrite()` after the request body has been read.",
      message: "`Astro.rewrite()` cannot be used if the request body has already been read. If you need to read the body, first clone the request.",
      hint: "Read the body from `Astro.request.clone()` instead of `Astro.request`, so the original request can still be rewritten."
    };
    ForbiddenRewrite = {
      name: "ForbiddenRewrite",
      title: "Forbidden rewrite to a static route.",
      message: (from, to, component) => `You tried to rewrite the on-demand route '${from}' with the static route '${to}', when using the 'server' output. 

The static route '${to}' is rendered by the component
'${component}', which is marked as prerendered. This is a forbidden operation because during the build, the component '${component}' is compiled to an
HTML file, which can't be retrieved at runtime by Astro.`,
      hint: (component) => `Add \`export const prerender = false\` to the component '${component}', or use \`Astro.redirect()\`.`
    };
    MissingGetFontFileRequestUrl = {
      name: "MissingGetFontFileRequestUrl",
      title: "`experimental_getFontFileURL()` requires the request URL with on-demand rendering.",
      hint: "Pass the request URL as the 2nd argument, for example `Astro.url`."
    };
    UnavailableAstroGlobal = {
      name: "UnavailableAstroGlobal",
      title: "Unavailable Astro global in `getStaticPaths()`.",
      message: (name) => `The Astro global is not available in this scope. Please remove \`Astro.${name}\` from your \`getStaticPaths()\` function.`
    };
    NoManifestAvailable = {
      name: "NoManifestAvailable",
      title: "No manifest available.",
      message: "`new FetchState(request)` was called outside of an Astro server, so no manifest is available.",
      hint: "Make sure this code runs as part of your Astro app, such as its fetch entrypoint. If this error occurred inside an Astro-built server, please open an issue at https://github.com/withastro/astro/issues."
    };
    ActionsReturnedInvalidDataError = {
      name: "ActionsReturnedInvalidDataError",
      title: "Action handler returned invalid data.",
      message: (error2) => `Action handler returned invalid data. Handlers should return serializable data types like objects, arrays, strings, and numbers. Parse error: ${error2}`,
      hint: "See the devalue library for all supported types: https://github.com/rich-harris/devalue"
    };
    ActionNotFoundError = {
      name: "ActionNotFoundError",
      title: "Action not found.",
      message: (actionName) => `The server received a request for an action named \`${actionName}\` but could not find a match. If you renamed an action, check that you've updated your \`actions/index\` file and your calling code to match.`,
      hint: "You can run `astro check` to detect type errors caused by mismatched action names."
    };
    CacheNotEnabled = {
      name: "CacheNotEnabled",
      title: "Cache is not enabled.",
      message: "`Astro.cache` is not available because the cache feature is not enabled. To use caching, configure a cache provider in your Astro config under `cache`.",
      hint: 'Use an adapter that provides a default cache provider, or set one explicitly: `cache: { provider: "..." }`. See https://docs.astro.build/en/guides/caching/.'
    };
    AstroError = class extends Error {
      loc;
      title;
      hint;
      frame;
      type = "AstroError";
      constructor(props, options) {
        const { name, title, message, stack, location, hint, frame } = props;
        super(message, options);
        this.title = title;
        this.name = name;
        if (message) this.message = message;
        this.stack = stack ? stack : this.stack;
        this.loc = location;
        this.hint = hint;
        this.frame = frame;
      }
      setLocation(location) {
        this.loc = location;
      }
      setName(name) {
        this.name = name;
      }
      setMessage(message) {
        this.message = message;
      }
      setHint(hint) {
        this.hint = hint;
      }
      setFrame(source, location) {
        this.frame = codeFrame(source, location);
      }
      static is(err) {
        return err?.type === "AstroError";
      }
    };
    alphabetUpperCase = "0123456789ABCDEF";
    decodeMap = {
      "0": 0,
      "1": 1,
      "2": 2,
      "3": 3,
      "4": 4,
      "5": 5,
      "6": 6,
      "7": 7,
      "8": 8,
      "9": 9,
      a: 10,
      A: 10,
      b: 11,
      B: 11,
      c: 12,
      C: 12,
      d: 13,
      D: 13,
      e: 14,
      E: 14,
      f: 15,
      F: 15
    };
    (function(EncodingPadding2) {
      EncodingPadding2[EncodingPadding2["Include"] = 0] = "Include";
      EncodingPadding2[EncodingPadding2["None"] = 1] = "None";
    })(EncodingPadding$1 || (EncodingPadding$1 = {}));
    (function(DecodingPadding2) {
      DecodingPadding2[DecodingPadding2["Required"] = 0] = "Required";
      DecodingPadding2[DecodingPadding2["Ignore"] = 1] = "Ignore";
    })(DecodingPadding$1 || (DecodingPadding$1 = {}));
    base64Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    (function(EncodingPadding2) {
      EncodingPadding2[EncodingPadding2["Include"] = 0] = "Include";
      EncodingPadding2[EncodingPadding2["None"] = 1] = "None";
    })(EncodingPadding || (EncodingPadding = {}));
    (function(DecodingPadding2) {
      DecodingPadding2[DecodingPadding2["Required"] = 0] = "Required";
      DecodingPadding2[DecodingPadding2["Ignore"] = 1] = "Ignore";
    })(DecodingPadding || (DecodingPadding = {}));
    base64DecodeMap = {
      "0": 52,
      "1": 53,
      "2": 54,
      "3": 55,
      "4": 56,
      "5": 57,
      "6": 58,
      "7": 59,
      "8": 60,
      "9": 61,
      A: 0,
      B: 1,
      C: 2,
      D: 3,
      E: 4,
      F: 5,
      G: 6,
      H: 7,
      I: 8,
      J: 9,
      K: 10,
      L: 11,
      M: 12,
      N: 13,
      O: 14,
      P: 15,
      Q: 16,
      R: 17,
      S: 18,
      T: 19,
      U: 20,
      V: 21,
      W: 22,
      X: 23,
      Y: 24,
      Z: 25,
      a: 26,
      b: 27,
      c: 28,
      d: 29,
      e: 30,
      f: 31,
      g: 32,
      h: 33,
      i: 34,
      j: 35,
      k: 36,
      l: 37,
      m: 38,
      n: 39,
      o: 40,
      p: 41,
      q: 42,
      r: 43,
      s: 44,
      t: 45,
      u: 46,
      v: 47,
      w: 48,
      x: 49,
      y: 50,
      z: 51,
      "+": 62,
      "/": 63
    };
    ALGORITHMS = {
      "SHA-256": "sha256-",
      "SHA-384": "sha384-",
      "SHA-512": "sha512-"
    };
    ALGORITHM = "AES-GCM";
    encoder$1 = new TextEncoder();
    decoder$1 = new TextDecoder();
    IV_LENGTH = 24;
    MANY_LEADING_SLASHES = /^\/{2,}/;
    MANY_SLASHES = /\/{2,}/g;
    MANY_TRAILING_SLASHES = /\/{2,}$/g;
    INTERNAL_PREFIXES = /* @__PURE__ */ new Set([
      "/_",
      "/@",
      "/.",
      "//"
    ]);
    JUST_SLASHES = /^\/{2,}$/;
    WITH_FILE_EXT = /\/[^/]+\.\w+$/;
    ASTRO_GENERATOR = `Astro v7.5.2`;
    ASTRO_ERROR_HEADER = "X-Astro-Error";
    DEFAULT_404_COMPONENT = "astro-default-404.astro";
    REDIRECT_STATUS_CODES = [
      301,
      302,
      303,
      307,
      308,
      300,
      304
    ];
    REROUTABLE_STATUS_CODES = [404, 500];
    STATUS_CODE_PAGES = /* @__PURE__ */ new Set([
      "/404",
      "/500",
      "/3xx"
    ]);
    clientAddressSymbol = /* @__PURE__ */ Symbol.for("astro.clientAddress");
    originPathnameSymbol = /* @__PURE__ */ Symbol.for("astro.originPathname");
    fetchStateSymbol = /* @__PURE__ */ Symbol.for("astro.fetchState");
    responseSentSymbol = /* @__PURE__ */ Symbol.for("astro.responseSent");
    e = globalThis.process || {};
    t = e.argv || [];
    n = e.env || {};
    r$1 = !(n.NO_COLOR || t.includes(`--no-color`)) && (!!n.FORCE_COLOR || t.includes(`--color`) || e.platform === `win32` || (e.stdout || {}).isTTY && n.TERM !== `dumb` || !!n.CI);
    i = (e4, t4, n3 = e4) => (r4) => {
      let i5 = `` + r4, o5 = i5.indexOf(t4, e4.length);
      return ~o5 ? e4 + a(i5, t4, n3, o5) + t4 : e4 + i5 + t4;
    };
    a = (e4, t4, n3, r4) => {
      let i5 = ``, a5 = 0;
      do
        i5 += e4.substring(a5, r4) + n3, a5 = r4 + t4.length, r4 = e4.indexOf(t4, a5);
      while (~r4);
      return i5 + e4.substring(a5);
    };
    o = (e4 = r$1) => {
      let t4 = e4 ? i : () => String;
      return {
        isColorSupported: e4,
        reset: t4(`\x1B[0m`, `\x1B[0m`),
        bold: t4(`\x1B[1m`, `\x1B[22m`, `\x1B[22m\x1B[1m`),
        dim: t4(`\x1B[2m`, `\x1B[22m`, `\x1B[22m\x1B[2m`),
        italic: t4(`\x1B[3m`, `\x1B[23m`),
        underline: t4(`\x1B[4m`, `\x1B[24m`),
        inverse: t4(`\x1B[7m`, `\x1B[27m`),
        hidden: t4(`\x1B[8m`, `\x1B[28m`),
        strikethrough: t4(`\x1B[9m`, `\x1B[29m`),
        black: t4(`\x1B[30m`, `\x1B[39m`),
        red: t4(`\x1B[31m`, `\x1B[39m`),
        green: t4(`\x1B[32m`, `\x1B[39m`),
        yellow: t4(`\x1B[33m`, `\x1B[39m`),
        blue: t4(`\x1B[34m`, `\x1B[39m`),
        magenta: t4(`\x1B[35m`, `\x1B[39m`),
        cyan: t4(`\x1B[36m`, `\x1B[39m`),
        white: t4(`\x1B[37m`, `\x1B[39m`),
        gray: t4(`\x1B[90m`, `\x1B[39m`),
        bgBlack: t4(`\x1B[40m`, `\x1B[49m`),
        bgRed: t4(`\x1B[41m`, `\x1B[49m`),
        bgGreen: t4(`\x1B[42m`, `\x1B[49m`),
        bgYellow: t4(`\x1B[43m`, `\x1B[49m`),
        bgBlue: t4(`\x1B[44m`, `\x1B[49m`),
        bgMagenta: t4(`\x1B[45m`, `\x1B[49m`),
        bgCyan: t4(`\x1B[46m`, `\x1B[49m`),
        bgWhite: t4(`\x1B[47m`, `\x1B[49m`),
        blackBright: t4(`\x1B[90m`, `\x1B[39m`),
        redBright: t4(`\x1B[91m`, `\x1B[39m`),
        greenBright: t4(`\x1B[92m`, `\x1B[39m`),
        yellowBright: t4(`\x1B[93m`, `\x1B[39m`),
        blueBright: t4(`\x1B[94m`, `\x1B[39m`),
        magentaBright: t4(`\x1B[95m`, `\x1B[39m`),
        cyanBright: t4(`\x1B[96m`, `\x1B[39m`),
        whiteBright: t4(`\x1B[97m`, `\x1B[39m`),
        bgBlackBright: t4(`\x1B[100m`, `\x1B[49m`),
        bgRedBright: t4(`\x1B[101m`, `\x1B[49m`),
        bgGreenBright: t4(`\x1B[102m`, `\x1B[49m`),
        bgYellowBright: t4(`\x1B[103m`, `\x1B[49m`),
        bgBlueBright: t4(`\x1B[104m`, `\x1B[49m`),
        bgMagentaBright: t4(`\x1B[105m`, `\x1B[49m`),
        bgCyanBright: t4(`\x1B[106m`, `\x1B[49m`),
        bgWhiteBright: t4(`\x1B[107m`, `\x1B[49m`)
      };
    };
    s = o();
    ROUTE404_RE = /^\/404\/?$/;
    ROUTE500_RE = /^\/500\/?$/;
    ROUTE3XX_RE = /^\/3xx\/?$/;
    RedirectComponentInstance = { default() {
      return new Response(null, { status: 301 });
    } };
    RedirectSinglePageBuiltModule = {
      page: () => Promise.resolve(RedirectComponentInstance),
      onRequest: (_4, next) => next()
    };
    URL_PARSE_BASE = "https://astro.build";
    ESCAPABLE = /[&<>'"]/g;
    HTMLBytes = class extends Uint8Array {
    };
    Object.defineProperty(HTMLBytes.prototype, Symbol.toStringTag, { get() {
      return "HTMLBytes";
    } });
    htmlStringSymbol = /* @__PURE__ */ Symbol.for("astro:html-string");
    HTMLString = class extends String {
    };
    Object.defineProperty(HTMLString.prototype, htmlStringSymbol, { value: true });
    markHTMLString = (value) => {
      if (isHTMLString(value)) return value;
      if (typeof value === "string") return new HTMLString(value);
      return value;
    };
    voidElementNames = /^(area|base|br|col|command|embed|hr|img|input|keygen|link|meta|param|source|track|wbr)$/i;
    htmlBooleanAttributes = /^(?:allowfullscreen|async|autofocus|autoplay|checked|controls|default|defer|disabled|disablepictureinpicture|disableremoteplayback|formnovalidate|inert|loop|muted|nomodule|novalidate|open|playsinline|readonly|required|reversed|scoped|seamless|selected|itemscope)$/i;
    AMPERSAND_REGEX = /&/g;
    DOUBLE_QUOTE_REGEX = /"/g;
    STATIC_DIRECTIVES = /* @__PURE__ */ new Set(["set:html", "set:text"]);
    INVALID_ATTR_NAME_CHAR = /[\s"'>/=]/;
    ELEMENT_NAME = /^[a-zA-Z][\w\-.:\u00B7\u00C0-\u{EFFFF}]*/u;
    toIdent = (k4) => k4.trim().replace(/(?!^)\b\w|\s+|\W+/g, (match, index) => {
      if (/\W/.test(match)) return "";
      return index === 0 ? match : match.toUpperCase();
    });
    toAttributeString = (value, shouldEscape = true) => {
      if (!shouldEscape) return value;
      const str = String(value);
      if (!str.includes("&") && !str.includes('"')) return str;
      return str.replace(AMPERSAND_REGEX, "&amp;").replace(DOUBLE_QUOTE_REGEX, "&quot;");
    };
    kebab = (k4) => k4.toLowerCase() === k4 ? k4 : k4.replace(/[A-Z]/g, (match) => `-${match.toLowerCase()}`);
    toStyleString = (obj) => {
      let output = "";
      for (const key of Object.keys(obj)) {
        const value = obj[key];
        if (!(typeof value === "string" && value.trim() || typeof value === "number")) continue;
        if (output) output += ";";
        output += key[0] !== "-" && key[1] !== "-" ? `${kebab(key)}:${value}` : `${key}:${value}`;
      }
      return output;
    };
    ATTRIBUTE_KIND = {
      ORDINARY: 0,
      INVALID_NAME: 1,
      STATIC_DIRECTIVE: 2,
      CLASS_LIST: 3,
      STYLE: 4,
      CLASS_NAME: 5,
      BOOLEAN: 6,
      BOOLEAN_IF_BOOLEAN: 7
    };
    noop = () => {
    };
    BufferedRenderer = class {
      chunks = [];
      renderPromise;
      destination;
      /**
      * Determines whether buffer has been flushed
      * to the final destination.
      */
      flushed = false;
      constructor(destination, renderFunction) {
        this.destination = destination;
        this.renderPromise = renderFunction(this);
        if (isPromise(this.renderPromise)) Promise.resolve(this.renderPromise).catch(noop);
      }
      write(chunk) {
        if (this.flushed) this.destination.write(chunk);
        else this.chunks.push(chunk);
      }
      flush() {
        if (this.flushed) throw new Error("The render buffer has already been flushed.");
        this.flushed = true;
        for (const chunk of this.chunks) this.destination.write(chunk);
        return this.renderPromise;
      }
    };
    isNode = typeof process !== "undefined" && Object.prototype.toString.call(process) === "[object process]";
    isDeno = typeof Deno !== "undefined";
    isWorkerd = typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
    astro_island_prebuilt_default = `(function(){function e(t){"@babel/helpers - typeof";return e=typeof Symbol==\`function\`&&typeof Symbol.iterator==\`symbol\`?function(e){return typeof e}:function(e){return e&&typeof Symbol==\`function\`&&e.constructor===Symbol&&e!==Symbol.prototype?\`symbol\`:typeof e},e(t)}function t(t,n){if(e(t)!=\`object\`||!t)return t;var r;if(typeof Symbol<\`u\`&&(r=t[Symbol.toPrimitive])!==void 0){var i=r.call(t,n||\`default\`);if(e(i)!=\`object\`)return i;throw TypeError(\`@@toPrimitive must return a primitive value.\`)}return(n===\`string\`?String:Number)(t)}function n(n){var r=t(n,\`string\`);return e(r)==\`symbol\`?r:r+\`\`}function r(e,t,r){return(t=n(t))in e?Object.defineProperty(e,t,{value:r,enumerable:!0,configurable:!0,writable:!0}):e[t]=r,e}let i=/* @__PURE__ */ new Set([\`__proto__\`,\`constructor\`,\`prototype\`]);{let e={0:e=>a(e),1:e=>n(e),2:e=>new RegExp(e),3:e=>new Date(e),4:e=>new Map(n(e)),5:e=>new Set(n(e)),6:e=>BigInt(e),7:e=>new URL(e),8:e=>new Uint8Array(e),9:e=>new Uint16Array(e),10:e=>new Uint32Array(e),11:e=>1/0*e},t=t=>{let[n,r]=t;return n in e?e[n](r):void 0},n=e=>e.map(t),a=e=>typeof e!=\`object\`||!e?e:Object.fromEntries(Object.entries(e).map(([e,n])=>[e,t(n)]));class o extends HTMLElement{constructor(...e){super(...e),r(this,\`Component\`,void 0),r(this,\`hydrator\`,void 0),r(this,\`hydrate\`,async()=>{var e;if(!this.hydrator||!this.isConnected)return;let t=(e=this.parentElement)==null?void 0:e.closest(\`astro-island[ssr]\`);if(t){t.addEventListener(\`astro:hydrate\`,this.hydrate,{once:!0});return}let n=this.querySelectorAll(\`astro-slot\`),r={},i=this.querySelectorAll(\`template[data-astro-template]\`);for(let e of i){let t=e.closest(this.tagName);t!=null&&t.isSameNode(this)&&(r[e.getAttribute(\`data-astro-template\`)||\`default\`]=e.innerHTML,e.remove())}for(let e of n){let t=e.closest(this.tagName);t!=null&&t.isSameNode(this)&&(r[e.getAttribute(\`name\`)||\`default\`]=e.innerHTML)}let o;try{o=this.hasAttribute(\`props\`)?a(JSON.parse(this.getAttribute(\`props\`))):{}}catch(e){let t=this.getAttribute(\`component-url\`)||\`<unknown>\`,n=this.getAttribute(\`component-export\`);throw n&&(t+=\` (export \${n})\`),console.error(\`[hydrate] Error parsing props for component \${t}\`,this.getAttribute(\`props\`),e),e}await this.hydrator(this)(this.Component,o,r,{client:this.getAttribute(\`client\`)}),this.removeAttribute(\`ssr\`),this.dispatchEvent(new CustomEvent(\`astro:hydrate\`))}),r(this,\`unmount\`,()=>{this.isConnected||this.dispatchEvent(new CustomEvent(\`astro:unmount\`))})}disconnectedCallback(){document.removeEventListener(\`astro:after-swap\`,this.unmount),document.addEventListener(\`astro:after-swap\`,this.unmount,{once:!0})}connectedCallback(){if(!this.hasAttribute(\`await-children\`)||document.readyState===\`interactive\`||document.readyState===\`complete\`)this.childrenConnectedCallback();else{let e=()=>{document.removeEventListener(\`DOMContentLoaded\`,e),t.disconnect(),this.childrenConnectedCallback()},t=new MutationObserver(()=>{var t;((t=this.lastChild)==null?void 0:t.nodeType)===Node.COMMENT_NODE&&this.lastChild.nodeValue===\`astro:end\`&&(this.lastChild.remove(),e())});t.observe(this,{childList:!0}),document.addEventListener(\`DOMContentLoaded\`,e)}}async childrenConnectedCallback(){let e=this.getAttribute(\`before-hydration-url\`);e&&await import(e),this.start()}getRetryImportUrl(e){let t=new URL(e,document.baseURI);return t.searchParams.set(\`astro-retry\`,Date.now().toString()),t.toString()}async importWithRetry(e){try{return await import(e)}catch(t){return await new Promise(e=>setTimeout(e,1e3)),import(this.getRetryImportUrl(e))}}handleHydrationError(e){let t=this.getAttribute(\`component-url\`),n=new CustomEvent(\`astro:hydration-error\`,{cancelable:!0,bubbles:!0,composed:!0,detail:{error:e,componentUrl:t}});this.dispatchEvent(n)&&console.error(\`[astro-island] Error hydrating \${t}\`,e)}async start(){let e=JSON.parse(this.getAttribute(\`opts\`)),t=this.getAttribute(\`client\`);if(Astro[t]===void 0)window.addEventListener(\`astro:\${t}\`,()=>this.start(),{once:!0});else try{await Astro[t](async()=>{let e=this.getAttribute(\`renderer-url\`);try{let[t,{default:n}]=await Promise.all([this.importWithRetry(this.getAttribute(\`component-url\`)),e?this.importWithRetry(e):Promise.resolve({default:()=>()=>{}})]),r=this.getAttribute(\`component-export\`)||\`default\`;if(r.includes(\`.\`)){this.Component=t;for(let e of r.split(\`.\`)){if(i.has(e)||!this.Component||typeof this.Component!=\`object\`&&typeof this.Component!=\`function\`||!Object.hasOwn(this.Component,e))throw Error(\`Invalid component export path: \${r}\`);this.Component=this.Component[e]}}else{if(i.has(r))throw Error(\`Invalid component export path: \${r}\`);this.Component=t[r]}return this.hydrator=n,this.hydrate}catch(e){return this.handleHydrationError(e),()=>{}}},e,this)}catch(e){this.handleHydrationError(e)}}attributeChangedCallback(){this.hydrate()}}r(o,\`observedAttributes\`,[\`props\`]),customElements.get(\`astro-island\`)||customElements.define(\`astro-island\`,o)}})();`;
    astro_island_prebuilt_dev_default = `(function(){function e(t){"@babel/helpers - typeof";return e=typeof Symbol==\`function\`&&typeof Symbol.iterator==\`symbol\`?function(e){return typeof e}:function(e){return e&&typeof Symbol==\`function\`&&e.constructor===Symbol&&e!==Symbol.prototype?\`symbol\`:typeof e},e(t)}function t(t,n){if(e(t)!=\`object\`||!t)return t;var r;if(typeof Symbol<\`u\`&&(r=t[Symbol.toPrimitive])!==void 0){var i=r.call(t,n||\`default\`);if(e(i)!=\`object\`)return i;throw TypeError(\`@@toPrimitive must return a primitive value.\`)}return(n===\`string\`?String:Number)(t)}function n(n){var r=t(n,\`string\`);return e(r)==\`symbol\`?r:r+\`\`}function r(e,t,r){return(t=n(t))in e?Object.defineProperty(e,t,{value:r,enumerable:!0,configurable:!0,writable:!0}):e[t]=r,e}let i=/* @__PURE__ */ new Set([\`__proto__\`,\`constructor\`,\`prototype\`]);{let e={0:e=>a(e),1:e=>n(e),2:e=>new RegExp(e),3:e=>new Date(e),4:e=>new Map(n(e)),5:e=>new Set(n(e)),6:e=>BigInt(e),7:e=>new URL(e),8:e=>new Uint8Array(e),9:e=>new Uint16Array(e),10:e=>new Uint32Array(e),11:e=>1/0*e},t=t=>{let[n,r]=t;return n in e?e[n](r):void 0},n=e=>e.map(t),a=e=>typeof e!=\`object\`||!e?e:Object.fromEntries(Object.entries(e).map(([e,n])=>[e,t(n)]));class o extends HTMLElement{constructor(...e){super(...e),r(this,\`Component\`,void 0),r(this,\`hydrator\`,void 0),r(this,\`hydrate\`,async()=>{var e;if(!this.hydrator||!this.isConnected)return;let t=(e=this.parentElement)==null?void 0:e.closest(\`astro-island[ssr]\`);if(t){t.addEventListener(\`astro:hydrate\`,this.hydrate,{once:!0});return}let n=this.querySelectorAll(\`astro-slot\`),r={},i=this.querySelectorAll(\`template[data-astro-template]\`);for(let e of i){let t=e.closest(this.tagName);t!=null&&t.isSameNode(this)&&(r[e.getAttribute(\`data-astro-template\`)||\`default\`]=e.innerHTML,e.remove())}for(let e of n){let t=e.closest(this.tagName);t!=null&&t.isSameNode(this)&&(r[e.getAttribute(\`name\`)||\`default\`]=e.innerHTML)}let o;try{o=this.hasAttribute(\`props\`)?a(JSON.parse(this.getAttribute(\`props\`))):{}}catch(e){let t=this.getAttribute(\`component-url\`)||\`<unknown>\`,n=this.getAttribute(\`component-export\`);throw n&&(t+=\` (export \${n})\`),console.error(\`[hydrate] Error parsing props for component \${t}\`,this.getAttribute(\`props\`),e),e}let s,c=this.hydrator(this);s=performance.now(),await c(this.Component,o,r,{client:this.getAttribute(\`client\`)}),s&&this.setAttribute(\`client-render-time\`,(performance.now()-s).toString()),this.removeAttribute(\`ssr\`),this.dispatchEvent(new CustomEvent(\`astro:hydrate\`))}),r(this,\`unmount\`,()=>{this.isConnected||this.dispatchEvent(new CustomEvent(\`astro:unmount\`))})}disconnectedCallback(){document.removeEventListener(\`astro:after-swap\`,this.unmount),document.addEventListener(\`astro:after-swap\`,this.unmount,{once:!0})}connectedCallback(){if(!this.hasAttribute(\`await-children\`)||document.readyState===\`interactive\`||document.readyState===\`complete\`)this.childrenConnectedCallback();else{let e=()=>{document.removeEventListener(\`DOMContentLoaded\`,e),t.disconnect(),this.childrenConnectedCallback()},t=new MutationObserver(()=>{var t;((t=this.lastChild)==null?void 0:t.nodeType)===Node.COMMENT_NODE&&this.lastChild.nodeValue===\`astro:end\`&&(this.lastChild.remove(),e())});t.observe(this,{childList:!0}),document.addEventListener(\`DOMContentLoaded\`,e)}}async childrenConnectedCallback(){let e=this.getAttribute(\`before-hydration-url\`);e&&await import(e),this.start()}getRetryImportUrl(e){let t=new URL(e,document.baseURI);return t.searchParams.set(\`astro-retry\`,Date.now().toString()),t.toString()}async importWithRetry(e){try{return await import(e)}catch(t){return await new Promise(e=>setTimeout(e,1e3)),import(this.getRetryImportUrl(e))}}handleHydrationError(e){let t=this.getAttribute(\`component-url\`),n=new CustomEvent(\`astro:hydration-error\`,{cancelable:!0,bubbles:!0,composed:!0,detail:{error:e,componentUrl:t}});this.dispatchEvent(n)&&console.error(\`[astro-island] Error hydrating \${t}\`,e)}async start(){let e=JSON.parse(this.getAttribute(\`opts\`)),t=this.getAttribute(\`client\`);if(Astro[t]===void 0)window.addEventListener(\`astro:\${t}\`,()=>this.start(),{once:!0});else try{await Astro[t](async()=>{let e=this.getAttribute(\`renderer-url\`);try{let[t,{default:n}]=await Promise.all([this.importWithRetry(this.getAttribute(\`component-url\`)),e?this.importWithRetry(e):Promise.resolve({default:()=>()=>{}})]),r=this.getAttribute(\`component-export\`)||\`default\`;if(r.includes(\`.\`)){this.Component=t;for(let e of r.split(\`.\`)){if(i.has(e)||!this.Component||typeof this.Component!=\`object\`&&typeof this.Component!=\`function\`||!Object.hasOwn(this.Component,e))throw Error(\`Invalid component export path: \${r}\`);this.Component=this.Component[e]}}else{if(i.has(r))throw Error(\`Invalid component export path: \${r}\`);this.Component=t[r]}return this.hydrator=n,this.hydrate}catch(e){return this.handleHydrationError(e),()=>{}}},e,this)}catch(e){this.handleHydrationError(e)}}attributeChangedCallback(){this.hydrate()}}r(o,\`observedAttributes\`,[\`props\`]),customElements.get(\`astro-island\`)||customElements.define(\`astro-island\`,o)}})();`;
    ISLAND_STYLES = "astro-island,astro-slot,astro-static-slot{display:contents}";
    headAndContentSym = /* @__PURE__ */ Symbol.for("astro.headAndContent");
    RenderInstructionSymbol = /* @__PURE__ */ Symbol.for("astro:render");
    HEAD_INSTRUCTION = Object.freeze(createRenderInstruction({ type: "head" }));
    MAYBE_HEAD_INSTRUCTION = Object.freeze(createRenderInstruction({ type: "maybe-head" }));
    renderTemplateResultSym = /* @__PURE__ */ Symbol.for("astro.renderTemplateResult");
    markedHtmlParts = /* @__PURE__ */ new WeakMap();
    RenderTemplateResult = class {
      [renderTemplateResultSym] = true;
      htmlParts;
      expressions;
      error;
      wrapped;
      constructor(htmlParts, expressions) {
        this.htmlParts = htmlParts;
        this.error = void 0;
        this.expressions = expressions;
      }
      catchExpressionError(index, expression) {
        if (this.wrapped?.has(index)) return expression;
        const wrapped = Promise.resolve(expression).catch((err) => {
          if (!this.error) {
            this.error = err;
            throw err;
          }
        });
        (this.wrapped ??= /* @__PURE__ */ new Set()).add(index);
        this.expressions[index] = wrapped;
        return wrapped;
      }
      render(destination) {
        const { expressions } = this;
        const htmlParts = markHtmlParts(this.htmlParts);
        for (let i5 = 0; i5 < htmlParts.length; i5++) {
          const html = htmlParts[i5];
          if (html) destination.write(html);
          if (i5 >= expressions.length) break;
          let exp = expressions[i5];
          if (!(exp || exp === 0)) continue;
          if (isPromise(exp)) exp = this.catchExpressionError(i5, exp);
          const result = renderChild(destination, exp);
          if (isPromise(result)) {
            const startIdx = i5 + 1;
            const remaining = expressions.length - startIdx;
            const flushers = new Array(remaining);
            for (let j5 = 0; j5 < remaining; j5++) {
              let rExp = expressions[startIdx + j5];
              if (isPromise(rExp)) rExp = this.catchExpressionError(startIdx + j5, rExp);
              flushers[j5] = createBufferedRenderer(destination, (bufferDestination) => {
                if (rExp || rExp === 0) return renderChild(bufferDestination, rExp);
              });
            }
            return result.then(() => {
              let k4 = 0;
              const iterate = () => {
                while (k4 < flushers.length) {
                  const rHtml = htmlParts[startIdx + k4];
                  if (rHtml) destination.write(rHtml);
                  const flushResult = flushers[k4++].flush();
                  if (isPromise(flushResult)) return flushResult.then(iterate);
                }
                const lastHtml = htmlParts[htmlParts.length - 1];
                if (lastHtml) destination.write(lastHtml);
              };
              return iterate();
            });
          }
        }
      }
    };
    slotString = /* @__PURE__ */ Symbol.for("astro:slot-string");
    SlotString = class extends HTMLString {
      instructions;
      /**
      * The slot's content as an ordered stream. Unlike `instructions` (which holds
      * position-independent instructions like head/hydration content), scripts and
      * the hydration instructions of JSX-rendered components are kept inline here so
      * they render at their original position instead of being hoisted to the start
      * of the slot output.
      */
      chunks;
      [slotString];
      constructor(content, instructions, chunks = []) {
        super(content);
        this.instructions = instructions;
        this.chunks = chunks;
        this[slotString] = true;
      }
    };
    SlotRenderInstance = class {
      result;
      slotted;
      constructor(result, slotted) {
        this.result = result;
        this.slotted = slotted;
      }
      /** Must be called at most once per instance. */
      evaluate() {
        const { slotted } = this;
        return typeof slotted === "function" ? slotted(this.result) : slotted;
      }
      render(destination) {
        return renderChild(destination, this.evaluate());
      }
    };
    SERVER_ISLAND_START = "[if astro]>server-island-start<![endif]";
    internalProps = /* @__PURE__ */ new Set([
      "server:component-path",
      "server:component-export",
      "server:component-directive",
      "server:defer"
    ]);
    ServerIslandComponent = class {
      result;
      props;
      slots;
      displayName;
      hostId;
      islandContent;
      componentPath;
      componentExport;
      componentId;
      initPromise;
      constructor(result, props, slots, displayName2) {
        this.result = result;
        this.props = props;
        this.slots = slots;
        this.displayName = displayName2;
      }
      /**
      * Pre-renders the island slots and records its CSP script hashes. Runs once;
      * later calls (every head-collection pass revisits all propagators) return
      * the first result.
      */
      init() {
        this.initPromise ??= this.initImpl();
        return this.initPromise;
      }
      async initImpl() {
        const content = await this.getIslandContent();
        if (this.result.cspDestination) {
          this.result._metadata.extraScriptHashes.push(await generateCspDigest(SERVER_ISLAND_REPLACER, this.result.cspAlgorithm));
          const contentDigest = await generateCspDigest(content, this.result.cspAlgorithm);
          this.result._metadata.extraScriptHashes.push(contentDigest);
        }
        return createThinHead();
      }
      async render(destination) {
        const hostId = await this.getHostId();
        const islandContent = await this.getIslandContent();
        destination.write(createRenderInstruction({ type: "server-island-runtime" }));
        destination.write(`<!--${SERVER_ISLAND_START}-->`);
        for (const name in this.slots) if (name === "fallback") await renderChild(destination, this.slots.fallback(this.result));
        destination.write(`<script type="module" data-astro-rerun data-island-id="${hostId}">${islandContent}</script>`);
      }
      getComponentPath() {
        if (this.componentPath) return this.componentPath;
        const componentPath = this.props["server:component-path"];
        if (!componentPath) throw new Error(`Could not find server component path`);
        this.componentPath = componentPath;
        return componentPath;
      }
      getComponentExport() {
        if (this.componentExport) return this.componentExport;
        const componentExport = this.props["server:component-export"];
        if (!componentExport) throw new Error(`Could not find server component export`);
        this.componentExport = componentExport;
        return componentExport;
      }
      async getHostId() {
        if (!this.hostId) this.hostId = await crypto.randomUUID();
        return this.hostId;
      }
      async getIslandContent() {
        if (this.islandContent) return this.islandContent;
        const componentPath = this.getComponentPath();
        const componentExport = this.getComponentExport();
        const serverIslandNameMap2 = await this.result.getServerIslandNameMap();
        let componentId = serverIslandNameMap2.get(componentPath);
        if (!componentId) {
          const found = resolvePortableKey((key2) => serverIslandNameMap2.has(key2), componentPath);
          componentId = found === void 0 ? void 0 : serverIslandNameMap2.get(found);
        }
        if (!componentId) throw new Error(`Could not find server component name ${componentPath}`);
        for (const key2 of Object.keys(this.props)) if (internalProps.has(key2)) delete this.props[key2];
        const renderedSlots = {};
        for (const name in this.slots) if (name !== "fallback") {
          const content = await renderSlotToString(this.result, this.slots[name]);
          const slotContent = content;
          let slotHtml = "";
          if (slotContent.chunks?.length) for (const part of slotContent.chunks) slotHtml += typeof part === "string" ? part : part.type === "script" ? part.content : chunkToString(this.result, part);
          else slotHtml = content.toString();
          renderedSlots[name] = slotHtml;
        }
        const key = await this.result.key;
        const componentExportEncrypted = await encryptString(key, componentExport, `export:${componentId}`);
        const propsEncrypted = Object.keys(this.props).length === 0 ? "" : await encryptString(key, JSON.stringify(this.props), `props:${componentId}`);
        const slotsEncrypted = Object.keys(renderedSlots).length === 0 ? "" : await encryptString(key, JSON.stringify(renderedSlots), `slots:${componentId}`);
        const hostId = await this.getHostId();
        let serverIslandUrl = `${this.result.base.replace(/\/$/, "")}${this.result.serverIslandRoutePrefix ?? "/_server-islands/"}${componentId}${this.result.trailingSlash === "always" ? "/" : ""}`;
        const potentialSearchParams = createSearchParams(componentExportEncrypted, propsEncrypted, slotsEncrypted);
        const useGETRequest = isWithinURLLimit(serverIslandUrl, potentialSearchParams);
        if (useGETRequest) {
          serverIslandUrl += "?" + potentialSearchParams.toString();
          this.result._metadata.extraHead.push(markHTMLString(`<link rel="preload" as="fetch" href="${toAttributeString(serverIslandUrl)}" crossorigin="anonymous">`));
        }
        const headersJson = stringifyForScript(this.result.internalFetchHeaders || {});
        const serverIslandUrlJson = stringifyForScript(serverIslandUrl);
        const method = useGETRequest ? `const headers = new Headers(${headersJson});
let response = await fetch(${serverIslandUrlJson}, { headers }).catch(() => {});` : `let data = {
	encryptedComponentExport: ${stringifyForScript(componentExportEncrypted)},
	encryptedProps: ${stringifyForScript(propsEncrypted)},
	encryptedSlots: ${stringifyForScript(slotsEncrypted)},
};
const headers = new Headers({ 'Content-Type': 'application/json', ...${headersJson} });
let response = await fetch(${serverIslandUrlJson}, {
	method: 'POST',
	body: JSON.stringify(data),
	headers,
}).catch(() => {});`;
        this.islandContent = `${method}replaceServerIsland(${stringifyForScript(hostId)}, response);`;
        return this.islandContent;
      }
    };
    renderServerIslandRuntime = () => {
      return `<script>${SERVER_ISLAND_REPLACER}</script>`;
    };
    SERVER_ISLAND_REPLACER = markHTMLString(`async function replaceServerIsland(id, r) {
	let s = document.querySelector(\`script[data-island-id="\${id}"]\`);
	// If there's no matching script, or the request fails then return
	if (!s || !r || r.status !== 200 || r.headers.get('content-type')?.split(';')[0].trim() !== 'text/html') return;
	// Load the HTML before modifying the DOM in case of errors
	let html;
	try {
		html = await r.text();
	} catch {
		return;
	}
	// Remove any placeholder content before the island script
	while (s.previousSibling && s.previousSibling.nodeType !== 8 && s.previousSibling.data !== '${SERVER_ISLAND_START}')
		s.previousSibling.remove();
	s.previousSibling?.remove();
	// Insert the new HTML
	s.before(document.createRange().createContextualFragment(html));
	// Remove the script. Prior to v5.4.2, this was the trick to force rerun of scripts.  Keeping it to minimize change to the existing behavior.
	s.remove();
}`.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("//")).join(" "));
    Fragment = /* @__PURE__ */ Symbol.for("astro:fragment");
    Renderer = /* @__PURE__ */ Symbol.for("astro:renderer");
    encoder = new TextEncoder();
    decoder = new TextDecoder();
    PROP_TYPE = {
      Value: 0,
      JSON: 1,
      RegExp: 2,
      Date: 3,
      Map: 4,
      Set: 5,
      BigInt: 6,
      URL: 7,
      Uint8Array: 8,
      Uint16Array: 9,
      Uint32Array: 10,
      Infinity: 11
    };
    transitionDirectivesToCopyOnIsland = /* @__PURE__ */ new Set([
      "data-astro-transition-scope",
      "data-astro-transition-persist",
      "data-astro-transition-persist-props"
    ]);
    dictionary = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXY";
    binary = 61;
    astroComponentInstanceSym = /* @__PURE__ */ Symbol.for("astro.componentInstance");
    CLIENT_DIRECTIVE_PREFIX = "client:";
    AstroComponentInstance = class {
      [astroComponentInstanceSym] = true;
      result;
      props;
      slotValues;
      factory;
      returnValue;
      constructor(result, props, slots, factory) {
        this.result = result;
        this.props = props;
        this.factory = factory;
        this.slotValues = slots;
        for (const name in slots) {
          if (this.slotValues === slots) this.slotValues = {};
          let didRender = false;
          let value = slots[name](result);
          if (result._metadata.routeHasPropagation && isPromise(value)) result._metadata.pendingSlotEvaluations.push(value);
          this.slotValues[name] = () => {
            if (!didRender) {
              didRender = true;
              return value;
            }
            return slots[name](result);
          };
        }
      }
      init(result) {
        if (this.returnValue !== void 0) return this.returnValue;
        this.returnValue = this.factory(result, this.props, this.slotValues);
        if (isPromise(this.returnValue)) this.returnValue.then((resolved) => {
          this.returnValue = resolved;
        }).catch(() => {
        });
        return this.returnValue;
      }
      render(destination) {
        const returnValue = this.init(this.result);
        if (isPromise(returnValue)) return returnValue.then((x4) => this.renderImpl(destination, x4));
        return this.renderImpl(destination, returnValue);
      }
      renderImpl(destination, returnValue) {
        if (isHeadAndContent(returnValue)) return returnValue.content.render(destination);
        else return renderChild(destination, returnValue);
      }
    };
    ClientOnlyPlaceholder$1 = "astro-client-only";
    TemplateFrame = class {
      /** The RenderTemplateResult this frame walks. */
      templateResult;
      /** Resume position: the next `htmlParts`/`expressions` index to process. */
      cursor;
      constructor(templateResult) {
        this.templateResult = templateResult;
        this.cursor = 0;
      }
      storeCursor(index) {
        this.cursor = index;
      }
    };
    StreamingRenderState = class {
      pendingStaticOutput = "";
      isBuffering = false;
      bufferedStaticOutput = "";
      appendStatic(output) {
        if (!output) return;
        if (this.isBuffering) this.bufferedStaticOutput += output;
        else this.pendingStaticOutput += output;
      }
    };
    DOCTYPE_EXP = /<!doctype html/i;
    needsHeadRenderingSymbol = /* @__PURE__ */ Symbol.for("astro.needsHeadRendering");
    rendererAliases = /* @__PURE__ */ new Map([["solid", "solid-js"]]);
    clientOnlyValues = /* @__PURE__ */ new Set([
      "solid-js",
      "react",
      "preact",
      "vue",
      "svelte"
    ]);
    ASTRO_SLOT_EXP = /<\/?astro-slot\b[^>]*>/g;
    ASTRO_STATIC_SLOT_EXP = /<\/?astro-static-slot\b[^>]*>/g;
    ClientOnlyPlaceholder = "astro-client-only";
    hasTriedRenderComponentSymbol = /* @__PURE__ */ Symbol("hasTriedRenderComponent");
    TEMPLATE_ENTER = Object.freeze(createRenderInstruction({ type: "template-enter" }));
    TEMPLATE_EXIT = Object.freeze(createRenderInstruction({ type: "template-exit" }));
    "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_".split("").reduce((v4, c4) => (v4[c4.charCodeAt(0)] = c4, v4), []);
    "-0123456789_".split("").reduce((v4, c4) => (v4[c4.charCodeAt(0)] = c4, v4), []);
    BodySizeLimitError = class extends Error {
      limit;
      constructor(limit) {
        super(`Request body exceeds the configured limit of ${limit} bytes`);
        this.name = "BodySizeLimitError";
        this.limit = limit;
      }
    };
    SERVER_ISLAND_COMPONENT = "_server-islands.astro";
    DEFAULT_BODY_SIZE_LIMIT = 1048576;
    ({ replace } = "");
    ca = /[&<>'"]/g;
    esca = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "'": "&#39;",
      '"': "&quot;"
    };
    pe = (m4) => esca[m4];
    escape = (es) => replace.call(es, ca, pe);
    DEFAULT_404_ROUTE = {
      component: DEFAULT_404_COMPONENT,
      params: [],
      pattern: /^\/404\/?$/,
      prerender: false,
      pathname: "/404",
      segments: [[{
        content: "404",
        dynamic: false,
        spread: false
      }]],
      type: "page",
      route: "/404",
      fallbackRoutes: [],
      isIndex: false,
      origin: "internal",
      distURL: []
    };
    default404Page.isAstroComponentFactory = true;
    default404Instance = { default: default404Page };
    defaultRoutesMemo = createManifestMemo(createDefaultRoutes);
    dateTimeFormat = new Intl.DateTimeFormat([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false
    });
    levels = {
      debug: 20,
      info: 30,
      warn: 40,
      error: 50,
      silent: 90
    };
    AstroLogger = class {
      options;
      constructor(options) {
        this.options = options;
      }
      info(label, message, newLine = true) {
        info(this.options, label, message, newLine);
      }
      warn(label, message, newLine = true) {
        warn(this.options, label, message, newLine);
      }
      error(label, message, newLine = true) {
        error(this.options, label, message, newLine);
      }
      debug(label, ...messages) {
        debug(label, ...messages);
      }
      level() {
        return this.options.level;
      }
      forkIntegrationLogger(label) {
        return new AstroIntegrationLogger(this.options, label);
      }
      setDestination(destination) {
        this.options.destination = destination;
      }
      /**
      * It calls the `close` function of the provided destination, if it exists.
      */
      close() {
        if (this.options.destination.close) this.options.destination.close();
      }
      /**
      * It calls the `flush` function of the provided destination, if it exists.
      */
      flush() {
        if (this.options.destination.flush) this.options.destination.flush();
      }
    };
    AstroIntegrationLogger = class AstroIntegrationLogger2 {
      options;
      label;
      constructor(logging, label) {
        this.options = logging;
        this.label = label;
      }
      /**
      * Creates a new logger instance with a new label, but the same log options.
      */
      fork(label) {
        return new AstroIntegrationLogger2(this.options, label);
      }
      info(message) {
        info(this.options, this.label, message);
      }
      warn(message) {
        warn(this.options, this.label, message);
      }
      error(message) {
        error(this.options, this.label, message);
      }
      debug(message) {
        debug(this.label, message);
      }
      /**
      * It calls the `flush` function of the provided destination, if it exists.
      */
      flush() {
        if (this.options.destination.flush) this.options.destination.flush();
      }
      /**
      * It calls the `close` function of the provided destination, if it exists.
      */
      close() {
        if (this.options.destination.close) this.options.destination.close();
      }
    };
    loggers = /* @__PURE__ */ new WeakMap();
    resolvedLogger = createAsyncManifestMemo(async (manifest2) => {
      const logger = getLogger(manifest2);
      try {
        const destination = (await manifest2.logger?.())?.default;
        if (destination) logger.setDestination(destination);
      } catch (error2) {
        logger.error("config", "Failed to load the configured logger destination; continuing with the console logger.\n" + (error2 instanceof Error ? error2.stack ?? error2.message : String(error2)));
      }
      return logger;
    });
    MultiLevelEncodingError = class extends Error {
      constructor() {
        super("URL encoding depth exceeded the maximum number of decode iterations");
        this.name = "MultiLevelEncodingError";
      }
    };
    MAX_DECODE_ITERATIONS = 10;
    productionEnvironment = {
      name: "production",
      runtimeMode: "production",
      defaultStreaming: () => true,
      async resolve(manifest2, specifier) {
        if (!(specifier in manifest2.entryModules)) throw new Error(`Unable to resolve [${specifier}]`);
        const bundlePath = manifest2.entryModules[specifier];
        if (bundlePath.startsWith("data:") || bundlePath.length === 0) return bundlePath;
        else return createAssetLink(bundlePath, manifest2.base, manifest2.assetsPrefix);
      },
      async headElements(manifest2, routeData) {
        const { assetsPrefix, base } = manifest2;
        const routeInfo = manifest2.routes.find((route) => route.routeData.route === routeData.route);
        const links = /* @__PURE__ */ new Set();
        const scripts = /* @__PURE__ */ new Set();
        const styles = createStylesheetElementSet(routeInfo?.styles ?? [], base, assetsPrefix);
        for (const script of routeInfo?.scripts ?? []) if ("stage" in script) {
          if (script.stage === "head-inline") scripts.add({
            props: {},
            children: script.children
          });
        } else scripts.add(createModuleScriptElement(script, base, assetsPrefix));
        return {
          links,
          styles,
          scripts
        };
      },
      componentMetadata() {
      },
      getComponentByRoute,
      getModuleForRoute,
      async tryRewrite(manifest2, payload, request) {
        const { newUrl, pathname, routeData } = await findRouteToRewrite({
          payload,
          request,
          routes: manifest2.routes.map((r4) => r4.routeData),
          trailingSlash: manifest2.trailingSlash,
          buildFormat: manifest2.buildFormat,
          base: manifest2.base,
          outDir: manifest2.serverLike ? manifest2.buildClientDir : manifest2.outDir,
          validate: createRewriteRouteValidator(manifest2, getComponentByRoute)
        });
        return {
          newUrl,
          pathname,
          componentInstance: await getComponentByRoute(manifest2, routeData),
          routeData
        };
      },
      getRenderers(manifest2) {
        return manifest2.renderers;
      },
      errorStrategy: "default",
      rendersRedirectPage: () => false,
      injectCspMetaTagsOnErrorPages: false,
      logsStreamErrors: true,
      logRequest() {
      }
    };
    environments = /* @__PURE__ */ new WeakMap();
    VALID_PARAM_TYPES = ["string", "undefined"];
    RouteCache = class {
      logger;
      cache = {};
      runtimeMode;
      constructor(logger, runtimeMode = "production") {
        this.logger = logger;
        this.runtimeMode = runtimeMode;
      }
      /** Clear the cache. */
      clearAll() {
        this.cache = {};
      }
      set(route, entry) {
        const key = this.key(route);
        const existing = this.cache[key];
        if (this.runtimeMode === "production" && existing?.staticPaths && !existing.partial) this.logger.warn(null, `Internal Warning: route cache overwritten. (${key})`);
        this.cache[key] = entry;
      }
      get(route) {
        return this.cache[this.key(route)];
      }
      key(route) {
        return `${route.route}_${route.component}`;
      }
    };
    routeCaches = createManifestMemo((manifest2) => new RouteCache(getLogger(manifest2), getEnvironment(manifest2).runtimeMode));
  }
});

// node_modules/.pnpm/preact@10.29.8_preact-render-to-string@6.8.4/node_modules/preact/dist/preact.mjs
function m(n3, l4) {
  for (var u5 in l4) n3[u5] = l4[u5];
  return n3;
}
function b(n3) {
  n3 && n3.parentNode && n3.parentNode.removeChild(n3);
}
function k(l4, u5, t4) {
  var i5, r4, o5, e4 = {};
  for (o5 in u5) "key" == o5 ? i5 = u5[o5] : "ref" == o5 ? r4 = u5[o5] : e4[o5] = u5[o5];
  if (arguments.length > 2 && (e4.children = arguments.length > 3 ? n2.call(arguments, 2) : t4), "function" == typeof l4 && null != l4.defaultProps) for (o5 in l4.defaultProps) void 0 === e4[o5] && (e4[o5] = l4.defaultProps[o5]);
  return x(l4, e4, i5, r4, null);
}
function x(n3, t4, i5, r4, o5) {
  var e4 = { type: n3, props: t4, key: i5, ref: r4, __k: null, __: null, __b: 0, __e: null, __c: null, constructor: void 0, __v: null == o5 ? ++u : o5, __i: -1, __u: 0 };
  return null == o5 && null != l.vnode && l.vnode(e4), e4;
}
function S(n3) {
  return n3.children;
}
function C(n3, l4) {
  this.props = n3, this.context = l4;
}
function $(n3, l4) {
  if (null == l4) return n3.__ ? $(n3.__, n3.__i + 1) : null;
  for (var u5; l4 < n3.__k.length; l4++) if (null != (u5 = n3.__k[l4]) && null != u5.__e) return u5.__e;
  return "function" == typeof n3.type ? $(n3) : null;
}
function I(n3) {
  if (n3.__P && n3.__d) {
    var u5 = n3.__v, t4 = u5.__e, i5 = [], r4 = [], o5 = m({}, u5);
    o5.__v = u5.__v + 1, l.vnode && l.vnode(o5), q(n3.__P, o5, u5, n3.__n, n3.__P.namespaceURI, 32 & u5.__u ? [t4] : null, i5, null == t4 ? $(u5) : t4, !!(32 & u5.__u), r4), o5.__v = u5.__v, o5.__.__k[o5.__i] = o5, D(i5, o5, r4), u5.__e = u5.__ = null, o5.__e != t4 && P(o5);
  }
}
function P(n3) {
  if (null != (n3 = n3.__) && null != n3.__c) return n3.__e = n3.__c.base = null, n3.__k.some(function(l4) {
    if (null != l4 && null != l4.__e) return n3.__e = n3.__c.base = l4.__e;
  }), P(n3);
}
function A(n3) {
  (!n3.__d && (n3.__d = true) && i2.push(n3) && !H.__r++ || r2 != l.debounceRendering) && ((r2 = l.debounceRendering) || o2)(H);
}
function H() {
  try {
    for (var n3, l4 = 1; i2.length; ) i2.length > l4 && i2.sort(e2), n3 = i2.shift(), l4 = i2.length, I(n3);
  } finally {
    i2.length = H.__r = 0;
  }
}
function L(n3, l4, u5, t4, i5, r4, o5, e4, f5, c4, a5) {
  var s5, h4, p4, v4, y4, _4, g5 = t4 && t4.__k || w, m4 = l4.length;
  for (f5 = T(u5, l4, g5, f5, m4), s5 = 0; s5 < m4; s5++) null != (p4 = u5.__k[s5]) && (h4 = -1 != p4.__i && g5[p4.__i] || d, p4.__i = s5, _4 = q(n3, p4, h4, i5, r4, o5, e4, f5, c4, a5), v4 = p4.__e, p4.ref && h4.ref != p4.ref && (h4.ref && J(h4.ref, null, p4), a5.push(p4.ref, p4.__c || v4, p4)), null == y4 && null != v4 && (y4 = v4), 4 & p4.__u ? (f5 = j(p4, f5, n3), h4.__e && (h4.__e = null)) : "function" == typeof p4.type && void 0 !== _4 ? f5 = _4 : v4 && (f5 = v4.nextSibling), p4.__u &= -7);
  return u5.__e = y4, f5;
}
function T(n3, l4, u5, t4, i5) {
  var r4, o5, e4, f5, c4, a5 = u5.length, s5 = a5, h4 = 0;
  for (n3.__k = new Array(i5), r4 = 0; r4 < i5; r4++) null != (o5 = l4[r4]) && "boolean" != typeof o5 && "function" != typeof o5 ? ("string" == typeof o5 || "number" == typeof o5 || "bigint" == typeof o5 || o5.constructor == String ? o5 = n3.__k[r4] = x(null, o5, null, null, null) : g(o5) ? o5 = n3.__k[r4] = x(S, { children: o5 }, null, null, null) : void 0 === o5.constructor && o5.__b > 0 ? o5 = n3.__k[r4] = x(o5.type, o5.props, o5.key, o5.ref ? o5.ref : null, o5.__v) : n3.__k[r4] = o5, f5 = r4 + h4, o5.__ = n3, o5.__b = n3.__b + 1, e4 = null, -1 != (c4 = o5.__i = O(o5, u5, f5, s5)) && (s5--, (e4 = u5[c4]) && (e4.__u |= 2)), null == e4 || null == e4.__v ? (-1 == c4 && (i5 > a5 ? h4-- : i5 < a5 && h4++), "function" != typeof o5.type && (o5.__u |= 4)) : c4 != f5 && (c4 == f5 - 1 ? h4-- : c4 == f5 + 1 ? h4++ : (c4 > f5 ? h4-- : h4++, o5.__u |= 4))) : n3.__k[r4] = null;
  if (s5) for (r4 = 0; r4 < a5; r4++) null != (e4 = u5[r4]) && 0 == (2 & e4.__u) && (e4.__e == t4 && (t4 = $(e4)), K(e4, e4));
  return t4;
}
function j(n3, l4, u5) {
  var t4, i5;
  if ("function" == typeof n3.type) {
    for (t4 = n3.__k, i5 = 0; t4 && i5 < t4.length; i5++) t4[i5] && (t4[i5].__ = n3, l4 = j(t4[i5], l4, u5));
    return l4;
  }
  n3.__e != l4 && (l4 && n3.type && !l4.parentNode && (l4 = $(n3)), l4 = u5.insertBefore(n3.__e, l4 || null));
  do {
    l4 = l4 && l4.nextSibling;
  } while (null != l4 && 8 == l4.nodeType);
  return l4;
}
function F(n3, l4) {
  return l4 = l4 || [], null == n3 || "boolean" == typeof n3 || (g(n3) ? n3.some(function(n4) {
    F(n4, l4);
  }) : l4.push(n3)), l4;
}
function O(n3, l4, u5, t4) {
  var i5, r4, o5, e4 = n3.key, f5 = n3.type, c4 = l4[u5], a5 = null != c4 && 0 == (2 & c4.__u);
  if (null === c4 && null == e4 || a5 && e4 == c4.key && f5 == c4.type) return u5;
  if (t4 > (a5 ? 1 : 0)) {
    for (i5 = u5 - 1, r4 = u5 + 1; i5 >= 0 || r4 < l4.length; ) if (null != (c4 = l4[o5 = i5 >= 0 ? i5-- : r4++]) && 0 == (2 & c4.__u) && e4 == c4.key && f5 == c4.type) return o5;
  }
  return -1;
}
function z(n3, l4, u5) {
  "-" == l4[0] ? n3.setProperty(l4, null == u5 ? "" : u5) : n3[l4] = null == u5 ? "" : "number" != typeof u5 || _.test(l4) ? u5 : u5 + "px";
}
function N(n3, l4, u5, t4, i5) {
  var r4, o5;
  n: if ("style" == l4) if ("string" == typeof u5) n3.style.cssText = u5;
  else {
    if ("string" == typeof t4 && (n3.style.cssText = t4 = ""), t4) for (l4 in t4) u5 && l4 in u5 || z(n3.style, l4, "");
    if (u5) for (l4 in u5) t4 && u5[l4] == t4[l4] || z(n3.style, l4, u5[l4]);
  }
  else if ("o" == l4[0] && "n" == l4[1]) r4 = l4 != (l4 = l4.replace(s2, "$1")), o5 = l4.toLowerCase(), l4 = o5 in n3 || "onFocusOut" == l4 || "onFocusIn" == l4 ? o5.slice(2) : l4.slice(2), n3.l || (n3.l = {}), n3.l[l4 + r4] = u5, u5 ? t4 ? u5[a2] = t4[a2] : (u5[a2] = h, n3.addEventListener(l4, r4 ? v : p, r4)) : n3.removeEventListener(l4, r4 ? v : p, r4);
  else {
    if ("http://www.w3.org/2000/svg" == i5) l4 = l4.replace(/xlink(H|:h)/, "h").replace(/sName$/, "s");
    else if ("width" != l4 && "height" != l4 && "href" != l4 && "list" != l4 && "form" != l4 && "tabIndex" != l4 && "download" != l4 && "rowSpan" != l4 && "colSpan" != l4 && "role" != l4 && "popover" != l4 && l4 in n3) try {
      n3[l4] = null == u5 ? "" : u5;
      break n;
    } catch (n4) {
    }
    "function" == typeof u5 || (null == u5 || false === u5 && "-" != l4[4] ? n3.removeAttribute(l4) : n3.setAttribute(l4, "popover" == l4 && 1 == u5 ? "" : u5));
  }
}
function V(n3) {
  return function(u5) {
    if (this.l) {
      var t4 = this.l[u5.type + n3];
      if (null == u5[c]) u5[c] = h++;
      else if (u5[c] < t4[a2]) return;
      return t4(l.event ? l.event(u5) : u5);
    }
  };
}
function q(n3, u5, t4, i5, r4, o5, e4, f5, c4, a5) {
  var s5, h4, p4, v4, y4, d4, _4, k4, x4, M4, I3, P5, A5, H5, T5, j5, F4 = u5.type;
  if (void 0 !== u5.constructor) return null;
  128 & t4.__u && (c4 = !!(32 & t4.__u), o5 = [f5 = u5.__e = t4.__e]), (s5 = l.__b) && s5(u5);
  n: if ("function" == typeof F4) {
    h4 = e4.length;
    try {
      if (x4 = u5.props, M4 = F4.prototype && F4.prototype.render, I3 = (s5 = F4.contextType) && i5[s5.__c], P5 = s5 ? I3 ? I3.props.value : s5.__ : i5, t4.__c ? k4 = (p4 = u5.__c = t4.__c).__ = p4.__E : (M4 ? u5.__c = p4 = new F4(x4, P5) : (u5.__c = p4 = new C(x4, P5), p4.constructor = F4, p4.render = Q), I3 && I3.sub(p4), p4.state || (p4.state = {}), p4.__n = i5, v4 = p4.__d = true, p4.__h = [], p4._sb = []), M4 && null == p4.__s && (p4.__s = p4.state), M4 && null != F4.getDerivedStateFromProps && (p4.__s == p4.state && (p4.__s = m({}, p4.__s)), m(p4.__s, F4.getDerivedStateFromProps(x4, p4.__s))), y4 = p4.props, d4 = p4.state, p4.__v = u5, v4) M4 && null == F4.getDerivedStateFromProps && null != p4.componentWillMount && p4.componentWillMount(), M4 && null != p4.componentDidMount && p4.__h.push(p4.componentDidMount);
      else {
        if (M4 && null == F4.getDerivedStateFromProps && x4 !== y4 && null != p4.componentWillReceiveProps && p4.componentWillReceiveProps(x4, P5), u5.__v == t4.__v || !p4.__e && null != p4.shouldComponentUpdate && false === p4.shouldComponentUpdate(x4, p4.__s, P5)) {
          u5.__v != t4.__v && (p4.props = x4, p4.state = p4.__s, p4.__d = false), u5.__e = t4.__e, u5.__k = t4.__k, u5.__k.some(function(n4) {
            n4 && (n4.__ = u5);
          }), w.push.apply(p4.__h, p4._sb), p4._sb = [], p4.__h.length && e4.push(p4), f5 = $(t4);
          break n;
        }
        null != p4.componentWillUpdate && p4.componentWillUpdate(x4, p4.__s, P5), M4 && null != p4.componentDidUpdate && p4.__h.push(function() {
          p4.componentDidUpdate(y4, d4, _4);
        });
      }
      if (p4.context = P5, p4.props = x4, p4.__P = n3, p4.__e = false, A5 = l.__r, H5 = 0, M4) p4.state = p4.__s, p4.__d = false, A5 && A5(u5), s5 = p4.render(p4.props, p4.state, p4.context), w.push.apply(p4.__h, p4._sb), p4._sb = [];
      else do {
        p4.__d = false, A5 && A5(u5), s5 = p4.render(p4.props, p4.state, p4.context), p4.state = p4.__s;
      } while (p4.__d && ++H5 < 25);
      p4.state = p4.__s, null != p4.getChildContext && (i5 = m(m({}, i5), p4.getChildContext())), M4 && !v4 && null != p4.getSnapshotBeforeUpdate && (_4 = p4.getSnapshotBeforeUpdate(y4, d4)), T5 = null != s5 && s5.type === S && null == s5.key ? E(s5.props.children) : s5, f5 = L(n3, g(T5) ? T5 : [T5], u5, t4, i5, r4, o5, e4, f5, c4, a5), p4.base = u5.__e, u5.__u &= -161, p4.__h.length && e4.push(p4), k4 && (p4.__E = p4.__ = null);
    } catch (n4) {
      if (e4.length = h4, u5.__v = null, c4 || null != o5) {
        if (n4.then) {
          for (u5.__u |= c4 ? 160 : 128; f5 && 8 == f5.nodeType && f5.nextSibling; ) f5 = f5.nextSibling;
          null != o5 && (o5[o5.indexOf(f5)] = null), u5.__e = f5;
        } else if (null != o5) for (j5 = o5.length; j5--; ) b(o5[j5]);
      } else u5.__e = t4.__e;
      null == u5.__k && (u5.__k = t4.__k || []), n4.then || B(u5), l.__e(n4, u5, t4);
    }
  } else null == o5 && u5.__v == t4.__v ? (u5.__k = t4.__k, u5.__e = t4.__e) : f5 = u5.__e = G(t4.__e, u5, t4, i5, r4, o5, e4, c4, a5);
  return (s5 = l.diffed) && s5(u5), 128 & u5.__u ? void 0 : f5;
}
function B(n3) {
  n3 && (n3.__c && (n3.__c.__e = true), n3.__k && n3.__k.some(B));
}
function D(n3, u5, t4) {
  for (var i5 = 0; i5 < t4.length; i5++) J(t4[i5], t4[++i5], t4[++i5]);
  l.__c && l.__c(u5, n3), n3.some(function(u6) {
    try {
      n3 = u6.__h, u6.__h = [], n3.some(function(n4) {
        n4.call(u6);
      });
    } catch (n4) {
      l.__e(n4, u6.__v);
    }
  });
}
function E(n3) {
  return "object" != typeof n3 || null == n3 || n3.__b > 0 ? n3 : g(n3) ? n3.map(E) : void 0 !== n3.constructor ? null : m({}, n3);
}
function G(u5, t4, i5, r4, o5, e4, f5, c4, a5) {
  var s5, h4, p4, v4, y4, w4, _4, m4 = i5.props || d, k4 = t4.props, x4 = t4.type;
  if ("svg" == x4 ? o5 = "http://www.w3.org/2000/svg" : "math" == x4 ? o5 = "http://www.w3.org/1998/Math/MathML" : o5 || (o5 = "http://www.w3.org/1999/xhtml"), null != e4) {
    for (s5 = 0; s5 < e4.length; s5++) if ((y4 = e4[s5]) && "setAttribute" in y4 == !!x4 && (x4 ? y4.localName == x4 : 3 == y4.nodeType)) {
      u5 = y4, e4[s5] = null;
      break;
    }
  }
  if (null == u5) {
    if (null == x4) return document.createTextNode(k4);
    u5 = document.createElementNS(o5, x4, k4.is && k4), c4 && (l.__m && l.__m(t4, e4), c4 = false), e4 = null;
  }
  if (null == x4) m4 === k4 || c4 && u5.data == k4 || (u5.data = k4);
  else {
    if (e4 = "textarea" == x4 && null != k4.defaultValue ? null : e4 && n2.call(u5.childNodes), !c4 && null != e4) for (m4 = {}, s5 = 0; s5 < u5.attributes.length; s5++) m4[(y4 = u5.attributes[s5]).name] = y4.value;
    for (s5 in m4) y4 = m4[s5], "dangerouslySetInnerHTML" == s5 ? p4 = y4 : "children" == s5 || s5 in k4 || "value" == s5 && "defaultValue" in k4 || "checked" == s5 && "defaultChecked" in k4 || N(u5, s5, null, y4, o5);
    for (s5 in k4) y4 = k4[s5], "children" == s5 ? v4 = y4 : "dangerouslySetInnerHTML" == s5 ? h4 = y4 : "value" == s5 ? w4 = y4 : "checked" == s5 ? _4 = y4 : c4 && "function" != typeof y4 || m4[s5] === y4 || N(u5, s5, y4, m4[s5], o5);
    if (h4) c4 || p4 && (h4.__html == p4.__html || h4.__html == u5.innerHTML) || (u5.innerHTML = h4.__html), t4.__k = [];
    else if (p4 && (u5.innerHTML = ""), L("template" == t4.type ? u5.content : u5, g(v4) ? v4 : [v4], t4, i5, r4, "foreignObject" == x4 ? "http://www.w3.org/1999/xhtml" : o5, e4, f5, e4 ? e4[0] : i5.__k && $(i5, 0), c4, a5), null != e4) for (s5 = e4.length; s5--; ) b(e4[s5]);
    c4 && "textarea" != x4 || (s5 = "value", "progress" == x4 && null == w4 ? u5.removeAttribute("value") : null != w4 && (w4 !== u5[s5] || "progress" == x4 && !w4 || "option" == x4 && w4 != m4[s5]) && N(u5, s5, w4, m4[s5], o5), s5 = "checked", null != _4 && _4 != u5[s5] && N(u5, s5, _4, m4[s5], o5));
  }
  return u5;
}
function J(n3, u5, t4) {
  try {
    if ("function" == typeof n3) {
      var i5 = "function" == typeof n3.__u;
      i5 && n3.__u(), i5 && null == u5 || (n3.__u = n3(u5));
    } else n3.current = u5;
  } catch (n4) {
    l.__e(n4, t4);
  }
}
function K(n3, u5, t4) {
  var i5, r4;
  if (l.unmount && l.unmount(n3), (i5 = n3.ref) && (i5.current && i5.current != n3.__e || J(i5, null, u5)), null != (i5 = n3.__c)) {
    if (i5.componentWillUnmount) try {
      i5.componentWillUnmount();
    } catch (n4) {
      l.__e(n4, u5);
    }
    i5.base = i5.__P = i5.__n = null;
  }
  if (i5 = n3.__k) for (r4 = 0; r4 < i5.length; r4++) i5[r4] && K(i5[r4], u5, t4 || "function" != typeof n3.type);
  t4 || b(n3.__e), n3.__c = n3.__ = n3.__e = void 0;
}
function Q(n3, l4, u5) {
  return this.constructor(n3, u5);
}
var n2, l, u, t2, i2, r2, o2, e2, f, c, a2, s2, h, p, v, y, d, w, _, g;
var init_preact = __esm({
  "node_modules/.pnpm/preact@10.29.8_preact-render-to-string@6.8.4/node_modules/preact/dist/preact.mjs"() {
    d = {};
    w = [];
    _ = /acit|ex(?:s|g|n|p|$)|rph|grid|ows|mnc|ntw|ine[ch]|zoo|^ord|itera/i;
    g = Array.isArray;
    n2 = w.slice, l = { __e: function(n3, l4, u5, t4) {
      for (var i5, r4, o5; l4 = l4.__; ) if ((i5 = l4.__c) && !i5.__) try {
        if ((r4 = i5.constructor) && null != r4.getDerivedStateFromError && (i5.setState(r4.getDerivedStateFromError(n3)), o5 = i5.__d), null != i5.componentDidCatch && (i5.componentDidCatch(n3, t4 || {}), o5 = i5.__d), o5) return i5.__E = i5;
      } catch (l5) {
        n3 = l5;
      }
      throw n3;
    } }, u = 0, t2 = function(n3) {
      return null != n3 && void 0 === n3.constructor;
    }, C.prototype.setState = function(n3, l4) {
      var u5;
      u5 = null != this.__s && this.__s != this.state ? this.__s : this.__s = m({}, this.state), "function" == typeof n3 && (n3 = n3(m({}, u5), this.props)), n3 && m(u5, n3), null != n3 && this.__v && (l4 && this._sb.push(l4), A(this));
    }, C.prototype.forceUpdate = function(n3) {
      this.__v && (this.__e = true, n3 && this.__h.push(n3), A(this));
    }, C.prototype.render = S, i2 = [], o2 = "function" == typeof Promise ? Promise.prototype.then.bind(Promise.resolve()) : setTimeout, e2 = function(n3, l4) {
      return n3.__v.__b - l4.__v.__b;
    }, H.__r = 0, f = Math.random().toString(8), c = "__d" + f, a2 = "__a" + f, s2 = /(PointerCapture)$|Capture$/i, h = 0, p = V(false), v = V(true), y = 0;
  }
});

// dist/server/chunks/remote_I1ysv0tQ.mjs
function matchPattern(url, remotePattern) {
  return matchOrigin(url, remotePattern) && matchPathname(url, remotePattern.pathname, true);
}
function matchOrigin(url, pattern) {
  return matchProtocol(url, pattern.protocol) && matchHostname(url, pattern.hostname, true) && matchPort(url, pattern.port);
}
function matchPort(url, port) {
  return !port || port === (url.port || DEFAULT_PORTS[url.protocol.slice(0, -1).toLowerCase()]);
}
function matchProtocol(url, protocol) {
  const urlProtocol = url.protocol.slice(0, -1).toLowerCase();
  if (!protocol) return urlProtocol === "http" || urlProtocol === "https";
  return protocol.toLowerCase() === urlProtocol;
}
function matchHostname(url, hostname, allowWildcard = false) {
  if (!hostname) return true;
  else if (!allowWildcard || !hostname.startsWith("*")) return hostname === url.hostname;
  else if (hostname.startsWith("**.")) {
    const slicedHostname = hostname.slice(2);
    return slicedHostname !== url.hostname && url.hostname.endsWith(slicedHostname);
  } else if (hostname.startsWith("*.")) {
    const slicedHostname = hostname.slice(1);
    if (!url.hostname.endsWith(slicedHostname)) return false;
    const subdomainWithDot = url.hostname.slice(0, -(slicedHostname.length - 1));
    return subdomainWithDot.endsWith(".") && !subdomainWithDot.slice(0, -1).includes(".");
  }
  return false;
}
function matchPathname(url, pathname, allowWildcard = false) {
  if (!pathname) return true;
  else if (!allowWildcard || !pathname.endsWith("*")) return pathname === url.pathname;
  else if (pathname.endsWith("/**")) {
    const slicedPathname = pathname.slice(0, -2);
    return slicedPathname !== url.pathname && url.pathname.startsWith(slicedPathname);
  } else if (pathname.endsWith("/*")) {
    const slicedPathname = pathname.slice(0, -1);
    if (!url.pathname.startsWith(slicedPathname)) return false;
    return url.pathname.slice(slicedPathname.length).split("/").filter(Boolean).length === 1;
  }
  return false;
}
function isRemoteAllowed(src, { domains, remotePatterns }) {
  if (!URL.canParse(src)) return false;
  const url = new URL(src);
  if (![
    "http:",
    "https:",
    "data:"
  ].includes(url.protocol)) return false;
  return domains.some((domain) => matchProtocol(url) && matchHostname(url, domain)) || remotePatterns.some((remotePattern) => matchPattern(url, remotePattern));
}
var DEFAULT_PORTS;
var init_remote_I1ysv0tQ = __esm({
  "dist/server/chunks/remote_I1ysv0tQ.mjs"() {
    "use strict";
    DEFAULT_PORTS = {
      http: "80",
      https: "443"
    };
  }
});

// dist/server/chunks/compiler_DhrHkWyD.mjs
function createError(name) {
  return new AstroError({
    ...UnavailableAstroGlobal,
    message: UnavailableAstroGlobal.message(name)
  });
}
function createAstro(site) {
  return {
    get site() {
      console.warn(`Astro.site inside getStaticPaths is deprecated and will be removed in a future major version of Astro. Use import.meta.env.SITE instead`);
      return site ? new URL(site) : void 0;
    },
    get generator() {
      console.warn(`Astro.generator inside getStaticPaths is deprecated and will be removed in a future major version of Astro.`);
      return ASTRO_GENERATOR2;
    },
    get callAction() {
      throw createError("callAction");
    },
    get clientAddress() {
      throw createError("clientAddress");
    },
    get cookies() {
      throw createError("cookies");
    },
    get csp() {
      throw createError("csp");
    },
    get currentLocale() {
      throw createError("currentLocale");
    },
    get getActionResult() {
      throw createError("getActionResult");
    },
    get isPrerendered() {
      throw createError("isPrerendered");
    },
    get locals() {
      throw createError("locals");
    },
    get originPathname() {
      throw createError("originPathname");
    },
    get params() {
      throw createError("params");
    },
    get preferredLocale() {
      throw createError("preferredLocale");
    },
    get preferredLocaleList() {
      throw createError("preferredLocaleList");
    },
    get props() {
      throw createError("props");
    },
    get redirect() {
      throw createError("redirect");
    },
    get request() {
      throw createError("request");
    },
    get response() {
      throw createError("response");
    },
    get rewrite() {
      throw createError("rewrite");
    },
    get routePattern() {
      throw createError("routePattern");
    },
    get self() {
      throw createError("self");
    },
    get slots() {
      throw createError("slots");
    },
    get url() {
      throw createError("url");
    },
    get session() {
      throw createError("session");
    },
    get cache() {
      throw createError("cache");
    },
    get logger() {
      throw createError("logger");
    }
  };
}
var ASTRO_GENERATOR2;
var init_compiler_DhrHkWyD = __esm({
  "dist/server/chunks/compiler_DhrHkWyD.mjs"() {
    "use strict";
    init_sequence_B9v7HEpr();
    ASTRO_GENERATOR2 = `Astro v7.5.0`;
  }
});

// dist/server/chunks/noop_XyvSZeBK.mjs
var noop_XyvSZeBK_exports = {};
__export(noop_XyvSZeBK_exports, {
  default: () => noopService
});
var noopService;
var init_noop_XyvSZeBK = __esm({
  "dist/server/chunks/noop_XyvSZeBK.mjs"() {
    "use strict";
    init_generic_CnatBmbx();
    noopService = {
      ...baseService,
      propertiesToHash: ["src"],
      async validateOptions(options) {
        if (isESMImportedImage(options.src) && options.src.format === "svg") options.format = "svg";
        else delete options.format;
        verifyOptions(options);
        return options;
      },
      async transform(inputBuffer, transformOptions) {
        return {
          data: inputBuffer,
          format: transformOptions.format
        };
      }
    };
  }
});

// dist/server/chunks/generic_CnatBmbx.mjs
var generic_CnatBmbx_exports = {};
__export(generic_CnatBmbx_exports, {
  i: () => isESMImportedImage,
  n: () => baseService,
  page: () => page,
  r: () => verifyOptions,
  t: () => generic___js_exports
});
function isESMImportedImage(src) {
  return typeof src === "object" || typeof src === "function" && "src" in src;
}
function isRemoteImage(src) {
  return typeof src === "string";
}
function inferSourceFormat(src) {
  if (src.startsWith(DATA_PREFIX)) {
    const sepIndex = src.indexOf(";");
    const commaIndex = src.indexOf(",");
    const mimeEnd = sepIndex === -1 ? commaIndex : commaIndex === -1 ? sepIndex : Math.min(sepIndex, commaIndex);
    if (mimeEnd === -1) return void 0;
    const mime = src.slice(5, mimeEnd);
    if (mime === "image/svg+xml") return "svg";
    return mime.split("/")[1] || void 0;
  }
  try {
    const cleanSrc = removeQueryString(src).split("#")[0];
    const lastSlash = cleanSrc.lastIndexOf("/");
    const basename = lastSlash === -1 ? cleanSrc : cleanSrc.slice(lastSlash + 1);
    const lastDot = basename.lastIndexOf(".");
    if (lastDot === -1) return void 0;
    return basename.slice(lastDot + 1).toLowerCase();
  } catch {
    return;
  }
}
function resolveDefaultOutputFormat(sourceFormat) {
  return sourceFormat === "svg" ? "svg" : DEFAULT_OUTPUT_FORMAT;
}
function readUInt(input, bits, offset = 0, isBigEndian = false) {
  return methods[`readUInt${bits}${isBigEndian ? "BE" : "LE"}`](input, offset);
}
function readBox(input, offset) {
  if (input.length - offset < MIN_BOX_HEADER) return;
  const boxSize = readUInt32BE(input, offset);
  if (boxSize === 0) return {
    name: toUTF8String(input, offset + 4, offset + 8),
    offset,
    size: input.length - offset
  };
  if (boxSize === 1) return;
  if (boxSize < MIN_BOX_HEADER) return;
  if (input.length - offset < boxSize) return;
  return {
    name: toUTF8String(input, offset + 4, offset + 8),
    offset,
    size: boxSize
  };
}
function findBox(input, boxName, startOffset) {
  let offset = startOffset;
  while (offset < input.length) {
    const box = readBox(input, offset);
    if (!box) break;
    if (box.name === boxName) return box;
    if (box.size < MIN_BOX_HEADER) break;
    const nextOffset = offset + box.size;
    if (nextOffset <= offset) break;
    offset = nextOffset;
  }
}
function getSizeFromOffset(input, offset) {
  const value = input[offset];
  return value === 0 ? 256 : value;
}
function getImageSize$1(input, imageIndex) {
  const offset = SIZE_HEADER$1 + imageIndex * SIZE_IMAGE_ENTRY;
  return {
    height: getSizeFromOffset(input, offset + 1),
    width: getSizeFromOffset(input, offset)
  };
}
function detectType(input, start2, end) {
  let hasAvif = false;
  let hasHeic = false;
  let hasHeif = false;
  for (let i5 = start2; i5 <= end; i5 += 4) {
    const brand = toUTF8String(input, i5, i5 + 4);
    if (brand === "avif" || brand === "avis") hasAvif = true;
    else if (brand === "heic" || brand === "heix" || brand === "hevc" || brand === "hevx") hasHeic = true;
    else if (brand === "mif1" || brand === "msf1") hasHeif = true;
  }
  if (hasAvif) return "avif";
  if (hasHeic) return "heic";
  if (hasHeif) return "heif";
}
function readImageHeader(input, imageOffset) {
  const imageLengthOffset = imageOffset + ENTRY_LENGTH_OFFSET;
  return [toUTF8String(input, imageOffset, imageLengthOffset), readUInt32BE(input, imageLengthOffset)];
}
function getImageSize(type) {
  const size = ICON_TYPE_SIZE[type];
  return {
    width: size,
    height: size,
    type
  };
}
function isEXIF(input) {
  return toHexString(input, 2, 6) === EXIF_MARKER;
}
function extractSize(input, index) {
  return {
    height: readUInt16BE(input, index),
    width: readUInt16BE(input, index + 2)
  };
}
function extractOrientation(exifBlock, isBigEndian) {
  const idfDirectoryEntries = readUInt(exifBlock, 16, 14, isBigEndian);
  for (let directoryEntryNumber = 0; directoryEntryNumber < idfDirectoryEntries; directoryEntryNumber++) {
    const start2 = 16 + directoryEntryNumber * IDF_ENTRY_BYTES;
    const end = start2 + IDF_ENTRY_BYTES;
    if (start2 > exifBlock.length) return;
    const block = exifBlock.slice(start2, end);
    if (readUInt(block, 16, 0, isBigEndian) === 274) {
      if (readUInt(block, 16, 2, isBigEndian) !== 3) return;
      if (readUInt(block, 32, 4, isBigEndian) !== 1) return;
      return readUInt(block, 16, 8, isBigEndian);
    }
  }
}
function validateExifBlock(input, index) {
  const exifBlock = input.slice(APP1_DATA_SIZE_BYTES, index);
  const byteAlign = toHexString(exifBlock, EXIF_HEADER_BYTES, 8);
  const isBigEndian = byteAlign === BIG_ENDIAN_BYTE_ALIGN;
  if (isBigEndian || byteAlign === LITTLE_ENDIAN_BYTE_ALIGN) return extractOrientation(exifBlock, isBigEndian);
}
function validateInput(input, index) {
  if (index > input.length) throw new TypeError("Corrupt JPG, exceeded buffer limits");
}
function calculateImageDimension(reader, isSmallImage) {
  if (isSmallImage) return 8 * (1 + reader.getBits(5));
  const extraBits = [
    9,
    13,
    18,
    30
  ][reader.getBits(2)];
  return 1 + reader.getBits(extraBits);
}
function calculateImageWidth(reader, isSmallImage, widthMode, height) {
  if (isSmallImage && widthMode === 0) return 8 * (1 + reader.getBits(5));
  if (widthMode === 0) return calculateImageDimension(reader, false);
  return Math.floor(height * [
    1,
    1.2,
    4 / 3,
    1.5,
    16 / 9,
    5 / 4,
    2
  ][widthMode - 1]);
}
function extractCodestream(input) {
  const jxlcBox = findBox(input, "jxlc", 0);
  if (jxlcBox && jxlcBox.size >= 8) return input.slice(jxlcBox.offset + 8, jxlcBox.offset + jxlcBox.size);
  const partialStreams = extractPartialStreams(input);
  if (partialStreams.length > 0) return concatenateCodestreams(partialStreams);
}
function extractPartialStreams(input) {
  const partialStreams = [];
  let offset = 0;
  while (offset < input.length) {
    const jxlpBox = findBox(input, "jxlp", offset);
    if (!jxlpBox) break;
    if (jxlpBox.size < 12) break;
    partialStreams.push(input.slice(jxlpBox.offset + 12, jxlpBox.offset + jxlpBox.size));
    const nextOffset = jxlpBox.offset + jxlpBox.size;
    if (nextOffset <= offset) break;
    offset = nextOffset;
  }
  return partialStreams;
}
function concatenateCodestreams(partialCodestreams) {
  const totalLength = partialCodestreams.reduce((acc, curr) => acc + curr.length, 0);
  const codestream = new Uint8Array(totalLength);
  let position = 0;
  for (const partial of partialCodestreams) {
    codestream.set(partial, position);
    position += partial.length;
  }
  return codestream;
}
function parseLength(len) {
  const m4 = unitsReg.exec(len);
  if (!m4) return;
  return Math.round(Number(m4[1]) * (units[m4[2]] || 1));
}
function parseViewbox(viewbox) {
  const bounds = viewbox.split(" ");
  return {
    height: parseLength(bounds[3]),
    width: parseLength(bounds[2])
  };
}
function parseAttributes(root) {
  const width = extractorRegExps.width.exec(root);
  const height = extractorRegExps.height.exec(root);
  const viewbox = extractorRegExps.viewbox.exec(root);
  return {
    height: height && parseLength(height[2]),
    viewbox: viewbox && parseViewbox(viewbox[2]),
    width: width && parseLength(width[2])
  };
}
function calculateByDimensions(attrs) {
  return {
    height: attrs.height,
    width: attrs.width
  };
}
function calculateByViewbox(attrs, viewbox) {
  const ratio = viewbox.width / viewbox.height;
  if (attrs.width) return {
    height: Math.floor(attrs.width / ratio),
    width: attrs.width
  };
  if (attrs.height) return {
    height: attrs.height,
    width: Math.floor(attrs.height * ratio)
  };
  return {
    height: viewbox.height,
    width: viewbox.width
  };
}
function readIFD(input, { isBigEndian, isBigTiff }) {
  const ifdOffset = isBigTiff ? Number(readUInt64(input, 8, isBigEndian)) : readUInt(input, 32, 4, isBigEndian);
  const entryCountSize = isBigTiff ? CONSTANTS.COUNT_SIZE.BIG : CONSTANTS.COUNT_SIZE.STANDARD;
  return input.slice(ifdOffset + entryCountSize);
}
function readTagValue(input, type, offset, isBigEndian) {
  switch (type) {
    case CONSTANTS.TYPE.SHORT:
      return readUInt(input, 16, offset, isBigEndian);
    case CONSTANTS.TYPE.LONG:
      return readUInt(input, 32, offset, isBigEndian);
    case CONSTANTS.TYPE.LONG8: {
      const value = Number(readUInt64(input, offset, isBigEndian));
      if (value > Number.MAX_SAFE_INTEGER) throw new TypeError("Value too large");
      return value;
    }
    default:
      return 0;
  }
}
function nextTag(input, isBigTiff) {
  const entrySize = isBigTiff ? CONSTANTS.ENTRY_SIZE.BIG : CONSTANTS.ENTRY_SIZE.STANDARD;
  if (input.length > entrySize) return input.slice(entrySize);
}
function extractTags(input, { isBigEndian, isBigTiff }) {
  const tags = {};
  let temp = input;
  while (temp?.length) {
    const code = readUInt(temp, 16, 0, isBigEndian);
    const type = readUInt(temp, 16, 2, isBigEndian);
    const length = isBigTiff ? Number(readUInt64(temp, 4, isBigEndian)) : readUInt(temp, 32, 4, isBigEndian);
    if (code === 0) break;
    if (length === 1 && (type === CONSTANTS.TYPE.SHORT || type === CONSTANTS.TYPE.LONG || isBigTiff && type === CONSTANTS.TYPE.LONG8)) tags[code] = readTagValue(temp, type, isBigTiff ? 12 : 8, isBigEndian);
    temp = nextTag(temp, isBigTiff);
  }
  return tags;
}
function determineFormat(input) {
  const signature = toUTF8String(input, 0, 2);
  const version = readUInt(input, 16, 2, signature === "MM");
  return {
    isBigEndian: signature === "MM",
    isBigTiff: version === 43
  };
}
function validateBigTIFFHeader(input, isBigEndian) {
  const byteSize = readUInt(input, 16, 4, isBigEndian);
  const reserved = readUInt(input, 16, 6, isBigEndian);
  if (byteSize !== 8 || reserved !== 0) throw new TypeError("Invalid BigTIFF header");
}
function calculateExtended(input) {
  return {
    height: 1 + readUInt24LE(input, 7),
    width: 1 + readUInt24LE(input, 4)
  };
}
function calculateLossless(input) {
  return {
    height: 1 + ((input[4] & 15) << 10 | input[3] << 2 | (input[2] & 192) >> 6),
    width: 1 + ((input[2] & 63) << 8 | input[1])
  };
}
function calculateLossy(input) {
  return {
    height: readInt16LE(input, 8) & 16383,
    width: readInt16LE(input, 6) & 16383
  };
}
function detector(input) {
  const byte = input[0];
  const type = firstBytes.get(byte);
  if (type && typeHandlers.get(type).validate(input)) return type;
  return types.find((imageType) => typeHandlers.get(imageType).validate(input));
}
function lookup$1(input) {
  const type = detector(input);
  if (typeof type !== "undefined") {
    const size = typeHandlers.get(type).calculate(input);
    if (size !== void 0) {
      size.type = size.type ?? type;
      return size;
    }
  }
  throw new TypeError("unsupported file type: " + type);
}
async function imageMetadata(data, src) {
  let result;
  try {
    result = lookup$1(data);
  } catch {
    throw new AstroError({
      ...NoImageMetadata,
      message: NoImageMetadata.message(src)
    });
  }
  if (result.height == null || result.width == null || !result.type) throw new AstroError({
    ...NoImageMetadata,
    message: NoImageMetadata.message(src)
  });
  const { width, height, type, orientation } = result;
  const isPortrait = (orientation || 0) >= 5;
  return {
    width: isPortrait ? height : width,
    height: isPortrait ? width : height,
    format: type,
    orientation
  };
}
async function fetchWithRedirects(options) {
  const { url, headers, imageConfig: imageConfig2, fetchFn = globalThis.fetch, redirectLimit = 10, onMaxRedirectsExceeded = (_u) => /* @__PURE__ */ new Error("Maximum redirect depth exceeded"), onMissingLocationHeader = (_s, _u) => /* @__PURE__ */ new Error(`Redirect response ${_s} missing Location header`), onDisallowedRedirect = (_current, _target) => /* @__PURE__ */ new Error(`The image at ${_current} redirected to ${_target}, which is not an allowed remote location.`) } = options;
  if (redirectLimit <= 0) throw onMaxRedirectsExceeded(typeof url === "string" ? url : url.toString());
  const urlString = typeof url === "string" ? url : url.toString();
  const res = await fetchFn(new Request(url, { headers }), { redirect: "manual" });
  if ([
    301,
    302,
    303,
    307,
    308
  ].includes(res.status)) {
    const location = res.headers.get("Location");
    if (!location) throw onMissingLocationHeader(res.status, urlString);
    const redirectUrl = new URL(location, urlString).toString();
    if (!isRemoteAllowed(redirectUrl, {
      domains: imageConfig2.domains ?? [],
      remotePatterns: imageConfig2.remotePatterns ?? []
    })) throw onDisallowedRedirect(urlString, redirectUrl);
    return fetchWithRedirects({
      url: redirectUrl,
      headers,
      imageConfig: imageConfig2,
      fetchFn,
      redirectLimit: redirectLimit - 1,
      onMaxRedirectsExceeded,
      onMissingLocationHeader,
      onDisallowedRedirect
    });
  }
  return res;
}
async function inferRemoteSize(url, imageConfig2) {
  if (!URL.canParse(url)) throw new AstroError({
    ...FailedToFetchRemoteImageDimensions,
    message: FailedToFetchRemoteImageDimensions.message(url)
  });
  const allowlistConfig = imageConfig2 ? {
    domains: imageConfig2.domains ?? [],
    remotePatterns: imageConfig2.remotePatterns ?? []
  } : void 0;
  if (!allowlistConfig) {
    const parsedUrl = new URL(url);
    if (!["http:", "https:"].includes(parsedUrl.protocol)) throw new AstroError({
      ...FailedToFetchRemoteImageDimensions,
      message: FailedToFetchRemoteImageDimensions.message(url)
    });
  }
  if (allowlistConfig && !isRemoteAllowed(url, allowlistConfig)) throw new AstroError({
    ...RemoteImageNotAllowed,
    message: RemoteImageNotAllowed.message(url)
  });
  let response;
  try {
    response = await fetchWithRedirects({
      url,
      onMaxRedirectsExceeded: (u5) => new AstroError({
        ...FailedToFetchRemoteImageDimensions,
        message: FailedToFetchRemoteImageDimensions.message(u5)
      }),
      onMissingLocationHeader: (_status, u5) => new AstroError({
        ...FailedToFetchRemoteImageDimensions,
        message: FailedToFetchRemoteImageDimensions.message(u5)
      }),
      imageConfig: imageConfig2 ?? {
        remotePatterns: [],
        domains: []
      }
    });
  } catch (_err) {
    throw new AstroError({
      ...FailedToFetchRemoteImageDimensions,
      message: FailedToFetchRemoteImageDimensions.message(url)
    });
  }
  if (allowlistConfig && !isRemoteAllowed(response.url, allowlistConfig)) throw new AstroError({
    ...RemoteImageNotAllowed,
    message: RemoteImageNotAllowed.message(url)
  });
  if (!response.body || !response.ok) throw new AstroError({
    ...FailedToFetchRemoteImageDimensions,
    message: FailedToFetchRemoteImageDimensions.message(url)
  });
  const reader = response.body.getReader();
  let done, value;
  let accumulatedChunks = /* @__PURE__ */ new Uint8Array();
  while (!done) {
    const readResult = await reader.read();
    done = readResult.done;
    if (done) break;
    if (readResult.value) {
      value = readResult.value;
      let tmp = new Uint8Array(accumulatedChunks.length + value.length);
      tmp.set(accumulatedChunks, 0);
      tmp.set(value, accumulatedChunks.length);
      accumulatedChunks = tmp;
      try {
        const dimensions = await imageMetadata(accumulatedChunks, url);
        if (dimensions) {
          await reader.cancel();
          return dimensions;
        }
      } catch {
      }
    }
  }
  throw new AstroError({
    ...NoImageMetadata,
    message: NoImageMetadata.message(url)
  });
}
function verifyOptions(options) {
  if (!options.src || !isRemoteImage(options.src) && !isESMImportedImage(options.src)) throw new AstroError({
    ...ExpectedImage,
    message: ExpectedImage.message(JSON.stringify(options.src), typeof options.src, JSON.stringify(options, (_4, v4) => v4 === void 0 ? null : v4))
  });
  if (!isESMImportedImage(options.src)) {
    if (options.src.startsWith("/@fs/") || !isRemotePath(options.src) && !options.src.startsWith("/")) throw new AstroError({
      ...LocalImageUsedWrongly,
      message: LocalImageUsedWrongly.message(options.src)
    });
    let missingDimension;
    if (!options.width && !options.height) missingDimension = "both";
    else if (!options.width && options.height) missingDimension = "width";
    else if (options.width && !options.height) missingDimension = "height";
    if (missingDimension) throw new AstroError({
      ...MissingImageDimension,
      message: MissingImageDimension.message(missingDimension, options.src)
    });
  } else {
    if (!VALID_SUPPORTED_FORMATS.includes(options.src.format)) throw new AstroError({
      ...UnsupportedImageFormat,
      message: UnsupportedImageFormat.message(options.src.format, options.src.src, VALID_SUPPORTED_FORMATS)
    });
    if (options.widths && options.densities) throw new AstroError(IncompatibleDescriptorOptions);
    if (options.src.format !== "svg" && options.format === "svg") throw new AstroError(UnsupportedImageConversion);
  }
}
function getTargetDimensions(options) {
  let targetWidth = options.width;
  let targetHeight = options.height;
  if (isESMImportedImage(options.src)) {
    const aspectRatio = options.src.width / options.src.height;
    if (targetHeight && !targetWidth) targetWidth = Math.round(targetHeight * aspectRatio);
    else if (targetWidth && !targetHeight) targetHeight = Math.round(targetWidth / aspectRatio);
    else if (!targetWidth && !targetHeight) {
      targetWidth = options.src.width;
      targetHeight = options.src.height;
    }
  }
  return {
    targetWidth,
    targetHeight
  };
}
async function getConfiguredImageService() {
  if (!configuredImageService) {
    const { default: service } = await Promise.resolve().then(() => (init_noop_XyvSZeBK(), noop_XyvSZeBK_exports)).catch((e4) => {
      const error2 = new AstroError(InvalidImageService);
      error2.cause = e4;
      throw error2;
    });
    configuredImageService = service;
  }
  return configuredImageService;
}
function lookup(extn) {
  let tmp = ("" + extn).trim().toLowerCase();
  let idx = tmp.lastIndexOf(".");
  return mimes[!~idx ? tmp : tmp.substring(++idx)];
}
async function loadImage(src, headers, imageConfig2, isRemote, fetchFn) {
  try {
    const res = await fetchWithRedirects({
      url: src,
      headers,
      imageConfig: imageConfig2,
      fetchFn
    });
    if (isRemote && !isRemoteAllowed(res.url, imageConfig2)) return;
    if (!res.ok) return;
    return await res.arrayBuffer();
  } catch {
    return;
  }
}
var level, VALID_SUPPORTED_FORMATS, DEFAULT_OUTPUT_FORMAT, DEFAULT_HASH_PROPS, DATA_PREFIX, decoder2, toUTF8String, toHexString, getView, readInt16LE, readUInt16BE, readUInt16LE, readUInt24LE, readInt32LE, readUInt32BE, readUInt32LE, readUInt64, methods, MIN_BOX_HEADER, BMP, TYPE_ICON, SIZE_HEADER$1, SIZE_IMAGE_ENTRY, ICO, TYPE_CURSOR, CUR, DDS, gifRegexp, GIF, brandMap, HEIF, SIZE_HEADER, FILE_LENGTH_OFFSET, MIN_ENTRY_LENGTH, ENTRY_LENGTH_OFFSET, ICON_TYPE_SIZE, ICNS, J2C, JP2, EXIF_MARKER, APP1_DATA_SIZE_BYTES, EXIF_HEADER_BYTES, BIG_ENDIAN_BYTE_ALIGN, LITTLE_ENDIAN_BYTE_ALIGN, IDF_ENTRY_BYTES, JPG, BitReader, JXLStream, JXL, KTX, pngSignature, pngImageHeaderChunkName, pngFriedChunkName, PNG, PNMTypes, handlers, PNM, PSD, svgReg, extractorRegExps, INCH_CM, units, unitsReg, SVG, TGA, CONSTANTS, signatures, typeHandlers, types, firstBytes, sortNumeric, baseService, configuredImageService, mimes, SsrRuntimeFontFileUrlResolver, imageConfig, fnv1a52, etag, generic_exports, GET, generic___js_exports, page;
var init_generic_CnatBmbx = __esm({
  "dist/server/chunks/generic_CnatBmbx.mjs"() {
    "use strict";
    init_rolldown_runtime_nwr4M8im();
    init_sequence_B9v7HEpr();
    init_remote_I1ysv0tQ();
    init_compiler_DhrHkWyD();
    level = "info";
    VALID_SUPPORTED_FORMATS = [
      "jpeg",
      "jpg",
      "png",
      "tiff",
      "webp",
      "gif",
      "svg",
      "avif"
    ];
    DEFAULT_OUTPUT_FORMAT = "webp";
    DEFAULT_HASH_PROPS = [
      "src",
      "width",
      "height",
      "format",
      "quality",
      "fit",
      "position",
      "background"
    ];
    DATA_PREFIX = "data:";
    decoder2 = new TextDecoder();
    toUTF8String = (input, start2 = 0, end = input.length) => decoder2.decode(input.slice(start2, end));
    toHexString = (input, start2 = 0, end = input.length) => input.slice(start2, end).reduce((memo, i5) => memo + `0${i5.toString(16)}`.slice(-2), "");
    getView = (input, offset) => new DataView(input.buffer, input.byteOffset + offset);
    readInt16LE = (input, offset = 0) => getView(input, offset).getInt16(0, true);
    readUInt16BE = (input, offset = 0) => getView(input, offset).getUint16(0, false);
    readUInt16LE = (input, offset = 0) => getView(input, offset).getUint16(0, true);
    readUInt24LE = (input, offset = 0) => {
      const view = getView(input, offset);
      return view.getUint16(0, true) + (view.getUint8(2) << 16);
    };
    readInt32LE = (input, offset = 0) => getView(input, offset).getInt32(0, true);
    readUInt32BE = (input, offset = 0) => getView(input, offset).getUint32(0, false);
    readUInt32LE = (input, offset = 0) => getView(input, offset).getUint32(0, true);
    readUInt64 = (input, offset, isBigEndian) => getView(input, offset).getBigUint64(0, !isBigEndian);
    methods = {
      readUInt16BE,
      readUInt16LE,
      readUInt32BE,
      readUInt32LE
    };
    MIN_BOX_HEADER = 8;
    BMP = {
      validate: (input) => toUTF8String(input, 0, 2) === "BM",
      calculate: (input) => ({
        height: Math.abs(readInt32LE(input, 22)),
        width: readUInt32LE(input, 18)
      })
    };
    TYPE_ICON = 1;
    SIZE_HEADER$1 = 6;
    SIZE_IMAGE_ENTRY = 16;
    ICO = {
      validate(input) {
        const reserved = readUInt16LE(input, 0);
        const imageCount = readUInt16LE(input, 4);
        if (reserved !== 0 || imageCount === 0) return false;
        return readUInt16LE(input, 2) === TYPE_ICON;
      },
      calculate(input) {
        const nbImages = readUInt16LE(input, 4);
        const imageSize = getImageSize$1(input, 0);
        if (nbImages === 1) return imageSize;
        const images = [];
        for (let imageIndex = 0; imageIndex < nbImages; imageIndex += 1) images.push(getImageSize$1(input, imageIndex));
        return {
          width: imageSize.width,
          height: imageSize.height,
          images
        };
      }
    };
    TYPE_CURSOR = 2;
    CUR = {
      validate(input) {
        const reserved = readUInt16LE(input, 0);
        const imageCount = readUInt16LE(input, 4);
        if (reserved !== 0 || imageCount === 0) return false;
        return readUInt16LE(input, 2) === TYPE_CURSOR;
      },
      calculate: (input) => ICO.calculate(input)
    };
    DDS = {
      validate: (input) => readUInt32LE(input, 0) === 542327876,
      calculate: (input) => ({
        height: readUInt32LE(input, 12),
        width: readUInt32LE(input, 16)
      })
    };
    gifRegexp = /^GIF8[79]a/;
    GIF = {
      validate: (input) => gifRegexp.test(toUTF8String(input, 0, 6)),
      calculate: (input) => ({
        height: readUInt16LE(input, 8),
        width: readUInt16LE(input, 6)
      })
    };
    brandMap = {
      avif: "avif",
      avis: "avif",
      mif1: "heif",
      msf1: "heif",
      heic: "heic",
      heix: "heic",
      hevc: "heic",
      hevx: "heic"
    };
    HEIF = {
      validate(input) {
        if (toUTF8String(input, 4, 8) !== "ftyp") return false;
        const ftypBox = findBox(input, "ftyp", 0);
        if (!ftypBox) return false;
        return toUTF8String(input, ftypBox.offset + 8, ftypBox.offset + 12) in brandMap;
      },
      calculate(input) {
        const metaBox = findBox(input, "meta", 0);
        const iprpBox = metaBox && findBox(input, "iprp", metaBox.offset + 12);
        const ipcoBox = iprpBox && findBox(input, "ipco", iprpBox.offset + 8);
        if (!ipcoBox) throw new TypeError("Invalid HEIF, no ipco box found");
        const type = detectType(input, 8, metaBox.offset);
        const images = [];
        let currentOffset = ipcoBox.offset + 8;
        const ipcoEnd = ipcoBox.offset + ipcoBox.size;
        while (currentOffset < ipcoEnd) {
          const ispeBox = findBox(input, "ispe", currentOffset);
          if (!ispeBox) break;
          if (ispeBox.size < 8) break;
          if (ispeBox.offset + ispeBox.size > ipcoEnd) break;
          const rawWidth = readUInt32BE(input, ispeBox.offset + 12);
          const rawHeight = readUInt32BE(input, ispeBox.offset + 16);
          const clapBox = findBox(input, "clap", currentOffset);
          let width = rawWidth;
          let height = rawHeight;
          if (clapBox && clapBox.offset < ipcoEnd && clapBox.size >= 8) width = rawWidth - readUInt32BE(input, clapBox.offset + 12);
          images.push({
            height,
            width
          });
          const nextOffset = ispeBox.offset + ispeBox.size;
          if (nextOffset <= currentOffset) break;
          currentOffset = nextOffset;
        }
        if (images.length === 0) throw new TypeError("Invalid HEIF, no sizes found");
        return {
          width: images[0].width,
          height: images[0].height,
          type,
          ...images.length > 1 ? { images } : {}
        };
      }
    };
    SIZE_HEADER = 8;
    FILE_LENGTH_OFFSET = 4;
    MIN_ENTRY_LENGTH = 8;
    ENTRY_LENGTH_OFFSET = 4;
    ICON_TYPE_SIZE = {
      ICON: 32,
      "ICN#": 32,
      "icm#": 16,
      icm4: 16,
      icm8: 16,
      "ics#": 16,
      ics4: 16,
      ics8: 16,
      is32: 16,
      s8mk: 16,
      icp4: 16,
      icl4: 32,
      icl8: 32,
      il32: 32,
      l8mk: 32,
      icp5: 32,
      ic11: 32,
      ich4: 48,
      ich8: 48,
      ih32: 48,
      h8mk: 48,
      icp6: 64,
      ic12: 32,
      it32: 128,
      t8mk: 128,
      ic07: 128,
      ic08: 256,
      ic13: 256,
      ic09: 512,
      ic14: 512,
      ic10: 1024
    };
    ICNS = {
      validate: (input) => toUTF8String(input, 0, 4) === "icns",
      calculate(input) {
        const inputLength = input.length;
        const fileLength = readUInt32BE(input, FILE_LENGTH_OFFSET);
        let imageOffset = SIZE_HEADER;
        const images = [];
        while (imageOffset < fileLength && imageOffset < inputLength) {
          if (inputLength - imageOffset < MIN_ENTRY_LENGTH) break;
          const imageHeader = readImageHeader(input, imageOffset);
          const entryLength = imageHeader[1];
          if (entryLength < MIN_ENTRY_LENGTH) break;
          const imageSize = getImageSize(imageHeader[0]);
          if (imageSize.width && imageSize.height) images.push(imageSize);
          const nextOffset = imageOffset + entryLength;
          if (nextOffset <= imageOffset) break;
          imageOffset = nextOffset;
        }
        if (images.length === 0) throw new TypeError("Invalid ICNS, no sizes found");
        return {
          width: images[0].width,
          height: images[0].height,
          ...images.length > 1 ? { images } : {}
        };
      }
    };
    J2C = {
      validate: (input) => readUInt32BE(input, 0) === 4283432785,
      calculate: (input) => ({
        height: readUInt32BE(input, 12),
        width: readUInt32BE(input, 8)
      })
    };
    JP2 = {
      validate(input) {
        if (toUTF8String(input, 4, 8) !== "jP  ") return false;
        const ftypBox = findBox(input, "ftyp", 0);
        if (!ftypBox) return false;
        return toUTF8String(input, ftypBox.offset + 8, ftypBox.offset + 12) === "jp2 ";
      },
      calculate(input) {
        const jp2hBox = findBox(input, "jp2h", 0);
        const ihdrBox = jp2hBox && jp2hBox.size >= 8 && findBox(input, "ihdr", jp2hBox.offset + 8);
        if (ihdrBox && ihdrBox.size >= 8) return {
          height: readUInt32BE(input, ihdrBox.offset + 8),
          width: readUInt32BE(input, ihdrBox.offset + 12)
        };
        throw new TypeError("Unsupported JPEG 2000 format");
      }
    };
    EXIF_MARKER = "45786966";
    APP1_DATA_SIZE_BYTES = 2;
    EXIF_HEADER_BYTES = 6;
    BIG_ENDIAN_BYTE_ALIGN = "4d4d";
    LITTLE_ENDIAN_BYTE_ALIGN = "4949";
    IDF_ENTRY_BYTES = 12;
    JPG = {
      validate: (input) => toHexString(input, 0, 2) === "ffd8",
      calculate(_input) {
        let input = _input.slice(4);
        let orientation;
        let next;
        while (input.length) {
          const i5 = readUInt16BE(input, 0);
          validateInput(input, i5);
          if (input[i5] !== 255) {
            input = input.slice(1);
            continue;
          }
          if (isEXIF(input)) orientation = validateExifBlock(input, i5);
          next = input[i5 + 1];
          if (next === 192 || next === 193 || next === 194) {
            const size = extractSize(input, i5 + 5);
            if (!orientation) return size;
            return {
              height: size.height,
              orientation,
              width: size.width
            };
          }
          input = input.slice(i5 + 2);
        }
        throw new TypeError("Invalid JPG, no size found");
      }
    };
    BitReader = class {
      byteOffset = 2;
      bitOffset = 0;
      input;
      endianness;
      constructor(input, endianness) {
        this.input = input;
        this.endianness = endianness;
      }
      /** Reads a specified number of bits, and move the offset */
      getBits(length = 1) {
        let result = 0;
        let bitsRead = 0;
        while (bitsRead < length) {
          if (this.byteOffset >= this.input.length) throw new Error("Reached end of input");
          const currentByte = this.input[this.byteOffset];
          const bitsLeft = 8 - this.bitOffset;
          const bitsToRead = Math.min(length - bitsRead, bitsLeft);
          if (this.endianness === "little-endian") {
            const mask = (1 << bitsToRead) - 1;
            const bits = currentByte >> this.bitOffset & mask;
            result |= bits << bitsRead;
          } else {
            const bits = (currentByte & (1 << bitsToRead) - 1 << 8 - this.bitOffset - bitsToRead) >> 8 - this.bitOffset - bitsToRead;
            result = result << bitsToRead | bits;
          }
          bitsRead += bitsToRead;
          this.bitOffset += bitsToRead;
          if (this.bitOffset === 8) {
            this.byteOffset++;
            this.bitOffset = 0;
          }
        }
        return result;
      }
    };
    JXLStream = {
      validate: (input) => {
        return toHexString(input, 0, 2) === "ff0a";
      },
      calculate(input) {
        const reader = new BitReader(input, "little-endian");
        const isSmallImage = reader.getBits(1) === 1;
        const height = calculateImageDimension(reader, isSmallImage);
        return {
          width: calculateImageWidth(reader, isSmallImage, reader.getBits(3), height),
          height
        };
      }
    };
    JXL = {
      validate: (input) => {
        if (toUTF8String(input, 4, 8) !== "JXL ") return false;
        const ftypBox = findBox(input, "ftyp", 0);
        if (!ftypBox) return false;
        return toUTF8String(input, ftypBox.offset + 8, ftypBox.offset + 12) === "jxl ";
      },
      calculate(input) {
        const codestream = extractCodestream(input);
        if (codestream) return JXLStream.calculate(codestream);
        throw new Error("No codestream found in JXL container");
      }
    };
    KTX = {
      validate: (input) => {
        const signature = toUTF8String(input, 1, 7);
        return ["KTX 11", "KTX 20"].includes(signature);
      },
      calculate: (input) => {
        const type = input[5] === 49 ? "ktx" : "ktx2";
        const offset = type === "ktx" ? 36 : 20;
        return {
          height: readUInt32LE(input, offset + 4),
          width: readUInt32LE(input, offset),
          type
        };
      }
    };
    pngSignature = "PNG\r\n\n";
    pngImageHeaderChunkName = "IHDR";
    pngFriedChunkName = "CgBI";
    PNG = {
      validate(input) {
        if (pngSignature === toUTF8String(input, 1, 8)) {
          let chunkName = toUTF8String(input, 12, 16);
          if (chunkName === pngFriedChunkName) chunkName = toUTF8String(input, 28, 32);
          if (chunkName !== pngImageHeaderChunkName) throw new TypeError("Invalid PNG");
          return true;
        }
        return false;
      },
      calculate(input) {
        if (toUTF8String(input, 12, 16) === pngFriedChunkName) return {
          height: readUInt32BE(input, 36),
          width: readUInt32BE(input, 32)
        };
        return {
          height: readUInt32BE(input, 20),
          width: readUInt32BE(input, 16)
        };
      }
    };
    PNMTypes = {
      P1: "pbm/ascii",
      P2: "pgm/ascii",
      P3: "ppm/ascii",
      P4: "pbm",
      P5: "pgm",
      P6: "ppm",
      P7: "pam",
      PF: "pfm"
    };
    handlers = {
      default: (lines) => {
        let dimensions = [];
        while (lines.length > 0) {
          const line = lines.shift();
          if (line[0] === "#") continue;
          dimensions = line.split(" ");
          break;
        }
        if (dimensions.length === 2) return {
          height: Number.parseInt(dimensions[1], 10),
          width: Number.parseInt(dimensions[0], 10)
        };
        throw new TypeError("Invalid PNM");
      },
      pam: (lines) => {
        const size = {};
        while (lines.length > 0) {
          const line = lines.shift();
          if (line.length > 16 || line.charCodeAt(0) > 128) continue;
          const [key, value] = line.split(" ");
          if (key && value) size[key.toLowerCase()] = Number.parseInt(value, 10);
          if (size.height && size.width) break;
        }
        if (size.height && size.width) return {
          height: size.height,
          width: size.width
        };
        throw new TypeError("Invalid PAM");
      }
    };
    PNM = {
      validate: (input) => toUTF8String(input, 0, 2) in PNMTypes,
      calculate(input) {
        const type = PNMTypes[toUTF8String(input, 0, 2)];
        const lines = toUTF8String(input, 3).split(/[\r\n]+/);
        return (handlers[type] || handlers.default)(lines);
      }
    };
    PSD = {
      validate: (input) => toUTF8String(input, 0, 4) === "8BPS",
      calculate: (input) => ({
        height: readUInt32BE(input, 14),
        width: readUInt32BE(input, 18)
      })
    };
    svgReg = /<svg\s([^>"']|"[^"]*"|'[^']*')*>/;
    extractorRegExps = {
      height: /\sheight=(['"])([^%]+?)\1/,
      root: svgReg,
      viewbox: /\sviewBox=(['"])(.+?)\1/i,
      width: /\swidth=(['"])([^%]+?)\1/
    };
    INCH_CM = 2.54;
    units = {
      in: 96,
      cm: 96 / INCH_CM,
      em: 16,
      ex: 8,
      m: 96 / INCH_CM * 100,
      mm: 96 / INCH_CM / 10,
      pc: 96 / 72 / 12,
      pt: 96 / 72,
      px: 1
    };
    unitsReg = new RegExp(`^([0-9.]+(?:e\\d+)?)(${Object.keys(units).join("|")})?$`);
    SVG = {
      validate: (input) => svgReg.test(toUTF8String(input, 0, 1e3)),
      calculate(input) {
        const root = extractorRegExps.root.exec(toUTF8String(input));
        if (root) {
          const attrs = parseAttributes(root[0]);
          if (attrs.width != null && attrs.height != null) return calculateByDimensions(attrs);
          if (attrs.viewbox) return calculateByViewbox(attrs, attrs.viewbox);
        }
        throw new TypeError("Invalid SVG");
      }
    };
    TGA = {
      validate(input) {
        return readUInt16LE(input, 0) === 0 && readUInt16LE(input, 4) === 0;
      },
      calculate(input) {
        return {
          height: readUInt16LE(input, 14),
          width: readUInt16LE(input, 12)
        };
      }
    };
    CONSTANTS = {
      TAG: {
        WIDTH: 256,
        HEIGHT: 257,
        COMPRESSION: 259
      },
      TYPE: {
        SHORT: 3,
        LONG: 4,
        LONG8: 16
      },
      ENTRY_SIZE: {
        STANDARD: 12,
        BIG: 20
      },
      COUNT_SIZE: {
        STANDARD: 2,
        BIG: 8
      }
    };
    signatures = /* @__PURE__ */ new Set([
      "49492a00",
      "4d4d002a",
      "49492b00",
      "4d4d002b"
    ]);
    typeHandlers = /* @__PURE__ */ new Map([
      ["bmp", BMP],
      ["cur", CUR],
      ["dds", DDS],
      ["gif", GIF],
      ["heif", HEIF],
      ["icns", ICNS],
      ["ico", ICO],
      ["j2c", J2C],
      ["jp2", JP2],
      ["jpg", JPG],
      ["jxl", JXL],
      ["jxl-stream", JXLStream],
      ["ktx", KTX],
      ["png", PNG],
      ["pnm", PNM],
      ["psd", PSD],
      ["svg", SVG],
      ["tga", TGA],
      ["tiff", {
        validate: (input) => {
          const signature = toHexString(input, 0, 4);
          return signatures.has(signature);
        },
        calculate(input) {
          const format = determineFormat(input);
          if (format.isBigTiff) validateBigTIFFHeader(input, format.isBigEndian);
          const tags = extractTags(readIFD(input, format), format);
          const info2 = {
            height: tags[CONSTANTS.TAG.HEIGHT],
            width: tags[CONSTANTS.TAG.WIDTH],
            type: format.isBigTiff ? "bigtiff" : "tiff"
          };
          if (tags[CONSTANTS.TAG.COMPRESSION]) info2.compression = tags[CONSTANTS.TAG.COMPRESSION];
          if (!info2.width || !info2.height) throw new TypeError("Invalid Tiff. Missing tags");
          return info2;
        }
      }],
      ["webp", {
        validate(input) {
          const riffHeader = "RIFF" === toUTF8String(input, 0, 4);
          const webpHeader = "WEBP" === toUTF8String(input, 8, 12);
          const vp8Header = "VP8" === toUTF8String(input, 12, 15);
          return riffHeader && webpHeader && vp8Header;
        },
        calculate(_input) {
          const chunkHeader = toUTF8String(_input, 12, 16);
          const input = _input.slice(20, 30);
          if (chunkHeader === "VP8X") {
            const extendedHeader = input[0];
            const validStart = (extendedHeader & 192) === 0;
            const validEnd = (extendedHeader & 1) === 0;
            if (validStart && validEnd) return calculateExtended(input);
            throw new TypeError("Invalid WebP");
          }
          if (chunkHeader === "VP8 " && input[0] !== 47) return calculateLossy(input);
          const signature = toHexString(input, 3, 6);
          if (chunkHeader === "VP8L" && signature !== "9d012a") return calculateLossless(input);
          throw new TypeError("Invalid WebP");
        }
      }]
    ]);
    types = Array.from(typeHandlers.keys());
    firstBytes = /* @__PURE__ */ new Map([
      [0, "heif"],
      [56, "psd"],
      [66, "bmp"],
      [68, "dds"],
      [71, "gif"],
      [73, "tiff"],
      [77, "tiff"],
      [82, "webp"],
      [105, "icns"],
      [137, "png"],
      [255, "jpg"]
    ]);
    sortNumeric = (a5, b3) => a5 - b3;
    baseService = {
      propertiesToHash: DEFAULT_HASH_PROPS,
      validateOptions(options) {
        verifyOptions(options);
        if (!options.format) {
          if (isESMImportedImage(options.src)) options.format = resolveDefaultOutputFormat(options.src.format);
          else {
            const inferred = inferSourceFormat(options.src);
            if (inferred) options.format = resolveDefaultOutputFormat(inferred);
          }
        }
        if (options.width) options.width = Math.round(options.width);
        if (options.height) options.height = Math.round(options.height);
        if (options.layout) delete options.layout;
        if (options.fit === "none") delete options.fit;
        return options;
      },
      getHTMLAttributes(options) {
        const { targetWidth, targetHeight } = getTargetDimensions(options);
        const { src, width, height, format, quality, densities, widths, formats, layout, priority, fit, position, background, ...attributes } = options;
        return {
          ...attributes,
          width: targetWidth,
          height: targetHeight,
          loading: attributes.loading ?? "lazy",
          decoding: attributes.decoding ?? "async"
        };
      },
      getSrcSet(options) {
        const { targetWidth, targetHeight } = getTargetDimensions(options);
        const aspectRatio = targetWidth / targetHeight;
        const { widths, densities } = options;
        const targetFormat = options.format;
        let transformedWidths = (widths ?? []).sort(sortNumeric);
        let imageWidth = options.width;
        let maxWidth = Number.POSITIVE_INFINITY;
        if (isESMImportedImage(options.src)) {
          imageWidth = options.src.width;
          maxWidth = imageWidth;
          if (transformedWidths.length > 0 && transformedWidths.at(-1) > maxWidth) {
            transformedWidths = transformedWidths.filter((width) => width <= maxWidth);
            transformedWidths.push(maxWidth);
          }
        }
        transformedWidths = Array.from(new Set(transformedWidths));
        const { width: transformWidth, height: transformHeight, ...transformWithoutDimensions } = options;
        let allWidths = [];
        if (densities) {
          const densityValues = Array.from(new Set(densities.map((density) => {
            if (typeof density === "number") return density;
            else return Number.parseFloat(density);
          })));
          allWidths = densityValues.sort(sortNumeric).map((density) => Math.round(targetWidth * density)).map((width, index) => ({
            width,
            descriptor: `${densityValues[index]}x`
          }));
        } else if (transformedWidths.length > 0) allWidths = transformedWidths.map((width) => ({
          width,
          descriptor: `${width}w`
        }));
        return allWidths.map(({ width, descriptor }) => {
          const height = Math.round(width / aspectRatio);
          return {
            transform: {
              ...transformWithoutDimensions,
              width,
              height
            },
            descriptor,
            attributes: targetFormat ? { type: `image/${targetFormat}` } : {}
          };
        });
      },
      getURL(options, imageConfig2) {
        const searchParams = new URLSearchParams();
        if (isESMImportedImage(options.src)) searchParams.append("href", options.src.src);
        else if (isRemoteAllowed(options.src, imageConfig2)) searchParams.append("href", options.src);
        else return options.src;
        Object.entries({
          w: "width",
          h: "height",
          q: "quality",
          f: "format",
          fit: "fit",
          position: "position",
          background: "background"
        }).forEach(([param, key]) => {
          options[key] && searchParams.append(param, options[key].toString());
        });
        let url = `${joinPaths("/", imageConfig2.endpoint.route)}?${searchParams}`;
        if (imageConfig2.assetQueryParams) {
          const assetQueryString = imageConfig2.assetQueryParams.toString();
          if (assetQueryString) url += "&" + assetQueryString;
        }
        return url;
      },
      parseURL(url) {
        const params = url.searchParams;
        if (!params.has("href")) return;
        return {
          src: params.get("href"),
          width: params.has("w") ? Number.parseInt(params.get("w")) : void 0,
          height: params.has("h") ? Number.parseInt(params.get("h")) : void 0,
          format: params.has("f") ? params.get("f") : void 0,
          quality: params.get("q"),
          fit: params.get("fit"),
          position: params.get("position") ?? void 0,
          background: params.get("background") ?? void 0
        };
      },
      getRemoteSize(url, imageConfig2) {
        return inferRemoteSize(url, imageConfig2);
      }
    };
    Function.prototype.toString.call(Object);
    createAstro("https://astro.build");
    mimes = {
      "3g2": "video/3gpp2",
      "3gp": "video/3gpp",
      "3gpp": "video/3gpp",
      "3mf": "model/3mf",
      "aac": "audio/aac",
      "ac": "application/pkix-attr-cert",
      "adp": "audio/adpcm",
      "adts": "audio/aac",
      "ai": "application/postscript",
      "aml": "application/automationml-aml+xml",
      "amlx": "application/automationml-amlx+zip",
      "amr": "audio/amr",
      "apng": "image/apng",
      "appcache": "text/cache-manifest",
      "appinstaller": "application/appinstaller",
      "appx": "application/appx",
      "appxbundle": "application/appxbundle",
      "asc": "application/pgp-keys",
      "atom": "application/atom+xml",
      "atomcat": "application/atomcat+xml",
      "atomdeleted": "application/atomdeleted+xml",
      "atomsvc": "application/atomsvc+xml",
      "au": "audio/basic",
      "avci": "image/avci",
      "avcs": "image/avcs",
      "avif": "image/avif",
      "aw": "application/applixware",
      "bdoc": "application/bdoc",
      "bin": "application/octet-stream",
      "bmp": "image/bmp",
      "bpk": "application/octet-stream",
      "btf": "image/prs.btif",
      "btif": "image/prs.btif",
      "buffer": "application/octet-stream",
      "ccxml": "application/ccxml+xml",
      "cdfx": "application/cdfx+xml",
      "cdmia": "application/cdmi-capability",
      "cdmic": "application/cdmi-container",
      "cdmid": "application/cdmi-domain",
      "cdmio": "application/cdmi-object",
      "cdmiq": "application/cdmi-queue",
      "cer": "application/pkix-cert",
      "cgm": "image/cgm",
      "cjs": "application/node",
      "class": "application/java-vm",
      "coffee": "text/coffeescript",
      "conf": "text/plain",
      "cpl": "application/cpl+xml",
      "cpt": "application/mac-compactpro",
      "crl": "application/pkix-crl",
      "css": "text/css",
      "csv": "text/csv",
      "cu": "application/cu-seeme",
      "cwl": "application/cwl",
      "cww": "application/prs.cww",
      "davmount": "application/davmount+xml",
      "dbk": "application/docbook+xml",
      "deb": "application/octet-stream",
      "def": "text/plain",
      "deploy": "application/octet-stream",
      "dib": "image/bmp",
      "disposition-notification": "message/disposition-notification",
      "dist": "application/octet-stream",
      "distz": "application/octet-stream",
      "dll": "application/octet-stream",
      "dmg": "application/octet-stream",
      "dms": "application/octet-stream",
      "doc": "application/msword",
      "dot": "application/msword",
      "dpx": "image/dpx",
      "drle": "image/dicom-rle",
      "dsc": "text/prs.lines.tag",
      "dssc": "application/dssc+der",
      "dtd": "application/xml-dtd",
      "dump": "application/octet-stream",
      "dwd": "application/atsc-dwd+xml",
      "ear": "application/java-archive",
      "ecma": "application/ecmascript",
      "elc": "application/octet-stream",
      "emf": "image/emf",
      "eml": "message/rfc822",
      "emma": "application/emma+xml",
      "emotionml": "application/emotionml+xml",
      "eps": "application/postscript",
      "epub": "application/epub+zip",
      "exe": "application/octet-stream",
      "exi": "application/exi",
      "exp": "application/express",
      "exr": "image/aces",
      "ez": "application/andrew-inset",
      "fdf": "application/fdf",
      "fdt": "application/fdt+xml",
      "fits": "image/fits",
      "g3": "image/g3fax",
      "gbr": "application/rpki-ghostbusters",
      "geojson": "application/geo+json",
      "gif": "image/gif",
      "glb": "model/gltf-binary",
      "gltf": "model/gltf+json",
      "gml": "application/gml+xml",
      "gpx": "application/gpx+xml",
      "gram": "application/srgs",
      "grxml": "application/srgs+xml",
      "gxf": "application/gxf",
      "gz": "application/gzip",
      "h261": "video/h261",
      "h263": "video/h263",
      "h264": "video/h264",
      "heic": "image/heic",
      "heics": "image/heic-sequence",
      "heif": "image/heif",
      "heifs": "image/heif-sequence",
      "hej2": "image/hej2k",
      "held": "application/atsc-held+xml",
      "hjson": "application/hjson",
      "hlp": "application/winhlp",
      "hqx": "application/mac-binhex40",
      "hsj2": "image/hsj2",
      "htm": "text/html",
      "html": "text/html",
      "ics": "text/calendar",
      "ief": "image/ief",
      "ifb": "text/calendar",
      "iges": "model/iges",
      "igs": "model/iges",
      "img": "application/octet-stream",
      "in": "text/plain",
      "ini": "text/plain",
      "ink": "application/inkml+xml",
      "inkml": "application/inkml+xml",
      "ipfix": "application/ipfix",
      "iso": "application/octet-stream",
      "its": "application/its+xml",
      "jade": "text/jade",
      "jar": "application/java-archive",
      "jhc": "image/jphc",
      "jls": "image/jls",
      "jp2": "image/jp2",
      "jpe": "image/jpeg",
      "jpeg": "image/jpeg",
      "jpf": "image/jpx",
      "jpg": "image/jpeg",
      "jpg2": "image/jp2",
      "jpgm": "image/jpm",
      "jpgv": "video/jpeg",
      "jph": "image/jph",
      "jpm": "image/jpm",
      "jpx": "image/jpx",
      "js": "text/javascript",
      "json": "application/json",
      "json5": "application/json5",
      "jsonld": "application/ld+json",
      "jsonml": "application/jsonml+json",
      "jsx": "text/jsx",
      "jt": "model/jt",
      "jxl": "image/jxl",
      "jxr": "image/jxr",
      "jxra": "image/jxra",
      "jxrs": "image/jxrs",
      "jxs": "image/jxs",
      "jxsc": "image/jxsc",
      "jxsi": "image/jxsi",
      "jxss": "image/jxss",
      "kar": "audio/midi",
      "ktx": "image/ktx",
      "ktx2": "image/ktx2",
      "less": "text/less",
      "lgr": "application/lgr+xml",
      "list": "text/plain",
      "litcoffee": "text/coffeescript",
      "log": "text/plain",
      "lostxml": "application/lost+xml",
      "lrf": "application/octet-stream",
      "m1v": "video/mpeg",
      "m21": "application/mp21",
      "m2a": "audio/mpeg",
      "m2t": "video/mp2t",
      "m2ts": "video/mp2t",
      "m2v": "video/mpeg",
      "m3a": "audio/mpeg",
      "m4a": "audio/mp4",
      "m4p": "application/mp4",
      "m4s": "video/iso.segment",
      "ma": "application/mathematica",
      "mads": "application/mads+xml",
      "maei": "application/mmt-aei+xml",
      "man": "text/troff",
      "manifest": "text/cache-manifest",
      "map": "application/json",
      "mar": "application/octet-stream",
      "markdown": "text/markdown",
      "mathml": "application/mathml+xml",
      "mb": "application/mathematica",
      "mbox": "application/mbox",
      "md": "text/markdown",
      "mdx": "text/mdx",
      "me": "text/troff",
      "mesh": "model/mesh",
      "meta4": "application/metalink4+xml",
      "metalink": "application/metalink+xml",
      "mets": "application/mets+xml",
      "mft": "application/rpki-manifest",
      "mid": "audio/midi",
      "midi": "audio/midi",
      "mime": "message/rfc822",
      "mj2": "video/mj2",
      "mjp2": "video/mj2",
      "mjs": "text/javascript",
      "mml": "text/mathml",
      "mods": "application/mods+xml",
      "mov": "video/quicktime",
      "mp2": "audio/mpeg",
      "mp21": "application/mp21",
      "mp2a": "audio/mpeg",
      "mp3": "audio/mpeg",
      "mp4": "video/mp4",
      "mp4a": "audio/mp4",
      "mp4s": "application/mp4",
      "mp4v": "video/mp4",
      "mpd": "application/dash+xml",
      "mpe": "video/mpeg",
      "mpeg": "video/mpeg",
      "mpf": "application/media-policy-dataset+xml",
      "mpg": "video/mpeg",
      "mpg4": "video/mp4",
      "mpga": "audio/mpeg",
      "mpp": "application/dash-patch+xml",
      "mrc": "application/marc",
      "mrcx": "application/marcxml+xml",
      "ms": "text/troff",
      "mscml": "application/mediaservercontrol+xml",
      "msh": "model/mesh",
      "msi": "application/octet-stream",
      "msix": "application/msix",
      "msixbundle": "application/msixbundle",
      "msm": "application/octet-stream",
      "msp": "application/octet-stream",
      "mtl": "model/mtl",
      "mts": "video/mp2t",
      "musd": "application/mmt-usd+xml",
      "mxf": "application/mxf",
      "mxmf": "audio/mobile-xmf",
      "mxml": "application/xv+xml",
      "n3": "text/n3",
      "nb": "application/mathematica",
      "nq": "application/n-quads",
      "nt": "application/n-triples",
      "obj": "model/obj",
      "oda": "application/oda",
      "oga": "audio/ogg",
      "ogg": "audio/ogg",
      "ogv": "video/ogg",
      "ogx": "application/ogg",
      "omdoc": "application/omdoc+xml",
      "onepkg": "application/onenote",
      "onetmp": "application/onenote",
      "onetoc": "application/onenote",
      "onetoc2": "application/onenote",
      "opf": "application/oebps-package+xml",
      "opus": "audio/ogg",
      "otf": "font/otf",
      "owl": "application/rdf+xml",
      "oxps": "application/oxps",
      "p10": "application/pkcs10",
      "p7c": "application/pkcs7-mime",
      "p7m": "application/pkcs7-mime",
      "p7s": "application/pkcs7-signature",
      "p8": "application/pkcs8",
      "pdf": "application/pdf",
      "pfr": "application/font-tdpfr",
      "pgp": "application/pgp-encrypted",
      "pkg": "application/octet-stream",
      "pki": "application/pkixcmp",
      "pkipath": "application/pkix-pkipath",
      "pls": "application/pls+xml",
      "png": "image/png",
      "prc": "model/prc",
      "prf": "application/pics-rules",
      "provx": "application/provenance+xml",
      "ps": "application/postscript",
      "pskcxml": "application/pskc+xml",
      "pti": "image/prs.pti",
      "qt": "video/quicktime",
      "raml": "application/raml+yaml",
      "rapd": "application/route-apd+xml",
      "rdf": "application/rdf+xml",
      "relo": "application/p2p-overlay+xml",
      "rif": "application/reginfo+xml",
      "rl": "application/resource-lists+xml",
      "rld": "application/resource-lists-diff+xml",
      "rmi": "audio/midi",
      "rnc": "application/relax-ng-compact-syntax",
      "rng": "application/xml",
      "roa": "application/rpki-roa",
      "roff": "text/troff",
      "rq": "application/sparql-query",
      "rs": "application/rls-services+xml",
      "rsat": "application/atsc-rsat+xml",
      "rsd": "application/rsd+xml",
      "rsheet": "application/urc-ressheet+xml",
      "rss": "application/rss+xml",
      "rtf": "text/rtf",
      "rtx": "text/richtext",
      "rusd": "application/route-usd+xml",
      "s3m": "audio/s3m",
      "sbml": "application/sbml+xml",
      "scq": "application/scvp-cv-request",
      "scs": "application/scvp-cv-response",
      "sdp": "application/sdp",
      "senmlx": "application/senml+xml",
      "sensmlx": "application/sensml+xml",
      "ser": "application/java-serialized-object",
      "setpay": "application/set-payment-initiation",
      "setreg": "application/set-registration-initiation",
      "sgi": "image/sgi",
      "sgm": "text/sgml",
      "sgml": "text/sgml",
      "shex": "text/shex",
      "shf": "application/shf+xml",
      "shtml": "text/html",
      "sieve": "application/sieve",
      "sig": "application/pgp-signature",
      "sil": "audio/silk",
      "silo": "model/mesh",
      "siv": "application/sieve",
      "slim": "text/slim",
      "slm": "text/slim",
      "sls": "application/route-s-tsid+xml",
      "smi": "application/smil+xml",
      "smil": "application/smil+xml",
      "snd": "audio/basic",
      "so": "application/octet-stream",
      "spdx": "text/spdx",
      "spp": "application/scvp-vp-response",
      "spq": "application/scvp-vp-request",
      "spx": "audio/ogg",
      "sql": "application/sql",
      "sru": "application/sru+xml",
      "srx": "application/sparql-results+xml",
      "ssdl": "application/ssdl+xml",
      "ssml": "application/ssml+xml",
      "stk": "application/hyperstudio",
      "stl": "model/stl",
      "stpx": "model/step+xml",
      "stpxz": "model/step-xml+zip",
      "stpz": "model/step+zip",
      "styl": "text/stylus",
      "stylus": "text/stylus",
      "svg": "image/svg+xml",
      "svgz": "image/svg+xml",
      "swidtag": "application/swid+xml",
      "t": "text/troff",
      "t38": "image/t38",
      "td": "application/urc-targetdesc+xml",
      "tei": "application/tei+xml",
      "teicorpus": "application/tei+xml",
      "text": "text/plain",
      "tfi": "application/thraud+xml",
      "tfx": "image/tiff-fx",
      "tif": "image/tiff",
      "tiff": "image/tiff",
      "toml": "application/toml",
      "tr": "text/troff",
      "trig": "application/trig",
      "ts": "video/mp2t",
      "tsd": "application/timestamped-data",
      "tsv": "text/tab-separated-values",
      "ttc": "font/collection",
      "ttf": "font/ttf",
      "ttl": "text/turtle",
      "ttml": "application/ttml+xml",
      "txt": "text/plain",
      "u3d": "model/u3d",
      "u8dsn": "message/global-delivery-status",
      "u8hdr": "message/global-headers",
      "u8mdn": "message/global-disposition-notification",
      "u8msg": "message/global",
      "ubj": "application/ubjson",
      "uri": "text/uri-list",
      "uris": "text/uri-list",
      "urls": "text/uri-list",
      "vcard": "text/vcard",
      "vrml": "model/vrml",
      "vtt": "text/vtt",
      "vxml": "application/voicexml+xml",
      "war": "application/java-archive",
      "wasm": "application/wasm",
      "wav": "audio/wav",
      "weba": "audio/webm",
      "webm": "video/webm",
      "webmanifest": "application/manifest+json",
      "webp": "image/webp",
      "wgsl": "text/wgsl",
      "wgt": "application/widget",
      "wif": "application/watcherinfo+xml",
      "wmf": "image/wmf",
      "woff": "font/woff",
      "woff2": "font/woff2",
      "wrl": "model/vrml",
      "wsdl": "application/wsdl+xml",
      "wspolicy": "application/wspolicy+xml",
      "x3d": "model/x3d+xml",
      "x3db": "model/x3d+fastinfoset",
      "x3dbz": "model/x3d+binary",
      "x3dv": "model/x3d-vrml",
      "x3dvz": "model/x3d+vrml",
      "x3dz": "model/x3d+xml",
      "xaml": "application/xaml+xml",
      "xav": "application/xcap-att+xml",
      "xca": "application/xcap-caps+xml",
      "xcs": "application/calendar+xml",
      "xdf": "application/xcap-diff+xml",
      "xdssc": "application/dssc+xml",
      "xel": "application/xcap-el+xml",
      "xenc": "application/xenc+xml",
      "xer": "application/patch-ops-error+xml",
      "xfdf": "application/xfdf",
      "xht": "application/xhtml+xml",
      "xhtml": "application/xhtml+xml",
      "xhvml": "application/xv+xml",
      "xlf": "application/xliff+xml",
      "xm": "audio/xm",
      "xml": "text/xml",
      "xns": "application/xcap-ns+xml",
      "xop": "application/xop+xml",
      "xpl": "application/xproc+xml",
      "xsd": "application/xml",
      "xsf": "application/prs.xsf+xml",
      "xsl": "application/xml",
      "xslt": "application/xml",
      "xspf": "application/xspf+xml",
      "xvm": "application/xv+xml",
      "xvml": "application/xv+xml",
      "yaml": "text/yaml",
      "yang": "application/yang",
      "yin": "application/yin+xml",
      "yml": "text/yaml",
      "zip": "application/zip"
    };
    createAstro("https://astro.build");
    createAstro("https://astro.build");
    SsrRuntimeFontFileUrlResolver = class {
      #urls;
      constructor({ urls }) {
        this.#urls = urls;
      }
      resolve(url, requestUrl) {
        if (!this.#urls.has(url)) return null;
        if (!url.startsWith("/")) return url;
        if (!requestUrl) throw new AstroError(MissingGetFontFileRequestUrl);
        return `${requestUrl.origin}${url}`;
      }
    };
    new SsrRuntimeFontFileUrlResolver({ urls: /* @__PURE__ */ new Set(null) });
    createConsoleLogger({ level });
    imageConfig = {
      "endpoint": { "route": "/_image" },
      "service": {
        "entrypoint": "astro/assets/services/noop",
        "config": {}
      },
      "dangerouslyProcessSVG": false,
      "domains": [],
      "remotePatterns": [],
      "responsiveStyles": false
    };
    Object.defineProperties(imageConfig, {
      assetQueryParams: {
        value: void 0,
        enumerable: false,
        configurable: true
      },
      staticImageConfig: {
        value: {
          "base": "/",
          "assetsDir": "_astro"
        },
        enumerable: false,
        configurable: true
      }
    });
    fnv1a52 = (str) => {
      const len = str.length;
      let i5 = 0, t0 = 0, v0 = 8997, t1 = 0, v1 = 33826, t22 = 0, v22 = 40164, t32 = 0, v32 = 52210;
      while (i5 < len) {
        v0 ^= str.charCodeAt(i5++);
        t0 = v0 * 435;
        t1 = v1 * 435;
        t22 = v22 * 435;
        t32 = v32 * 435;
        t22 += v0 << 8;
        t32 += v1 << 8;
        t1 += t0 >>> 16;
        v0 = t0 & 65535;
        t22 += t1 >>> 16;
        v1 = t1 & 65535;
        v32 = t32 + (t22 >>> 16) & 65535;
        v22 = t22 & 65535;
      }
      return (v32 & 15) * 281474976710656 + v22 * 4294967296 + v1 * 65536 + (v0 ^ v32 >> 4);
    };
    etag = (payload, weak = false) => {
      return (weak ? 'W/"' : '"') + fnv1a52(payload).toString(36) + payload.length.toString(36) + '"';
    };
    generic_exports = /* @__PURE__ */ __exportAll({ GET: () => GET });
    GET = async ({ request, logger }) => {
      try {
        const imageService = await getConfiguredImageService();
        if (!("transform" in imageService)) throw new Error("Configured image service is not a local service");
        const url = new URL(request.url);
        const transform = await imageService.parseURL(url, imageConfig, logger);
        if (!transform?.src) throw new Error("Incorrect transform returned by `parseURL`");
        let inputBuffer = void 0;
        const isRemoteImage2 = isRemotePath(transform.src);
        if (isRemoteImage2 && isRemoteAllowed(transform.src, imageConfig) === false) return new Response("Forbidden", { status: 403 });
        const sourceUrl = new URL(transform.src, url.origin);
        if (!isRemoteImage2 && sourceUrl.origin !== url.origin) return new Response("Forbidden", { status: 403 });
        inputBuffer = await loadImage(sourceUrl, isRemoteImage2 ? new Headers() : request.headers, imageConfig, isRemoteImage2);
        if (!inputBuffer) return new Response("Not Found", { status: 404 });
        const { data, format } = await imageService.transform(new Uint8Array(inputBuffer), transform, imageConfig, logger);
        return new Response(data, {
          status: 200,
          headers: {
            "Content-Type": lookup(format) ?? `image/${format}`,
            "Cache-Control": "public, max-age=31536000",
            ETag: etag(data.toString()),
            Date: (/* @__PURE__ */ new Date()).toUTCString()
          }
        });
      } catch (err) {
        logger.error(`Could not process image request: ${err}`);
        return new Response("Internal Server Error", { status: 500 });
      }
    };
    generic___js_exports = /* @__PURE__ */ __exportAll({ page: () => page });
    page = () => generic_exports;
  }
});

// dist/server/chunks/astro-component_DDVfaKHC.mjs
function baseCreateComponent(cb, moduleId, propagation) {
  const name = moduleId?.split("/").pop()?.replace(".astro", "") ?? "";
  const fn2 = function(result, props, slots) {
    if (arguments.length !== 3 || !result || typeof result !== "object") throw new AstroError({
      ...InvalidComponentArgs,
      message: InvalidComponentArgs.message(name)
    });
    return cb(result, props, slots);
  };
  Object.defineProperty(fn2, "name", {
    value: name,
    writable: false
  });
  fn2.isAstroComponentFactory = true;
  fn2.moduleId = moduleId;
  fn2.propagation = propagation;
  return fn2;
}
function createComponentWithOptions(opts) {
  return baseCreateComponent(opts.factory, opts.moduleId, opts.propagation);
}
function createComponent(arg1, moduleId, propagation) {
  if (typeof arg1 === "function") return baseCreateComponent(arg1, moduleId, propagation);
  else return createComponentWithOptions(arg1);
}
var init_astro_component_DDVfaKHC = __esm({
  "dist/server/chunks/astro-component_DDVfaKHC.mjs"() {
    "use strict";
    init_sequence_B9v7HEpr();
  }
});

// dist/server/chunks/Hero_DZTVkbzb.mjs
var $$Hero;
var init_Hero_DZTVkbzb = __esm({
  "dist/server/chunks/Hero_DZTVkbzb.mjs"() {
    "use strict";
    init_sequence_B9v7HEpr();
    init_astro_component_DDVfaKHC();
    init_compiler_DhrHkWyD();
    createAstro("https://astro.build");
    $$Hero = createComponent(($$result, $$props, $$slots) => {
      const Astro = $$result.createAstro($$props, $$slots);
      Astro.self = $$Hero;
      const { align = "center", tagline, title } = Astro.props;
      return renderTemplate`${maybeRenderHead($$result)}<div${addAttribute(["hero stack gap-4", align], "class:list")} data-astro-cid-ge2uvauf><div class="stack gap-2" data-astro-cid-ge2uvauf><h1 class="title" data-astro-cid-ge2uvauf>${title}</h1>${tagline && renderTemplate`<p class="tagline" data-astro-cid-ge2uvauf>${tagline}</p>`}</div>${renderSlot($$result, $$slots["default"])}</div>`;
    }, "/src/components/Hero.astro", void 0);
  }
});

// dist/server/chunks/site_BwxtwQbp.mjs
function isFilePath(pathname) {
  return /\.(xml|txt|json|md|png|jpe?g|gif|svg|ico|webp|avif|js|mjs|css|map|woff2?|ttf|webmanifest|pdf|html?)$/i.test(pathname);
}
function absolute(path) {
  return path.startsWith("http") ? path : `${SITE_URL}${path.startsWith("/") ? "" : "/"}${path}`;
}
function canonicalPath(pathname) {
  if (pathname === "" || pathname === "/") return "/";
  return isFilePath(pathname) ? pathname : `${pathname.replace(/\/+$/, "")}/`;
}
function markdownPath(pathname) {
  const path = canonicalPath(pathname);
  return path === "/" ? "/index.md" : `${path.replace(/\/$/, "")}.md`;
}
function jobStructured(section, job, pathname) {
  const url = absolute(canonicalPath(pathname));
  const name = job.jobName ?? "";
  return [{
    "@type": "WebPage",
    name,
    url,
    ...job.jobDescription ? { description: job.jobDescription } : {},
    isPartOf: {
      "@type": "WebSite",
      name: SITE_NAME,
      url: `${SITE_URL}/`
    }
  }, {
    "@type": "BreadcrumbList",
    itemListElement: [{
      "@type": "ListItem",
      position: 1,
      name: section.name,
      item: absolute(section.path)
    }, {
      "@type": "ListItem",
      position: 2,
      name,
      item: url
    }]
  }];
}
var SITE_URL, SITE_NAME, SITE_SUMMARY, API_URL, OPENAPI_URL, API_DOCS_URL, SOURCE_URL, SEARCH_ENDPOINT, SEARCH_INSTRUCTIONS, MCP_URL;
var init_site_BwxtwQbp = __esm({
  "dist/server/chunks/site_BwxtwQbp.mjs"() {
    "use strict";
    SITE_URL = "https://delay.bunny.chaika.me";
    SITE_NAME = "Action-Delay-API for Bunny";
    SITE_SUMMARY = "Action-Delay-API makes a real change through the Bunny (bunny.net) API about once a minute (a DNS record, an edge script, an edge rule, a Shield WAF rule, a cache purge, a storage upload) and times how long it takes to become visible at the edge from probe locations around the world. It also measures response times of cloud platforms and storage services. It is independently run and not a Bunny product.";
    API_URL = "https://api.bunny.chaika.me";
    OPENAPI_URL = `${API_URL}/swagger/v1/swagger.json`;
    API_DOCS_URL = `${API_URL}/swagger/index.html`;
    SOURCE_URL = "https://github.com/Tyler-OBrien/Action-Delay-API";
    SEARCH_ENDPOINT = `${SITE_URL}/.well-known/search?q={query}`;
    SEARCH_INSTRUCTIONS = "Use this search API to find Bunny delay jobs, performance tests and probe locations on this site by name, instead of crawling individual pages. Results are returned in Markdown.";
    MCP_URL = `${SITE_URL}/mcp`;
  }
});

// dist/server/chunks/BaseLayout_CgBOPiAB.mjs
async function renderScript(result, id) {
  const inlined = result.inlinedScripts.get(id);
  let content = "";
  if (inlined != null) {
    if (inlined) content = `<script type="module">${inlined}</script>`;
  } else {
    const resolved = await result.resolve(id);
    content = `<script type="module" src="${result.userAssetsBase ? (result.base === "/" ? "" : result.base) + result.userAssetsBase : ""}${resolved}"></script>`;
  }
  return createRenderInstruction({
    type: "script",
    id,
    content
  });
}
function matchingPath(pathname, to) {
  const path = `${pathname.replace(/\/+$/, "")}/`;
  if (path.startsWith("/job/")) {
    const job = path.slice(5, -1).toLowerCase();
    const same = SAME_CHANGE.find((change) => Object.values(change.jobs).some((j5) => j5.job === job))?.jobs[to];
    return same ? `/job/${same.job}/` : "/delay/";
  }
  return SHARED.find((page20) => path.startsWith(page20)) ?? "/";
}
var $$MainHead, iconPaths, $$Icon, $$ThemeToggle, $$Nav, $$Footer, SITES, SAME_CHANGE, SHARED, $$SiteSwitcher, $$BaseLayout;
var init_BaseLayout_CgBOPiAB = __esm({
  "dist/server/chunks/BaseLayout_CgBOPiAB.mjs"() {
    "use strict";
    init_sequence_B9v7HEpr();
    init_astro_component_DDVfaKHC();
    init_compiler_DhrHkWyD();
    init_site_BwxtwQbp();
    createAstro("https://astro.build");
    $$MainHead = createComponent(($$result, $$props, $$slots) => {
      const Astro = $$result.createAstro($$props, $$slots);
      Astro.self = $$MainHead;
      const { title: given, description: givenDescription, noindex = false, structured = [] } = Astro.props;
      const description = givenDescription || "Live propagation delay of Bunny (bunny.net) configuration changes, plus performance tests of cloud platforms, measured from probe locations worldwide.";
      const shown = (given || "Action-Delay-API for Bunny").replace(/\s*[|—·-]\s*Action[- ]Delay[- ]API$/, "").replace(/^Action-Delay-API\s*[|—·-]\s*/, "");
      const title = shown === "Action-Delay-API for Bunny" ? SITE_NAME : `${shown} | ${SITE_NAME}`;
      const path = canonicalPath(Astro.url.pathname);
      const canonical = absolute(path);
      const image = absolute("/og.png");
      const jsonLd = (value) => JSON.stringify(value).replace(/</g, "\\u003c");
      return renderTemplate`<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><meta name="description"${addAttribute(description, "content")}><link rel="canonical"${addAttribute(canonical, "href")}><meta name="robots"${addAttribute(noindex ? "noindex, follow" : "index, follow, max-image-preview:large, max-snippet:-1", "content")}><meta name="generator"${addAttribute(Astro.generator, "content")}><meta property="og:site_name"${addAttribute(SITE_NAME, "content")}><meta property="og:type" content="website"><meta property="og:title"${addAttribute(shown, "content")}><meta property="og:description"${addAttribute(description, "content")}><meta property="og:url"${addAttribute(canonical, "content")}><meta property="og:image"${addAttribute(image, "content")}><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Action-Delay-API: how long Bunny changes take to reach the edge"><meta property="og:locale" content="en_US"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title"${addAttribute(shown, "content")}><meta name="twitter:description"${addAttribute(description, "content")}><meta name="twitter:image"${addAttribute(image, "content")}><link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="manifest" href="/manifest.webmanifest"><link rel="sitemap" type="application/xml" href="/sitemap.xml"><!-- For programs: this page as Markdown, a guide to the site, and where its API and tools are --><link rel="alternate" type="text/markdown"${addAttribute(markdownPath(path), "href")}><link rel="describedby" type="text/plain" href="/llms.txt"><link rel="ai-catalog" href="/.well-known/ai-catalog.json"><link rel="api-catalog" href="/.well-known/api-catalog"><meta name="agent:instructions"${addAttribute(SEARCH_INSTRUCTIONS, "content")}><meta name="agent:endpoint"${addAttribute(SEARCH_ENDPOINT, "content")}><meta name="agent:method" content="GET">${structured.map((item) => renderTemplate`<script type="application/ld+json">${unescapeHTML(jsonLd({
        "@context": "https://schema.org",
        ...item
      }))}<\/script>`)}<script>
	// This code is inlined in the head to make dark mode instant & blocking.
	const getThemePreference = () => {
		if (typeof localStorage !== 'undefined' && localStorage.getItem('theme')) {
			return localStorage.getItem('theme');
		}
		return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
	};
	const isDark = getThemePreference() === 'dark';
	document.documentElement.classList[isDark ? 'add' : 'remove']('theme-dark');

	if (typeof localStorage !== 'undefined') {
		// Watch the document element and persist user preference when it changes.
		const observer = new MutationObserver(() => {
			const isDark = document.documentElement.classList.contains('theme-dark');
			localStorage.setItem('theme', isDark ? 'dark' : 'light');
		});
		observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
	}
<\/script>`;
    }, "/src/components/MainHead.astro", void 0);
    iconPaths = {
      "terminal-window": `<path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="m80 96 40 32-40 32m56 0h40"/><rect width="192" height="160" x="32" y="48" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16.97" rx="8.5"/>`,
      trophy: `<path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M56 56v55.1c0 39.7 31.8 72.6 71.5 72.9a72 72 0 0 0 72.5-72V56a8 8 0 0 0-8-8H64a8 8 0 0 0-8 8Zm40 168h64m-32-40v40"/><path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M198.2 128h9.8a32 32 0 0 0 32-32V80a8 8 0 0 0-8-8h-32M58 128H47.9a32 32 0 0 1-32-32V80a8 8 0 0 1 8-8h32"/>`,
      strategy: `<circle cx="68" cy="188" r="28" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/><path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="m40 72 40 40m0-40-40 40m136 56 40 40m0-40-40 40M136 80V40h40"/><path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="m136 40 16 16c40 40 8 88-24 96"/>`,
      "paper-plane-tilt": `<path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M210.3 35.9 23.9 88.4a8 8 0 0 0-1.2 15l85.6 40.5a7.8 7.8 0 0 1 3.8 3.8l40.5 85.6a8 8 0 0 0 15-1.2l52.5-186.4a7.9 7.9 0 0 0-9.8-9.8Zm-99.4 109.2 45.2-45.2"/>`,
      "arrow-right": `<path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M40 128h176m-72-72 72 72-72 72"/>`,
      "arrow-left": `<path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M216 128H40m72-72-72 72 72 72"/>`,
      code: `<path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="m64 88-48 40 48 40m128-80 48 40-48 40M160 40 96 216"/>`,
      "microphone-stage": `<circle cx="168" cy="88" r="64" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/><path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="m213.3 133.3-90.6-90.6M100 156l-12 12m16.8-70.1L28.1 202.5a7.9 7.9 0 0 0 .8 10.4l14.2 14.2a7.9 7.9 0 0 0 10.4.8l104.6-76.7"/>`,
      "pencil-line": `<path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M96 216H48a8 8 0 0 1-8-8v-44.7a7.9 7.9 0 0 1 2.3-5.6l120-120a8 8 0 0 1 11.4 0l44.6 44.6a8 8 0 0 1 0 11.4Zm40-152 56 56"/><path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M216 216H96l-55.5-55.5M164 92l-96 96"/>`,
      "rocket-launch": `<path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M94.1 184.6c-11.4 33.9-56.6 33.9-56.6 33.9s0-45.2 33.9-56.6m124.5-56.5L128 173.3 82.7 128l67.9-67.9C176.3 34.4 202 34.7 213 36.3a7.8 7.8 0 0 1 6.7 6.7c1.6 11 1.9 36.7-23.8 62.4Z"/><path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M184.6 116.7v64.6a8 8 0 0 1-2.4 5.6l-32.3 32.4a8 8 0 0 1-13.5-4.1l-8.4-41.9m11.3-101.9H74.7a8 8 0 0 0-5.6 2.4l-32.4 32.3a8 8 0 0 0 4.1 13.5l41.9 8.4"/>`,
      list: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M40 128h176M40 64h176M40 192h176"/>`,
      heart: `<path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M128 216S28 160 28 92a52 52 0 0 1 100-20h0a52 52 0 0 1 100 20c0 68-100 124-100 124Z"/>`,
      "moon-stars": `<path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M216 112V64m24 24h-48m-24-64v32m16-16h-32m65 113A92 92 0 0 1 103 39h0a92 92 0 1 0 114 114Z"/>`,
      sun: `<circle cx="128" cy="128" r="60" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/><path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M128 36V16M63 63 49 49m-13 79H16m47 65-14 14m79 13v20m65-47 14 14m13-79h20m-47-65 14-14"/>`,
      "twitter-logo": `<path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M128 88c0-22 18.5-40.3 40.5-40a40 40 0 0 1 36.2 24H240l-32.3 32.3A127.9 127.9 0 0 1 80 224c-32 0-40-12-40-12s32-12 48-36c0 0-64-32-48-120 0 0 40 40 88 48Z"/>`,
      "codepen-logo": `<path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="m232 101-104 59-104-59 100.1-56.8a8.3 8.3 0 0 1 7.8 0Z"/><path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="m232 165-100.1 56.8a8.3 8.3 0 0 1-7.8 0L24 165l104-59Zm0-64v64M24 101v64m104-5v62.8m0-179.6V106"/>`,
      "github-logo": `<g stroke-linecap="round" stroke-linejoin="round"><path fill="none" stroke-width="14.7" d="M55.7 167.2c13.9 1 21.3 13.1 22.2 14.6 4.2 7.2 10.4 9.6 18.3 7.1l1.1-3.4a60.3 60.3 0 0 1-25.8-11.9c-12-10.1-18-25.6-18-46.3"/><path fill="none" stroke-width="16" d="M61.4 205.1a24.5 24.5 0 0 1-3-6.1c-3.2-7.9-7.1-10.6-7.8-11.1l-1-.6c-2.4-1.6-9.5-6.5-7.2-13.9 1.4-4.5 6-7.2 12.3-7.2h.8c4 .3 7.6 1.5 10.7 3.2-9.1-10.1-13.6-24.3-13.6-42.3 0-11.3 3.5-21.7 10.1-30.4A46.7 46.7 0 0 1 65 67.3a8.3 8.3 0 0 1 5-4.7c2.8-.9 13.3-2.7 33.2 9.9a105 105 0 0 1 50.5 0c19.9-12.6 30.4-10.8 33.2-9.9 2.3.7 4.1 2.4 5 4.7 5 12.7 4 23.2 2.6 29.4 6.7 8.7 10 18.9 10 30.4 0 42.6-25.8 54.7-43.6 58.7 1.4 4.1 2.2 8.8 2.2 13.7l-.1 23.4v2.3"/><path fill="none" stroke-width="16" d="M160.9 185.7c1.4 4.1 2.2 8.8 2.2 13.7l-.1 23.4v2.3A98.6 98.6 0 1 0 61.4 205c-1.4-2.1-11.3-17.5-11.8-17.8-2.4-1.6-9.5-6.5-7.2-13.9 1.4-4.5 6-7.2 12.3-7.2h.8c4 .3 7.6 1.5 10.7 3.2-9.1-10.1-13.6-24.3-13.6-42.3 0-11.3 3.5-21.7 10.1-30.4A46.4 46.4 0 0 1 65 67.3a8.3 8.3 0 0 1 5-4.7c2.8-.9 13.3-2.7 33.2 9.9a105 105 0 0 1 50.5 0c19.9-12.6 30.4-10.8 33.2-9.9 2.3.7 4.1 2.4 5 4.7 5 12.7 4 23.2 2.6 29.4 6.7 8.7 10 18.9 10 30.4.1 42.6-25.8 54.7-43.6 58.6z"/><path fill="none" stroke-width="18.7" d="m170.1 203.3 17.3-12 17.2-18.7 9.5-26.6v-27.9l-9.5-27.5" /><path fill="none" stroke-width="22.7" d="m92.1 57.3 23.3-4.6 18.7-1.4 29.3 5.4m-110 32.6-8 16-4 21.4.6 20.3 3.4 13" /><path fill="none" stroke-width="13.3" d="M28.8 133a100 100 0 0 0 66.9 94.4v-8.7c-22.4 1.8-33-11.5-35.6-19.8-3.4-8.6-7.8-11.4-8.5-11.8"/></g>`,
      "twitch-logo": `<path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M165 200h-42a8 8 0 0 0-5 2l-46 38v-40H48a8 8 0 0 1-8-8V48a8 8 0 0 1 8-8h160a8 8 0 0 1 8 8v108a8 8 0 0 1-3 6l-43 36a8 8 0 0 1-5 2Zm3-112v48m-48-48v48"/>`,
      "youtube-logo": `<path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="m160 128-48-32v64l48-32z"/><path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M24 128c0 30 3 47 5 56a16 16 0 0 0 10 11c34 13 89 13 89 13s56 0 89-13a16 16 0 0 0 10-11c2-9 5-26 5-56s-3-47-5-56a16 16 0 0 0-10-11c-33-13-89-13-89-13s-55 0-89 13a16 16 0 0 0-10 11c-2 9-5 26-5 56Z"/>`,
      "dribbble-logo": `<circle cx="128" cy="128" r="96" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/><path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M71 205a160 160 0 0 1 137-77l16 1m-36-76a160 160 0 0 1-124 59 165 165 0 0 1-30-3"/><path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M86 42a161 161 0 0 1 74 177"/>`,
      "discord-logo": `<circle stroke="none" cx="96" cy="144" r="12"/><circle stroke="none" cx="160" cy="144" r="12"/><path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M74 80a175 175 0 0 1 54-8 175 175 0 0 1 54 8m0 96a175 175 0 0 1-54 8 175 175 0 0 1-54-8"/><path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="m155 182 12 24a8 8 0 0 0 9 4c25-6 46-16 61-30a8 8 0 0 0 3-8L206 59a8 8 0 0 0-5-5 176 176 0 0 0-30-9 8 8 0 0 0-9 5l-8 24m-53 108-12 24a8 8 0 0 1-9 4c-25-6-46-16-61-30a8 8 0 0 1-3-8L50 59a8 8 0 0 1 5-5 176 176 0 0 1 30-9 8 8 0 0 1 9 5l8 24"/>`,
      "linkedin-logo": `<rect width="184" height="184" x="36" y="36" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" rx="8"/><path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M120 112v64m-32-64v64m32-36a28 28 0 0 1 56 0v36"/><circle stroke="none" cx="88" cy="80" r="12"/>`,
      "instagram-logo": `<circle cx="128" cy="128" r="40" fill="none" stroke-miterlimit="10" stroke-width="16"/><rect width="184" height="184" x="36" y="36" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" rx="48"/><circle cx="180" cy="76" r="12" stroke="none" />`,
      "tiktok-logo": `<path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="16" d="M168 106a96 96 0 0 0 56 18V84a56 56 0 0 1-56-56h-40v128a28 28 0 1 1-40-25V89a68 68 0 1 0 80 67Z"/>`
    };
    createAstro("https://astro.build");
    $$Icon = createComponent(($$result, $$props, $$slots) => {
      const Astro = $$result.createAstro($$props, $$slots);
      Astro.self = $$Icon;
      const { color = "currentcolor", gradient, icon, size } = Astro.props;
      const iconPath = iconPaths[icon];
      const attrs = {};
      if (size) attrs.style = {
        "--size": size,
        "display": "unset"
      };
      else attrs.style = { "display": "unset" };
      const gradientId = "icon-gradient-" + Math.round(Math.random() * 1e13).toString(36);
      return renderTemplate`${maybeRenderHead($$result)}<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 256 256" aria-hidden="true"${addAttribute(gradient ? `url(#${gradientId})` : color, "stroke")}${addAttribute(gradient ? `url(#${gradientId})` : color, "fill")}${spreadAttributes(attrs)} data-astro-cid-ccg5yoga><g data-astro-cid-ccg5yoga>${unescapeHTML(iconPath)}</g>${gradient && renderTemplate`<linearGradient${addAttribute(gradientId, "id")} x1="23" x2="235" y1="43" y2="202" gradientUnits="userSpaceOnUse" data-astro-cid-ccg5yoga><stop stop-color="var(--gradient-stop-1)" data-astro-cid-ccg5yoga></stop><stop offset=".5" stop-color="var(--gradient-stop-2)" data-astro-cid-ccg5yoga></stop><stop offset="1" stop-color="var(--gradient-stop-3)" data-astro-cid-ccg5yoga></stop></linearGradient>`}</svg>`;
    }, "/src/components/Icon.astro", void 0);
    $$ThemeToggle = createComponent(($$result, $$props, $$slots) => {
      return renderTemplate`${renderComponent($$result, "theme-toggle", "theme-toggle", { "data-astro-cid-l6lhmie6": true }, { "default": ($$result2) => renderTemplate`${maybeRenderHead($$result2)}<button data-astro-cid-l6lhmie6><span class="sr-only" data-astro-cid-l6lhmie6>Dark theme</span><span class="icon light" data-astro-cid-l6lhmie6>${renderComponent($$result2, "Icon", $$Icon, {
        "icon": "sun",
        "data-astro-cid-l6lhmie6": true
      })}</span><span class="icon dark" data-astro-cid-l6lhmie6>${renderComponent($$result2, "Icon", $$Icon, {
        "icon": "moon-stars",
        "data-astro-cid-l6lhmie6": true
      })}</span></button>` })}${renderScript($$result, "/src/components/ThemeToggle.astro?astro&type=script&index=0&lang.ts")}`;
    }, "/src/components/ThemeToggle.astro", void 0);
    createAstro("https://astro.build");
    $$Nav = createComponent(($$result, $$props, $$slots) => {
      const Astro = $$result.createAstro($$props, $$slots);
      Astro.self = $$Nav;
      const textLinks = [
        {
          label: "Bunny Status",
          href: "/"
        },
        {
          label: "Bunny Delay",
          href: "/delay/"
        },
        {
          label: "Bunny Performance",
          href: "/perf/"
        },
        {
          label: "Locations",
          href: "/locations/"
        },
        {
          label: "About",
          href: "/about/"
        }
      ];
      const iconLinks = [{
        label: "GitHub",
        href: "https://github.com/Tyler-OBrien/Action-Delay-API",
        icon: "github-logo"
      }];
      return renderTemplate`${maybeRenderHead($$result)}<nav data-astro-cid-wpvy4v7s><div class="menu-header" data-astro-cid-wpvy4v7s><a href="/" class="site-title" data-astro-cid-wpvy4v7s><img src="/favicon-animated.svg" style="width: 4.0em" data-astro-cid-wpvy4v7s>Action-Delay-API</a>${renderComponent($$result, "menu-button", "menu-button", { "data-astro-cid-wpvy4v7s": true }, { "default": ($$result2) => renderTemplate`<template data-astro-cid-wpvy4v7s>${templateEnter($$result2)}<button class="menu-button" aria-expanded="false" data-astro-cid-wpvy4v7s><span class="sr-only" data-astro-cid-wpvy4v7s>Menu</span>${renderComponent($$result2, "Icon", $$Icon, {
        "icon": "list",
        "data-astro-cid-wpvy4v7s": true
      })}</button>${templateExit($$result2)}</template>` })}</div><noscript><ul class="nav-items" data-astro-cid-wpvy4v7s>${textLinks.map(({ label, href }) => renderTemplate`<li data-astro-cid-wpvy4v7s><a${addAttribute(Astro.url.pathname === href, "aria-current")}${addAttribute(["link", { active: Astro.url.pathname === href || href !== "/" && Astro.url.pathname.startsWith(href) }], "class:list")}${addAttribute(href, "href")} data-astro-cid-wpvy4v7s>${label}</a></li>`)}</ul></noscript><noscript><div class="menu-footer" data-astro-cid-wpvy4v7s><div class="socials" data-astro-cid-wpvy4v7s>${iconLinks.map(({ href, icon, label }) => renderTemplate`<a${addAttribute(href, "href")} class="social" data-astro-cid-wpvy4v7s><span class="sr-only" data-astro-cid-wpvy4v7s>${label}</span>${renderComponent($$result, "Icon", $$Icon, {
        "icon": icon,
        "data-astro-cid-wpvy4v7s": true
      })}</a>`)}</div></div></noscript><div id="menu-content" hidden data-astro-cid-wpvy4v7s><ul class="nav-items" data-astro-cid-wpvy4v7s>${textLinks.map(({ label, href }) => renderTemplate`<li data-astro-cid-wpvy4v7s><a${addAttribute(Astro.url.pathname === href, "aria-current")}${addAttribute(["link", { active: Astro.url.pathname === href || href !== "/" && Astro.url.pathname.startsWith(href) }], "class:list")}${addAttribute(href, "href")} data-astro-cid-wpvy4v7s>${label}</a></li>`)}</ul><div class="menu-footer" data-astro-cid-wpvy4v7s><div class="socials" data-astro-cid-wpvy4v7s>${iconLinks.map(({ href, icon, label }) => renderTemplate`<a${addAttribute(href, "href")} class="social" data-astro-cid-wpvy4v7s><span class="sr-only" data-astro-cid-wpvy4v7s>${label}</span>${renderComponent($$result, "Icon", $$Icon, {
        "icon": icon,
        "data-astro-cid-wpvy4v7s": true
      })}</a>`)}</div><div class="theme-toggle" data-astro-cid-wpvy4v7s>${renderComponent($$result, "ThemeToggle", $$ThemeToggle, { "data-astro-cid-wpvy4v7s": true })}</div></div></div></nav>${renderScript($$result, "/src/components/Nav.astro?astro&type=script&index=0&lang.ts")}`;
    }, "/src/components/Nav.astro", void 0);
    $$Footer = createComponent(($$result, $$props, $$slots) => {
      (/* @__PURE__ */ new Date()).getFullYear();
      return renderTemplate`${maybeRenderHead($$result)}<footer data-astro-cid-jo6i4kqk><div class="group" data-astro-cid-jo6i4kqk><p data-astro-cid-jo6i4kqk>Made With <a href="https://astro.build/" data-astro-cid-jo6i4kqk>Astro</a>${renderComponent($$result, "Icon", $$Icon, {
        "icon": "rocket-launch",
        "size": "1.2em",
        "data-astro-cid-jo6i4kqk": true
      })}</p></div><p class="socials" data-astro-cid-jo6i4kqk><a href="https://github.com/Tyler-OBrien/Action-Delay-API" data-astro-cid-jo6i4kqk> GitHub</a></p></footer>`;
    }, "/src/components/Footer.astro", void 0);
    SITES = [
      {
        key: "cloudflare",
        name: "Cloudflare",
        provider: "Cloudflare",
        url: "https://delay.chaika.me"
      },
      {
        key: "bunny",
        name: "Bunny",
        provider: "Bunny",
        url: "https://delay.bunny.chaika.me"
      },
      {
        key: "google",
        name: "Google Cloud",
        provider: "Google",
        url: "https://delay.gcp.chaika.me"
      }
    ];
    SAME_CHANGE = [
      {
        title: "Update a DNS record",
        jobs: {
          Cloudflare: {
            job: "dns",
            what: "DNS"
          },
          Bunny: {
            job: "bunnydns",
            what: "DNS"
          },
          Google: {
            job: "googledns",
            what: "Cloud DNS"
          }
        }
      },
      {
        title: "Purge a cached file",
        jobs: {
          Cloudflare: {
            job: "purge",
            what: "Purge by URL"
          },
          Bunny: {
            job: "bunnypurge",
            what: "Purge by URL"
          }
        }
      },
      {
        title: "Change a firewall rule",
        jobs: {
          Cloudflare: {
            job: "waf",
            what: "WAF custom rule"
          },
          Bunny: {
            job: "bunnyshieldrule",
            what: "Shield custom rule"
          },
          Google: {
            job: "googlearmor",
            what: "Cloud Armor"
          }
        }
      },
      {
        title: "Deploy edge code",
        jobs: {
          Cloudflare: {
            job: "worker",
            what: "Workers"
          },
          Bunny: {
            job: "bunnyedgescript",
            what: "Edge Scripting"
          }
        }
      }
    ];
    SHARED = [
      "/delay/overview/",
      "/delay/",
      "/perf/",
      "/locations/",
      "/about/"
    ];
    createAstro("https://astro.build");
    $$SiteSwitcher = createComponent(($$result, $$props, $$slots) => {
      const Astro = $$result.createAstro($$props, $$slots);
      Astro.self = $$SiteSwitcher;
      const { current } = Astro.props;
      return renderTemplate`${maybeRenderHead($$result)}<nav aria-label="Provider" class="sites" data-astro-cid-pstd7r7l><ul data-astro-cid-pstd7r7l>${SITES.map((site) => renderTemplate`<li data-astro-cid-pstd7r7l><a${addAttribute(site.key === current ? "/" : `${site.url}${matchingPath(Astro.url.pathname, site.provider)}`, "href")}${addAttribute(site.key === current ? "true" : void 0, "aria-current")} data-astro-cid-pstd7r7l>${site.name}</a></li>`)}</ul></nav>`;
    }, "/src/components/SiteSwitcher.astro", void 0);
    createAstro("https://astro.build");
    $$BaseLayout = createComponent(($$result, $$props, $$slots) => {
      const Astro = $$result.createAstro($$props, $$slots);
      Astro.self = $$BaseLayout;
      const { title, description, noindex, structured } = Astro.props;
      return renderTemplate`<html lang="en" data-astro-cid-z4jru4n3><head>${renderComponent($$result, "MainHead", $$MainHead, {
        "title": title,
        "description": description,
        "noindex": noindex,
        "structured": structured,
        "data-astro-cid-z4jru4n3": true
      })}${renderHead($$result)}</head><body data-astro-cid-z4jru4n3><div class="stack backgrounds" data-astro-cid-z4jru4n3>${renderComponent($$result, "SiteSwitcher", $$SiteSwitcher, {
        "current": "bunny",
        "data-astro-cid-z4jru4n3": true
      })}${renderComponent($$result, "Nav", $$Nav, { "data-astro-cid-z4jru4n3": true })}${renderSlot($$result, $$slots["default"])}${renderComponent($$result, "Footer", $$Footer, { "data-astro-cid-z4jru4n3": true })}</div>${renderScript($$result, "/src/layouts/BaseLayout.astro?astro&type=script&index=0&lang.ts")}</body></html>`;
    }, "/src/layouts/BaseLayout.astro", void 0);
  }
});

// dist/server/chunks/404_YJmf68-g.mjs
var YJmf68_g_exports = {};
__export(YJmf68_g_exports, {
  page: () => page2
});
var _404_exports, $$404, $$file, $$url, page2;
var init_YJmf68_g = __esm({
  "dist/server/chunks/404_YJmf68-g.mjs"() {
    "use strict";
    init_rolldown_runtime_nwr4M8im();
    init_sequence_B9v7HEpr();
    init_astro_component_DDVfaKHC();
    init_compiler_DhrHkWyD();
    init_Hero_DZTVkbzb();
    init_BaseLayout_CgBOPiAB();
    _404_exports = /* @__PURE__ */ __exportAll({
      default: () => $$404,
      file: () => $$file,
      url: () => $$url
    });
    $$404 = createComponent(($$result, $$props, $$slots) => {
      return renderTemplate`${renderComponent($$result, "BaseLayout", $$BaseLayout, {
        "title": "Page Not Found",
        "description": "This page may have moved or no longer exists.",
        "noindex": true
      }, { "default": ($$result2) => renderTemplate`${renderComponent($$result2, "Hero", $$Hero, {
        "title": "Page Not Found",
        "tagline": "Not found"
      })}` })}`;
    }, "/src/pages/404.astro", void 0);
    $$file = "/Users/tobrien/src/Action-Delay-API/website/Action-Delay-API-website-bunny/src/pages/404.astro";
    $$url = "/404";
    page2 = () => _404_exports;
  }
});

// dist/server/chunks/about_4zVhfaYw.mjs
var about_4zVhfaYw_exports = {};
__export(about_4zVhfaYw_exports, {
  page: () => page3
});
var about_exports, $$About, $$file2, $$url2, page3;
var init_about_4zVhfaYw = __esm({
  "dist/server/chunks/about_4zVhfaYw.mjs"() {
    "use strict";
    init_rolldown_runtime_nwr4M8im();
    init_sequence_B9v7HEpr();
    init_astro_component_DDVfaKHC();
    init_compiler_DhrHkWyD();
    init_BaseLayout_CgBOPiAB();
    init_Hero_DZTVkbzb();
    about_exports = /* @__PURE__ */ __exportAll({
      default: () => $$About,
      file: () => $$file2,
      url: () => $$url2
    });
    $$About = createComponent(($$result, $$props, $$slots) => {
      return renderTemplate`${renderComponent($$result, "BaseLayout", $$BaseLayout, {
        "title": "About",
        "description": "What Action-Delay-API measures on Bunny, how delay and performance jobs work, and who runs it.",
        "structured": [{
          "@type": "AboutPage",
          name: "About Action-Delay-API for Bunny",
          url: "https://delay.bunny.chaika.me/about/"
        }],
        "data-astro-cid-ta2fbyqs": true
      }, { "default": ($$result2) => renderTemplate`${maybeRenderHead($$result2)}<div class="stack gap-20" data-astro-cid-ta2fbyqs><main class="wrapper about" data-astro-cid-ta2fbyqs>${renderComponent($$result2, "Hero", $$Hero, {
        "title": "About",
        "tagline": "More about Action-Delay-API.",
        "data-astro-cid-ta2fbyqs": true
      }, {})}<section data-astro-cid-ta2fbyqs><h2 class="section-title" data-astro-cid-ta2fbyqs>Overview</h2><div class="content" data-astro-cid-ta2fbyqs><p data-astro-cid-ta2fbyqs>This project monitors delay of various Bunny updates/operations, and has also expanded into generic performance monitoring, using 40+ remote <a href="https://api.bunny.chaika.me/v2/locations" data-astro-cid-ta2fbyqs>locations</a>.</p></div></section><section data-astro-cid-ta2fbyqs><h2 class="section-title" data-astro-cid-ta2fbyqs>Job Types</h2><div class="content" data-astro-cid-ta2fbyqs><p data-astro-cid-ta2fbyqs>For various delay jobs, such as updating a DNS Record, or updating an Edge Rule, we perform the update via the Bunny API and then rapidly check via 40 locations when the change is visible on edge. When at least half see the change, we mark the job complete.<br data-astro-cid-ta2fbyqs><br data-astro-cid-ta2fbyqs>Additionally, There is various performance jobs comparing different cloud platforms and services.<br data-astro-cid-ta2fbyqs><br data-astro-cid-ta2fbyqs>Please note that none of these are designed to be perfect benchmarks. Delay Jobs focus on showing issues with update propagation and relative delay if you had done the same action at the same time, how long it'd take for you to see the update on edge.<br data-astro-cid-ta2fbyqs><br data-astro-cid-ta2fbyqs>For performance jobs, a greater care is taken in accuracy but is still hard to guarantee perfect routing in all cases. Most of these locations were handpicked for low latency to global services (only a few ms max) and all are in data centers.<br data-astro-cid-ta2fbyqs><br data-astro-cid-ta2fbyqs></p></div></section><section data-astro-cid-ta2fbyqs><h2 class="section-title" data-astro-cid-ta2fbyqs>Stats</h2><div class="content" data-astro-cid-ta2fbyqs><p data-astro-cid-ta2fbyqs>9 Million+ DNS and HTTP Requests from all nodes per day to perform jobs, with over 400k unique per location delay job results daily.<br data-astro-cid-ta2fbyqs><br data-astro-cid-ta2fbyqs>All results stored in ClickHouse with no sampling, and status live updated, leveraging Postgres as well.</p></div></section><!-- 
			<section>
				<h2 class="section-title">Education</h2>
				<div class="content">
					<p>Corporis voluptates tenetur laudantium.</p>
				</div>
			</section>
			<section>
				<h2 class="section-title">Skills</h2>
				<div class="content">
					<p>officia unde omnis</p>
				</div>
			</section>
			--></main></div>` })}`;
    }, "/src/pages/about.astro", void 0);
    $$file2 = "/Users/tobrien/src/Action-Delay-API/website/Action-Delay-API-website-bunny/src/pages/about.astro";
    $$url2 = "/about";
    page3 = () => about_exports;
  }
});

// dist/server/chunks/overview_BCB6UpgB.mjs
var overview_BCB6UpgB_exports = {};
__export(overview_BCB6UpgB_exports, {
  page: () => page4
});
var overview_exports, $$Overview, $$file3, $$url3, page4;
var init_overview_BCB6UpgB = __esm({
  "dist/server/chunks/overview_BCB6UpgB.mjs"() {
    "use strict";
    init_rolldown_runtime_nwr4M8im();
    init_sequence_B9v7HEpr();
    init_astro_component_DDVfaKHC();
    init_compiler_DhrHkWyD();
    init_Hero_DZTVkbzb();
    init_BaseLayout_CgBOPiAB();
    overview_exports = /* @__PURE__ */ __exportAll({
      default: () => $$Overview,
      file: () => $$file3,
      url: () => $$url3
    });
    $$Overview = createComponent(($$result, $$props, $$slots) => {
      return renderTemplate`${renderComponent($$result, "BaseLayout", $$BaseLayout, {
        "title": "Bunny Delay Overview",
        "description": "Propagation delay, API response time and API errors across all Bunny delay jobs, over time."
      }, { "default": ($$result2) => renderTemplate`${maybeRenderHead($$result2)}<div class="stack gap-20"><main class="wrapper stack gap-8">${renderComponent($$result2, "Hero", $$Hero, {
        "title": "Bunny Delay Jobs",
        "tagline": "See Bunny Delay Monitoring Jobs",
        "align": "start"
      }, { "default": ($$result3) => renderTemplate`<a href="/delay">Delay Jobs</a>` })}${renderComponent($$result2, "SmartGraph", null, {
        "endpoint": "/v2/jobs/analytics/type/BunnyDelay",
        "label": "Overall Bunny Propagation Delay",
        "options": [
          "MedianRunLength",
          "AvgRunLength",
          "MinRunLength",
          "MaxRunLength"
        ],
        "defaultOption": "MedianRunLength",
        "client:only": "preact",
        "client:component-hydration": "only",
        "client:component-path": "/src/components/graph/SmartGraph.js",
        "client:component-export": "default"
      })}${renderComponent($$result2, "SmartGraph", null, {
        "endpoint": `/v2/jobs/analytics/type/BunnyDelay`,
        "label": `Overall Bunny Delay API Response Time`,
        "options": [
          "AvgApiResponseLatency",
          "MedianApiResponseLatency",
          "MinApiResponseLatency",
          "MaxApiResponseLatency"
        ],
        "client:only": "preact",
        "client:component-hydration": "only",
        "client:component-path": "/src/components/graph/SmartGraph.js",
        "client:component-export": "default"
      })}${renderComponent($$result2, "ErrorGraph", null, {
        "endpoint": `/v2/jobs/erroranalytics/type/BunnyDelay`,
        "label": `Overall Bunny Delay API Errors`,
        "client:only": "preact",
        "client:component-hydration": "only",
        "client:component-path": "/src/components/graph/ErrorGraph.js",
        "client:component-export": "default"
      })}</main></div>` })}`;
    }, "/src/pages/delay/overview.astro", void 0);
    $$file3 = "/Users/tobrien/src/Action-Delay-API/website/Action-Delay-API-website-bunny/src/pages/delay/overview.astro";
    $$url3 = "/delay/overview";
    page4 = () => overview_exports;
  }
});

// node_modules/.pnpm/preact@10.29.8_preact-render-to-string@6.8.4/node_modules/preact/hooks/dist/hooks.mjs
function s3(n3, t4) {
  c2.__h && c2.__h(r3, n3, o3 || t4), o3 = 0;
  var u5 = r3.__H || (r3.__H = { __: [], __h: [] });
  return n3 >= u5.__.length && u5.__.push({}), u5.__[n3];
}
function d2(n3) {
  return o3 = 1, y2(D2, n3);
}
function y2(n3, u5, i5) {
  var o5 = s3(t3++, 2);
  if (o5.t = n3, !o5.__c && (o5.__ = [i5 ? i5(u5) : D2(void 0, u5), function(n4) {
    var t4 = o5.__N ? o5.__N[0] : o5.__[0], r4 = o5.t(t4, n4);
    t4 !== r4 && (o5.__N = [r4, o5.__[1]], o5.__c.setState({}));
  }], o5.__c = r3, !r3.__f)) {
    var f5 = function(n4, t4, r4) {
      if (!o5.__c.__H) return true;
      var u6 = false, i6 = o5.__c.props !== n4;
      if (o5.__c.__H.__.some(function(n5) {
        if (n5.__N) {
          u6 = true;
          var t5 = n5.__[0];
          n5.__ = n5.__N, n5.__N = void 0, t5 !== n5.__[0] && (i6 = true);
        }
      }), c4) {
        var f6 = c4.call(this, n4, t4, r4);
        return u6 ? f6 || i6 : f6;
      }
      return !u6 || i6;
    };
    r3.__f = true;
    var c4 = r3.shouldComponentUpdate, e4 = r3.componentWillUpdate;
    r3.componentWillUpdate = function(n4, t4, r4) {
      if (this.__e) {
        var u6 = c4;
        c4 = void 0, f5(n4, t4, r4), c4 = u6;
      }
      e4 && e4.call(this, n4, t4, r4);
    }, r3.shouldComponentUpdate = f5;
  }
  return o5.__N || o5.__;
}
function h2(n3, u5) {
  var i5 = s3(t3++, 3);
  !c2.__s && C2(i5.__H, u5) && (i5.__ = n3, i5.u = u5, r3.__H.__h.push(i5));
}
function A2(n3) {
  return o3 = 5, T2(function() {
    return { current: n3 };
  }, []);
}
function T2(n3, r4) {
  var u5 = s3(t3++, 7);
  return C2(u5.__H, r4) && (u5.__ = n3(), u5.__H = r4, u5.__h = n3), u5.__;
}
function j2() {
  for (var n3; n3 = f2.shift(); ) {
    var t4 = n3.__H;
    if (n3.__P && t4) try {
      t4.__h.some(z2), t4.__h.some(B2), t4.__h = [];
    } catch (r4) {
      t4.__h = [], c2.__e(r4, n3.__v);
    }
  }
}
function w2(n3) {
  var t4, r4 = function() {
    clearTimeout(u5), k2 && cancelAnimationFrame(t4), setTimeout(n3);
  }, u5 = setTimeout(r4, 35);
  k2 && (t4 = requestAnimationFrame(r4));
}
function z2(n3) {
  var t4 = r3, u5 = n3.__c;
  "function" == typeof u5 && (n3.__c = void 0, u5()), r3 = t4;
}
function B2(n3) {
  var t4 = r3;
  n3.__c = n3.__(), r3 = t4;
}
function C2(n3, t4) {
  return !n3 || n3.length !== t4.length || t4.some(function(t5, r4) {
    return t5 !== n3[r4];
  });
}
function D2(n3, t4) {
  return "function" == typeof t4 ? t4(n3) : t4;
}
var t3, r3, u2, i3, o3, f2, c2, e3, a3, v2, l2, m2, p2, k2;
var init_hooks = __esm({
  "node_modules/.pnpm/preact@10.29.8_preact-render-to-string@6.8.4/node_modules/preact/hooks/dist/hooks.mjs"() {
    init_preact();
    o3 = 0;
    f2 = [];
    c2 = l;
    e3 = c2.__b;
    a3 = c2.__r;
    v2 = c2.diffed;
    l2 = c2.__c;
    m2 = c2.unmount;
    p2 = c2.__;
    c2.__b = function(n3) {
      r3 = null, e3 && e3(n3);
    }, c2.__ = function(n3, t4) {
      n3 && t4.__k && t4.__k.__m && (n3.__m = t4.__k.__m), p2 && p2(n3, t4);
    }, c2.__r = function(n3) {
      a3 && a3(n3), t3 = 0;
      var i5 = (r3 = n3.__c).__H;
      i5 && (u2 === r3 ? (i5.__h = [], r3.__h = [], i5.__.some(function(n4) {
        n4.__N && (n4.__ = n4.__N), n4.u = n4.__N = void 0;
      })) : (i5.__h.some(z2), i5.__h.some(B2), i5.__h = [], t3 = 0)), u2 = r3;
    }, c2.diffed = function(n3) {
      v2 && v2(n3);
      var t4 = n3.__c;
      t4 && t4.__H && (t4.__H.__h.length && (1 !== f2.push(t4) && i3 === c2.requestAnimationFrame || ((i3 = c2.requestAnimationFrame) || w2)(j2)), t4.__H.__.some(function(n4) {
        n4.u && (n4.__H = n4.u, n4.u = void 0);
      })), u2 = r3 = null;
    }, c2.__c = function(n3, t4) {
      t4.some(function(n4) {
        try {
          n4.__h.some(z2), n4.__h = n4.__h.filter(function(n5) {
            return !n5.__ || B2(n5);
          });
        } catch (r4) {
          t4.some(function(n5) {
            n5.__h && (n5.__h = []);
          }), t4 = [], c2.__e(r4, n4.__v);
        }
      }), l2 && l2(n3, t4);
    }, c2.unmount = function(n3) {
      m2 && m2(n3);
      var t4, r4 = n3.__c;
      r4 && r4.__H && (r4.__H.__.some(function(n4) {
        try {
          z2(n4);
        } catch (n5) {
          t4 = n5;
        }
      }), r4.__H = void 0, t4 && c2.__e(t4, r4.__v));
    };
    k2 = "function" == typeof requestAnimationFrame;
  }
});

// node_modules/.pnpm/preact@10.29.8_preact-render-to-string@6.8.4/node_modules/preact/compat/dist/compat.mjs
function g3(n3, t4) {
  for (var e4 in t4) n3[e4] = t4[e4];
  return n3;
}
function E2(n3, t4) {
  for (var e4 in n3) if ("__source" !== e4 && !(e4 in t4)) return true;
  for (var r4 in t4) if ("__source" !== r4 && n3[r4] !== t4[r4]) return true;
  return false;
}
function M2(n3, t4) {
  this.props = n3, this.context = t4;
}
function V2(n3, t4, e4) {
  return n3 && (n3.__c && n3.__c.__H && (n3.__c.__H.__.forEach(function(n4) {
    "function" == typeof n4.__c && n4.__c();
  }), n3.__c.__H = null), null != (n3 = g3({}, n3)).__c && (n3.__c.__P === e4 && (n3.__c.__P = t4), n3.__c.__e = true, n3.__c = null), n3.__k = n3.__k && n3.__k.map(function(n4) {
    return V2(n4, t4, e4);
  })), n3;
}
function W2(n3, t4, e4) {
  return n3 && e4 && (n3.__v = null, n3.__k = n3.__k && n3.__k.map(function(n4) {
    return W2(n4, t4, e4);
  }), n3.__c && n3.__c.__P === t4 && (n3.__e && e4.appendChild(n3.__e), n3.__c.__e = true, n3.__c.__P = e4)), n3;
}
function P3() {
  this.__u = 0, this.o = null, this.__b = null;
}
function j3(n3) {
  var t4 = n3.__ && n3.__.__c;
  return t4 && t4.__a && t4.__a(n3);
}
function B3() {
  this.i = null, this.l = null;
}
var T3, A3, O2, U2, H2, q3, G2, J2, K2, Q2, X2, en, rn, un, on, ln, fn;
var init_compat = __esm({
  "node_modules/.pnpm/preact@10.29.8_preact-render-to-string@6.8.4/node_modules/preact/compat/dist/compat.mjs"() {
    init_preact();
    init_preact();
    init_hooks();
    init_hooks();
    (M2.prototype = new C()).isPureReactComponent = true, M2.prototype.shouldComponentUpdate = function(n3, t4) {
      return E2(this.props, n3) || E2(this.state, t4);
    };
    T3 = l.__b;
    l.__b = function(n3) {
      n3.type && n3.type.__f && n3.ref && (n3.props.ref = n3.ref, n3.ref = null), T3 && T3(n3);
    };
    A3 = "undefined" != typeof Symbol && Symbol.for && /* @__PURE__ */ Symbol.for("react.forward_ref") || 3911;
    O2 = l.__e;
    l.__e = function(n3, t4, e4, r4) {
      if (n3.then) {
        for (var u5, o5 = t4; o5 = o5.__; ) if ((u5 = o5.__c) && u5.__c) return null == t4.__e && (t4.__e = e4.__e, t4.__k = e4.__k || []), u5.__c(n3, t4);
      }
      O2(n3, t4, e4, r4);
    };
    U2 = l.unmount;
    l.unmount = function(n3) {
      var t4 = n3.__c;
      t4 && (t4.__z = true), t4 && t4.__R && t4.__R(), t4 && 32 & n3.__u && (n3.type = null), U2 && U2(n3);
    }, (P3.prototype = new C()).__c = function(n3, t4) {
      var e4 = t4.__c, r4 = this;
      null == r4.o && (r4.o = []), r4.o.push(e4);
      var u5 = j3(r4.__v), o5 = false, i5 = function() {
        o5 || r4.__z || (o5 = true, e4.__R = null, u5 ? u5(f5) : f5());
      };
      e4.__R = i5;
      var l4 = e4.__P;
      e4.__P = null;
      var f5 = function() {
        if (!--r4.__u) {
          if (r4.state.__a) {
            var n4 = r4.state.__a;
            r4.__v.__k[0] = W2(n4, n4.__c.__P, n4.__c.__O);
          }
          var t5;
          for (r4.setState({ __a: r4.__b = null }); t5 = r4.o.pop(); ) t5.__P = l4, t5.forceUpdate();
        }
      };
      r4.__u++ || 32 & t4.__u || r4.setState({ __a: r4.__b = r4.__v.__k[0] }), n3.then(i5, i5);
    }, P3.prototype.componentWillUnmount = function() {
      this.o = [];
    }, P3.prototype.render = function(n3, e4) {
      if (this.__b) {
        if (this.__v.__k) {
          var r4 = document.createElement("div"), o5 = this.__v.__k[0].__c;
          this.__v.__k[0] = V2(this.__b, r4, o5.__O = o5.__P);
        }
        this.__b = null;
      }
      var i5 = e4.__a && k(S, null, n3.fallback);
      return i5 && (i5.__u &= -33), [k(S, null, e4.__a ? null : n3.children), i5];
    };
    H2 = function(n3, t4, e4) {
      if (++e4[1] === e4[0] && n3.l.delete(t4), n3.props.revealOrder && ("t" !== n3.props.revealOrder[0] || !n3.l.size)) for (e4 = n3.i; e4; ) {
        for (; e4.length > 3; ) e4.pop()();
        if (e4[1] < e4[0]) break;
        n3.i = e4 = e4[2];
      }
    };
    (B3.prototype = new C()).__a = function(n3) {
      var t4 = this, e4 = j3(t4.__v), r4 = t4.l.get(n3);
      return r4[0]++, function(u5) {
        var o5 = function() {
          t4.props.revealOrder ? (r4.push(u5), H2(t4, n3, r4)) : u5();
        };
        e4 ? e4(o5) : o5();
      };
    }, B3.prototype.render = function(n3) {
      this.i = null, this.l = /* @__PURE__ */ new Map();
      var t4 = F(n3.children);
      n3.revealOrder && "b" === n3.revealOrder[0] && t4.reverse();
      for (var e4 = t4.length; e4--; ) this.l.set(t4[e4], this.i = [1, 0, this.i]);
      return n3.children;
    }, B3.prototype.componentDidUpdate = B3.prototype.componentDidMount = function() {
      var n3 = this;
      this.l.forEach(function(t4, e4) {
        H2(n3, e4, t4);
      });
    };
    q3 = "undefined" != typeof Symbol && Symbol.for && /* @__PURE__ */ Symbol.for("react.element") || 60103;
    G2 = /^(?:accent|alignment|arabic|baseline|cap|clip(?!PathU)|color|dominant|fill|flood|font|glyph(?!R)|horiz|image(!S)|letter|lighting|marker(?!H|W|U)|overline|paint|pointer|shape|stop|strikethrough|stroke|text(?!L)|transform|underline|unicode|units|v|vector|vert|word|writing|x(?!C))[A-Z]/;
    J2 = /^on(Ani|Tra|Tou|BeforeInp|Compo)/;
    K2 = /[A-Z0-9]/g;
    Q2 = "undefined" != typeof document;
    X2 = function(n3) {
      return ("undefined" != typeof Symbol && "symbol" == typeof /* @__PURE__ */ Symbol() ? /fil|che|rad/ : /fil|che|ra/).test(n3);
    };
    C.prototype.isReactComponent = true, ["componentWillMount", "componentWillReceiveProps", "componentWillUpdate"].forEach(function(t4) {
      Object.defineProperty(C.prototype, t4, { configurable: true, get: function() {
        return this["UNSAFE_" + t4];
      }, set: function(n3) {
        Object.defineProperty(this, t4, { configurable: true, writable: true, value: n3 });
      } });
    });
    en = l.event;
    l.event = function(n3) {
      return en && (n3 = en(n3)), n3.persist = function() {
      }, n3.isPropagationStopped = function() {
        return this.cancelBubble;
      }, n3.isDefaultPrevented = function() {
        return this.defaultPrevented;
      }, n3.nativeEvent = n3;
    };
    un = { configurable: true, get: function() {
      return this.class;
    } };
    on = l.vnode;
    l.vnode = function(n3) {
      "string" == typeof n3.type && (function(n4) {
        var t4 = n4.props, e4 = n4.type, u5 = {}, o5 = -1 == e4.indexOf("-");
        for (var i5 in t4) {
          var l4 = t4[i5];
          if (!("value" === i5 && "defaultValue" in t4 && null == l4 || Q2 && "children" === i5 && "noscript" === e4 || "class" === i5 || "className" === i5)) {
            var f5 = i5.toLowerCase();
            "defaultValue" === i5 && "value" in t4 && null == t4.value ? i5 = "value" : "download" === i5 && true === l4 ? l4 = "" : "translate" === f5 && "no" === l4 ? l4 = false : "o" === f5[0] && "n" === f5[1] ? "ondoubleclick" === f5 ? i5 = "ondblclick" : "onchange" !== f5 || "input" !== e4 && "textarea" !== e4 || X2(t4.type) ? "onfocus" === f5 ? i5 = "onfocusin" : "onblur" === f5 ? i5 = "onfocusout" : J2.test(i5) && (i5 = f5) : f5 = i5 = "oninput" : o5 && G2.test(i5) ? i5 = i5.replace(K2, "-$&").toLowerCase() : null === l4 && (l4 = void 0), "oninput" === f5 && u5[i5 = f5] && (i5 = "oninputCapture"), u5[i5] = l4;
          }
        }
        "select" == e4 && (u5.multiple && Array.isArray(u5.value) && (u5.value = F(t4.children).forEach(function(n5) {
          n5.props.selected = -1 != u5.value.indexOf(n5.props.value);
        })), null != u5.defaultValue && (u5.value = F(t4.children).forEach(function(n5) {
          n5.props.selected = u5.multiple ? -1 != u5.defaultValue.indexOf(n5.props.value) : u5.defaultValue == n5.props.value;
        }))), t4.class && !t4.className ? (u5.class = t4.class, Object.defineProperty(u5, "className", un)) : t4.className && (u5.class = u5.className = t4.className), n4.props = u5;
      })(n3), n3.$$typeof = q3, on && on(n3);
    };
    ln = l.__r;
    l.__r = function(n3) {
      ln && ln(n3), rn = n3.__c;
    };
    fn = l.diffed;
    l.diffed = function(n3) {
      fn && fn(n3);
      var t4 = n3.props, e4 = n3.__e;
      null != e4 && "textarea" === n3.type && "value" in t4 && t4.value !== e4.value && (e4.value = null == t4.value ? "" : t4.value), rn = null;
    };
  }
});

// node_modules/.pnpm/preact@10.29.8_preact-render-to-string@6.8.4/node_modules/preact/jsx-runtime/dist/jsxRuntime.mjs
function u3(e4, t4, n3, o5, i5, u5) {
  t4 || (t4 = {});
  var a5, c4, p4 = t4;
  if ("ref" in p4) for (c4 in p4 = {}, t4) "ref" == c4 ? a5 = t4[c4] : p4[c4] = t4[c4];
  var l4 = { type: e4, props: p4, key: n3, ref: a5, __k: null, __: null, __b: 0, __e: null, __c: null, constructor: void 0, __v: --f3, __i: -1, __u: 0, __source: i5, __self: u5 };
  if ("function" == typeof e4 && (a5 = e4.defaultProps)) for (c4 in a5) void 0 === p4[c4] && (p4[c4] = a5[c4]);
  return l.vnode && l.vnode(l4), l4;
}
var f3;
var init_jsxRuntime = __esm({
  "node_modules/.pnpm/preact@10.29.8_preact-render-to-string@6.8.4/node_modules/preact/jsx-runtime/dist/jsxRuntime.mjs"() {
    init_preact();
    init_preact();
    f3 = 0;
  }
});

// dist/server/chunks/Sparkline_BjC56yOB.mjs
function jobHealth(job, hasIncident = false) {
  if (job.currentRunStatus === "API_Error" && job.lastRunStatus === "API_Error" || job.currentRunStatus === "Errored" || job.predictedRunStatus === "API_Error") return "bad";
  if (hasIncident || job.type === "delayed" || job.predictedRunStatus === "Delayed" || job.currentRunStatus === "Undeployed" && (job.currentRunLengthMs ?? 0) > 3e4) return "elevated";
  return "good";
}
function dotClass(health) {
  return health === "good" ? "bg-green-500" : health === "elevated" ? "bg-amber-500" : "bg-red-500";
}
function cssStatusColor(health) {
  if (typeof document === "undefined") return "#10b981";
  return getComputedStyle(document.documentElement).getPropertyValue("--status-" + health).trim() || "#10b981";
}
function buildPaths(points, xMin, xSpan) {
  const ys = points.map((p4) => p4.y);
  const min = Math.min(...ys);
  const span = Math.max(...ys) - min || 1;
  const n3 = points.length;
  const pts = points.map((p4, i5) => {
    return [xSpan > 0 ? (p4.x - xMin) / xSpan * W3 : n3 === 1 ? W3 / 2 : i5 / (n3 - 1) * W3, 29 - (p4.y - min) / span * 26];
  });
  const line = pts.map(([x4, y4], i5) => `${i5 === 0 ? "M" : "L"}${x4.toFixed(2)},${y4.toFixed(2)}`).join(" ");
  return {
    line,
    area: `${line} L${pts[pts.length - 1][0].toFixed(2)},${H3} L${pts[0][0].toFixed(2)},${H3} Z`
  };
}
async function fetchSeries(endpoint, metric, days) {
  const end = Date.now();
  const start2 = end - days * 24 * 60 * 60 * 1e3;
  const url = `https://api.bunny.chaika.me/${endpoint}?StartDateTime=${new Date(start2).toISOString()}&EndDateTime=${new Date(end).toISOString()}&Metrics=${metric}`;
  return ((await (await fetch(url)).json())?.data?.points ?? []).map((p4) => {
    const x4 = p4.timePeriod ? new Date(p4.timePeriod).getTime() : null;
    let y4 = null;
    for (const k4 in p4) if (k4 !== "timePeriod") {
      y4 = Number(p4[k4]);
      break;
    }
    return {
      x: x4,
      y: y4
    };
  }).filter((p4) => p4.x != null && p4.y != null && isFinite(p4.y));
}
async function fetchErrors(errorEndpoint, days) {
  const end = Date.now();
  const start2 = end - days * 24 * 60 * 60 * 1e3;
  const url = `https://api.bunny.chaika.me/${errorEndpoint}?StartDateTime=${new Date(start2).toISOString()}&EndDateTime=${new Date(end).toISOString()}&Metrics=AvgRunLength`;
  const points = (await (await fetch(url)).json())?.data?.points ?? [];
  const byTime = /* @__PURE__ */ new Map();
  for (const p4 of points) {
    if (!p4.timePeriod) continue;
    const x4 = new Date(p4.timePeriod).getTime();
    byTime.set(x4, (byTime.get(x4) || 0) + (Number(p4.count) || 0));
  }
  return [...byTime.entries()].map(([x4, total]) => ({
    x: x4,
    total
  })).filter((p4) => p4.total > 0).sort((a5, b3) => a5.x - b3.x);
}
var W3, H3, Sparkline;
var init_Sparkline_BjC56yOB = __esm({
  "dist/server/chunks/Sparkline_BjC56yOB.mjs"() {
    "use strict";
    init_compat();
    init_jsxRuntime();
    W3 = 100;
    H3 = 32;
    Sparkline = (props) => {
      const { endpoint, metric = "MedianRunLength", health = "good", days = 7, errorEndpoint = null } = props;
      const [ys, setYs] = d2(null);
      const [errors, setErrors] = d2([]);
      const [color, setColor] = d2(() => cssStatusColor(health));
      const [errColor, setErrColor] = d2(() => cssStatusColor("bad"));
      const id = A2("spark-" + Math.random().toString(36).slice(2, 9)).current;
      h2(() => {
        let alive = true;
        fetchSeries(endpoint, metric, days).then((vals) => alive && setYs(vals)).catch(() => alive && setYs([]));
        if (errorEndpoint) fetchErrors(errorEndpoint, days).then((vals) => alive && setErrors(vals)).catch(() => alive && setErrors([]));
        return () => {
          alive = false;
        };
      }, [
        endpoint,
        metric,
        days,
        errorEndpoint
      ]);
      h2(() => {
        const onTheme = () => {
          setColor(cssStatusColor(health));
          setErrColor(cssStatusColor("bad"));
        };
        window.addEventListener("themeChange", onTheme);
        return () => window.removeEventListener("themeChange", onTheme);
      }, [health]);
      if (ys === null) return u3("div", {
        className: "w-full animate-pulse bg-gray-200 dark:bg-gray-700 rounded-sm",
        style: { height: "32px" }
      });
      const hasLine = ys.length >= 2;
      const hasErrors = errors.length > 0;
      if (!hasLine && !hasErrors) return null;
      const allX = [...ys.map((p4) => p4.x), ...errors.map((p4) => p4.x)];
      const xMin = Math.min(...allX);
      const xSpan = Math.max(...allX) - xMin;
      const paths = hasLine ? buildPaths(ys, xMin, xSpan) : null;
      let bars = null;
      if (hasErrors) {
        const maxTotal = Math.max(...errors.map((p4) => p4.total));
        const bw = 2;
        bars = errors.map((p4, i5) => {
          const px = xSpan > 0 ? (p4.x - xMin) / xSpan * W3 : W3 / 2;
          const h4 = Math.max(1.5, p4.total / maxTotal * 29);
          return u3("rect", {
            x: (px - bw / 2).toFixed(2),
            y: (H3 - h4).toFixed(2),
            width: bw,
            height: h4.toFixed(2),
            fill: errColor,
            opacity: "0.35"
          }, i5);
        });
      }
      return u3("div", {
        className: "flex items-center gap-2 w-full",
        children: [u3("svg", {
          viewBox: `0 0 ${W3} ${H3}`,
          preserveAspectRatio: "none",
          className: "w-full",
          style: { height: "32px" },
          role: "img",
          "aria-label": hasErrors ? "recent history with errors" : "recent history",
          children: [
            u3("defs", { children: u3("linearGradient", {
              id,
              x1: "0",
              y1: "0",
              x2: "0",
              y2: "1",
              children: [u3("stop", {
                offset: "0%",
                stopColor: color,
                stopOpacity: "0.22"
              }), u3("stop", {
                offset: "100%",
                stopColor: color,
                stopOpacity: "0"
              })]
            }) }),
            paths && u3("path", {
              d: paths.area,
              fill: `url(#${id})`,
              stroke: "none"
            }),
            bars,
            paths && u3("path", {
              d: paths.line,
              fill: "none",
              stroke: color,
              strokeWidth: "1.75",
              strokeLinejoin: "round",
              strokeLinecap: "round",
              vectorEffect: "non-scaling-stroke"
            })
          ]
        }), u3("span", {
          className: "text-gray text-xs whitespace-nowrap",
          children: [
            "\xB7",
            days,
            "d"
          ]
        })]
      });
    };
  }
});

// dist/server/chunks/CategorySection_DvHLSyfQ.mjs
var $$CategorySection;
var init_CategorySection_DvHLSyfQ = __esm({
  "dist/server/chunks/CategorySection_DvHLSyfQ.mjs"() {
    "use strict";
    init_sequence_B9v7HEpr();
    init_astro_component_DDVfaKHC();
    init_compiler_DhrHkWyD();
    createAstro("https://astro.build");
    $$CategorySection = createComponent(($$result, $$props, $$slots) => {
      const Astro = $$result.createAstro($$props, $$slots);
      Astro.self = $$CategorySection;
      const { name, count, statusColor, open = false, bodyClass = "pt-5 pb-2" } = Astro.props;
      return renderTemplate`${maybeRenderHead($$result)}<details class="category-section" data-category${addAttribute(open, "open")} data-astro-cid-yipa6tc6><summary class="surface surface-hover flex items-center justify-between gap-3 cursor-pointer select-none px-4 py-3" data-astro-cid-yipa6tc6><span class="flex items-center gap-2.5 min-w-0" data-astro-cid-yipa6tc6>${statusColor && renderTemplate`<span${addAttribute(`shrink-0 w-2.5 h-2.5 rounded-full ${statusColor}`, "class")} data-astro-cid-yipa6tc6></span>`}<span class="font-semibold text-lg truncate" data-astro-cid-yipa6tc6>${name}</span><span class="shrink-0 text-sm text-gray-500 dark:text-gray-400 tabular-nums" data-count data-astro-cid-yipa6tc6>${count}</span></span><svg class="chevron shrink-0 w-5 h-5 text-gray-400 transition-transform" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" data-astro-cid-yipa6tc6><polyline points="6 9 12 15 18 9" data-astro-cid-yipa6tc6></polyline></svg></summary><div${addAttribute(bodyClass, "class")} data-astro-cid-yipa6tc6>${renderSlot($$result, $$slots["default"])}</div></details>`;
    }, "/src/components/CategorySection.astro", void 0);
  }
});

// dist/server/chunks/jobCategories_9N-Hvj0G.mjs
function titleCase(s5) {
  return s5.split(/[-_]/).filter(Boolean).map((w4) => w4.charAt(0).toUpperCase() + w4.slice(1)).join(" ");
}
function perfProvider(job) {
  const seg = (job.internalJobName || job.jobName).toLowerCase().split("-")[0];
  if (!seg) return {
    key: OTHER_KEY,
    name: OTHER_NAME
  };
  return {
    key: seg,
    name: PERF_PROVIDER_NAMES[seg] ?? titleCase(seg)
  };
}
function perfWorkload(job) {
  const name = (job.internalJobName || job.jobName).toLowerCase();
  const provider = perfProvider(job).name;
  for (const [rx, service, category] of PERF_WORKLOAD_RULES) if (rx.test(name)) return {
    category,
    service,
    provider
  };
  const seg = name.split("-")[1] ?? "";
  return {
    category: OTHER_NAME,
    service: seg ? titleCase(seg) : OTHER_NAME,
    provider
  };
}
function perfOperation(name) {
  if (name.includes("uploadanddownload")) return "Up+Down";
  const up = name.includes("upload");
  const down = name.includes("download");
  if (up && down) return "Up+Down";
  if (up) return "Upload";
  if (down) return "Download";
  return "";
}
function perfVariant(job) {
  const { category, service, provider } = perfWorkload(job);
  const name = (job.internalJobName || job.jobName).toLowerCase();
  const operation = perfOperation(name);
  const parentLabel = operation ? `${service} ${operation}` : service;
  const parentKey = `${provider}|${service}|${operation}`;
  const strip = new Set(PERF_SERVICE_LEAD[service] ?? []);
  const toks = name.split("-").slice(1).filter((t4) => !PERF_OP_TOKENS.has(t4) && !strip.has(t4));
  return {
    category,
    service,
    provider,
    operation,
    parentKey,
    parentLabel,
    variantLabel: toks.length ? toks.map(titleCase).join(" \xB7 ") : "default"
  };
}
function aiAuthor(job) {
  const parts = (job.internalJobName || job.jobName).toLowerCase().replace(/^@/, "").split("/");
  const author = parts.length >= 3 ? parts[1] : parts[0];
  if (!author) return {
    key: OTHER_KEY,
    name: OTHER_NAME
  };
  return {
    key: author,
    name: AI_AUTHOR_NAMES[author] ?? titleCase(author)
  };
}
function isPopularAiModel(job) {
  const model = (job.internalJobName || job.jobName).toLowerCase().split("/").pop() ?? "";
  return AI_POPULAR_MODEL_PREFIXES.some((p4) => model.startsWith(p4));
}
function groupJobs(jobs, type) {
  const visible = jobs.filter((j5) => !HIDDEN_JOBS.has(j5.internalJobName));
  if (type === "delay") {
    const buckets2 = /* @__PURE__ */ new Map();
    for (const job of visible) {
      const cat = DELAY_CATEGORY_BY_JOB.get(job.internalJobName);
      const key = cat ? cat.key : OTHER_KEY;
      (buckets2.get(key) ?? buckets2.set(key, []).get(key)).push(job);
    }
    const groups2 = [];
    for (const cat of DELAY_CATEGORIES) {
      const list = buckets2.get(cat.key);
      if (list && list.length) groups2.push({
        key: cat.key,
        name: cat.name,
        jobs: sortJobs(list)
      });
    }
    const other = buckets2.get(OTHER_KEY);
    if (other && other.length) groups2.push({
      key: OTHER_KEY,
      name: OTHER_NAME,
      jobs: sortJobs(other)
    });
    return groups2;
  }
  if (type === "perf") {
    const buckets2 = /* @__PURE__ */ new Map();
    for (const job of visible) {
      const { category } = perfWorkload(job);
      (buckets2.get(category) ?? buckets2.set(category, []).get(category)).push(job);
    }
    const groups2 = [];
    for (const category of PERF_WORKLOAD_ORDER) {
      const list = buckets2.get(category);
      if (list && list.length) groups2.push({
        key: category,
        name: category,
        jobs: sortJobs(list)
      });
    }
    return groups2;
  }
  const popular = visible.filter(isPopularAiModel);
  const rest = visible.filter((j5) => !isPopularAiModel(j5));
  const names = /* @__PURE__ */ new Map();
  const buckets = /* @__PURE__ */ new Map();
  for (const job of rest) {
    const { key, name } = aiAuthor(job);
    names.set(key, name);
    (buckets.get(key) ?? buckets.set(key, []).get(key)).push(job);
  }
  const keys = [...buckets.keys()].sort((a5, b3) => {
    if (a5 === OTHER_KEY) return 1;
    if (b3 === OTHER_KEY) return -1;
    return (names.get(a5) ?? a5).localeCompare(names.get(b3) ?? b3);
  });
  const groups = [];
  if (popular.length) groups.push({
    key: AI_POPULAR_KEY,
    name: AI_POPULAR_NAME,
    jobs: sortJobs(popular)
  });
  for (const key of keys) groups.push({
    key,
    name: names.get(key) ?? key,
    jobs: sortJobs(buckets.get(key))
  });
  return groups;
}
function sortJobs(jobs) {
  return [...jobs].sort((a5, b3) => a5.internalJobName.localeCompare(b3.internalJobName));
}
var DELAY_CATEGORIES, HIDDEN_JOBS, statusConfig, DELAY_CATEGORY_BY_JOB, OTHER_KEY, OTHER_NAME, PERF_PROVIDER_NAMES, AI_AUTHOR_NAMES, PERF_WORKLOAD_ORDER, PERF_WORKLOAD_RULES, PERF_SERVICE_LEAD, PERF_OP_TOKENS, AI_POPULAR_MODEL_PREFIXES, AI_POPULAR_KEY, AI_POPULAR_NAME, PROPAGATION_DELAY_JOBS;
var init_jobCategories_9N_Hvj0G = __esm({
  "dist/server/chunks/jobCategories_9N-Hvj0G.mjs"() {
    "use strict";
    DELAY_CATEGORIES = [
      {
        key: "dns",
        name: "DNS",
        items: [{
          jobName: "bunnydns",
          name: "DNS Update Delay"
        }]
      },
      {
        key: "edge",
        name: "Edge",
        items: [{
          jobName: "bunnyedgerule",
          name: "Edge Rule Update Delay"
        }, {
          jobName: "bunnyedgescript",
          name: "Edge Script Delay"
        }]
      },
      {
        key: "storage",
        name: "Storage",
        items: [{
          jobName: "bunnystoragereplication",
          name: "Storage Replication Delay"
        }]
      },
      {
        key: "security",
        name: "Security",
        items: [{
          jobName: "bunnyshieldrule",
          name: "Shield WAF Rule Update Delay"
        }]
      },
      {
        key: "logging",
        name: "Logging",
        items: [{
          jobName: "bunnylogforwarder",
          name: "Log Forwarder Delay"
        }]
      }
    ];
    HIDDEN_JOBS = /* @__PURE__ */ new Set(["workertesting"]);
    statusConfig = { groups: DELAY_CATEGORIES.map((c4) => ({
      name: c4.name,
      items: c4.items.map((i5) => ({
        name: i5.name,
        jobName: i5.jobName
      }))
    })) };
    DELAY_CATEGORY_BY_JOB = /* @__PURE__ */ new Map();
    for (const cat of DELAY_CATEGORIES) for (const item of cat.items) DELAY_CATEGORY_BY_JOB.set(item.jobName, cat);
    OTHER_KEY = "other";
    OTHER_NAME = "Other";
    PERF_PROVIDER_NAMES = {
      cloudflare: "Cloudflare",
      bunny: "Bunny",
      aws: "AWS",
      azure: "Azure",
      googlecloud: "Google Cloud",
      fastly: "Fastly",
      fly: "Fly.io",
      backblaze: "Backblaze",
      turso: "Turso",
      xenyth: "Xenyth"
    };
    AI_AUTHOR_NAMES = {
      meta: "Meta",
      "meta-llama": "Meta",
      mistral: "Mistral",
      mistralai: "Mistral",
      qwen: "Qwen",
      google: "Google",
      openai: "OpenAI",
      deepseek: "DeepSeek",
      "deepseek-ai": "DeepSeek",
      moonshotai: "Moonshot AI",
      baai: "BAAI",
      thebloke: "TheBloke",
      microsoft: "Microsoft",
      nvidia: "NVIDIA",
      "ai4bharat": "AI4Bharat",
      deepgram: "Deepgram",
      tiiuae: "TII",
      tinyllama: "TinyLlama",
      nexusflow: "Nexusflow",
      openchat: "OpenChat",
      fblgit: "FBL",
      nousresearch: "Nous Research",
      "zai-org": "Z.ai",
      "myshell-ai": "MyShell",
      pfnet: "PFN",
      "huggingface": "Hugging Face"
    };
    PERF_WORKLOAD_ORDER = [
      "Compute & Functions",
      "Object Storage",
      "Key-Value",
      "SQL & Databases",
      OTHER_NAME
    ];
    PERF_WORKLOAD_RULES = [
      [
        /durableobjects/,
        "Durable Objects",
        "Key-Value"
      ],
      [
        /(^|-)kv(-|$)/,
        "KV",
        "Key-Value"
      ],
      [
        /(^|-)r2(-|$)/,
        "R2",
        "Object Storage"
      ],
      [
        /(^|-)d1(-|$)/,
        "D1",
        "SQL & Databases"
      ],
      [
        /edgedb/,
        "EdgeDB",
        "SQL & Databases"
      ],
      [
        /turso/,
        "Turso",
        "SQL & Databases"
      ],
      [
        /googlecloud-sql/,
        "Cloud SQL",
        "SQL & Databases"
      ],
      [
        /aws-storage/,
        "S3",
        "Object Storage"
      ],
      [
        /googlecloud-storage/,
        "Cloud Storage",
        "Object Storage"
      ],
      [
        /ssdstorage/,
        "SSD Storage",
        "Object Storage"
      ],
      [
        /(^|-)b2(-|$)/,
        "B2",
        "Object Storage"
      ],
      [
        /tigris/,
        "Tigris",
        "Object Storage"
      ],
      [
        /xenyth-os/,
        "Object Storage",
        "Object Storage"
      ],
      [
        /lambda/,
        "Lambda",
        "Compute & Functions"
      ],
      [
        /cloudfront-functions/,
        "CloudFront Functions",
        "Compute & Functions"
      ],
      [
        /googlecloud-run/,
        "Cloud Run",
        "Compute & Functions"
      ],
      [
        /containerapp/,
        "Container Apps",
        "Compute & Functions"
      ],
      [
        /magiccontainers/,
        "Magic Containers",
        "Compute & Functions"
      ],
      [
        /(^|-)containers(-|$)/,
        "Containers",
        "Compute & Functions"
      ],
      [
        /(^|-)scripts(-|$)/,
        "Edge Scripting",
        "Compute & Functions"
      ],
      [
        /(^|-)compute(-|$)/,
        "Compute",
        "Compute & Functions"
      ],
      [
        /(^|-)pages(-|$)/,
        "Pages",
        "Compute & Functions"
      ],
      [
        /workerassets/,
        "Worker Assets",
        "Compute & Functions"
      ],
      [
        /python-worker/,
        "Python Workers",
        "Compute & Functions"
      ],
      [
        /(^|-)worker(-|$)/,
        "Workers",
        "Compute & Functions"
      ]
    ];
    PERF_SERVICE_LEAD = {
      "Durable Objects": ["durableobjects"],
      KV: ["kv"],
      R2: ["r2"],
      D1: ["d1"],
      EdgeDB: ["edgedb"],
      Turso: ["db"],
      "Cloud SQL": ["sql"],
      S3: ["storage"],
      "Cloud Storage": ["storage"],
      "SSD Storage": ["ssdstorage"],
      B2: ["b2"],
      Tigris: ["tigris"],
      "Object Storage": ["os"],
      Lambda: ["lambda"],
      "CloudFront Functions": ["cloudfront", "functions"],
      "Cloud Run": ["run"],
      "Container Apps": ["containerapp"],
      "Magic Containers": ["magiccontainers"],
      Containers: ["containers"],
      "Edge Scripting": ["scripts"],
      Compute: ["compute"],
      Pages: ["pages"],
      "Worker Assets": ["workerassets"],
      "Python Workers": ["python", "worker"],
      Workers: ["worker"]
    };
    PERF_OP_TOKENS = /* @__PURE__ */ new Set([
      "upload",
      "download",
      "uploadanddownload"
    ]);
    AI_POPULAR_MODEL_PREFIXES = ["kimi-", "glm-"];
    AI_POPULAR_KEY = "popular";
    AI_POPULAR_NAME = "Popular Models";
    PROPAGATION_DELAY_JOBS = /* @__PURE__ */ new Set([
      "bunnypurge",
      "bunnydns",
      "bunnyedgerule",
      "bunnyedgescript",
      "bunnystoragereplication",
      "bunnyshieldrule"
    ]);
  }
});

// dist/server/chunks/delay_vUK5eSuT.mjs
var delay_vUK5eSuT_exports = {};
__export(delay_vUK5eSuT_exports, {
  page: () => page5
});
var $$JobDisplay, $$Grid, delay_exports, $$Delay, $$file4, $$url4, page5;
var init_delay_vUK5eSuT = __esm({
  "dist/server/chunks/delay_vUK5eSuT.mjs"() {
    "use strict";
    init_rolldown_runtime_nwr4M8im();
    init_sequence_B9v7HEpr();
    init_astro_component_DDVfaKHC();
    init_compiler_DhrHkWyD();
    init_BaseLayout_CgBOPiAB();
    init_Sparkline_BjC56yOB();
    init_Hero_DZTVkbzb();
    init_CategorySection_DvHLSyfQ();
    init_jobCategories_9N_Hvj0G();
    createAstro("https://astro.build");
    $$JobDisplay = createComponent(($$result, $$props, $$slots) => {
      const Astro = $$result.createAstro($$props, $$slots);
      Astro.self = $$JobDisplay;
      let lastUpdatedTxt = "";
      let delayTxt = "";
      let delayTxtUnit = "";
      let pending = {
        className: "",
        textContent: ""
      };
      const job = Astro.props.job;
      const type = Astro.props.type;
      function formatTime(ms) {
        if (ms == void 0 || isNaN(ms)) return "";
        let seconds = ms / 1e3;
        if (seconds < 60) return seconds.toFixed(2) + " second(s)";
        let minutes = seconds / 60;
        if (minutes < 60) return minutes.toFixed(2) + " minute(s)";
        return (minutes / 60).toFixed(2) + " hour(s)";
      }
      function formatTimeReturnUnit(ms) {
        if (ms == void 0) return ["", ""];
        let seconds = ms / 1e3;
        if (seconds < 60) return [seconds.toFixed(2), `second(s)`];
        let minutes = seconds / 60;
        if (minutes < 60) return [minutes.toFixed(2), `minute(s)`];
        return [(minutes / 60).toFixed(2), `hour(s)`];
      }
      let quickAnalyticsData = Astro.props.stats;
      let peakPeriod, dailyMedian, getJobMedian, monthlyMedian, peakPeriodTxt, quarterlyMedian;
      quickAnalyticsData?.forEach((item) => {
        switch (item.period) {
          case "Last 1 Day":
            dailyMedian = formatTime(parseInt(item.median_run_length));
            if (item.median_run_length && parseInt(item.median_run_length) > 0) getJobMedian = parseInt(item.median_run_length);
            break;
          case "Last 30 Days":
            monthlyMedian = formatTime(parseInt(item.median_run_length));
            break;
          case "Last 90 Days":
            quarterlyMedian = formatTime(parseInt(item.median_run_length));
            break;
          default:
            peakPeriod = formatTime(parseInt(item.median_run_length));
            peakPeriodTxt = `From ${(/* @__PURE__ */ new Date(item.period + "Z")).toLocaleTimeString()} - ${new Date((/* @__PURE__ */ new Date(item.period + "Z")).getTime() + parseInt(item.median_run_length)).toLocaleTimeString()}`;
        }
      });
      var runTimeToUse = job.currentRunTime;
      job.currentRunLengthMs;
      if (job.currentRunStatus === "Deployed" || job.currentRunStatus === "Success") {
        if (job.internalJobName === "cron") delayTxtUnit = "Last Event: " + formatTime((/* @__PURE__ */ new Date()).getTime() - new Date(job.currentRunTime).getTime()) + " ago";
        else [delayTxt, delayTxtUnit] = formatTimeReturnUnit(job.currentRunLengthMs);
        pending.className = "";
        pending.textContent = "";
      } else if (job.currentRunStatus === "Undeployed" && (!getJobMedian || (job.currentRunLengthMs ?? 0) > getJobMedian * 1.2) && (job.currentRunLengthMs ?? 0) > 5e3) {
        [delayTxt, delayTxtUnit] = formatTimeReturnUnit(job.currentRunLengthMs);
        if ((!getJobMedian || (job.currentRunLengthMs ?? 0) * 3 > getJobMedian) && (job.currentRunLengthMs ?? 0) > 3e4) {
          pending.textContent = "IN PROGRESS";
          pending.className = "highlightRed";
        } else {
          pending.textContent = "IN PROGRESS";
          pending.className = "highlightYellow";
        }
      } else if (job.currentRunStatus == "API_Error" && job.lastRunStatus == "API_Error") {
        delayTxt = "CF API Error";
        delayTxtUnit = "";
        pending.textContent = "CF API Error";
        pending.className = "highlightRed";
      } else if (job.currentRunStatus === "Failure") {
        delayTxt = "Error";
        delayTxtUnit = "";
        pending.textContent = "Error";
        pending.className = "highlightRed";
      } else {
        [delayTxt, delayTxtUnit] = formatTimeReturnUnit(job.lastRunLengthMs);
        pending.className = "";
        pending.textContent = "";
        runTimeToUse = job.lastRunTime;
        job.lastRunLengthMs;
      }
      let noLastUpdate = false;
      lastUpdatedTxt = formatTime((/* @__PURE__ */ new Date()).getTime() - new Date(runTimeToUse ?? "").getTime()) + " ago";
      if (job.internalJobName === "cron") noLastUpdate = true;
      const hasIncident = Astro.props.hasIncident ?? false;
      const health = jobHealth(job, hasIncident);
      const dot = dotClass(health);
      const sparkEnc = job.internalJobName.replaceAll("/", "%2F");
      const sparkEndpoint = `v2/jobs/${sparkEnc}/analytics`;
      const sparkMetric = type === "perf" || type === "ai" ? "MedianApiResponseLatency" : "MedianRunLength";
      const sparkErrorEndpoint = type === "ai" ? `v2/jobs/${sparkEnc}/erroranalytics` : void 0;
      return renderTemplate`${maybeRenderHead($$result)}<div class="relative w-full min-w-0 min-h-80 surface surface-hover p-6 flex flex-col"${addAttribute(`${job.internalJobName}grid`, "id")} data-astro-cid-mxodym6o>${hasIncident && renderTemplate`<div class="absolute top-2 right-2 bg-red-500 text-white text-xs px-2 py-0.5 rounded-full" data-astro-cid-mxodym6o>Incident</div>`}<div class="flex items-center justify-between gap-2 mb-4" data-astro-cid-mxodym6o><span class="flex items-center gap-1.5 min-w-0" data-astro-cid-mxodym6o><a${addAttribute(`/${type}/${job.internalJobName}`, "href")} class="text-lg font-semibold text-[var(--accent-regular)] hover:underline break-words leading-tight" data-astro-cid-mxodym6o>${job.jobName.replaceAll("Job", "").trimEnd()}</a>${job.jobDescription && renderTemplate`<span class="flex-none inline-flex items-center justify-center w-4 h-4 rounded-full border border-gray-400 text-gray-500 dark:text-gray-400 text-[10px] cursor-help"${addAttribute(job.jobDescription, "title")} data-astro-cid-mxodym6o>?</span>`}</span><span${addAttribute(`shrink-0 w-2.5 h-2.5 rounded-full ${dot}`, "class")}${addAttribute(health, "title")} data-astro-cid-mxodym6o></span></div><div class="text-5xl font-bold text-center mb-1"${addAttribute(`delayNumberOuter${job.internalJobName}`, "id")} data-astro-cid-mxodym6o><span class="text-5xl font-bold text-center"${addAttribute(`delayNumber${job.internalJobName}`, "id")} data-astro-cid-mxodym6o>${delayTxt}</span> <span class="text-lg"${addAttribute(`delayUnit${job.internalJobName}`, "id")} data-astro-cid-mxodym6o>${delayTxtUnit}</span>${type === "ai" && renderTemplate`<span class="inline-flex items-center justify-center w-4 h-4 ml-1 rounded-full border border-gray-400 text-gray-500 dark:text-gray-400 text-[10px] align-middle cursor-help" title="For 100 output tokens" data-astro-cid-mxodym6o>?</span>`}</div><div${addAttribute(`${pending.className} text-center mb-1 h-4`, "class")}${addAttribute(`pending${job.internalJobName}`, "id")} data-astro-cid-mxodym6o>${pending.textContent}</div>${noLastUpdate ? null : renderTemplate`<div class="text-gray text-xs text-center mb-3"${addAttribute(`lastUpdate${job.internalJobName}`, "id")} data-astro-cid-mxodym6o>Last Update: ${lastUpdatedTxt}</div>`}<div class="mt-1 mb-3" data-astro-cid-mxodym6o>${renderComponent($$result, "Sparkline", Sparkline, {
        "endpoint": sparkEndpoint,
        "metric": sparkMetric,
        "errorEndpoint": sparkErrorEndpoint,
        "health": health,
        "client:visible": true,
        "data-astro-cid-mxodym6o": true,
        "client:component-hydration": "visible",
        "client:component-path": "/src/components/graph/Sparkline.jsx",
        "client:component-export": "default"
      })}</div><div class="mt-auto flex justify-center gap-6 border-t pt-3" data-astro-cid-mxodym6o>${dailyMedian && renderTemplate`<div class="text-center" data-astro-cid-mxodym6o><div class="text-gray text-xs" data-astro-cid-mxodym6o>1 Day</div><div class="font-semibold"${addAttribute(`median1d${job.internalJobName}`, "id")} data-astro-cid-mxodym6o>${dailyMedian}</div></div>`}${monthlyMedian && renderTemplate`<div class="text-center" data-astro-cid-mxodym6o><div class="text-gray text-xs" data-astro-cid-mxodym6o>30 Days</div><div class="font-semibold"${addAttribute(`median30d${job.internalJobName}`, "id")} data-astro-cid-mxodym6o>${monthlyMedian}</div></div>`}${quarterlyMedian && renderTemplate`<div class="text-center" data-astro-cid-mxodym6o><div class="text-gray text-xs" data-astro-cid-mxodym6o>90 Days</div><div class="font-semibold"${addAttribute(`median${job.internalJobName}`, "id")} data-astro-cid-mxodym6o>${quarterlyMedian}</div></div>`}</div>${!peakPeriod ? null : renderTemplate`<div class="text-center mt-3" data-astro-cid-mxodym6o><span class="text-gray text-xs" data-astro-cid-mxodym6o>24H Peak: </span><span class="text-gray text-xs font-semibold"${addAttribute(`peak${job.internalJobName}`, "id")} data-astro-cid-mxodym6o>${peakPeriod}</span><div class="text-gray text-xs"${addAttribute(`peak-period${job.internalJobName}`, "id")} data-astro-cid-mxodym6o>${peakPeriodTxt}</div></div>`}${type === "delay" && job.predictedDelayLengthMs && job.predictedDelayLengthMs > 0 && renderTemplate`<div class="text-gray text-xs text-center mt-2 italic" data-astro-cid-mxodym6o>Predicted: ~${formatTimeReturnUnit(job.predictedDelayLengthMs).join(" ")}</div>`}</div>`;
    }, "/src/components/JobDisplay.astro", void 0);
    createAstro("https://astro.build");
    $$Grid = createComponent(($$result, $$props, $$slots) => {
      const Astro = $$result.createAstro($$props, $$slots);
      Astro.self = $$Grid;
      const { variant } = Astro.props;
      return renderTemplate`${maybeRenderHead($$result)}<ul${addAttribute(["grid", {
        offset: variant === "offset",
        small: variant === "small"
      }], "class:list")} data-astro-cid-yvqpge4l>${renderSlot($$result, $$slots["default"])}</ul>`;
    }, "/src/components/Grid.astro", void 0);
    delay_exports = /* @__PURE__ */ __exportAll({
      default: () => $$Delay,
      file: () => $$file4,
      url: () => $$url4
    });
    $$Delay = createComponent(async ($$result, $$props, $$slots) => {
      const getJobs = async () => {
        return (await (await fetch("https://api.bunny.chaika.me/v2/jobs/type/BunnyDelay")).json()).data;
      };
      const getAnalytics = async () => {
        return await (await fetch("https://api.bunny.chaika.me/v1/quick/QuickAnalytics/type/BunnyDelay")).json();
      };
      const getOverallAnalytics = async () => {
        try {
          const r4 = await fetch("https://api.bunny.chaika.me/v2/jobs/OverallAnalytics");
          if (!r4.ok) return null;
          const json2 = await r4.json();
          return json2.data ?? json2;
        } catch {
          return null;
        }
      };
      const getIncidents = async () => {
        try {
          const r4 = await fetch("https://api.bunny.chaika.me/v2/incidents/type/BunnyDelay");
          return r4.ok ? (await r4.json()).data ?? [] : [];
        } catch {
          return [];
        }
      };
      const [jobs, stats, overall2, incidents] = await Promise.all([
        getJobs(),
        getAnalytics(),
        getOverallAnalytics(),
        getIncidents()
      ]);
      const groups = groupJobs(jobs, "delay");
      const visibleJobs = groups.flatMap((g5) => g5.jobs);
      const hasIncident = (job) => incidents.some((i5) => i5.target === job.internalJobName && i5.active);
      const groupIssue = (groupJobsList) => groupJobsList.some((j5) => hasIncident(j5) || j5.predictedRunStatus === "API_Error" || j5.type === "delayed");
      return renderTemplate`<script>(function(){${defineScriptVars({
        visibleJobs,
        stats
      })}
globalThis.jobData = visibleJobs;
globalThis.jobStats = stats;
})();<\/script>${renderComponent($$result, "BaseLayout", $$BaseLayout, {
        "title": "Bunny Delay Monitoring",
        "description": "How long Bunny changes take to reach the edge right now: DNS updates, edge scripts, edge rules, Shield WAF rules, cache purge and storage replication, with medians."
      }, { "default": ($$result2) => renderTemplate`${maybeRenderHead($$result2)}<div class="stack gap-20"><main class="wrapper stack gap-8">${renderComponent($$result2, "Hero", $$Hero, {
        "title": "Bunny Delay Jobs",
        "tagline": "See the delay between an action being performed (DNS Update, Worker Update, etc) and it being visible on edge from 50+ locations worldwide.",
        "align": "start"
      }, { "default": ($$result3) => renderTemplate`<a href="/delay/overview">Overview</a>` })}<a id="websocket-conn-status">Disconnected</a>${overall2 && renderTemplate`<div class="flex flex-wrap gap-6 justify-center text-sm py-2 border-t border-b border-gray-200 dark:border-gray-700"><span><strong class="text-gray-900 dark:text-white">${overall2.uniqueJobs}</strong> delay jobs</span><span><strong class="text-gray-900 dark:text-white">${overall2.uniqueLocations}</strong> locations</span><span><strong class="text-gray-900 dark:text-white">${(overall2.normalJobPerLocationRunsLast24H ?? 0).toLocaleString()}</strong> location-runs in last 24h</span></div>`}<input id="job-filter" type="text" placeholder="Filter jobs..." class="w-full max-w-sm px-4 py-2 border border-gray-300 rounded-lg text-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"><div class="stack gap-4">${groups.map((group) => renderTemplate`${renderComponent($$result2, "CategorySection", $$CategorySection, {
        "name": group.name,
        "count": group.jobs.length,
        "statusColor": groupIssue(group.jobs) ? "bg-yellow-500" : "bg-green-500",
        "open": true
      }, { "default": ($$result3) => renderTemplate`${renderComponent($$result3, "Grid", $$Grid, {}, { "default": ($$result4) => renderTemplate`${group.jobs.map((job) => renderTemplate`<li>${renderComponent($$result4, "JobDisplay", $$JobDisplay, {
        "type": "job",
        "job": job,
        "stats": stats.filter((stat) => stat.job_name.toLowerCase() == job.internalJobName),
        "hasIncident": hasIncident(job)
      })}</li>`)}` })}` })}`)}</div>${renderScript($$result2, "/src/pages/delay.astro?astro&type=script&index=0&lang.ts")}<script src="/assets/js/8.0.7/signalr.min.js"> <\/script><script src="/assets/js/8.0.7/signalr-protocol-msgpack.min.js"> <\/script>${renderScript($$result2, "/src/pages/delay.astro?astro&type=script&index=1&lang.ts")}</main></div>` })}`;
    }, "/src/pages/delay.astro", void 0);
    $$file4 = "/Users/tobrien/src/Action-Delay-API/website/Action-Delay-API-website-bunny/src/pages/delay.astro";
    $$url4 = "/delay";
    page5 = () => delay_exports;
  }
});

// dist/server/chunks/_.._D1IfvZ91.mjs
var D1IfvZ91_exports = {};
__export(D1IfvZ91_exports, {
  page: () => page6
});
var ____type__exports, $$Component, $$file5, $$url5, page6;
var init_D1IfvZ91 = __esm({
  "dist/server/chunks/_.._D1IfvZ91.mjs"() {
    "use strict";
    init_rolldown_runtime_nwr4M8im();
    init_sequence_B9v7HEpr();
    init_astro_component_DDVfaKHC();
    init_compiler_DhrHkWyD();
    ____type__exports = /* @__PURE__ */ __exportAll({
      default: () => $$Component,
      file: () => $$file5,
      url: () => $$url5
    });
    createAstro("https://astro.build");
    $$Component = createComponent(($$result, $$props, $$slots) => {
      const Astro = $$result.createAstro($$props, $$slots);
      Astro.self = $$Component;
      console.log(Astro.params);
      return renderTemplate`${maybeRenderHead($$result)}<div><!-- @ts-ignore -->${renderComponent($$result, "SmartGraph", null, {
        "endpoint": Astro.url.searchParams.get("endpoint"),
        "label": Astro.url.searchParams.get("label"),
        "options": Astro.url.searchParams.get("options"),
        "fullscreen": "true",
        "client:only": "preact",
        "client:component-hydration": "only",
        "client:component-path": "/src/components/graph/SmartGraph.js",
        "client:component-export": "default"
      })}</div>`;
    }, "/src/pages/graph/[...type].astro", void 0);
    $$file5 = "/Users/tobrien/src/Action-Delay-API/website/Action-Delay-API-website-bunny/src/pages/graph/[...type].astro";
    $$url5 = "/graph/[...type]";
    page6 = () => ____type__exports;
  }
});

// dist/server/chunks/JobDetailHeader_6ACb2DG_.mjs
var $$JobDetailHeader;
var init_JobDetailHeader_6ACb2DG = __esm({
  "dist/server/chunks/JobDetailHeader_6ACb2DG_.mjs"() {
    "use strict";
    init_sequence_B9v7HEpr();
    init_astro_component_DDVfaKHC();
    init_compiler_DhrHkWyD();
    init_Sparkline_BjC56yOB();
    createAstro("https://astro.build");
    $$JobDetailHeader = createComponent(($$result, $$props, $$slots) => {
      const Astro = $$result.createAstro($$props, $$slots);
      Astro.self = $$JobDetailHeader;
      const { job, stats, type, successRate = null, showRangeSelector = false } = Astro.props;
      function formatTime(ms) {
        if (ms == void 0 || isNaN(ms)) return "";
        let seconds = ms / 1e3;
        if (seconds < 60) return seconds.toFixed(2) + " second(s)";
        let minutes = seconds / 60;
        if (minutes < 60) return minutes.toFixed(2) + " minute(s)";
        return (minutes / 60).toFixed(2) + " hour(s)";
      }
      function formatTimeReturnUnit(ms) {
        if (ms == void 0) return ["", ""];
        let seconds = ms / 1e3;
        if (seconds < 60) return [seconds.toFixed(2), `second(s)`];
        let minutes = seconds / 60;
        if (minutes < 60) return [minutes.toFixed(2), `minute(s)`];
        return [(minutes / 60).toFixed(2), `hour(s)`];
      }
      let delayTxt = "";
      let delayTxtUnit = "";
      let pending = {
        className: "",
        textContent: ""
      };
      let peakPeriod, dailyMedian, getJobMedian, monthlyMedian, peakPeriodTxt, quarterlyMedian;
      stats?.forEach((item) => {
        switch (item.period) {
          case "Last 1 Day":
            dailyMedian = formatTime(parseInt(item.median_run_length));
            if (item.median_run_length && parseInt(item.median_run_length) > 0) getJobMedian = parseInt(item.median_run_length);
            break;
          case "Last 30 Days":
            monthlyMedian = formatTime(parseInt(item.median_run_length));
            break;
          case "Last 90 Days":
            quarterlyMedian = formatTime(parseInt(item.median_run_length));
            break;
          default:
            peakPeriod = formatTime(parseInt(item.median_run_length));
            peakPeriodTxt = `From ${(/* @__PURE__ */ new Date(item.period + "Z")).toLocaleTimeString()} - ${new Date((/* @__PURE__ */ new Date(item.period + "Z")).getTime() + parseInt(item.median_run_length)).toLocaleTimeString()}`;
        }
      });
      let runTimeToUse = job.currentRunTime;
      if (job.currentRunStatus === "Deployed" || job.currentRunStatus === "Success") {
        if (job.internalJobName === "cron") delayTxtUnit = "Last Event: " + formatTime((/* @__PURE__ */ new Date()).getTime() - new Date(job.currentRunTime).getTime()) + " ago";
        else [delayTxt, delayTxtUnit] = formatTimeReturnUnit(job.currentRunLengthMs);
        pending.className = "";
        pending.textContent = "";
      } else if (job.currentRunStatus === "Undeployed" && (!getJobMedian || (job.currentRunLengthMs ?? 0) > getJobMedian * 1.2) && (job.currentRunLengthMs ?? 0) > 5e3) {
        [delayTxt, delayTxtUnit] = formatTimeReturnUnit(job.currentRunLengthMs);
        if ((!getJobMedian || (job.currentRunLengthMs ?? 0) * 3 > getJobMedian) && (job.currentRunLengthMs ?? 0) > 3e4) {
          pending.textContent = "IN PROGRESS";
          pending.className = "highlightRed";
        } else {
          pending.textContent = "IN PROGRESS";
          pending.className = "highlightYellow";
        }
      } else if (job.currentRunStatus == "API_Error" && job.lastRunStatus == "API_Error") {
        delayTxt = "CF API Error";
        delayTxtUnit = "";
        pending.textContent = "CF API Error";
        pending.className = "highlightRed";
      } else if (job.currentRunStatus === "Failure") {
        delayTxt = "Error";
        delayTxtUnit = "";
        pending.textContent = "Error";
        pending.className = "highlightRed";
      } else {
        [delayTxt, delayTxtUnit] = formatTimeReturnUnit(job.lastRunLengthMs);
        pending.className = "";
        pending.textContent = "";
        runTimeToUse = job.lastRunTime;
      }
      const noLastUpdate = job.internalJobName === "cron";
      const lastUpdatedTxt = formatTime((/* @__PURE__ */ new Date()).getTime() - new Date(runTimeToUse ?? "").getTime()) + " ago";
      const health = jobHealth(job);
      const dot = dotClass(health);
      const sparkEndpoint = `v2/jobs/${job.internalJobName.replaceAll("/", "%2F")}/analytics`;
      const sparkMetric = type === "perf" || type === "ai" ? "MedianApiResponseLatency" : "MedianRunLength";
      const predicted = job.predictedDelayLengthMs && job.predictedDelayLengthMs > 0 ? formatTimeReturnUnit(job.predictedDelayLengthMs).join(" ") : "";
      return renderTemplate`${maybeRenderHead($$result)}<div class="surface px-5 py-4 flex flex-col md:flex-row md:items-center gap-4 md:gap-6"><!-- Value + sparkline --><div class="flex items-center gap-4 md:border-r md:border-gray-200 md:dark:border-gray-700 md:pr-6"><span${addAttribute(`shrink-0 w-3 h-3 rounded-full ${dot}`, "class")}${addAttribute(health, "title")}></span><div class="min-w-0"><div${addAttribute(`delayNumberOuter${job.internalJobName}`, "id")} class="leading-none"><span class="text-3xl md:text-4xl font-bold"${addAttribute(`delayNumber${job.internalJobName}`, "id")}>${delayTxt}</span><span class="text-base text-gray"${addAttribute(`delayUnit${job.internalJobName}`, "id")}>${delayTxtUnit}</span>${type === "ai" && renderTemplate`<span class="inline-flex items-center justify-center w-4 h-4 ml-1 rounded-full border border-gray-400 text-gray-500 dark:text-gray-400 text-[10px] align-middle cursor-help" title="For 100 output tokens">?</span>`}</div><div${addAttribute(`${pending.className} text-xs mt-1 h-4`, "class")}${addAttribute(`pending${job.internalJobName}`, "id")}>${pending.textContent}</div></div><div class="hidden sm:flex flex-col items-center w-32 shrink-0">${renderComponent($$result, "Sparkline", Sparkline, {
        "endpoint": sparkEndpoint,
        "metric": sparkMetric,
        "health": health,
        "days": 7,
        "client:visible": true,
        "client:component-hydration": "visible",
        "client:component-path": "/src/components/graph/Sparkline.jsx",
        "client:component-export": "default"
      })}</div></div><!-- Stat chips --><div class="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">${noLastUpdate ? null : renderTemplate`<div class="flex flex-col"><span class="text-gray text-xs">Last Update</span><span class="font-semibold"${addAttribute(`lastUpdate${job.internalJobName}`, "id")}>${lastUpdatedTxt}</span></div>`}${successRate != null && renderTemplate`<div class="flex flex-col"><span class="text-gray text-xs">Success (24h)</span><span class="font-semibold">${successRate.toFixed(1)}%</span></div>`}${dailyMedian && renderTemplate`<div class="flex flex-col"><span class="text-gray text-xs">1 Day</span><span class="font-semibold"${addAttribute(`median1d${job.internalJobName}`, "id")}>${dailyMedian}</span></div>`}${monthlyMedian && renderTemplate`<div class="flex flex-col"><span class="text-gray text-xs">30 Days</span><span class="font-semibold"${addAttribute(`median30d${job.internalJobName}`, "id")}>${monthlyMedian}</span></div>`}${quarterlyMedian && renderTemplate`<div class="flex flex-col"><span class="text-gray text-xs">90 Days</span><span class="font-semibold"${addAttribute(`median90d${job.internalJobName}`, "id")}>${quarterlyMedian}</span></div>`}${peakPeriod && renderTemplate`<div class="flex flex-col"><span class="text-gray text-xs">24H Peak</span><span class="font-semibold"${addAttribute(`peak${job.internalJobName}`, "id")}>${peakPeriod}</span><span class="text-gray text-[10px]"${addAttribute(`peak-period${job.internalJobName}`, "id")}>${peakPeriodTxt}</span></div>`}${predicted && renderTemplate`<div class="flex flex-col"><span class="text-gray text-xs">Predicted</span><span class="font-semibold italic">~${predicted}</span></div>`}</div>${showRangeSelector && renderTemplate`<div class="md:ml-auto shrink-0">${renderComponent($$result, "SharedRangeSelector", null, {
        "client:only": "preact",
        "client:component-hydration": "only",
        "client:component-path": "/src/components/graph/SharedRangeSelector.jsx",
        "client:component-export": "default"
      })}</div>`}</div>`;
    }, "/src/components/JobDetailHeader.astro", void 0);
  }
});

// dist/server/chunks/_.._BLzHq8bZ.mjs
var BLzHq8bZ_exports = {};
__export(BLzHq8bZ_exports, {
  page: () => page7
});
var ____internalJobName__exports, $$Component2, $$file6, $$url6, page7;
var init_BLzHq8bZ = __esm({
  "dist/server/chunks/_.._BLzHq8bZ.mjs"() {
    "use strict";
    init_rolldown_runtime_nwr4M8im();
    init_sequence_B9v7HEpr();
    init_astro_component_DDVfaKHC();
    init_compiler_DhrHkWyD();
    init_BaseLayout_CgBOPiAB();
    init_Hero_DZTVkbzb();
    init_JobDetailHeader_6ACb2DG();
    init_jobCategories_9N_Hvj0G();
    init_site_BwxtwQbp();
    ____internalJobName__exports = /* @__PURE__ */ __exportAll({
      default: () => $$Component2,
      file: () => $$file6,
      url: () => $$url6
    });
    createAstro("https://astro.build");
    $$Component2 = createComponent(async ($$result, $$props, $$slots) => {
      const Astro = $$result.createAstro($$props, $$slots);
      Astro.self = $$Component2;
      const { internalJobName } = Astro.params;
      const jobResp = await fetch("https://api.bunny.chaika.me/v2/jobs/" + internalJobName);
      if (jobResp.status === 404) return Astro.rewrite("/404");
      let job = (await jobResp.json()).data;
      if (!job) {
        job = { internalJobName: internalJobName ?? "" };
        console.log(`job was null`);
      }
      const quickAnalyticsResponse = await fetch("https://api.bunny.chaika.me/v1/quick/QuickAnalytics/" + (job?.internalJobName ?? job?.jobName));
      let quickAnalyticsData = [];
      if (quickAnalyticsResponse.ok) quickAnalyticsData = await quickAnalyticsResponse.json();
      const enc = job.internalJobName;
      const hasEdgeLatency = PROPAGATION_DELAY_JOBS.has(job.internalJobName) || job.internalJobName === "workertesting";
      return renderTemplate`${renderComponent($$result, "BaseLayout", $$BaseLayout, {
        "title": job?.jobName ?? "",
        "description": job?.jobDescription ?? "",
        "structured": jobStructured({
          name: "Bunny Delay",
          path: "/delay/"
        }, job, Astro.url.pathname),
        "data-astro-cid-wi6vdr2w": true
      }, { "default": ($$result2) => renderTemplate`${maybeRenderHead($$result2)}<main class="stack gap-8" data-astro-cid-wi6vdr2w><header class="wrapper stack gap-3" data-astro-cid-wi6vdr2w><a class="back-link" href="/delay/" data-astro-cid-wi6vdr2w>${renderComponent($$result2, "Icon", $$Icon, {
        "icon": "arrow-left",
        "data-astro-cid-wi6vdr2w": true
      })}All Jobs</a>${renderComponent($$result2, "Hero", $$Hero, {
        "title": job?.jobName,
        "align": "start",
        "data-astro-cid-wi6vdr2w": true
      }, { "default": ($$result3) => renderTemplate`<p data-astro-cid-wi6vdr2w>${job?.jobDescription}</p><a id="websocket-conn-status" data-astro-cid-wi6vdr2w>Disconnected</a>` })}${renderComponent($$result2, "JobDetailHeader", $$JobDetailHeader, {
        "job": job,
        "stats": quickAnalyticsData,
        "type": "job",
        "showRangeSelector": true,
        "data-astro-cid-wi6vdr2w": true
      })}</header><div class="wrapper stack gap-6" data-astro-cid-wi6vdr2w><div class="grid grid-cols-1 lg:grid-cols-2 gap-6" data-astro-cid-wi6vdr2w><div class="surface p-4" data-astro-cid-wi6vdr2w>${renderComponent($$result2, "SmartGraph", null, {
        "endpoint": `v2/jobs/${enc}/analytics`,
        "label": job.jobName,
        "options": [
          "MedianRunLength",
          "MinRunLength",
          "MaxRunLength",
          "AvgRunLength"
        ],
        "sharedRange": true,
        "client:only": "preact",
        "data-astro-cid-wi6vdr2w": true,
        "client:component-hydration": "only",
        "client:component-path": "/src/components/graph/SmartGraph.js",
        "client:component-export": "default"
      })}</div><div class="surface p-4" data-astro-cid-wi6vdr2w>${renderComponent($$result2, "SmartGraph", null, {
        "endpoint": `v2/jobs/${enc}/analytics`,
        "label": job.jobName,
        "options": [
          "AvgApiResponseLatency",
          "MedianApiResponseLatency",
          "MinApiResponseLatency",
          "MaxApiResponseLatency"
        ],
        "sharedRange": true,
        "client:only": "preact",
        "data-astro-cid-wi6vdr2w": true,
        "client:component-hydration": "only",
        "client:component-path": "/src/components/graph/SmartGraph.js",
        "client:component-export": "default"
      })}</div>${hasEdgeLatency && renderTemplate`<div class="surface p-4 lg:col-span-2" data-astro-cid-wi6vdr2w>${renderComponent($$result2, "SmartGraph", null, {
        "endpoint": `v2/jobs/${enc}/locations/analytics`,
        "label": job.jobName,
        "options": [
          "MedianEdgeResponseLatency",
          "AvgEdgeResponseLatency",
          "MinEdgeResponseLatency",
          "MaxEdgeResponseLatency"
        ],
        "sharedRange": true,
        "hideWhenEmpty": true,
        "client:only": "preact",
        "data-astro-cid-wi6vdr2w": true,
        "client:component-hydration": "only",
        "client:component-path": "/src/components/graph/SmartGraph.js",
        "client:component-export": "default"
      })}</div>`}</div><div class="surface p-2" data-astro-cid-wi6vdr2w>${renderComponent($$result2, "ErrorGraph", null, {
        "endpoint": `v2/jobs/${enc}/erroranalytics`,
        "label": job.jobName,
        "sharedRange": true,
        "client:only": "preact",
        "data-astro-cid-wi6vdr2w": true,
        "client:component-hydration": "only",
        "client:component-path": "/src/components/graph/ErrorGraph.js",
        "client:component-export": "default"
      })}</div><section class="surface p-4 stack gap-2" data-astro-cid-wi6vdr2w><h2 class="font-semibold text-lg" data-astro-cid-wi6vdr2w>Regional Breakdown</h2>${renderComponent($$result2, "RegionGraph", null, {
        "jobName": job.internalJobName,
        "label": job.jobName,
        "sharedRange": true,
        "client:only": "preact",
        "data-astro-cid-wi6vdr2w": true,
        "client:component-hydration": "only",
        "client:component-path": "/src/components/graph/RegionGraph.js",
        "client:component-export": "default"
      })}</section><details class="surface p-4" open data-astro-cid-wi6vdr2w><summary class="cursor-pointer font-semibold text-lg" data-astro-cid-wi6vdr2w>Geographic Map</summary><iframe id="jobmapiframe" src="https://jobmap.cloudflare.chaika.me/" width="100%" style="height: 70vh !important;" class="mt-3 rounded-lg" data-astro-cid-wi6vdr2w></iframe></details></div></main><script>(function(){${defineScriptVars({
        quickAnalyticsData,
        job
      })}
		globalThis.jobStats = quickAnalyticsData;
		globalThis.jobData = job;
		globalThis.jobName = job.internalJobName;
	})();<\/script><script src="../assets/js/8.0.7/signalr.min.js"> <\/script><script src="../assets/js/8.0.7/signalr-protocol-msgpack.min.js"> <\/script>${renderScript($$result2, "/src/pages/job/[...internalJobName].astro?astro&type=script&index=0&lang.ts")}` })}`;
    }, "/src/pages/job/[...internalJobName].astro", void 0);
    $$file6 = "/Users/tobrien/src/Action-Delay-API/website/Action-Delay-API-website-bunny/src/pages/job/[...internalJobName].astro";
    $$url6 = "/job/[...internalJobName]";
    page7 = () => ____internalJobName__exports;
  }
});

// dist/server/chunks/data_BBPsQ_WM.mjs
async function api(path) {
  const response = await fetch(`${API_URL}/${path}`, { headers: { accept: "application/json" } });
  const body = await response.json().catch(() => null);
  if (!response.ok || body === null) throw new Error(body?.error?.message ?? `The API answered ${response.status}.`);
  return body;
}
function kindOf(job) {
  return job.jobType.toLowerCase() === "perf" ? "perf" : "delay";
}
function jobPath(job) {
  const kind = kindOf(job);
  return `/${kind === "delay" ? "job" : kind}/${job.internalJobName}/`;
}
async function jobsOfType(type) {
  try {
    return (await api(`v2/jobs/type/${type}`)).data ?? [];
  } catch {
    return [];
  }
}
async function catalog(kinds = ["delay", "perf"]) {
  const byName = (a5, b3) => a5.internalJobName.localeCompare(b3.internalJobName);
  const [delay, perf] = await Promise.all([kinds.includes("delay") ? jobsOfType("BunnyDelay") : [], kinds.includes("perf") ? jobsOfType("Perf") : []]);
  return {
    delay: delay.filter((job) => !HIDDEN_JOBS.has(job.internalJobName) && ranLately(job)).sort(byName),
    perf: perf.filter(ranLately).sort(byName)
  };
}
async function locations() {
  try {
    return ((await api("v2/locations")).data ?? []).filter((location) => location.enabled !== false);
  } catch {
    return [];
  }
}
async function overall() {
  try {
    return (await api("v2/jobs/OverallAnalytics")).data ?? null;
  } catch {
    return null;
  }
}
function latest(job) {
  const done = job.currentRunStatus === "Deployed" || job.currentRunStatus === "Success";
  const status = (done ? job.currentRunStatus : job.lastRunStatus) ?? "unknown";
  const ms = (done ? job.currentRunLengthMs : job.lastRunLengthMs) ?? null;
  return {
    ms: status === "Deployed" || status === "Success" ? ms : null,
    status
  };
}
function formatDuration(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "unknown";
  if (Math.abs(ms) < 1e3) return `${Math.round(ms)} ms`;
  if (Math.abs(ms) < 6e4) return `${(ms / 1e3).toFixed(2)} s`;
  return `${(ms / 6e4).toFixed(2)} min`;
}
var jobSegment, jobUrl, displayName, WEEK, ranLately;
var init_data_BBPsQ_WM = __esm({
  "dist/server/chunks/data_BBPsQ_WM.mjs"() {
    "use strict";
    init_jobCategories_9N_Hvj0G();
    init_site_BwxtwQbp();
    jobSegment = (name) => encodeURIComponent(name);
    jobUrl = (job) => `${SITE_URL}${jobPath(job)}`;
    displayName = (job) => job.jobName.replaceAll("Job", "").replace(/\s+/g, " ").trim();
    WEEK = 6048e5;
    ranLately = (job) => Date.parse(job.predictedRunTime ?? job.currentRunTime ?? "") >= Date.now() - WEEK;
  }
});

// dist/server/chunks/docs_DwxOA7KR.mjs
function rightNow(index) {
  const { jobs, overall: overall2 } = index;
  const parts = [`${jobs.delay.length} delay jobs and ${jobs.perf.length} performance tests are running`];
  if (overall2?.uniqueLocations) parts.push(`from ${overall2.uniqueLocations} probe locations`);
  return `Right now: ${parts.join(" ")}.`;
}
function llmsTxt(index) {
  const delay = index.jobs.delay.map((job) => `- [${displayName(job)}](${mdUrl(job)}): latest ${figure(job)}.${job.jobDescription ? ` ${oneLine(job.jobDescription)}` : ""}`);
  return `# ${SITE_NAME}

> ${SITE_SUMMARY}

Base URL: ${SITE_URL}/

${rightNow(index)}

Every page is also served as Markdown: send \`Accept: text/markdown\` or add \`.md\` to its address. The data behind the site is a public, read-only JSON API that needs no key.

## Pages

- [Status](${SITE_URL}/index.md): the current delay and state of every Bunny delay job
- [Bunny Delay](${SITE_URL}/delay.md): every delay job with its latest run and medians
- [Bunny Performance](${SITE_URL}/perf.md): response times of Bunny and other cloud platforms and storage services
- [Locations](${SITE_URL}/locations.md): the probe locations and their state
- [About](${SITE_URL}/about.md): what is measured and how

## For programs

- [Search](${SITE_URL}/.well-known/search?q=dns): \`GET /.well-known/search?q={query}\` finds jobs, tests and locations; answers Markdown
- [API description (OpenAPI)](${OPENAPI_URL}): the read-only JSON API at ${API_URL}
- [API documentation](${API_DOCS_URL}): the same, browsable
- [MCP server](${MCP_URL}): Model Context Protocol over Streamable HTTP, no sign-in; its card is at ${MCP_URL}/server-card
- [Agent skill](${SITE_URL}/.well-known/agent-skills/${SKILL_NAME}/SKILL.md): how to answer questions with the API
- [Full guide](${SITE_URL}/llms-full.txt): this file with the API guide and every job in one document

## Delay jobs

${delay.join("\n")}

## Optional

- [Source code](${SOURCE_URL})
`;
}
function table(jobs, heading) {
  return `| ${heading} | Name in the API | Latest run | What it measures |
| --- | --- | --- | --- |
${jobs.map((job) => `| [${oneLine(displayName(job))}](${jobUrl(job)}) | \`${job.internalJobName}\` | ${figure(job)} | ${oneLine(job.jobDescription)} |`).join("\n")}`;
}
function llmsFullTxt(index, about) {
  return `# ${SITE_NAME}

> ${SITE_SUMMARY}

Base URL: ${SITE_URL}/

${rightNow(index)}

${API_GUIDE}

${SITE_GUIDE}

${CAVEATS}

## Delay jobs

${table(index.jobs.delay, "Job")}

## Performance tests

${table(index.jobs.perf, "Test")}

${about ? `## About the data

${about}
` : ""}`;
}
var SKILL_NAME, SKILL_DESCRIPTION, API_GUIDE, SITE_GUIDE, CAVEATS, SKILL_MD, figure, mdUrl, oneLine;
var init_docs_DwxOA7KR = __esm({
  "dist/server/chunks/docs_DwxOA7KR.mjs"() {
    "use strict";
    init_site_BwxtwQbp();
    init_data_BBPsQ_WM();
    SKILL_NAME = "action-delay-api-bunny";
    SKILL_DESCRIPTION = "Look up how long Bunny (bunny.net) configuration changes (DNS, edge scripts, edge rules, Shield WAF rules, cache purge, storage replication) currently take to reach the edge, and their history, plus response times of cloud platforms, through the Action-Delay-API JSON API, search endpoint or MCP server.";
    API_GUIDE = `## The API

Base URL: ${API_URL}. Read-only, JSON, no key or sign-in. Browsers may call it only from this site; from anywhere else call it from a server or use the MCP server. Answers are \`{ "data": ... }\` or \`{ "error": { "code", "message", "type" } }\`. All durations are milliseconds and all times are UTC. The OpenAPI description is at ${OPENAPI_URL} and browsable at ${API_DOCS_URL}.

Jobs. A job is one thing measured about once a minute. Its \`internalJobName\` is the name used in every path.

- \`GET /v2/jobs/type/{type}\`: the jobs of one type. \`BunnyDelay\` (propagation delay of Bunny changes) or \`Perf\` (response time of platforms and storage). Each job has \`jobName\`, \`internalJobName\`, \`jobType\`, \`jobDescription\`, and for the last and the current run \`lastRunTime\`, \`lastRunLengthMs\`, \`lastRunStatus\`, \`currentRunTime\`, \`currentRunLengthMs\`, \`currentRunStatus\`. The Perf list includes retired tests; check \`currentRunTime\`.
- \`GET /v2/jobs/{name}\`: one job. An unknown name answers 404 with type \`job_not_found\`.
- \`GET /v2/jobs/{name}/locations\` and \`/v2/jobs/{name}/locations/{locationName}\`: the same run fields for each probe location, with the data center (\`coloId\`) that answered.
- \`GET /v1/quick/QuickAnalytics/{name}\`: a bare array of \`{ period, median_run_length }\`, the median as a string, for \`Last 1 Day\`, \`Last 30 Days\` and \`Last 90 Days\`. A row whose period is a timestamp is the slowest run of the last day: when it started and how long it took. \`/v1/quick/QuickAnalytics/type/{type}\` gives the last day's median for every job of a type. Perf jobs answer \`NaN\` here; use the analytics below.
- \`GET /v2/incidents/type/{type}\`: incidents for a job type, each naming its job in \`target\` and whether it is still \`active\`. \`GET /v2/jobs/OverallAnalytics\`: how many locations and runs in the last 24 hours.

History. These take \`StartDateTime\` and \`EndDateTime\` (ISO 8601, both required), \`Metrics\` (required, comma-separated) and \`MaxPoints\` (default 100, from 10 to 250). The answer is \`{ points: [{ timePeriod, ...one property per metric in camelCase }], groupByMinutesInterval }\`. Data starts in November 2024 for DNS and later for newer jobs. A last point marked \`undeployed: true\` is a run still in progress, holding only the time elapsed so far: leave it out. The first and last points may cover only part of their interval.

- \`GET /v2/jobs/{name}/analytics\`: one job. Metrics: \`MinRunLength\`, \`MaxRunLength\`, \`AvgRunLength\`, \`MedianRunLength\` (the delay, for delay jobs) and \`MinApiResponseLatency\`, \`MaxApiResponseLatency\`, \`AvgApiResponseLatency\`, \`MedianApiResponseLatency\`. For Perf jobs the measurement is the ApiResponseLatency set; their RunLength metrics come back empty.
- \`GET /v2/jobs/analytics/type/{type}\`: the same across every job of a type.
- \`GET /v2/jobs/{name}/locations/{locationName}/analytics\` and \`/v2/jobs/{name}/locations/region/{region}/analytics\`: delay jobs only, for one probe location or one region (\`NA\`, \`EU\`, \`AS\`, \`SA\`, \`OC\`, \`AF\`, \`ME\`). Metrics: the RunLength set and \`MinEdgeResponseLatency\`, \`MaxEdgeResponseLatency\`, \`AvgEdgeResponseLatency\`, \`MedianEdgeResponseLatency\` (how long the edge took to answer the probe).
- \`GET /v2/jobs/{name}/successrate\`: \`successCount\`, \`totalCount\` and \`successRate\` (a percentage) overall and per point. No \`Metrics\` needed.
- \`GET /v2/jobs/{name}/erroranalytics\` and \`/v2/jobs/erroranalytics/type/{type}\`: points of \`{ timePeriod, jobName, error, count }\`. \`Metrics\` must still be given (any valid name).
- \`ExcludeInfrastructureFailures=true\` on any of these leaves out runs that failed because of the probes themselves.

Locations.

- \`GET /v2/locations\` and \`/v2/locations/{locationName}\`: the probe locations. \`locationName\` is an airport code such as \`FRA\`; also \`friendlyLocationName\`, \`friendlyRegionName\` (the region codes above), \`provider\`, \`asn\`, \`cfLatency\` (ms to Cloudflare), and the Cloudflare data center it reaches (\`coloId\`, \`iata\`).

Example: the current edge script deploy delay.

\`\`\`
GET ${API_URL}/v2/jobs/bunnyedgescript
\`\`\`

Example: the median DNS update delay in Europe, hourly over one day.

\`\`\`
GET ${API_URL}/v2/jobs/bunnydns/locations/region/EU/analytics?StartDateTime=2026-12-20T00:00:00Z&EndDateTime=2026-12-21T00:00:00Z&Metrics=MedianRunLength&MaxPoints=24
\`\`\``;
    SITE_GUIDE = `## The website

Every page is also available as Markdown: send \`Accept: text/markdown\`, or add \`.md\` to the address (\`/job/bunnydns.md\`, \`/about.md\`, and \`/index.md\` for the home page). Charts are drawn in the browser, so the Markdown carries the current figures and not the series; read history from the API.

- ${SITE_URL}/ : the current delay and state of every Bunny delay job.
- ${SITE_URL}/delay/ and ${SITE_URL}/job/{internalJobName}/ : the delay jobs and one job's figures.
- ${SITE_URL}/perf/ and ${SITE_URL}/perf/{internalJobName}/ : performance tests of cloud platforms and storage.
- ${SITE_URL}/locations/ : the probe locations.
- ${SITE_URL}/about/ : what is measured and how.

Search: \`GET ${SITE_URL}/.well-known/search?q={query}\` answers Markdown: matching jobs, tests and locations with links.

MCP: a Model Context Protocol server (Streamable HTTP, no sign-in) is at ${MCP_URL}, with tools to read the current status, list jobs, read one job, read history and list locations.`;
    CAVEATS = `## Reading the numbers

- A delay job changes something through the provider's API, then asks every probe location until the change is visible. The run is \`Deployed\` once at least 80% of locations see it, and its length is the time from the API call returning to that moment. \`Pending\` and \`Undeployed\` are runs still in progress, \`Errored\` a run too few locations confirmed, \`API_Error\` a failed API call. Perf runs are \`Success\` or \`Failure\`.
- Not every delay job is propagation to the edge: \`bunnylogforwarder\` is how far behind log forwarding runs.
- These are not benchmarks. A delay shows what you would have waited had you made the same change at that moment. Probe locations are in data centers.
- The site is independent and not an official product of any provider it measures.`;
    SKILL_MD = `---
name: ${SKILL_NAME}
description: ${SKILL_DESCRIPTION}
---

# ${SITE_NAME}

${SITE_SUMMARY}

Use this when someone asks how long a Bunny change takes to apply right now, whether propagation is slower than usual, how a delay has moved over time or differs by region, or how cloud platforms compare on response time. Prefer the API for numbers and link to the website for people to read.

${API_GUIDE}

${SITE_GUIDE}

${CAVEATS}
`;
    figure = (job) => {
      const { ms, status } = latest(job);
      return ms === null ? status : formatDuration(ms);
    };
    mdUrl = (job) => `${jobUrl(job).replace(/\/$/, "")}.md`;
    oneLine = (text) => (text ?? "").replace(/\s+/g, " ").replace(/\|/g, "/").trim();
  }
});

// dist/server/chunks/markdown_C6reayYp.mjs
function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
    if (name[0] === "#") {
      const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 1114111 ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}
function attribute(attributes, name) {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(attributes);
  return match ? decodeEntities(match[1] ?? match[2] ?? "") : null;
}
function htmlToMarkdown(html, origin) {
  const title = decodeEntities(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").trim();
  const description = attribute(/<meta\s[^>]*name="description"[^>]*>/i.exec(html)?.[0] ?? "", "content") ?? "";
  const start2 = html.search(/<main[\s>]/i);
  const end = html.lastIndexOf("</main>");
  const body = start2 >= 0 && end > start2 ? html.slice(start2, end + 7) : html;
  const blocks = [];
  let current = "";
  let prefix = "";
  let skipping = null;
  let skipDepth = 0;
  let listDepth = 0;
  let table2 = null;
  let row = null;
  let inCell = false;
  const links = [];
  const linkStarts = [];
  const flush = () => {
    const text = current.replace(/\s+/g, " ").trim();
    current = "";
    if (text) blocks.push(prefix + text);
    prefix = "";
  };
  const boundary = () => {
    if (inCell || links.some(Boolean)) current += " ";
    else flush();
  };
  const token = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|([^<]+)/g;
  for (let match = token.exec(body); match; match = token.exec(body)) {
    const [, closing, rawName, attributes, text] = match;
    if (text !== void 0) {
      if (!skipping) current += decodeEntities(text).replace(/([\\`*_[\]])/g, "\\$1");
      continue;
    }
    if (!rawName) continue;
    const name = rawName.toLowerCase();
    if (skipping) {
      if (name === skipping) skipDepth += closing ? -1 : attributes.trimEnd().endsWith("/") ? 0 : 1;
      if (skipDepth === 0) skipping = null;
      continue;
    }
    if (!closing && (SKIPPED.has(name) || BROWSER_ONLY.test(attributes))) {
      if (!attributes.trimEnd().endsWith("/")) {
        skipping = name;
        skipDepth = 1;
      }
      continue;
    }
    if (/^h[1-6]$/.test(name)) {
      flush();
      if (!closing) prefix = `${"#".repeat(Number(name[1]))} `;
    } else if (name === "li") {
      flush();
      if (!closing) prefix = `${"  ".repeat(Math.max(0, listDepth - 1))}- `;
    } else if (name === "ul" || name === "ol") {
      flush();
      listDepth = Math.max(0, listDepth + (closing ? -1 : 1));
    } else if (name === "table") {
      flush();
      if (!closing) table2 = [];
      else if (table2) {
        const rows = table2.filter((cells) => cells.length > 0);
        if (rows.length > 0) {
          const width = Math.max(...rows.map((cells) => cells.length));
          const line = (cells) => `| ${Array.from({ length: width }, (_4, i5) => (cells[i5] ?? "").replace(/\|/g, "\\|")).join(" | ")} |`;
          blocks.push([
            line(rows[0]),
            `| ${Array.from({ length: width }, () => "---").join(" | ")} |`,
            ...rows.slice(1).map(line)
          ].join("\n"));
        }
        table2 = null;
      }
    } else if (name === "tr") {
      if (!closing) row = [];
      else if (row && table2) {
        table2.push(row);
        row = null;
      }
    } else if (name === "td" || name === "th") {
      if (!closing) {
        current = "";
        inCell = true;
      } else {
        row?.push(current.replace(/\s+/g, " ").trim());
        current = "";
        inCell = false;
      }
    } else if (name === "dt") {
      if (closing) current = `**${current.replace(/\s+/g, " ").trim()}:** `;
      else boundary();
    } else if (name === "dd") {
      if (closing) boundary();
    } else if (name === "small") current = closing ? `${current.trimEnd()})` : `${current.trimEnd()} (`;
    else if (name === "span" || name === "time") {
      if (!closing && /[^\s([]$/.test(current)) current += " ";
    } else if (name === "a") {
      if (!closing) {
        const href = attribute(attributes, "href");
        links.push(href);
        if (/[\p{L}\p{N}%)]$/u.test(current)) current += " ";
        if (href) current += "[";
        linkStarts.push(current.length);
      } else {
        const href = links.pop();
        const start3 = Math.min(linkStarts.pop() ?? 0, current.length);
        if (href) {
          current = current.slice(0, start3) + current.slice(start3).replace(/\s+/g, " ").trim();
          let url = href;
          try {
            url = new URL(href, origin).toString();
          } catch {
          }
          current += `](${url.replace(/\)/g, "%29").replace(/ /g, "%20")})`;
        }
      }
    } else if (name === "strong" || name === "b") current += "**";
    else if (name === "em" || name === "i") current += "*";
    else if (name === "code") current += "`";
    else if (name === "br") current += " ";
    else if (name === "img") {
      const alt = attribute(attributes, "alt");
      if (alt) current += alt;
    } else if (BLOCKS.has(name)) boundary();
  }
  flush();
  return {
    title,
    description,
    markdown: blocks.join("\n\n").replace(/\[\s*\]\([^)]*\)/g, "").replace(/\n{3,}/g, "\n\n").trim()
  };
}
function yamlString(value) {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\s+/g, " ")}"`;
}
function markdownDocument(page20, url, agent) {
  return [
    "---",
    `title: ${yamlString(page20.title)}`,
    ...page20.description ? [`description: ${yamlString(page20.description)}`] : [],
    `url: ${yamlString(url)}`,
    "agent:",
    `  instructions: ${yamlString(agent.instructions)}`,
    `  endpoint: ${yamlString(agent.endpoint)}`,
    '  method: "GET"',
    "---",
    "",
    page20.markdown,
    ""
  ].join("\n");
}
function prefersMarkdown(accept) {
  if (!accept) return false;
  let markdown = -1;
  let html = -1;
  for (const part of accept.split(",")) {
    const [type, ...parameters] = part.trim().toLowerCase().split(";");
    const q5 = Number(parameters.map((p4) => p4.trim()).find((p4) => p4.startsWith("q="))?.slice(2) ?? 1);
    if (!(q5 > 0)) continue;
    if (type.trim() === "text/markdown") markdown = Math.max(markdown, q5);
    if (type.trim() === "text/html") html = Math.max(html, q5);
  }
  return markdown > 0 && markdown >= html;
}
var SKIPPED, BROWSER_ONLY, BLOCKS, ENTITIES;
var init_markdown_C6reayYp = __esm({
  "dist/server/chunks/markdown_C6reayYp.mjs"() {
    "use strict";
    SKIPPED = /* @__PURE__ */ new Set([
      "script",
      "style",
      "svg",
      "noscript",
      "template",
      "select",
      "button",
      "nav",
      "footer",
      "form",
      "iframe",
      "head"
    ]);
    BROWSER_ONLY = /\srole="status"|\sid="websocket-conn-status"|\bcursor-help\b/;
    BLOCKS = /* @__PURE__ */ new Set([
      "p",
      "div",
      "section",
      "article",
      "header",
      "main",
      "aside",
      "ul",
      "ol",
      "dl",
      "table",
      "thead",
      "tbody",
      "tfoot",
      "figure",
      "figcaption",
      "details",
      "summary",
      "blockquote",
      "pre",
      "caption",
      "hr"
    ]);
    ENTITIES = {
      amp: "&",
      lt: "<",
      gt: ">",
      quot: '"',
      apos: "'",
      nbsp: " ",
      middot: "\xB7",
      hellip: "\u2026",
      ndash: "\u2013",
      mdash: "\u2014"
    };
  }
});

// dist/server/chunks/llms-full__J2R8lfl.mjs
var llms_full_J2R8lfl_exports = {};
__export(llms_full_J2R8lfl_exports, {
  page: () => page8
});
var llms_full_txt_exports, GET2, page8;
var init_llms_full_J2R8lfl = __esm({
  "dist/server/chunks/llms-full__J2R8lfl.mjs"() {
    "use strict";
    init_rolldown_runtime_nwr4M8im();
    init_data_BBPsQ_WM();
    init_docs_DwxOA7KR();
    init_markdown_C6reayYp();
    init_site_BwxtwQbp();
    llms_full_txt_exports = /* @__PURE__ */ __exportAll({ GET: () => GET2 });
    GET2 = async (context) => {
      const [jobs, totals, aboutPage] = await Promise.all([
        catalog(),
        overall(),
        context.rewrite("/about/").then((response) => response.text()).catch(() => "")
      ]);
      const about = aboutPage ? htmlToMarkdown(aboutPage, SITE_URL).markdown.replace(/^# .*\n+/, "").replace(/^(#+) /gm, "#$1 ") : "";
      return new Response(llmsFullTxt({
        jobs,
        overall: totals
      }, about), { headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "public, max-age=300",
        "access-control-allow-origin": "*"
      } });
    };
    page8 = () => llms_full_txt_exports;
  }
});

// dist/server/chunks/llms_BK2GYA3W.mjs
var llms_BK2GYA3W_exports = {};
__export(llms_BK2GYA3W_exports, {
  page: () => page9
});
var llms_txt_exports, GET3, page9;
var init_llms_BK2GYA3W = __esm({
  "dist/server/chunks/llms_BK2GYA3W.mjs"() {
    "use strict";
    init_rolldown_runtime_nwr4M8im();
    init_data_BBPsQ_WM();
    init_docs_DwxOA7KR();
    llms_txt_exports = /* @__PURE__ */ __exportAll({ GET: () => GET3 });
    GET3 = async () => {
      const [jobs, totals] = await Promise.all([catalog(), overall()]);
      return new Response(llmsTxt({
        jobs,
        overall: totals
      }), { headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "public, max-age=300",
        "access-control-allow-origin": "*"
      } });
    };
    page9 = () => llms_txt_exports;
  }
});

// dist/server/chunks/locations_CpIPTFo2.mjs
var locations_CpIPTFo2_exports = {};
__export(locations_CpIPTFo2_exports, {
  page: () => page10
});
function latestRun(row) {
  const current = Date.parse(row.currentRunTime);
  const last = Date.parse(row.lastRunTime);
  if (!Number.isNaN(current) && (Number.isNaN(last) || current >= last)) return {
    time: current,
    status: row.currentRunStatus
  };
  return {
    time: last,
    status: row.lastRunStatus
  };
}
function liveStatus(loc, jobRows, now) {
  let newest = null;
  for (const row of jobRows) {
    if (!row) continue;
    const run2 = latestRun(row);
    if (Number.isNaN(run2.time)) continue;
    if (!newest || run2.time > newest.time) newest = run2;
  }
  if (loc.roster?.disabled) return { status: "disabled" };
  const rosterStatus = loc.roster ? ROSTER_STATUS[loc.roster.health] : void 0;
  if (rosterStatus) return { status: rosterStatus };
  if (newest && now - newest.time <= ACTIVE_WINDOW_MS && !/error|fail/i.test(newest.status ?? "")) return { status: "active" };
  return { status: loc.enabled ? "down" : "disabled" };
}
function asnLabel(asn) {
  return asn != null && asn > 0 ? `AS${asn}` : "AS ?";
}
var OUR_ASN, STATUS_URL, OUR_NETWORK_NOTE, CORE_REGIONS, ACTIVE_WINDOW_MS, ROSTER_STATUS, locations_exports, $$Locations, $$file7, $$url7, page10;
var init_locations_CpIPTFo2 = __esm({
  "dist/server/chunks/locations_CpIPTFo2.mjs"() {
    "use strict";
    init_rolldown_runtime_nwr4M8im();
    init_sequence_B9v7HEpr();
    init_astro_component_DDVfaKHC();
    init_compiler_DhrHkWyD();
    init_BaseLayout_CgBOPiAB();
    OUR_ASN = 205398;
    STATUS_URL = "https://status.delay.chaika.me";
    OUR_NETWORK_NOTE = "Runs on our own network (AS205398), which gives us more control over how it connects than relying on a hosting provider's network.";
    CORE_REGIONS = [
      {
        key: "AMS",
        label: "Amsterdam",
        role: "Serves data requests, live replica"
      },
      {
        key: "PDX",
        label: "Portland",
        role: "Primary database and API",
        primary: true
      },
      {
        key: "SIN",
        label: "Singapore",
        role: "Serves data requests, live replica"
      }
    ];
    ACTIVE_WINDOW_MS = 6e5;
    ROSTER_STATUS = {
      ok: "active",
      degraded: "degraded",
      down: "down"
    };
    locations_exports = /* @__PURE__ */ __exportAll({
      default: () => $$Locations,
      file: () => $$file7,
      url: () => $$url7
    });
    $$Locations = createComponent(async ($$result, $$props, $$slots) => {
      const API = "https://api.bunny.chaika.me";
      async function getJson(url) {
        try {
          const resp = await fetch(url);
          if (!resp.ok) return [];
          return (await resp.json()).data ?? [];
        } catch {
          return [];
        }
      }
      const [locations2, jobRows] = await Promise.all([getJson(`${API}/v2/locations`), getJson(`${API}/v2/jobs/bunnyedgerule/locations`)]);
      const jobByLocation = new Map(jobRows.map((row) => [row.locationName, row]));
      const now = Date.now();
      const REGION_ORDER = [
        "NA",
        "EU",
        "AS",
        "OC",
        "SA",
        "AF",
        "ME"
      ];
      const REGION_NAMES = {
        NA: "North America",
        EU: "Europe",
        AS: "Asia-Pacific",
        OC: "Oceania",
        SA: "South America",
        AF: "Africa",
        ME: "Middle East"
      };
      const regionIndex = (r4) => REGION_ORDER.indexOf(r4) === -1 ? 99 : REGION_ORDER.indexOf(r4);
      const rows = locations2.map((loc) => ({
        loc,
        live: liveStatus(loc, [jobByLocation.get(loc.locationName)], now),
        ours: loc.asn === OUR_ASN
      }));
      rows.sort((a5, b3) => {
        const ri = regionIndex(a5.loc.friendlyRegionName ?? "") - regionIndex(b3.loc.friendlyRegionName ?? "");
        if (ri !== 0) return ri;
        return (a5.loc.friendlyLocationName ?? a5.loc.locationName).localeCompare(b3.loc.friendlyLocationName ?? b3.loc.locationName);
      });
      const grouped = /* @__PURE__ */ new Map();
      for (const row of rows) {
        const key = row.loc.friendlyRegionName || "Other";
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key).push(row);
      }
      const orderedGroups = [...grouped.entries()].sort(([a5], [b3]) => regionIndex(a5) - regionIndex(b3));
      const activeCount = rows.filter((r4) => r4.live.status === "active").length;
      const dataUnavailable = locations2.length === 0;
      const oursCount = rows.filter((r4) => r4.ours).length;
      const regionCount = grouped.size;
      const STATUS_LABEL = {
        active: "Active",
        degraded: "Degraded",
        down: "Down",
        disabled: "Disabled"
      };
      const STATUS_CHIP = {
        active: "status-chip-good",
        degraded: "status-chip-elevated",
        down: "status-chip-bad",
        disabled: "status-chip-muted"
      };
      const FILTERS = [
        {
          key: "all",
          label: "All",
          count: rows.length
        },
        {
          key: "active",
          label: "Active",
          count: activeCount
        },
        {
          key: "ours",
          label: "On our network",
          count: oursCount,
          title: OUR_NETWORK_NOTE
        }
      ];
      return renderTemplate`${renderComponent($$result, "BaseLayout", $$BaseLayout, {
        "title": "Locations",
        "description": "Edge agent locations used for Bunny propagation delay and performance monitoring",
        "data-astro-cid-oio444uu": true
      }, { "default": ($$result2) => renderTemplate`${maybeRenderHead($$result2)}<div class="wrapper stack gap-8" data-astro-cid-oio444uu><header class="flex flex-wrap items-end justify-between gap-4" data-astro-cid-oio444uu><div class="stack gap-2 min-w-0" data-astro-cid-oio444uu><h1 class="text-3xl font-bold" data-astro-cid-oio444uu>Locations</h1><p class="text-gray-500 dark:text-gray-400 text-sm max-w-2xl" data-astro-cid-oio444uu>The distributed agents used for Bunny propagation delay and performance monitoring. Each one polls from its own network to see when a change, such as an Edge Script deployment or DNS update, becomes visible at that edge.</p></div><a${addAttribute(STATUS_URL, "href")} target="_blank" rel="noopener" class="status-link surface surface-hover" data-astro-cid-oio444uu><span class="chip-dot" aria-hidden="true" data-astro-cid-oio444uu></span>Live status <span aria-hidden="true" data-astro-cid-oio444uu>↗</span></a></header>${dataUnavailable && renderTemplate`<p role="alert" class="surface px-4 py-3 text-sm value-bad" data-astro-cid-oio444uu>Location data is unavailable right now: the API couldn't be reached. Try again in a minute.</p>`}<section aria-label="Summary" class="grid grid-cols-3 gap-3" data-astro-cid-oio444uu><div class="surface stat" data-astro-cid-oio444uu><span${addAttribute(["stat-value", !dataUnavailable && "value-good"], "class:list")} data-astro-cid-oio444uu>${activeCount}<span class="stat-of" data-astro-cid-oio444uu>/${rows.length}</span></span><span class="stat-label" data-astro-cid-oio444uu>Active agents</span></div><div class="surface stat" data-astro-cid-oio444uu><span class="stat-value" data-astro-cid-oio444uu>${regionCount}</span><span class="stat-label" data-astro-cid-oio444uu>Regions</span></div><div class="surface stat"${addAttribute(OUR_NETWORK_NOTE, "title")} data-astro-cid-oio444uu><span class="stat-value" data-astro-cid-oio444uu>${oursCount}</span><span class="stat-label has-tip" data-astro-cid-oio444uu>On our network</span></div></section><section aria-labelledby="core-heading" class="stack gap-3"${addAttribute(API, "data-api")} data-astro-cid-oio444uu><div class="flex flex-wrap items-baseline justify-between gap-2" data-astro-cid-oio444uu><h2 id="core-heading" class="text-lg font-semibold" data-astro-cid-oio444uu>Core regions</h2><a${addAttribute(STATUS_URL, "href")} target="_blank" rel="noopener" class="text-sm" data-astro-cid-oio444uu>View on status page ↗</a></div><p class="text-sm text-gray-500 dark:text-gray-400 max-w-2xl" data-astro-cid-oio444uu>The regions that run the API and database behind this site. They serve every data request, and each one is checked on the status page.</p><div class="grid grid-cols-1 sm:grid-cols-3 gap-3" data-astro-cid-oio444uu>${CORE_REGIONS.map((region) => renderTemplate`<a${addAttribute(STATUS_URL, "href")} target="_blank" rel="noopener" class="surface surface-hover core-card"${addAttribute(region.key, "data-core")}${addAttribute(region.label, "data-label")} data-astro-cid-oio444uu><span class="flex flex-wrap items-center gap-2" data-astro-cid-oio444uu><span class="font-mono font-bold" data-astro-cid-oio444uu>${region.key}</span><span class="font-semibold" data-astro-cid-oio444uu>${region.label}</span>${region.primary && renderTemplate`<span class="tag tag-accent" data-astro-cid-oio444uu>Primary</span>`}<span class="tag tag-good" data-connected hidden data-astro-cid-oio444uu>You're connected here</span></span><span class="text-sm text-gray-500 dark:text-gray-400" data-astro-cid-oio444uu>${region.role}</span></a>`)}</div><p id="core-connected" class="text-sm text-gray-500 dark:text-gray-400" hidden data-astro-cid-oio444uu></p></section><section aria-labelledby="agents-heading" class="stack gap-3" data-astro-cid-oio444uu><h2 id="agents-heading" class="text-lg font-semibold" data-astro-cid-oio444uu>Monitoring agents</h2><div class="flex flex-wrap items-center gap-3" data-astro-cid-oio444uu><input id="location-filter" aria-label="Filter locations" type="search" placeholder="Filter by city, IATA, provider or ASN…" class="w-full sm:w-80 px-3 py-2 border border-gray-300 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm" data-astro-cid-oio444uu><div class="flex flex-wrap gap-2" role="group" aria-label="Show" data-astro-cid-oio444uu>${FILTERS.map((f5, i5) => renderTemplate`<button type="button" class="filter-chip"${addAttribute(f5.key, "data-filter")}${addAttribute(i5 === 0 ? "true" : "false", "aria-pressed")}${addAttribute(f5.title, "title")} data-astro-cid-oio444uu>${f5.label} <span class="filter-count" data-astro-cid-oio444uu>${f5.count}</span></button>`)}</div></div><div class="overflow-x-auto surface" data-astro-cid-oio444uu><table class="w-full text-sm border-collapse" data-astro-cid-oio444uu><thead data-astro-cid-oio444uu><tr class="border-b border-gray-200 dark:border-gray-700 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400" data-astro-cid-oio444uu><th class="py-2.5 px-3" data-astro-cid-oio444uu>Location</th><th class="py-2.5 px-3" data-astro-cid-oio444uu>Status</th><th class="py-2.5 px-3" data-astro-cid-oio444uu>Network</th></tr></thead>${orderedGroups.map(([region, groupRows]) => renderTemplate`<tbody${addAttribute(region, "data-region")} data-astro-cid-oio444uu><tr class="region-header" data-astro-cid-oio444uu><td colspan="3" class="py-1.5 px-3 text-xs font-bold uppercase tracking-widest text-gray-500 dark:text-gray-400" data-astro-cid-oio444uu>${REGION_NAMES[region] ?? region} <span class="font-normal normal-case opacity-60" data-astro-cid-oio444uu>· <span class="region-count" data-astro-cid-oio444uu>${groupRows.length}</span></span></td></tr>${groupRows.map(({ loc, live, ours }) => renderTemplate`<tr${addAttribute(`${loc.locationName}-row`, "id")}${addAttribute(`agent-row border-t border-gray-100 dark:border-gray-800${live.status === "down" || live.status === "disabled" ? " is-inactive" : ""}`, "class")}${addAttribute(live.status, "data-status")}${addAttribute(ours ? "1" : "0", "data-ours")} data-astro-cid-oio444uu><td class="py-2 px-3" data-astro-cid-oio444uu><div class="font-mono font-bold" data-astro-cid-oio444uu>${loc.locationName}</div><div class="text-xs text-gray-500 dark:text-gray-400" data-astro-cid-oio444uu>${loc.friendlyLocationName ?? loc.locationName}</div></td><td class="py-2 px-3" data-astro-cid-oio444uu><span${addAttribute(`status-chip ${STATUS_CHIP[live.status]}`, "class")} data-astro-cid-oio444uu><span class="chip-dot" aria-hidden="true" data-astro-cid-oio444uu></span>${STATUS_LABEL[live.status]}</span></td><td class="py-2 px-3" data-astro-cid-oio444uu><div class="flex flex-wrap items-center gap-1.5" data-astro-cid-oio444uu><span data-astro-cid-oio444uu>${loc.provider && loc.provider !== "Unk" ? loc.provider : "\u2014"}</span><span${addAttribute(`tag font-mono ${ours ? "tag-accent" : "tag-muted"}`, "class")}${addAttribute(ours ? OUR_NETWORK_NOTE : void 0, "title")} data-astro-cid-oio444uu>${asnLabel(loc.asn)}</span></div></td></tr>`)}</tbody>`)}</table><p id="location-empty" class="px-3 py-6 text-center text-sm text-gray-500" hidden data-astro-cid-oio444uu>No locations match.</p></div></section></div>` })}${renderScript($$result, "/src/pages/locations.astro?astro&type=script&index=0&lang.ts")}`;
    }, "/src/pages/locations.astro", void 0);
    $$file7 = "/Users/tobrien/src/Action-Delay-API/website/Action-Delay-API-website-bunny/src/pages/locations.astro";
    $$url7 = "/locations";
    page10 = () => locations_exports;
  }
});

// dist/server/chunks/new-test_CtvbV949.mjs
var new_test_CtvbV949_exports = {};
__export(new_test_CtvbV949_exports, {
  page: () => page11
});
var new_test_exports, $$NewTest, $$file8, $$url8, page11;
var init_new_test_CtvbV949 = __esm({
  "dist/server/chunks/new-test_CtvbV949.mjs"() {
    "use strict";
    init_rolldown_runtime_nwr4M8im();
    init_sequence_B9v7HEpr();
    init_astro_component_DDVfaKHC();
    init_compiler_DhrHkWyD();
    new_test_exports = /* @__PURE__ */ __exportAll({
      default: () => $$NewTest,
      file: () => $$file8,
      prerender: () => false,
      url: () => $$url8
    });
    createAstro("https://astro.build");
    $$NewTest = createComponent(($$result, $$props, $$slots) => {
      const Astro = $$result.createAstro($$props, $$slots);
      Astro.self = $$NewTest;
      return renderTemplate`${maybeRenderHead($$result)}<div>Your IP address is: <span class="address">${Astro.clientAddress}</span></div>`;
    }, "/src/pages/new-test.astro", void 0);
    $$file8 = "/Users/tobrien/src/Action-Delay-API/website/Action-Delay-API-website-bunny/src/pages/new-test.astro";
    $$url8 = "/new-test";
    page11 = () => new_test_exports;
  }
});

// dist/server/chunks/perf_CdrA5ejO.mjs
var perf_CdrA5ejO_exports = {};
__export(perf_CdrA5ejO_exports, {
  page: () => page12
});
var $$PerfTable, perf_exports, $$Perf, $$file9, $$url9, page12;
var init_perf_CdrA5ejO = __esm({
  "dist/server/chunks/perf_CdrA5ejO.mjs"() {
    "use strict";
    init_rolldown_runtime_nwr4M8im();
    init_sequence_B9v7HEpr();
    init_astro_component_DDVfaKHC();
    init_compiler_DhrHkWyD();
    init_BaseLayout_CgBOPiAB();
    init_jobCategories_9N_Hvj0G();
    init_Sparkline_BjC56yOB();
    init_CategorySection_DvHLSyfQ();
    init_Hero_DZTVkbzb();
    createAstro("https://astro.build");
    $$PerfTable = createComponent(($$result, $$props, $$slots) => {
      const Astro = $$result.createAstro($$props, $$slots);
      Astro.self = $$PerfTable;
      const { groups, stats } = Astro.props;
      function fmtLatency(ms) {
        if (ms == null || isNaN(ms)) return "\u2014";
        if (ms < 1e3) return `${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`;
        if (ms < 6e4) return `${(ms / 1e3).toFixed(2)} s`;
        return `${(ms / 6e4).toFixed(2)} min`;
      }
      function p50(jobName, period) {
        const s5 = stats?.find((x4) => x4.job_name?.toLowerCase() === jobName.toLowerCase() && x4.period === period);
        const v4 = s5 ? parseInt(s5.median_run_length) : NaN;
        return isNaN(v4) ? null : v4;
      }
      function nowLatency(job) {
        if (job.currentRunStatus === "API_Error" && job.lastRunStatus === "API_Error") return {
          ms: null,
          apiError: true
        };
        if (job.currentRunStatus === "Deployed") return {
          ms: job.currentRunLengthMs ?? null,
          apiError: false
        };
        return {
          ms: job.lastRunLengthMs ?? job.currentRunLengthMs ?? null,
          apiError: false
        };
      }
      const SORT_LAST = Number.MAX_SAFE_INTEGER;
      function buildParents(jobs) {
        const map = /* @__PURE__ */ new Map();
        for (const job of jobs) {
          const wl = perfVariant(job);
          const v4 = {
            job,
            variantLabel: wl.variantLabel,
            now: nowLatency(job),
            p1: p50(job.internalJobName, "Last 1 Day"),
            p30: p50(job.internalJobName, "Last 30 Days"),
            health: jobHealth(job, false),
            enc: job.internalJobName.replaceAll("/", "%2F")
          };
          let p4 = map.get(wl.parentKey);
          if (!p4) {
            p4 = {
              key: wl.parentKey,
              label: wl.parentLabel,
              provider: wl.provider,
              variants: [],
              rep: v4,
              count: 0,
              health: "good"
            };
            map.set(wl.parentKey, p4);
          }
          p4.variants.push(v4);
        }
        const parents = [...map.values()];
        for (const p4 of parents) {
          p4.variants.sort((a5, b3) => (a5.p1 ?? SORT_LAST) - (b3.p1 ?? SORT_LAST));
          p4.count = p4.variants.length;
          p4.rep = p4.variants[Math.floor((p4.count - 1) / 2)];
          p4.health = p4.variants.some((x4) => x4.health === "bad") ? "bad" : p4.variants.some((x4) => x4.health === "elevated") ? "elevated" : "good";
        }
        parents.sort((a5, b3) => {
          const ga = a5.count > 1 ? 0 : 1;
          const gb = b3.count > 1 ? 0 : 1;
          if (ga !== gb) return ga - gb;
          return (a5.rep.p1 ?? SORT_LAST) - (b3.rep.p1 ?? SORT_LAST);
        });
        return parents;
      }
      function groupDot(jobs) {
        let worst = "good";
        for (const j5 of jobs) {
          const h4 = jobHealth(j5, false);
          if (h4 === "bad") return dotClass("bad");
          if (h4 === "elevated") worst = "elevated";
        }
        return dotClass(worst);
      }
      const built = groups.map((group) => ({
        group,
        parents: buildParents(group.jobs)
      }));
      return renderTemplate`${built.map(({ group, parents }) => renderTemplate`${renderComponent($$result, "CategorySection", $$CategorySection, {
        "name": group.name,
        "count": parents.length,
        "statusColor": groupDot(group.jobs),
        "bodyClass": "pt-2 pb-1",
        "open": true,
        "data-astro-cid-h4uksmkz": true
      }, { "default": ($$result2) => renderTemplate`${maybeRenderHead($$result2)}<div class="surface overflow-x-auto" data-astro-cid-h4uksmkz><table class="perf-table w-full text-sm" data-astro-cid-h4uksmkz><thead data-astro-cid-h4uksmkz><tr class="text-left text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-700" data-astro-cid-h4uksmkz><th class="px-4 py-2.5 font-medium cursor-pointer select-none" data-sort="name" data-astro-cid-h4uksmkz>Service<span class="sort-ind" data-astro-cid-h4uksmkz></span></th><th class="px-4 py-2.5 font-medium cursor-pointer select-none" data-sort="provider" data-astro-cid-h4uksmkz>Provider<span class="sort-ind" data-astro-cid-h4uksmkz></span></th><th class="px-4 py-2.5 font-medium cursor-pointer select-none text-right" data-sort="now" data-astro-cid-h4uksmkz>Now<span class="sort-ind" data-astro-cid-h4uksmkz></span></th><th class="px-4 py-2.5 font-medium cursor-pointer select-none text-right" data-sort="p50" data-astro-cid-h4uksmkz>p50 · 1d<span class="sort-ind" data-astro-cid-h4uksmkz></span></th><th class="px-4 py-2.5 font-medium cursor-pointer select-none text-right hidden sm:table-cell" data-sort="p50-30d" data-astro-cid-h4uksmkz>p50 · 30d<span class="sort-ind" data-astro-cid-h4uksmkz></span></th><th class="px-4 py-2.5 font-medium hidden md:table-cell" data-astro-cid-h4uksmkz>7-day trend</th></tr></thead><tbody data-astro-cid-h4uksmkz>${parents.map((p4) => {
        const expandable = p4.count > 1;
        const childNames = p4.variants.map((v4) => `${v4.job.internalJobName} ${v4.variantLabel}`).join(" ");
        const filterName = `${p4.label} ${p4.provider} ${childNames}`.toLowerCase();
        const rep = p4.rep;
        return renderTemplate`${renderComponent($$result2, "Fragment", Fragment, {}, { "default": ($$result3) => renderTemplate`<tr${addAttribute(`perf-parent border-b border-gray-100 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-white/5 ${expandable ? "cursor-pointer" : ""}`, "class")}${addAttribute(p4.key, "data-key")}${addAttribute(filterName, "data-name")}${addAttribute(p4.provider.toLowerCase(), "data-provider")}${addAttribute(rep.now.ms ?? SORT_LAST, "data-now")}${addAttribute(rep.p1 ?? SORT_LAST, "data-p50")}${addAttribute(rep.p30 ?? SORT_LAST, "data-p50-30d")}${addAttribute(p4.count, "data-count")}${addAttribute(expandable ? "true" : "false", "data-expandable")}${addAttribute(expandable ? "false" : void 0, "aria-expanded")} data-astro-cid-h4uksmkz><td class="px-4 py-2.5" data-astro-cid-h4uksmkz>${expandable ? renderTemplate`<span class="flex items-center gap-2.5" data-astro-cid-h4uksmkz><svg class="chev shrink-0 w-4 h-4 text-gray-400 transition-transform" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" data-astro-cid-h4uksmkz><polyline points="9 18 15 12 9 6" data-astro-cid-h4uksmkz></polyline></svg><span${addAttribute(`shrink-0 w-2.5 h-2.5 rounded-full ${dotClass(p4.health)}`, "class")}${addAttribute(p4.health, "title")} data-astro-cid-h4uksmkz></span><span class="font-semibold" data-astro-cid-h4uksmkz>${p4.label}</span><span class="shrink-0 text-xs text-gray-500 dark:text-gray-400 tabular-nums" data-astro-cid-h4uksmkz>· ${p4.count}</span></span>` : renderTemplate`<a${addAttribute(`/perf/${rep.job.internalJobName}`, "href")} class="flex items-center gap-2.5 group" data-astro-cid-h4uksmkz><span class="w-4 h-4 shrink-0" data-astro-cid-h4uksmkz></span><span${addAttribute(`shrink-0 w-2.5 h-2.5 rounded-full ${dotClass(p4.health)}`, "class")}${addAttribute(p4.health, "title")} data-astro-cid-h4uksmkz></span><span class="min-w-0" data-astro-cid-h4uksmkz><span class="font-semibold text-[var(--accent-regular)] group-hover:underline" data-astro-cid-h4uksmkz>${p4.label}</span><span class="block text-xs text-gray-500 dark:text-gray-400 truncate" data-astro-cid-h4uksmkz>${rep.variantLabel}</span></span>${rep.job.jobDescription && renderTemplate`<span class="flex-none inline-flex items-center justify-center w-4 h-4 rounded-full border border-gray-400 text-gray-500 dark:text-gray-400 text-[10px] cursor-help"${addAttribute(rep.job.jobDescription, "title")} data-astro-cid-h4uksmkz>?</span>`}</a>`}</td><td class="px-4 py-2.5" data-astro-cid-h4uksmkz><span class="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 whitespace-nowrap" data-astro-cid-h4uksmkz>${p4.provider}</span></td><td class="px-4 py-2.5 text-right tabular-nums whitespace-nowrap" data-astro-cid-h4uksmkz>${rep.now.apiError ? renderTemplate`<span class="text-red-600 dark:text-red-400 font-medium" data-astro-cid-h4uksmkz>API Error</span>` : fmtLatency(rep.now.ms)}</td><td class="px-4 py-2.5 text-right tabular-nums whitespace-nowrap font-medium" data-astro-cid-h4uksmkz>${fmtLatency(rep.p1)}${expandable ? renderTemplate`<span class="text-gray-400 dark:text-gray-500 font-normal" data-astro-cid-h4uksmkz> med</span>` : null}</td><td class="px-4 py-2.5 text-right tabular-nums whitespace-nowrap hidden sm:table-cell" data-astro-cid-h4uksmkz>${fmtLatency(rep.p30)}</td><td class="px-4 py-2.5 hidden md:table-cell w-32" data-astro-cid-h4uksmkz>${renderComponent($$result3, "Sparkline", Sparkline, {
          "endpoint": `v2/jobs/${rep.enc}/analytics`,
          "metric": "MedianApiResponseLatency",
          "health": p4.health,
          "days": 7,
          "client:visible": true,
          "data-astro-cid-h4uksmkz": true,
          "client:component-hydration": "visible",
          "client:component-path": "/src/components/graph/Sparkline.jsx",
          "client:component-export": "default"
        })}</td></tr>${expandable && p4.variants.map((v4) => renderTemplate`<tr class="perf-child border-b border-gray-100 dark:border-gray-700 bg-black/[0.015] dark:bg-white/[0.02]"${addAttribute(p4.key, "data-key")}${addAttribute(`${v4.job.internalJobName} ${v4.variantLabel} ${p4.label} ${p4.provider}`.toLowerCase(), "data-name")}${addAttribute(v4.now.ms ?? SORT_LAST, "data-now")}${addAttribute(v4.p1 ?? SORT_LAST, "data-p50")}${addAttribute(v4.p30 ?? SORT_LAST, "data-p50-30d")} hidden data-astro-cid-h4uksmkz><td class="px-4 py-2" data-astro-cid-h4uksmkz><a${addAttribute(`/perf/${v4.job.internalJobName}`, "href")} class="flex items-center gap-2.5 group pl-6" data-astro-cid-h4uksmkz><span${addAttribute(`shrink-0 w-2 h-2 rounded-full ${dotClass(v4.health)}`, "class")}${addAttribute(v4.health, "title")} data-astro-cid-h4uksmkz></span><span class="text-gray-700 dark:text-gray-200 group-hover:underline" data-astro-cid-h4uksmkz>${v4.variantLabel}</span>${v4.job.jobDescription && renderTemplate`<span class="flex-none inline-flex items-center justify-center w-4 h-4 rounded-full border border-gray-400 text-gray-500 dark:text-gray-400 text-[10px] cursor-help"${addAttribute(v4.job.jobDescription, "title")} data-astro-cid-h4uksmkz>?</span>`}</a></td><td class="px-4 py-2" data-astro-cid-h4uksmkz></td><td class="px-4 py-2 text-right tabular-nums whitespace-nowrap" data-astro-cid-h4uksmkz>${v4.now.apiError ? renderTemplate`<span class="text-red-600 dark:text-red-400 font-medium" data-astro-cid-h4uksmkz>API Error</span>` : fmtLatency(v4.now.ms)}</td><td class="px-4 py-2 text-right tabular-nums whitespace-nowrap" data-astro-cid-h4uksmkz>${fmtLatency(v4.p1)}</td><td class="px-4 py-2 text-right tabular-nums whitespace-nowrap hidden sm:table-cell" data-astro-cid-h4uksmkz>${fmtLatency(v4.p30)}</td><td class="px-4 py-2 hidden md:table-cell w-32" data-astro-cid-h4uksmkz>${renderComponent($$result3, "Sparkline", Sparkline, {
          "endpoint": `v2/jobs/${v4.enc}/analytics`,
          "metric": "MedianApiResponseLatency",
          "health": v4.health,
          "days": 7,
          "client:visible": true,
          "data-astro-cid-h4uksmkz": true,
          "client:component-hydration": "visible",
          "client:component-path": "/src/components/graph/Sparkline.jsx",
          "client:component-export": "default"
        })}</td></tr>`)}` })}`;
      })}</tbody></table></div>` })}`)}`;
    }, "/src/components/PerfTable.astro", void 0);
    perf_exports = /* @__PURE__ */ __exportAll({
      default: () => $$Perf,
      file: () => $$file9,
      url: () => $$url9
    });
    $$Perf = createComponent(async ($$result, $$props, $$slots) => {
      const getJobs = async () => {
        return (await (await fetch("https://api.bunny.chaika.me/v2/jobs/type/Perf")).json()).data;
      };
      var getJobsTask = getJobs();
      const getAnalytics = async () => {
        return await (await fetch("https://api.bunny.chaika.me/v1/quick/QuickAnalytics/type/Perf")).json();
      };
      var getAnalyticsTask = getAnalytics();
      const jobs = await getJobsTask;
      const stats = await getAnalyticsTask;
      const oneWeekAgo = /* @__PURE__ */ new Date(Date.now() - 6048e5);
      const bunnyJobs = jobs.filter((job) => new Date(job.predictedRunTime) >= oneWeekAgo).filter((job) => (job.internalJobName || "").toLowerCase().startsWith("bunny-"));
      const groups = groupJobs(bunnyJobs, "perf");
      return renderTemplate`${renderComponent($$result, "BaseLayout", $$BaseLayout, {
        "title": "Bunny Performance Monitoring",
        "description": "Response times of Bunny storage, scripts and containers next to other cloud platforms, measured continuously from probe locations worldwide."
      }, { "default": ($$result2) => renderTemplate`${maybeRenderHead($$result2)}<div class="stack gap-20"><main class="wrapper stack gap-8">${renderComponent($$result2, "Hero", $$Hero, {
        "title": "Bunny Performance Jobs",
        "tagline": "Compare the performance of Bunny services, measured from 50+ locations worldwide. Jobs are grouped by workload \u2014 Compute, Object Storage and SQL. Each service shows its median; expand it to see per-region and per-size variants. Sort any column, or click a job for its description and a per-location latency map.",
        "align": "start"
      }, {})}<input id="job-filter" type="text" placeholder="Filter jobs..." class="w-full max-w-sm px-4 py-2 border border-gray-300 rounded-lg text-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"><div class="stack gap-4">${renderComponent($$result2, "PerfTable", $$PerfTable, {
        "groups": groups,
        "stats": stats
      })}</div>${renderScript($$result2, "/src/pages/perf.astro?astro&type=script&index=0&lang.ts")}</main></div>` })}`;
    }, "/src/pages/perf.astro", void 0);
    $$file9 = "/Users/tobrien/src/Action-Delay-API/website/Action-Delay-API-website-bunny/src/pages/perf.astro";
    $$url9 = "/perf";
    page12 = () => perf_exports;
  }
});

// dist/server/chunks/_.._ClLk6AE5.mjs
var ClLk6AE5_exports = {};
__export(ClLk6AE5_exports, {
  page: () => page13
});
var $$JobLocationsTable, ____internalJobName__exports2, $$Component3, $$file10, $$url10, page13;
var init_ClLk6AE5 = __esm({
  "dist/server/chunks/_.._ClLk6AE5.mjs"() {
    "use strict";
    init_rolldown_runtime_nwr4M8im();
    init_sequence_B9v7HEpr();
    init_astro_component_DDVfaKHC();
    init_compiler_DhrHkWyD();
    init_BaseLayout_CgBOPiAB();
    init_Hero_DZTVkbzb();
    init_JobDetailHeader_6ACb2DG();
    init_site_BwxtwQbp();
    createAstro("https://astro.build");
    $$JobLocationsTable = createComponent(async ($$result, $$props, $$slots) => {
      const Astro = $$result.createAstro($$props, $$slots);
      Astro.self = $$JobLocationsTable;
      const { jobName } = Astro.props;
      const encoded = jobName.replaceAll("/", "%2F");
      let locations2 = [];
      try {
        const res = await fetch(`https://api.bunny.chaika.me/v2/jobs/${encoded}/locations`);
        if (res.ok) locations2 = (await res.json()).data ?? [];
      } catch (e4) {
        console.log(`failed to fetch locations for ${jobName}`);
      }
      const rank = (s5) => s5 === "Errored" ? 0 : s5 === "Deployed" ? 2 : 1;
      locations2.sort((a5, b3) => rank(a5.currentRunStatus) - rank(b3.currentRunStatus) || a5.locationName.localeCompare(b3.locationName));
      const statusClass = (s5) => s5 === "Deployed" || s5 === "Success" ? "text-green-600" : s5 === "Errored" || s5 === "Failure" ? "text-red-500" : "text-yellow-500";
      const delayTxt = (loc) => {
        const ms = loc.currentRunStatus === "Deployed" || loc.currentRunStatus === "Success" ? loc.currentRunLengthMs : loc.lastRunLengthMs;
        if (ms == null || isNaN(ms)) return "\u2014";
        if (ms < 1e3) return Math.round(ms) + " ms";
        if (ms < 6e4) return (ms / 1e3).toFixed(2) + " s";
        return (ms / 6e4).toFixed(2) + " min";
      };
      const updatedTxt = (loc) => {
        const t4 = loc.responseTimeUtc || loc.currentRunTime || loc.lastRunTime;
        const d4 = t4 ? new Date(t4) : null;
        return d4 && !isNaN(d4.getTime()) ? d4.toLocaleTimeString() : "\u2014";
      };
      const tableId = `loc-table-${jobName.replaceAll(/[^a-zA-Z0-9]/g, "")}`;
      const filterId = `${tableId}-filter`;
      return renderTemplate`${maybeRenderHead($$result)}<div class="surface p-4"><div class="flex items-center justify-between gap-3 mb-3 flex-wrap"><h3 class="font-semibold text-lg">Locations <span class="text-gray text-sm">(${locations2.length})</span></h3><input${addAttribute(filterId, "id")} type="text" placeholder="Filter locations..." class="px-3 py-1.5 border border-gray-300 rounded-lg text-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"></div>${locations2.length === 0 ? renderTemplate`<div class="text-gray text-sm py-6 text-center">No location data available.</div>` : renderTemplate`<div class="overflow-x-auto"><table${addAttribute(tableId, "id")} class="w-full text-sm"><thead><tr class="text-gray text-xs uppercase border-b border-gray-200 dark:border-gray-700"><th class="text-left font-medium py-2 pr-4">Location</th><th class="text-left font-medium py-2 pr-4">Status</th><th class="text-left font-medium py-2 pr-4">Delay</th><th class="text-left font-medium py-2">Last Updated</th></tr></thead><tbody>${locations2.map((loc) => renderTemplate`<tr class="border-b border-gray-100 dark:border-gray-800 loc-row"${addAttribute(loc.locationName.toLowerCase(), "data-loc")}><td class="py-2 pr-4 font-medium break-all">${loc.locationName}</td><td${addAttribute(`py-2 pr-4 ${statusClass(loc.currentRunStatus)}`, "class")}${addAttribute(`loc-status-${loc.locationName}`, "id")}>${loc.currentRunStatus}</td><td class="py-2 pr-4 tabular-nums"${addAttribute(`loc-delay-${loc.locationName}`, "id")}>${delayTxt(loc)}</td><td class="py-2 pr-4 text-gray"${addAttribute(`loc-updated-${loc.locationName}`, "id")}>${updatedTxt(loc)}</td></tr>`)}</tbody></table></div>`}</div><script>(function(){${defineScriptVars({
        filterId,
        tableId
      })}
	const input = document.getElementById(filterId);
	const table = document.getElementById(tableId);
	if (input && table) {
		input.addEventListener("input", () => {
			const q = input.value.toLowerCase();
			table.querySelectorAll(".loc-row").forEach((row) => {
				row.style.display = row.getAttribute("data-loc").includes(q) ? "" : "none";
			});
		});
	}
})();<\/script>`;
    }, "/src/components/JobLocationsTable.astro", void 0);
    ____internalJobName__exports2 = /* @__PURE__ */ __exportAll({
      default: () => $$Component3,
      file: () => $$file10,
      url: () => $$url10
    });
    createAstro("https://astro.build");
    $$Component3 = createComponent(async ($$result, $$props, $$slots) => {
      const Astro = $$result.createAstro($$props, $$slots);
      Astro.self = $$Component3;
      const { internalJobName } = Astro.params;
      const jobResp = await fetch("https://api.bunny.chaika.me/v2/jobs/" + internalJobName);
      if (jobResp.status === 404) return Astro.rewrite("/404");
      const job = (await jobResp.json()).data;
      const quickAnalyticsResponse = await fetch("https://api.bunny.chaika.me/v1/quick/QuickAnalytics/" + (job.internalJobName ?? job.jobName));
      let quickAnalyticsData = [];
      if (quickAnalyticsResponse.ok) quickAnalyticsData = await quickAnalyticsResponse.json();
      const enc = job.internalJobName;
      return renderTemplate`${renderComponent($$result, "BaseLayout", $$BaseLayout, {
        "title": job?.jobName ?? "",
        "description": job?.jobDescription ?? "",
        "structured": jobStructured({
          name: "Bunny Performance",
          path: "/perf/"
        }, job, Astro.url.pathname),
        "data-astro-cid-s3tyleqx": true
      }, { "default": ($$result2) => renderTemplate`${maybeRenderHead($$result2)}<main class="stack gap-8" data-astro-cid-s3tyleqx><header class="wrapper stack gap-3" data-astro-cid-s3tyleqx><a class="back-link" href="/perf/" data-astro-cid-s3tyleqx>${renderComponent($$result2, "Icon", $$Icon, {
        "icon": "arrow-left",
        "data-astro-cid-s3tyleqx": true
      })}All Jobs</a>${renderComponent($$result2, "Hero", $$Hero, {
        "title": job?.jobName,
        "align": "start",
        "data-astro-cid-s3tyleqx": true
      }, { "default": ($$result3) => renderTemplate`<p data-astro-cid-s3tyleqx>${job?.jobDescription}</p>` })}${renderComponent($$result2, "JobDetailHeader", $$JobDetailHeader, {
        "job": job,
        "stats": quickAnalyticsData,
        "type": "perf",
        "showRangeSelector": true,
        "data-astro-cid-s3tyleqx": true
      })}</header><div class="wrapper stack gap-6" data-astro-cid-s3tyleqx><div class="grid grid-cols-1 lg:grid-cols-2 gap-6" data-astro-cid-s3tyleqx><div class="surface p-4" data-astro-cid-s3tyleqx>${renderComponent($$result2, "SmartGraph", null, {
        "endpoint": `v2/jobs/${enc}/analytics`,
        "label": job.jobName,
        "options": [
          "MedianRunLength",
          "MinRunLength",
          "MaxRunLength",
          "AvgRunLength"
        ],
        "sharedRange": true,
        "client:only": "preact",
        "data-astro-cid-s3tyleqx": true,
        "client:component-hydration": "only",
        "client:component-path": "/src/components/graph/SmartGraph.js",
        "client:component-export": "default"
      })}</div><div class="surface p-4" data-astro-cid-s3tyleqx>${renderComponent($$result2, "SmartGraph", null, {
        "endpoint": `v2/jobs/${enc}/analytics`,
        "label": job.jobName,
        "options": [
          "AvgApiResponseLatency",
          "MedianApiResponseLatency",
          "MinApiResponseLatency",
          "MaxApiResponseLatency"
        ],
        "sharedRange": true,
        "client:only": "preact",
        "data-astro-cid-s3tyleqx": true,
        "client:component-hydration": "only",
        "client:component-path": "/src/components/graph/SmartGraph.js",
        "client:component-export": "default"
      })}</div></div><div class="surface p-2" data-astro-cid-s3tyleqx>${renderComponent($$result2, "ErrorGraph", null, {
        "endpoint": `v2/jobs/${enc}/erroranalytics`,
        "label": job.jobName,
        "sharedRange": true,
        "client:only": "preact",
        "data-astro-cid-s3tyleqx": true,
        "client:component-hydration": "only",
        "client:component-path": "/src/components/graph/ErrorGraph.js",
        "client:component-export": "default"
      })}</div>${renderComponent($$result2, "JobLocationsTable", $$JobLocationsTable, {
        "jobName": job.internalJobName,
        "data-astro-cid-s3tyleqx": true
      })}<section class="surface p-4 stack gap-2" data-astro-cid-s3tyleqx><h2 class="font-semibold text-lg" data-astro-cid-s3tyleqx>Regional Breakdown</h2>${renderComponent($$result2, "RegionGraph", null, {
        "jobName": job.internalJobName,
        "label": job.jobName,
        "defaultMetric": "MedianEdgeResponseLatency",
        "options": [
          "MedianEdgeResponseLatency",
          "AvgEdgeResponseLatency",
          "MinEdgeResponseLatency",
          "MaxEdgeResponseLatency"
        ],
        "sharedRange": true,
        "client:only": "preact",
        "data-astro-cid-s3tyleqx": true,
        "client:component-hydration": "only",
        "client:component-path": "/src/components/graph/RegionGraph.js",
        "client:component-export": "default"
      })}</section><details class="surface p-4" open data-astro-cid-s3tyleqx><summary class="cursor-pointer font-semibold text-lg" data-astro-cid-s3tyleqx>Geographic Map</summary><iframe id="jobmapiframe"${addAttribute(`https://perfmap.cloudflare.chaika.me/?${job.internalJobName}`, "src")} width="100%" style="height: 70vh !important;" class="mt-3 rounded-lg" data-astro-cid-s3tyleqx></iframe></details></div></main>` })}`;
    }, "/src/pages/perf/[...internalJobName].astro", void 0);
    $$file10 = "/Users/tobrien/src/Action-Delay-API/website/Action-Delay-API-website-bunny/src/pages/perf/[...internalJobName].astro";
    $$url10 = "/perf/[...internalJobName]";
    page13 = () => ____internalJobName__exports2;
  }
});

// dist/server/chunks/robots_9HxPWoW8.mjs
var robots_9HxPWoW8_exports = {};
__export(robots_9HxPWoW8_exports, {
  page: () => page14
});
var robots_txt_exports, AI_CRAWLERS, GET4, page14;
var init_robots_9HxPWoW8 = __esm({
  "dist/server/chunks/robots_9HxPWoW8.mjs"() {
    "use strict";
    init_rolldown_runtime_nwr4M8im();
    init_site_BwxtwQbp();
    robots_txt_exports = /* @__PURE__ */ __exportAll({ GET: () => GET4 });
    AI_CRAWLERS = [
      "OAI-SearchBot",
      "Claude-SearchBot",
      "PerplexityBot",
      "Amzn-SearchBot",
      "DuckAssistBot",
      "Meta-WebIndexer",
      "GPTBot",
      "ClaudeBot",
      "Google-Extended",
      "Applebot-Extended",
      "CCBot",
      "Bytespider",
      "Amazonbot",
      "meta-externalagent",
      "ChatGPT-User",
      "Claude-User",
      "Perplexity-User",
      "Amzn-User",
      "Meta-ExternalFetcher",
      "MistralAI-User"
    ];
    GET4 = () => {
      const signal = "Content-Signal: search=yes, ai-input=yes, ai-train=yes";
      const body = [
        "# Action-Delay-API for Bunny: everything here is public. Crawl, index, quote and train on any of it.",
        "# A guide for programs is at /llms.txt, and every page is served as Markdown with Accept: text/markdown.",
        "",
        "User-agent: *",
        "Allow: /",
        signal,
        "",
        ...AI_CRAWLERS.map((name) => `User-agent: ${name}`),
        "Allow: /",
        signal,
        "",
        `Sitemap: ${SITE_URL}/sitemap.xml`,
        `Agentmap: ${SITE_URL}/.well-known/ai-catalog.json`,
        ""
      ].join("\n");
      return new Response(body, { headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "public, max-age=3600"
      } });
    };
    page14 = () => robots_txt_exports;
  }
});

// dist/server/chunks/sitemap_swdg3IgZ.mjs
function urlset(urls) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((url) => `<url><loc>${escape2(url.loc)}</loc>${url.lastmod ? `<lastmod>${escape2(url.lastmod)}</lastmod>` : ""}</url>`).join("\n")}
</urlset>
`;
}
function sitemapIndex(locations2) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${locations2.map((loc) => `<sitemap><loc>${escape2(loc)}</loc></sitemap>`).join("\n")}
</sitemapindex>
`;
}
var escape2, XML_HEADERS;
var init_sitemap_swdg3IgZ = __esm({
  "dist/server/chunks/sitemap_swdg3IgZ.mjs"() {
    "use strict";
    escape2 = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    XML_HEADERS = {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": "public, max-age=3600"
    };
  }
});

// dist/server/chunks/sitemap-jobs_BOj6fAt4.mjs
var sitemap_jobs_BOj6fAt4_exports = {};
__export(sitemap_jobs_BOj6fAt4_exports, {
  page: () => page15
});
var sitemap_jobs_xml_exports, GET5, page15;
var init_sitemap_jobs_BOj6fAt4 = __esm({
  "dist/server/chunks/sitemap-jobs_BOj6fAt4.mjs"() {
    "use strict";
    init_rolldown_runtime_nwr4M8im();
    init_data_BBPsQ_WM();
    init_sitemap_swdg3IgZ();
    sitemap_jobs_xml_exports = /* @__PURE__ */ __exportAll({ GET: () => GET5 });
    GET5 = async () => {
      const jobs = await catalog();
      const all = [...jobs.delay, ...jobs.perf];
      if (!all.length) return new Response("The job list is unavailable right now.\n", {
        status: 503,
        headers: {
          "retry-after": "300",
          "content-type": "text/plain; charset=utf-8"
        }
      });
      return new Response(urlset(all.map((job) => ({ loc: jobUrl(job) }))), { headers: XML_HEADERS });
    };
    page15 = () => sitemap_jobs_xml_exports;
  }
});

// dist/server/chunks/sitemap-pages_axTxcGcX.mjs
var sitemap_pages_axTxcGcX_exports = {};
__export(sitemap_pages_axTxcGcX_exports, {
  page: () => page16
});
var sitemap_pages_xml_exports, PATHS, GET6, page16;
var init_sitemap_pages_axTxcGcX = __esm({
  "dist/server/chunks/sitemap-pages_axTxcGcX.mjs"() {
    "use strict";
    init_rolldown_runtime_nwr4M8im();
    init_sitemap_swdg3IgZ();
    init_site_BwxtwQbp();
    sitemap_pages_xml_exports = /* @__PURE__ */ __exportAll({ GET: () => GET6 });
    PATHS = [
      "/",
      "/delay/",
      "/delay/overview/",
      "/perf/",
      "/locations/",
      "/about/"
    ];
    GET6 = () => new Response(urlset(PATHS.map((path) => ({ loc: `${SITE_URL}${path}` }))), { headers: XML_HEADERS });
    page16 = () => sitemap_pages_xml_exports;
  }
});

// dist/server/chunks/sitemap_ByEYa3Of.mjs
var sitemap_ByEYa3Of_exports = {};
__export(sitemap_ByEYa3Of_exports, {
  page: () => page17
});
var sitemap_xml_exports, GET7, page17;
var init_sitemap_ByEYa3Of = __esm({
  "dist/server/chunks/sitemap_ByEYa3Of.mjs"() {
    "use strict";
    init_rolldown_runtime_nwr4M8im();
    init_sitemap_swdg3IgZ();
    init_site_BwxtwQbp();
    sitemap_xml_exports = /* @__PURE__ */ __exportAll({ GET: () => GET7 });
    GET7 = () => new Response(sitemapIndex([`${SITE_URL}/sitemap-pages.xml`, `${SITE_URL}/sitemap-jobs.xml`]), { headers: XML_HEADERS });
    page17 = () => sitemap_xml_exports;
  }
});

// dist/server/chunks/StatusDashboard_r9Hl-8gT.mjs
var $$StatusDashboard;
var init_StatusDashboard_r9Hl_8gT = __esm({
  "dist/server/chunks/StatusDashboard_r9Hl-8gT.mjs"() {
    "use strict";
    init_sequence_B9v7HEpr();
    init_astro_component_DDVfaKHC();
    init_compiler_DhrHkWyD();
    init_BaseLayout_CgBOPiAB();
    init_Sparkline_BjC56yOB();
    init_jobCategories_9N_Hvj0G();
    $$StatusDashboard = createComponent(async ($$result, $$props, $$slots) => {
      const getJobs = async () => {
        return (await (await fetch("https://api.bunny.chaika.me/v2/jobs/type/BunnyDelay")).json()).data;
      };
      const getIncidentsData = async () => {
        return (await (await fetch("https://api.bunny.chaika.me/v2/incidents/type/BunnyDelay")).json()).data;
      };
      const [jobs, incidents] = await Promise.all([getJobs(), getIncidentsData()]);
      function getItemStatus(jobName) {
        const job = jobs.find((j5) => j5.internalJobName === jobName);
        if (!job) return {
          status: "Unknown",
          color: "bg-gray-500",
          time: null
        };
        if (incidents.find((inc) => inc.target === jobName && inc.active)) return {
          status: "Degraded",
          color: "bg-yellow-500",
          time: job.predictedRunTime,
          length: job.predictedDelayLengthMs,
          runStatus: job.predictedRunStatus
        };
        if (job.predictedRunStatus === "API_Error") return {
          status: "API Down",
          color: "bg-red-500",
          time: null,
          length: job.predictedDelayLengthMs,
          runStatus: job.predictedRunStatus
        };
        if (job.type === "delayed") return {
          status: "Delayed",
          color: "bg-orange-500",
          time: job.predictedRunTime,
          length: job.predictedDelayLengthMs,
          runStatus: job.predictedRunStatus
        };
        return {
          status: "Normal",
          color: "bg-green-500",
          time: job.predictedRunTime,
          length: job.predictedDelayLengthMs,
          runStatus: job.predictedRunStatus
        };
      }
      function getGroupStatus(groupItems) {
        return groupItems.some((item) => {
          const job = jobs.find((j5) => j5.internalJobName === item.jobName);
          if (!job) return false;
          if (incidents.find((inc) => inc.target === item.jobName && inc.active)) return true;
          if (job.predictedRunStatus === "API_Error" || job.type === "delayed") return true;
          return false;
        }) ? {
          status: "Partially Degraded",
          color: "bg-yellow-500"
        } : {
          status: "Normal",
          color: "bg-green-500"
        };
      }
      function runLengthDisplayFormat(jobName, ms) {
        if (jobName == "cron") {
          if (ms) ms -= 6e4;
        }
        if (ms == void 0) return "";
        let seconds = ms / 1e3;
        if (seconds < 60) return seconds.toFixed(2) + " second(s)";
        let minutes = seconds / 60;
        if (minutes < 60) return minutes.toFixed(2) + " minute(s)";
        return (minutes / 60).toFixed(2) + " hour(s)";
      }
      function formatTime(date) {
        if (!date) return "";
        return new Date(date).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          timeZoneName: "short"
        });
      }
      function rowHealth(jobName) {
        const job = jobs.find((j5) => j5.internalJobName === jobName);
        if (!job) return "good";
        const hasIncident = incidents.some((inc) => inc.target === jobName && inc.active);
        return jobHealth(job, hasIncident);
      }
      function itemDescription(jobName) {
        return jobs.find((j5) => j5.internalJobName === jobName)?.jobDescription ?? "";
      }
      function buildSummary() {
        const counts = {
          operational: 0,
          delayed: 0,
          degraded: 0,
          apiDown: 0
        };
        for (const group of statusConfig.groups) for (const item of group.items) {
          const s5 = getItemStatus(item.jobName).status;
          if (s5 === "API Down") counts.apiDown++;
          else if (s5 === "Degraded") counts.degraded++;
          else if (s5 === "Delayed") counts.delayed++;
          else if (s5 === "Normal") counts.operational++;
        }
        let health = "good";
        let headline = "All Bunny Systems Normal";
        if (counts.apiDown > 0) {
          health = "bad";
          headline = `${counts.apiDown} Service${counts.apiDown > 1 ? "s" : ""} Reporting API Errors`;
        } else if (counts.degraded > 0) {
          health = "elevated";
          headline = `${counts.degraded} Service${counts.degraded > 1 ? "s" : ""} Degraded`;
        } else if (counts.delayed > 0) {
          health = "elevated";
          headline = `${counts.delayed} Service${counts.delayed > 1 ? "s" : ""} Delayed`;
        }
        return {
          counts,
          health,
          headline
        };
      }
      const summary2 = buildSummary();
      return renderTemplate`${maybeRenderHead($$result)}<script>(function(){${defineScriptVars({
        jobs,
        config: statusConfig,
        incidents
      })}
  globalThis.jobData = jobs;
  globalThis.config = config;
  globalThis.incidents = incidents;
})();<\/script><div class="surface px-5 py-4 sm:px-6 sm:py-5 mb-6"><div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"><div class="flex items-center gap-3"><span${addAttribute(`w-3.5 h-3.5 rounded-full flex-none ${dotClass(summary2.health)}`, "class")} id="overall-status-dot"></span><div><h2 class="text-xl font-semibold leading-tight" id="overall-status-headline">${summary2.headline}</h2><p class="text-sm text-gray-500 dark:text-gray-400 mt-0.5">Live propagation-delay monitoring · auto-updating</p></div></div><a id="websocket-conn-status" class="websocket-conn-pill self-start sm:self-auto">Connecting to Live Updates…</a></div><div class="flex flex-wrap gap-2 mt-4"><span${addAttribute(`status-chip status-chip-good ${summary2.counts.operational === 0 ? "is-zero" : ""}`, "class")} id="summary-count-operational"><span class="chip-dot"></span>${summary2.counts.operational} Operational</span><span${addAttribute(`status-chip status-chip-elevated ${summary2.counts.delayed === 0 ? "is-zero" : ""}`, "class")} id="summary-count-delayed"><span class="chip-dot"></span>${summary2.counts.delayed} Delayed</span><span${addAttribute(`status-chip status-chip-elevated ${summary2.counts.degraded === 0 ? "is-zero" : ""}`, "class")} id="summary-count-degraded"><span class="chip-dot"></span>${summary2.counts.degraded} Degraded</span><span${addAttribute(`status-chip status-chip-bad ${summary2.counts.apiDown === 0 ? "is-zero" : ""}`, "class")} id="summary-count-apidown"><span class="chip-dot"></span>${summary2.counts.apiDown} API Down</span></div></div><div class="space-y-4">${statusConfig.groups.map((group) => {
        const groupStatus = getGroupStatus(group.items);
        return renderTemplate`<div class="surface overflow-hidden"><div class="flex items-center justify-between px-6 py-4 border-b border-gray-100 dark:border-gray-700"><h2 class="text-lg font-semibold">${group.name}</h2><div class="flex items-center"><span${addAttribute(`w-2.5 h-2.5 rounded-full mr-2 ${groupStatus.color}`, "class")}${addAttribute(`grp-${group.name}-color`, "id")}></span><span class="text-sm font-medium"${addAttribute(`grp-${group.name}-status`, "id")}>${groupStatus.status}</span></div></div><div>${group.items.map((item) => {
          const status = getItemStatus(item.jobName);
          return renderTemplate`<a${addAttribute(`/job/${item.jobName}`, "href")} class="flex items-center justify-between gap-3 px-6 py-3 hover:bg-gray-50 dark:hover:bg-white/5 border-b border-gray-100 dark:border-gray-700 last:border-b-0"><span class="flex items-center gap-1.5 min-w-0"><span class="font-medium">${item.name}</span>${itemDescription(item.jobName) && renderTemplate`<span class="flex-none inline-flex items-center justify-center w-4 h-4 rounded-full border border-gray-400 text-gray-500 dark:text-gray-400 text-[10px] cursor-help"${addAttribute(itemDescription(item.jobName), "title")}>?</span>`}</span><div class="flex items-center gap-3"><div class="hidden sm:block w-24 md:w-28 flex-none">${renderComponent($$result, "Sparkline", Sparkline, {
            "endpoint": `v2/jobs/${item.jobName}/analytics`,
            "metric": "MedianRunLength",
            "health": rowHealth(item.jobName),
            "days": 7,
            "client:visible": true,
            "client:component-hydration": "visible",
            "client:component-path": "/src/components/graph/Sparkline.jsx",
            "client:component-export": "default"
          })}</div><span class="text-sm text-gray-500 dark:text-gray-300 text-right"${addAttribute(`item-${item.jobName}-runLength`, "id")}>${runLengthDisplayFormat(item.jobName, status.length)}</span>${status.time && renderTemplate`<span class="text-sm text-gray-500 dark:text-gray-300 hidden sm:inline"${addAttribute(`item-${item.jobName}-time`, "id")}>${formatTime(status.time)}</span>`}<div class="flex items-center"><span${addAttribute(`w-2.5 h-2.5 rounded-full mr-2 ${status.color}`, "class")}${addAttribute(`item-${item.jobName}-color`, "id")}></span><span class="text-sm font-medium"${addAttribute(`item-${item.jobName}-status`, "id")}>${status.status}</span></div></div></a>`;
        })}</div></div>`;
      })}</div><script src="/assets/js/8.0.7/signalr.min.js"><\/script><script src="/assets/js/8.0.7/signalr-protocol-msgpack.min.js"><\/script>${renderScript($$result, "/src/components/StatusDashboard.astro?astro&type=script&index=0&lang.ts")}`;
    }, "/src/components/StatusDashboard.astro", void 0);
  }
});

// dist/server/chunks/status_B-JlfSxV.mjs
var status_B_JlfSxV_exports = {};
__export(status_B_JlfSxV_exports, {
  page: () => page18
});
var status_exports, $$Status, $$file11, $$url11, page18;
var init_status_B_JlfSxV = __esm({
  "dist/server/chunks/status_B-JlfSxV.mjs"() {
    "use strict";
    init_rolldown_runtime_nwr4M8im();
    init_sequence_B9v7HEpr();
    init_astro_component_DDVfaKHC();
    init_compiler_DhrHkWyD();
    init_BaseLayout_CgBOPiAB();
    init_Hero_DZTVkbzb();
    init_StatusDashboard_r9Hl_8gT();
    status_exports = /* @__PURE__ */ __exportAll({
      default: () => $$Status,
      file: () => $$file11,
      url: () => $$url11
    });
    $$Status = createComponent(($$result, $$props, $$slots) => {
      return renderTemplate`${renderComponent($$result, "BaseLayout", $$BaseLayout, {
        "title": "Bunny Delay Monitoring",
        "description": "See Bunny Delay Monitoring Status",
        "noindex": true
      }, { "default": ($$result2) => renderTemplate`${maybeRenderHead($$result2)}<div class="stack gap-20"><main class="wrapper stack gap-8">${renderComponent($$result2, "Hero", $$Hero, {
        "title": "Bunny Status",
        "tagline": "We monitor the delay of various updates/operations, and evaluate for potential incidents when they are delayed or have API errors. Click on any item to see more details, including a graph of recent delay times.",
        "align": "start"
      })}${renderComponent($$result2, "StatusDashboard", $$StatusDashboard, {})}</main></div>` })}`;
    }, "/src/pages/status.astro", void 0);
    $$file11 = "/Users/tobrien/src/Action-Delay-API/website/Action-Delay-API-website-bunny/src/pages/status.astro";
    $$url11 = "/status";
    page18 = () => status_exports;
  }
});

// dist/server/chunks/index_BvfEGEGb.mjs
var index_BvfEGEGb_exports = {};
__export(index_BvfEGEGb_exports, {
  page: () => page19
});
var pages_exports, $$Index, $$file12, page19;
var init_index_BvfEGEGb = __esm({
  "dist/server/chunks/index_BvfEGEGb.mjs"() {
    "use strict";
    init_rolldown_runtime_nwr4M8im();
    init_sequence_B9v7HEpr();
    init_astro_component_DDVfaKHC();
    init_compiler_DhrHkWyD();
    init_BaseLayout_CgBOPiAB();
    init_Hero_DZTVkbzb();
    init_StatusDashboard_r9Hl_8gT();
    pages_exports = /* @__PURE__ */ __exportAll({
      default: () => $$Index,
      file: () => $$file12,
      url: () => ""
    });
    $$Index = createComponent(($$result, $$props, $$slots) => {
      const sections = [
        {
          label: "Delay Jobs",
          href: "/delay/"
        },
        {
          label: "Performance",
          href: "/perf/"
        },
        {
          label: "Locations",
          href: "/locations/"
        }
      ];
      return renderTemplate`${renderComponent($$result, "BaseLayout", $$BaseLayout, {
        "title": "Action-Delay-API \u2014 Bunny Status",
        "description": "Live propagation-delay status for Bunny configuration changes, measured from 50+ edge locations worldwide.",
        "structured": [{
          "@type": "WebSite",
          name: "Action-Delay-API for Bunny",
          url: "https://delay.bunny.chaika.me/",
          description: "Live propagation delay of Bunny (bunny.net) configuration changes, measured from probe locations worldwide."
        }],
        "data-astro-cid-lcdefpme": true
      }, { "default": ($$result2) => renderTemplate`${maybeRenderHead($$result2)}<div class="stack gap-20" data-astro-cid-lcdefpme><main class="wrapper stack gap-8" data-astro-cid-lcdefpme>${renderComponent($$result2, "Hero", $$Hero, {
        "title": "Bunny Status",
        "tagline": "Live propagation delay of Bunny configuration changes \u2014 DNS, Edge Rules, Edge Scripts and more \u2014 measured from 50+ edge locations worldwide. Click any item for a recent-delay graph.",
        "align": "start",
        "data-astro-cid-lcdefpme": true
      })}<nav aria-label="Sections" class="overview-strip" data-astro-cid-lcdefpme>${sections.map((s5) => renderTemplate`<a${addAttribute(s5.href, "href")} class="overview-link" data-astro-cid-lcdefpme>${s5.label}</a>`)}</nav>${renderComponent($$result2, "StatusDashboard", $$StatusDashboard, { "data-astro-cid-lcdefpme": true })}</main></div>` })}`;
    }, "/src/pages/index.astro", void 0);
    $$file12 = "/Users/tobrien/src/Action-Delay-API/website/Action-Delay-API-website-bunny/src/pages/index.astro";
    page19 = () => pages_exports;
  }
});

// dist/server/chunks/noop-entrypoint_CxXy0p4B.mjs
var noop_entrypoint_CxXy0p4B_exports = {};
__export(noop_entrypoint_CxXy0p4B_exports, {
  server: () => server
});
var server;
var init_noop_entrypoint_CxXy0p4B = __esm({
  "dist/server/chunks/noop-entrypoint_CxXy0p4B.mjs"() {
    "use strict";
    server = {};
  }
});

// dist/server/virtual_astro_middleware.mjs
var virtual_astro_middleware_exports = {};
__export(virtual_astro_middleware_exports, {
  onRequest: () => onRequest
});
async function findJob(value) {
  const name = String(value ?? "").trim();
  if (!name || name.length > 200) throw new Error("name must be a job's internalJobName.");
  return (await api(`v2/jobs/${jobSegment(name)}`)).data;
}
async function call(name, args) {
  switch (name) {
    case "get_status": {
      const [{ delay }, incidents] = await Promise.all([catalog(["delay"]), api("v2/incidents/type/BunnyDelay").catch(() => ({ data: [] }))]);
      if (!delay.length) throw new Error("The jobs couldn't be loaded.");
      const active = (incidents.data ?? []).filter((incident) => incident.active);
      return {
        jobs: delay.map(summary),
        activeIncidents: active,
        url: `${SITE_URL}/`
      };
    }
    case "list_jobs": {
      const kind = ["delay", "perf"].includes(String(args.kind)) ? String(args.kind) : "delay";
      const words = String(args.query ?? "").toLowerCase().split(/\s+/).filter(Boolean).slice(0, 10);
      const jobs = (await catalog([kind]))[kind].filter((job) => {
        const text = `${job.jobName} ${job.internalJobName} ${job.jobDescription ?? ""}`.toLowerCase();
        return words.every((word) => text.includes(word));
      });
      return {
        kind,
        matching: jobs.length,
        jobs: jobs.map(summary)
      };
    }
    case "get_job": {
      const job = await findJob(args.name);
      const segment = jobSegment(job.internalJobName);
      const now = Date.now();
      const day = `StartDateTime=${(/* @__PURE__ */ new Date(now - 864e5)).toISOString()}&EndDateTime=${new Date(now).toISOString()}`;
      const [quick, rate, places] = await Promise.all([
        api(`v1/quick/QuickAnalytics/${segment}`).catch(() => []),
        api(`v2/jobs/${segment}/successrate?${day}`).catch(() => null),
        kindOf(job) === "delay" ? api(`v2/jobs/${segment}/locations`).catch(() => ({ data: [] })) : { data: [] }
      ]);
      const median = (period) => {
        const value = Number(quick.find((row) => row.period === period)?.median_run_length);
        return Number.isFinite(value) ? value : null;
      };
      const slowest = quick.find((row) => /^\d{4}-/.test(row.period));
      return {
        ...summary(job),
        ...kindOf(job) === "delay" ? { medianRunLengthMs: {
          last1Day: median("Last 1 Day"),
          last30Days: median("Last 30 Days"),
          last90Days: median("Last 90 Days")
        } } : {},
        ...slowest && Number.isFinite(Number(slowest.median_run_length)) ? { slowestRunLastDay: {
          started: `${slowest.period.replace(" ", "T")}Z`,
          lengthMs: Number(slowest.median_run_length)
        } } : {},
        ...rate?.data ? { last24Hours: {
          runs: rate.data.totalCount,
          succeeded: rate.data.successCount,
          successRatePercent: rate.data.successRate
        } } : {},
        ...places.data?.length ? { locations: places.data.map((row) => ({
          location: row.locationName,
          currentRunStatus: row.currentRunStatus,
          currentRunLengthMs: row.currentRunLengthMs,
          lastRunStatus: row.lastRunStatus,
          lastRunLengthMs: row.lastRunLengthMs
        })) } : {}
      };
    }
    case "get_history": {
      const job = await findJob(args.name);
      const kind = kindOf(job);
      const range = Object.hasOwn(RANGES, String(args.range)) ? String(args.range) : "24h";
      const statistic = STATS.includes(String(args.statistic)) ? String(args.statistic) : "Median";
      const region = args.region === void 0 ? null : String(args.region).toUpperCase();
      const place = args.location === void 0 ? null : String(args.location).trim();
      if (region && !REGIONS.includes(region)) throw new Error(`region must be one of ${REGIONS.join(", ")}.`);
      if (place && !/^[\w-]{1,40}$/.test(place)) throw new Error("location must be a probe location's name, such as FRA.");
      if ((region || place) && kind !== "delay") throw new Error("region and location apply to delay jobs only.");
      const metric = `${statistic}${kind === "delay" ? "RunLength" : "ApiResponseLatency"}`;
      const end = Date.now();
      const segment = jobSegment(job.internalJobName);
      const scope = place ? `/locations/${encodeURIComponent(place)}` : region ? `/locations/region/${region}` : "";
      const query = `StartDateTime=${(/* @__PURE__ */ new Date(end - RANGES[range] * 36e5)).toISOString()}&EndDateTime=${new Date(end).toISOString()}&Metrics=${metric}&MaxPoints=48`;
      const { data } = await api(`v2/jobs/${segment}${scope}/analytics?${query}`);
      const key = metric[0].toLowerCase() + metric.slice(1);
      return {
        name: job.internalJobName,
        measure: kind === "delay" ? "propagation delay" : "response time",
        statistic,
        unit: "ms",
        range,
        ...place ? { location: place } : region ? { region } : {},
        intervalMinutes: data.groupByMinutesInterval,
        points: (data.points ?? []).filter((point) => !point.undeployed).map((point) => ({
          time: point.timePeriod,
          value: point[key] ?? null
        })),
        url: jobUrl(job)
      };
    }
    case "list_locations": {
      const region = args.region === void 0 ? null : String(args.region).toUpperCase();
      const all = await locations();
      if (!all.length) throw new Error("The locations couldn't be loaded.");
      const rows = all.filter((place) => !region || place.friendlyRegionName === region);
      return {
        count: rows.length,
        locations: rows.map((place) => ({
          name: place.locationName,
          place: place.friendlyLocationName,
          region: place.friendlyRegionName,
          provider: place.provider,
          asn: place.asn,
          cloudflareDataCenter: place.iata,
          msToCloudflare: place.cfLatency
        })),
        url: `${SITE_URL}/locations/`
      };
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}
async function answer(message) {
  const reply = (result) => ({
    jsonrpc: "2.0",
    id: message.id ?? null,
    result
  });
  const fail = (code, text) => ({
    jsonrpc: "2.0",
    id: message.id ?? null,
    error: {
      code,
      message: text
    }
  });
  if (!message || message.jsonrpc !== "2.0" || typeof message.method !== "string") return fail(-32600, "Invalid request");
  if (message.id === void 0 || message.id === null) return null;
  switch (message.method) {
    case "initialize": {
      const asked = String(message.params?.protocolVersion ?? "");
      return reply({
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: {
          name: "action-delay-api-bunny",
          title: SITE_NAME,
          version: MCP_VERSION
        },
        instructions: "How long Bunny (bunny.net) configuration changes take to reach the edge, plus response times of cloud platforms and storage services. Start with get_status; list_jobs finds performance tests; get_job and get_history read one job. All durations are milliseconds. All data is public and read-only."
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: TOOLS });
    case "tools/call": {
      const name = String(message.params?.name ?? "");
      if (!TOOLS.some((tool) => tool.name === name)) return fail(-32602, `Unknown tool: ${name}`);
      try {
        const result = await call(name, message.params?.arguments ?? {});
        return reply({
          content: [{
            type: "text",
            text: JSON.stringify(result)
          }],
          structuredContent: result,
          isError: false
        });
      } catch (error2) {
        return reply({
          content: [{
            type: "text",
            text: error2 instanceof Error ? error2.message : "The tool failed."
          }],
          isError: true
        });
      }
    }
    case "resources/list":
      return reply({ resources: [] });
    case "prompts/list":
      return reply({ prompts: [] });
    default:
      return fail(-32601, `Method not found: ${message.method}`);
  }
}
async function mcpResponse(request) {
  if (request.method === "OPTIONS") return new Response(null, {
    status: 204,
    headers: CORS
  });
  if (request.method !== "POST") return Response.json({
    jsonrpc: "2.0",
    id: null,
    error: {
      code: -32e3,
      message: "This server answers POST only; it keeps no stream open."
    }
  }, {
    status: 405,
    headers: {
      ...CORS,
      allow: "POST, OPTIONS"
    }
  });
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32700,
        message: "Parse error"
      }
    }, {
      status: 400,
      headers: CORS
    });
  }
  const headers = {
    ...CORS,
    "cache-control": "no-store"
  };
  if (Array.isArray(body)) {
    const answers = (await Promise.all(body.slice(0, 20).map((message) => answer(message)))).filter(Boolean);
    return answers.length ? Response.json(answers, { headers }) : new Response(null, {
      status: 202,
      headers
    });
  }
  const result = await answer(body);
  return result ? Response.json(result, { headers }) : new Response(null, {
    status: 202,
    headers
  });
}
async function searchMarkdown(query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (...texts) => {
    const text = texts.filter(Boolean).join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  };
  const [jobs, places] = await Promise.all([catalog(), locations()]);
  const lines = [
    "# Search results",
    "",
    `For "${query.replace(/[\r\n]+/g, " ")}" on ${SITE_URL}.`
  ];
  let found = 0;
  const section = (title, list) => {
    const named = list.filter((job) => matches(job.jobName, job.internalJobName));
    const described = list.filter((job) => !named.includes(job) && matches(job.jobName, job.internalJobName, job.jobDescription));
    const hits = [...named, ...described];
    if (!hits.length) return;
    found += hits.length;
    lines.push("", `## ${title} (${hits.length} match${hits.length === 1 ? "" : "es"})`, "");
    for (const job of hits.slice(0, MOST)) {
      const { ms, status } = latest(job);
      const description = (job.jobDescription ?? "").replace(/\s+/g, " ").trim();
      lines.push(`- [${displayName(job)}](${jobUrl(job)}) (\`${job.internalJobName}\`): latest ${ms === null ? status : formatDuration(ms)}.${description ? ` ${description}` : ""}`);
    }
    if (hits.length > MOST) lines.push(`- and ${hits.length - MOST} more; narrow the query.`);
  };
  section("Delay jobs", jobs.delay);
  section("Performance tests", jobs.perf);
  const foundPlaces = places.filter((place) => matches(place.locationName, place.friendlyLocationName, place.provider, place.iata, place.friendlyRegionName));
  if (foundPlaces.length) {
    found += foundPlaces.length;
    lines.push("", `## Probe locations (${foundPlaces.length} match${foundPlaces.length === 1 ? "" : "es"})`, "");
    lines.push(...foundPlaces.slice(0, MOST).map((place) => `- ${place.locationName}: ${place.friendlyLocationName ?? ""} (${place.friendlyRegionName ?? "?"}), hosted by ${place.provider ?? "unknown"}`));
    lines.push("", `All locations: ${SITE_URL}/locations/`);
  }
  const foundPages = PAGES.filter((page20) => matches(page20.title, page20.about));
  if (foundPages.length) {
    found += foundPages.length;
    lines.push("", "## Pages", "", ...foundPages.map((page20) => `- [${page20.title}](${SITE_URL}${page20.path})`));
  }
  if (!found) lines.push("", "Nothing matched. Names are matched word by word: try a product (dns, storage, edge script, r2), a provider (bunny, cloudflare, aws) or an airport code.");
  return `${lines.join("\n")}
`;
}
async function searchResponse(url) {
  const query = (url.searchParams.get("q") ?? "").trim().slice(0, 200);
  if (!query) return new Response("# Search results\n\nGive a query: `/.well-known/search?q={query}`. It finds Bunny delay jobs, performance tests and probe locations by name.\n", {
    status: 400,
    headers: HEADERS
  });
  try {
    return new Response(await searchMarkdown(query), { headers: HEADERS });
  } catch {
    return new Response("# Search results\n\nSearch is unavailable right now. Try again shortly.\n", {
      status: 503,
      headers: {
        ...HEADERS,
        "retry-after": "30",
        "cache-control": "no-store"
      }
    });
  }
}
async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function agentRoute(request, url) {
  const path = url.pathname.replace(/\/+$/, "");
  if (path === "/mcp") return mcpResponse(request);
  if (path !== "/mcp/server-card" && !path.startsWith("/.well-known/")) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, {
    status: 405,
    headers: { allow: "GET, HEAD" }
  });
  switch (path) {
    case "/mcp/server-card":
      return json(SERVER_CARD, "application/mcp-server-card+json");
    case "/.well-known/ai-catalog.json":
      return json(AI_CATALOG, "application/ai-catalog+json");
    case "/.well-known/api-catalog":
      return new Response(JSON.stringify(API_CATALOG, null, 2), { headers: {
        ...OPEN,
        "content-type": 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"',
        link: `<${SITE_URL}/.well-known/api-catalog>; rel="api-catalog"`
      } });
    case "/.well-known/search":
      return searchResponse(url);
    case "/.well-known/agent-skills/index.json":
      return json({
        $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
        skills: [{
          name: SKILL_NAME,
          type: "skill-md",
          description: SKILL_DESCRIPTION,
          url: `${SITE_URL}/.well-known/agent-skills/${SKILL_NAME}/SKILL.md`,
          digest: `sha256:${await sha256(SKILL_MD)}`
        }]
      }, "application/json");
    case `/.well-known/agent-skills/${SKILL_NAME}/SKILL.md`:
      return new Response(SKILL_MD, { headers: {
        ...OPEN,
        "content-type": "text/markdown; charset=utf-8"
      } });
    default:
      return new Response("Not found\n", {
        status: 404,
        headers: { "content-type": "text/plain; charset=utf-8" }
      });
  }
}
var MCP_VERSION, PROTOCOLS, CORS, RANGES, REGIONS, STATS, object, TOOLS, summary, HEADERS, PAGES, MOST, OPEN, json, SERVER_CARD, AI_CATALOG, API_CATALOG, DISCOVERY_LINKS, NOT_PAGES, onRequest$1, onRequest;
var init_virtual_astro_middleware = __esm({
  "dist/server/virtual_astro_middleware.mjs"() {
    "use strict";
    init_sequence_B9v7HEpr();
    init_site_BwxtwQbp();
    init_docs_DwxOA7KR();
    init_data_BBPsQ_WM();
    init_markdown_C6reayYp();
    MCP_VERSION = "1.0.0";
    PROTOCOLS = [
      "2025-06-18",
      "2025-03-26",
      "2024-11-05"
    ];
    CORS = {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "content-type, accept, mcp-protocol-version, mcp-session-id"
    };
    RANGES = {
      "6h": 6,
      "24h": 24,
      "3d": 72,
      "7d": 168,
      "30d": 720,
      "90d": 2160,
      "1y": 8760
    };
    REGIONS = [
      "NA",
      "EU",
      "AS",
      "SA",
      "OC",
      "AF",
      "ME"
    ];
    STATS = [
      "Median",
      "Avg",
      "Min",
      "Max"
    ];
    object = (properties, required = []) => ({
      type: "object",
      properties,
      required,
      additionalProperties: false
    });
    TOOLS = [
      {
        name: "get_status",
        title: "Current Bunny delays",
        description: "The latest propagation delay and state of every Bunny delay job: DNS updates, edge scripts, edge rules, Shield WAF rules, cache purge, storage replication and log forwarding. Durations are milliseconds.",
        inputSchema: object({})
      },
      {
        name: "list_jobs",
        title: "List jobs",
        description: "The jobs of one kind with their latest run: delay (propagation of Bunny configuration changes) or perf (response time of cloud platforms and storage services). Only jobs that ran in the last week.",
        inputSchema: object({
          kind: {
            type: "string",
            enum: ["delay", "perf"],
            default: "delay"
          },
          query: {
            type: "string",
            description: "Words that must all be in the job's name or description."
          }
        })
      },
      {
        name: "get_job",
        title: "Get a job",
        description: "One job by name: what it measures, its last and current run, the last day's success rate, and for delay jobs the medians over 1, 30 and 90 days and the latest run at each probe location.",
        inputSchema: object({ name: {
          type: "string",
          description: "The job's internalJobName, as returned by get_status or list_jobs, such as bunnydns, bunnypurge or bunny-scripts-uncached-10kb."
        } }, ["name"])
      },
      {
        name: "get_history",
        title: "History of a job",
        description: "A job's measurement over time, about 48 points across the range, in milliseconds. For delay jobs this is the propagation delay (run length); for perf jobs the response time. Delay jobs can be narrowed to one region or one probe location.",
        inputSchema: object({
          name: {
            type: "string",
            description: "The job's internalJobName."
          },
          range: {
            type: "string",
            enum: Object.keys(RANGES),
            default: "24h"
          },
          statistic: {
            type: "string",
            enum: STATS,
            default: "Median"
          },
          region: {
            type: "string",
            enum: REGIONS,
            description: "Delay jobs only."
          },
          location: {
            type: "string",
            description: "Delay jobs only: a probe location's name from list_locations, such as FRA."
          }
        }, ["name"])
      },
      {
        name: "list_locations",
        title: "Probe locations",
        description: "The probe locations measurements are made from: airport code, city, region, hosting provider and the Cloudflare data center each one reaches.",
        inputSchema: object({ region: {
          type: "string",
          enum: REGIONS
        } })
      }
    ].map((tool) => ({
      ...tool,
      annotations: {
        readOnlyHint: true,
        openWorldHint: true
      }
    }));
    summary = (job) => ({
      name: job.internalJobName,
      title: displayName(job),
      kind: kindOf(job),
      description: job.jobDescription,
      currentRunStatus: job.currentRunStatus,
      currentRunLengthMs: job.currentRunLengthMs,
      currentRunTime: job.currentRunTime,
      lastRunStatus: job.lastRunStatus,
      lastRunLengthMs: job.lastRunLengthMs,
      lastRunTime: job.lastRunTime,
      url: jobUrl(job)
    });
    HEADERS = {
      "content-type": "text/markdown; charset=utf-8",
      "accept-query": "application/x-www-form-urlencoded",
      "access-control-allow-origin": "*",
      "cache-control": "public, max-age=30"
    };
    PAGES = [
      {
        path: "/",
        title: "Bunny Status",
        about: "current delay and state of every Bunny delay job, status, overview, home"
      },
      {
        path: "/delay/",
        title: "Bunny Delay",
        about: "delay jobs, propagation, dns, edge script, edge rule, shield, waf, cache purge, storage replication, log forwarding"
      },
      {
        path: "/perf/",
        title: "Bunny Performance",
        about: "performance tests, compare cloud platforms, storage, bunny storage, r2, s3, latency"
      },
      {
        path: "/locations/",
        title: "Locations",
        about: "probe locations, agents, data centers, providers"
      },
      {
        path: "/about/",
        title: "About",
        about: "about, method, how it is measured, creator, contact"
      }
    ];
    MOST = 15;
    OPEN = {
      "access-control-allow-origin": "*",
      "cache-control": "public, max-age=3600"
    };
    json = (body, type) => new Response(JSON.stringify(body, null, 2), { headers: {
      ...OPEN,
      "content-type": type
    } });
    SERVER_CARD = {
      $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
      name: "me.chaika.bunny.delay/action-delay-api",
      version: MCP_VERSION,
      title: SITE_NAME,
      description: "How long Bunny (bunny.net) configuration changes take to reach the edge, with history, plus response times of cloud platforms. Read-only, no sign-in.",
      websiteUrl: SITE_URL,
      remotes: [{
        type: "streamable-http",
        url: MCP_URL
      }]
    };
    AI_CATALOG = {
      specVersion: "0.9",
      host: {
        displayName: SITE_NAME,
        identifier: "did:web:delay.bunny.chaika.me"
      },
      entries: [
        {
          identifier: "urn:air:delay.bunny.chaika.me:action-delay-api:mcp",
          displayName: `${SITE_NAME} MCP server`,
          type: "application/mcp-server-card+json",
          url: `${MCP_URL}/server-card`,
          representativeQueries: [
            "how long does a Bunny DNS update take to propagate right now",
            "is Bunny edge script deployment slower than usual today",
            "how has Bunny cache purge delay changed over the last month",
            "how fast is Bunny Storage compared with other object storage"
          ]
        },
        {
          identifier: "urn:air:delay.bunny.chaika.me:action-delay-api:api",
          displayName: `${SITE_NAME} API`,
          type: "application/vnd.oai.openapi+json",
          url: OPENAPI_URL,
          representativeQueries: [
            "list the monitored delay jobs",
            "get the median propagation delay of a job over a time range",
            "list the probe locations"
          ]
        },
        {
          identifier: "urn:air:delay.bunny.chaika.me:action-delay-api:skill",
          displayName: `${SITE_NAME} skill`,
          type: "text/markdown",
          url: `${SITE_URL}/.well-known/agent-skills/${SKILL_NAME}/SKILL.md`,
          representativeQueries: ["how do I query Bunny propagation delay", "which endpoint gives the delay history for one region"]
        }
      ]
    };
    API_CATALOG = { linkset: [{
      anchor: API_URL,
      "service-desc": [{
        href: OPENAPI_URL,
        type: "application/json"
      }],
      "service-doc": [{
        href: API_DOCS_URL,
        type: "text/html"
      }, {
        href: `${SITE_URL}/llms-full.txt`,
        type: "text/plain"
      }],
      status: [{
        href: `${API_URL}/health`,
        type: "application/json"
      }]
    }, {
      anchor: MCP_URL,
      "service-desc": [{
        href: `${MCP_URL}/server-card`,
        type: "application/mcp-server-card+json"
      }],
      "service-doc": [{
        href: `${SITE_URL}/llms.txt`,
        type: "text/plain"
      }]
    }] };
    DISCOVERY_LINKS = [
      '</.well-known/api-catalog>; rel="api-catalog"',
      '</.well-known/ai-catalog.json>; rel="ai-catalog"',
      `<${OPENAPI_URL}>; rel="service-desc"; type="application/json"`,
      `<${API_DOCS_URL}>; rel="service-doc"; type="text/html"`,
      '</llms.txt>; rel="describedby"; type="text/plain"',
      '</sitemap.xml>; rel="sitemap"; type="application/xml"'
    ];
    NOT_PAGES = /^\/(api|assets|graph|_astro|_server-islands|mcp)(\/|$)/;
    onRequest$1 = defineMiddleware(async (context, next) => {
      const { request, url } = context;
      const agent = await agentRoute(request, url);
      if (agent) return agent;
      const path = url.pathname;
      if (request.method !== "GET" || NOT_PAGES.test(path)) return next();
      let pagePath = null;
      if (path.endsWith(".md")) {
        const bare = path.slice(0, -3);
        pagePath = bare === "/index" || bare === "" ? "/" : `${bare}/`;
      } else if (!isFilePath(path) && prefersMarkdown(request.headers.get("accept"))) pagePath = path;
      if (pagePath === null) {
        const response = await next();
        if ((response.headers.get("content-type") ?? "").includes("text/html")) {
          response.headers.append("vary", "Accept");
          const canonical2 = canonicalPath(path);
          response.headers.append("link", [...DISCOVERY_LINKS, `<${markdownPath(canonical2)}>; rel="alternate"; type="text/markdown"`].join(", "));
        }
        return response;
      }
      const page20 = await next(pagePath === path ? void 0 : new Request(new URL(`${pagePath}${url.search}`, url), { headers: request.headers }));
      if (!(page20.headers.get("content-type") ?? "").includes("text/html")) return page20;
      const canonical = absolute(canonicalPath(pagePath));
      const converted = htmlToMarkdown(await page20.text(), SITE_URL);
      const body = markdownDocument(converted, canonical, {
        instructions: SEARCH_INSTRUCTIONS,
        endpoint: SEARCH_ENDPOINT
      });
      const headers = new Headers({
        "content-type": "text/markdown; charset=utf-8",
        vary: "Accept",
        "x-markdown-tokens": String(Math.ceil(body.length / 4)),
        link: `<${canonical}>; rel="canonical"`,
        "access-control-allow-origin": "*"
      });
      const cache = page20.headers.get("cache-control");
      if (cache) headers.set("cache-control", cache);
      const robots = page20.headers.get("x-robots-tag");
      if (robots) headers.set("x-robots-tag", robots);
      return new Response(body, {
        status: page20.status,
        headers
      });
    });
    onRequest = sequence(onRequest$1);
  }
});

// dist/server/chunks/_virtual_astro_session-driver_BWWe3pKI.mjs
var virtual_astro_session_driver_BWWe3pKI_exports = {};
__export(virtual_astro_session_driver_BWWe3pKI_exports, {
  default: () => _virtual_astro_session_driver_default
});
var _virtual_astro_session_driver_default;
var init_virtual_astro_session_driver_BWWe3pKI = __esm({
  "dist/server/chunks/_virtual_astro_session-driver_BWWe3pKI.mjs"() {
    "use strict";
    _virtual_astro_session_driver_default = null;
  }
});

// dist/server/chunks/_virtual_astro_server-island-manifest_BhTW5IeR.mjs
var virtual_astro_server_island_manifest_BhTW5IeR_exports = {};
__export(virtual_astro_server_island_manifest_BhTW5IeR_exports, {
  serverIslandMap: () => serverIslandMap,
  serverIslandNameMap: () => serverIslandNameMap
});
var serverIslandMap, serverIslandNameMap;
var init_virtual_astro_server_island_manifest_BhTW5IeR = __esm({
  "dist/server/chunks/_virtual_astro_server-island-manifest_BhTW5IeR.mjs"() {
    "use strict";
    serverIslandMap = /* @__PURE__ */ new Map([]);
    serverIslandNameMap = /* @__PURE__ */ new Map([]);
  }
});

// dist/server/chunks/astro-adapter_DIkJk7yB.mjs
var astro_adapter_DIkJk7yB_exports = {};
var init_astro_adapter_DIkJk7yB = __esm({
  "dist/server/chunks/astro-adapter_DIkJk7yB.mjs"() {
    "use strict";
    throw new Error(`Could not resolve "@opentelemetry/api" imported by "@deno/astro-adapter". Is it installed?`);
  }
});

// dist/server/entry.mjs
init_rolldown_runtime_nwr4M8im();
init_sequence_B9v7HEpr();
init_preact();
init_remote_I1ysv0tQ();
var NOOP_MIDDLEWARE_FN = async (_ctx, next) => {
  return await next();
};
function createPortableEntryModules(entryModules) {
  return new Proxy(entryModules, {
    get(target, property, receiver) {
      if (typeof property === "string" && !Reflect.has(target, property)) {
        const found = resolvePortableKey((key) => Reflect.has(target, key), property);
        if (found !== void 0) return Reflect.get(target, found, receiver);
      }
      return Reflect.get(target, property, receiver);
    },
    has(target, property) {
      if (typeof property === "string" && !Reflect.has(target, property)) return resolvePortableKey((key) => Reflect.has(target, key), property) !== void 0;
      return Reflect.has(target, property);
    }
  });
}
var PortableKeyedMap = class extends Map {
  #aliases = /* @__PURE__ */ new Map();
  #resolve(key) {
    if (this.#aliases.has(key)) return this.#aliases.get(key);
    const found = resolvePortableKey((candidate) => super.has(candidate), key);
    this.#aliases.set(key, found);
    return found;
  }
  get(key) {
    const direct = super.get(key);
    if (direct !== void 0 || typeof key !== "string") return direct;
    const found = this.#resolve(key);
    return found === void 0 ? void 0 : super.get(found);
  }
  has(key) {
    if (typeof key !== "string") return super.has(key);
    return super.has(key) || this.#resolve(key) !== void 0;
  }
  set(key, value) {
    if (#aliases in this) this.#aliases.clear();
    return super.set(key, value);
  }
  delete(key) {
    this.#aliases.clear();
    return super.delete(key);
  }
  clear() {
    this.#aliases.clear();
    super.clear();
  }
};
function getServerBaseUrl(serverEntryUrl) {
  if (!serverEntryUrl) return void 0;
  try {
    return new URL("./", serverEntryUrl);
  } catch {
    return;
  }
}
function parseAbsoluteDir(href) {
  if (!href || !URL.canParse(href)) return void 0;
  return new URL(href);
}
function deserializeManifest(serializedManifest, routesList, serverEntryUrl) {
  const serverBaseUrl = getServerBaseUrl(serverEntryUrl) ?? parseAbsoluteDir(serializedManifest.absoluteServerDir);
  const resolveDir = (relativePath) => {
    if (serverBaseUrl) return new URL(relativePath, serverBaseUrl);
    if (URL.canParse(relativePath)) return new URL(relativePath);
    return new URL("file:///");
  };
  const routes = [];
  if (serializedManifest.routes) for (const serializedRoute of serializedManifest.routes) routes.push({
    ...serializedRoute,
    routeData: deserializeRouteData(serializedRoute.routeData)
  });
  if (routesList) for (const route of routesList?.routes) routes.push({
    file: "",
    links: [],
    scripts: [],
    styles: [],
    routeData: route
  });
  const assets = new Set(serializedManifest.assets);
  const entryModules = createPortableEntryModules(serializedManifest.entryModules);
  const componentMetadata = new PortableKeyedMap(serializedManifest.componentMetadata);
  const inlinedScripts = new PortableKeyedMap(serializedManifest.inlinedScripts);
  const clientDirectives = new Map(serializedManifest.clientDirectives);
  const key = decodeKey(serializedManifest.key);
  return {
    middleware() {
      return { onRequest: NOOP_MIDDLEWARE_FN };
    },
    ...serializedManifest,
    rootDir: resolveDir(serializedManifest.rootDir),
    srcDir: resolveDir(serializedManifest.srcDir),
    publicDir: resolveDir(serializedManifest.publicDir),
    outDir: resolveDir(serializedManifest.outDir),
    cacheDir: resolveDir(serializedManifest.cacheDir),
    buildClientDir: resolveDir(serializedManifest.buildClientDir),
    buildServerDir: resolveDir(serializedManifest.buildServerDir),
    assets,
    entryModules,
    componentMetadata,
    inlinedScripts,
    clientDirectives,
    routes,
    key
  };
}
function deserializeRouteData(rawRouteData) {
  return {
    route: rawRouteData.route,
    type: rawRouteData.type,
    pattern: new RegExp(rawRouteData.pattern),
    params: rawRouteData.params,
    component: rawRouteData.component,
    pathname: rawRouteData.pathname || void 0,
    segments: rawRouteData.segments,
    prerender: rawRouteData.prerender,
    redirect: rawRouteData.redirect,
    redirectRoute: rawRouteData.redirectRoute ? deserializeRouteData(rawRouteData.redirectRoute) : void 0,
    fallbackRoutes: rawRouteData.fallbackRoutes.map((fallback) => {
      return deserializeRouteData(fallback);
    }),
    isIndex: rawRouteData.isIndex,
    origin: rawRouteData.origin,
    distURL: rawRouteData.distURL
  };
}
function deserializeRouteInfo(rawRouteInfo) {
  return {
    styles: rawRouteInfo.styles,
    file: rawRouteInfo.file,
    links: rawRouteInfo.links,
    scripts: rawRouteInfo.scripts,
    routeData: deserializeRouteData(rawRouteInfo.routeData)
  };
}
var o4 = /* @__PURE__ */ Symbol.for("react.recoverable");
function i4(e4) {
  return null != e4 && e4.$$typeof === o4;
}
var a4 = "__s";
var u4 = "__c";
var c3 = "__k";
var s4 = "__d";
var f4 = "__s";
var l3 = /[\s\n\\/='"\0<>]/;
var p3 = /^(xlink|xmlns|xml)([A-Z])/;
var h3 = /^(?:accessK|auto[A-Z]|cell|ch|col|cont|cross|dateT|encT|form[A-Z]|frame|hrefL|inputM|maxL|minL|noV|playsI|popoverT|readO|rowS|src[A-Z]|tabI|useM|item[A-Z])/;
var d3 = /^ac|^ali|arabic|basel|cap|clipPath$|clipRule$|color|dominant|enable|fill|flood|font|glyph[^R]|horiz|image|letter|lighting|marker[^WUH]|overline|panose|pointe|paint|rendering|shape|stop|strikethrough|stroke|text[^L]|transform|underline|unicode|units|^v[^i]|^w|^xH/;
var m3 = /* @__PURE__ */ new Set(["draggable", "spellcheck"]);
function v3(e4) {
  void 0 !== e4.__g ? e4.__g |= 8 : e4[s4] = true;
}
function y3(e4) {
  void 0 !== e4.__g ? e4.__g &= -9 : e4[s4] = false;
}
function _3(e4) {
  return void 0 !== e4.__g ? !!(8 & e4.__g) : true === e4[s4];
}
var g4 = /["&<]/;
function k3(e4) {
  if (0 === e4.length || false === g4.test(e4)) return e4;
  for (var t4 = 0, r4 = 0, n3 = "", o5 = ""; r4 < e4.length; r4++) {
    switch (e4.charCodeAt(r4)) {
      case 34:
        o5 = "&quot;";
        break;
      case 38:
        o5 = "&amp;";
        break;
      case 60:
        o5 = "&lt;";
        break;
      default:
        continue;
    }
    r4 !== t4 && (n3 += e4.slice(t4, r4)), n3 += o5, t4 = r4 + 1;
  }
  return r4 !== t4 && (n3 += e4.slice(t4, r4)), n3;
}
var b2 = {};
var w3 = /* @__PURE__ */ new Set([
  "animation-iteration-count",
  "border-image-outset",
  "border-image-slice",
  "border-image-width",
  "box-flex",
  "box-flex-group",
  "box-ordinal-group",
  "column-count",
  "fill-opacity",
  "flex",
  "flex-grow",
  "flex-negative",
  "flex-order",
  "flex-positive",
  "flex-shrink",
  "flood-opacity",
  "font-weight",
  "grid-column",
  "grid-row",
  "line-clamp",
  "line-height",
  "opacity",
  "order",
  "orphans",
  "stop-opacity",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-miterlimit",
  "stroke-opacity",
  "stroke-width",
  "tab-size",
  "widows",
  "z-index",
  "zoom"
]);
var x3 = /[A-Z]/g;
function H4(e4) {
  var t4 = "";
  for (var r4 in e4) {
    var n3 = e4[r4];
    if (null != n3 && "" !== n3) {
      var o5 = "-" == r4[0] ? r4 : b2[r4] || (b2[r4] = r4.replace(x3, "-$&").toLowerCase()), i5 = ";";
      "number" != typeof n3 || o5.startsWith("--") || w3.has(o5) || (i5 = "px;"), t4 = t4 + o5 + ":" + n3 + i5;
    }
  }
  return t4 || void 0;
}
function C3() {
  this.__d = true;
}
function D3(e4, t4, r4) {
  return {
    __v: e4,
    context: t4,
    __n: r4,
    props: e4.props,
    setState: C3,
    forceUpdate: C3,
    __d: true,
    __h: new Array(0)
  };
}
function S2(e4, t4) {
  try {
    var r4 = e4();
  } catch (e5) {
    return t4(true, e5);
  }
  return r4 && r4.then ? r4.then(t4.bind(null, false), t4.bind(null, true)) : t4(false, r4);
}
var A4 = function(r4, n3) {
  try {
    var o5, i5, a5 = function() {
      if (i5) throw i5.error;
      return o5;
    }, u5 = F3();
    u5.unmountHook && (u5.unmounts = []);
    var s5 = S2(function() {
      var i6 = M3(function() {
        var o6, i7 = k(S, null);
        return i7[c3] = [r4], u5.rootHook && u5.rootHook(r4, ((o6 = {})[c3] = i7, o6.nodeType = 1, o6)), O3(r4, n3 || E3, false, void 0, i7, true, void 0, u5);
      });
      return Promise.resolve(J3(i6)).then(function(e4) {
        o5 = e4;
      });
    }, function(e4, t4) {
      if (i5 = q4(u5), u5.commitHook && M3(function() {
        return u5.commitHook(r4, L2);
      }), L2.length = 0, e4) throw t4;
      return t4;
    });
    return Promise.resolve(s5 && s5.then ? s5.then(a5) : a5());
  } catch (e4) {
    return Promise.reject(e4);
  }
};
var E3 = {};
var L2 = [];
var T4 = Array.isArray;
var $2 = Object.assign;
var j4 = "";
var P4 = "<!--$s-->";
var U3 = "<!--/$s-->";
function Z(e4, t4) {
  void 0 === t4 && (t4 = false);
  var r4 = t4 ? "<!--$s!-->" : P4;
  return T4(e4) ? (e4.unshift(r4), e4.push(U3), e4) : e4 && "function" == typeof e4.then ? e4.then(function(e5) {
    return Z(e5, t4);
  }) : r4 + e4 + U3;
}
function F3() {
  return {
    beforeDiff: l.__b,
    afterDiff: l.diffed,
    renderHook: l.__r,
    unmountHook: l.unmount,
    rootHook: l.__,
    commitHook: l.__c,
    catchError: l.__e,
    errorBoundaries: l.errorBoundaries
  };
}
function M3(e4) {
  var t4 = l[a4];
  l[a4] = true;
  try {
    return e4();
  } finally {
    l[a4] = t4;
  }
}
function B4(e4) {
  return e4 && e4.suspended ? e4.suspended.length : 0;
}
function z3(e4, t4, r4, n3, o5, i5) {
  i5.unmounts && ("string" != typeof r4 || B4(n3) != o5 || t4 && t4.render) ? N2(e4, t4, i5) : i5.unmountHook(e4);
}
function N2(e4, t4, r4) {
  if (t4 && t4.render) {
    var n3 = r4.deferred || (r4.deferred = /* @__PURE__ */ new Set());
    if (n3.has(t4)) return;
    n3.add(t4);
  }
  r4.unmounts.push(e4, t4);
}
function q4(e4) {
  e4.done = true;
  var t4, r4 = e4.unmounts;
  if (r4) return e4.unmounts = e4.deferred = void 0, M3(function() {
    for (var n3 = 0; n3 < r4.length; n3 += 2) {
      var o5 = r4[n3], i5 = o5[u4];
      o5[u4] = r4[n3 + 1];
      try {
        e4.unmountHook(o5);
      } catch (e5) {
        t4 || (t4 = { error: e5 });
      } finally {
        o5[u4] = i5;
      }
    }
  }), t4;
}
function I2(e4, t4, r4, n3) {
  var o5, i5 = e4.type, a5 = true;
  return e4[u4] ? (a5 = false, (o5 = e4[u4]).state = o5[f4]) : o5 = new i5(e4.props, t4), e4[u4] = o5, o5.__v = e4, o5.props = e4.props, o5.context = t4, o5.__n = n3, v3(o5), o5.state ?? (o5.state = E3), o5[f4] ?? (o5[f4] = o5.state), i5.getDerivedStateFromProps ? o5.state = $2({}, o5.state, i5.getDerivedStateFromProps(o5.props, o5.state)) : a5 && o5.componentWillMount ? (o5.componentWillMount(), o5.state = o5[f4] !== o5.state ? o5[f4] : o5.state) : !a5 && o5.componentWillUpdate && o5.componentWillUpdate(), r4.renderHook && r4.renderHook(e4), o5.render(o5.props, o5.state, t4);
}
function O3(e4, r4, o5, a5, s5, g5, b3, w4) {
  if (null == e4 || true === e4 || false === e4 || e4 === j4) return j4;
  var x4 = typeof e4;
  if ("object" != x4) return "function" == x4 ? j4 : "string" == x4 ? k3(e4) : e4 + j4;
  if (T4(e4)) {
    var C4, S3 = j4;
    s5[c3] = e4;
    for (var A5 = e4.length, L3 = 0; L3 < A5; L3++) {
      var P5 = e4[L3];
      if (null != P5 && "boolean" != typeof P5) {
        var U4, F4 = O3(P5, r4, o5, a5, s5, g5, b3, w4);
        "string" == typeof F4 ? S3 += F4 : (C4 || (C4 = new Array(A5)), S3 && C4.push(S3), S3 = j4, T4(F4) ? (U4 = C4).push.apply(U4, F4) : C4.push(F4));
      }
    }
    return C4 ? (S3 && C4.push(S3), C4) : S3;
  }
  if (!t2(e4)) return j4;
  e4.__ = s5, w4.beforeDiff && w4.beforeDiff(e4);
  var W4 = e4.type, q5 = e4.props;
  if ("function" == typeof W4) {
    var V3, K3, X3, Y = r4;
    if (W4 === S) {
      if ("tpl" in q5) {
        for (var ee, te = j4, re = 0; re < q5.tpl.length; re++) if (te += q5.tpl[re], q5.exprs && re < q5.exprs.length) {
          var ne = q5.exprs[re];
          if (null == ne) continue;
          if ("object" == typeof ne && (t2(ne) || T4(ne))) {
            var oe, ie = O3(ne, r4, o5, a5, e4, g5, b3, w4);
            "string" == typeof ie ? te += ie : (ee || (ee = []), te && ee.push(te), te = j4, T4(ie) ? (oe = ee).push.apply(oe, ie) : ee.push(ie));
          } else te += ne;
        }
        return ee ? (te && ee.push(te), ee) : te;
      }
      if ("UNSTABLE_comment" in q5) return "<!--" + k3(q5.UNSTABLE_comment) + "-->";
      K3 = q5.children;
    } else {
      if (null != (V3 = W4.contextType)) {
        var ae = r4[V3.__c];
        Y = ae ? ae.props.value : V3.__;
      }
      var ue = W4.prototype && "function" == typeof W4.prototype.render;
      if (ue) K3 = I2(e4, Y, w4, r4), X3 = e4[u4];
      else {
        e4[u4] = X3 = D3(e4, Y, r4);
        for (var ce = 0; _3(X3) && ce++ < 25; ) {
          y3(X3), w4.renderHook && w4.renderHook(e4);
          try {
            K3 = W4.call(X3, q5, Y);
          } catch (t4) {
            throw g5 && t4 && "function" == typeof t4.then && (e4._suspended = true), w4.unmounts && N2(e4, X3, w4), t4;
          }
        }
        v3(X3);
      }
      if (null != X3.getChildContext && (r4 = $2({}, r4, X3.getChildContext())), ue && w4.errorBoundaries && (W4.getDerivedStateFromError || X3.componentDidCatch)) {
        K3 = null != K3 && K3.type === S && null == K3.key && null == K3.props.tpl ? K3.props.children : K3;
        var se, fe = B4(b3);
        try {
          return se = O3(K3, r4, o5, a5, e4, g5, false, w4);
        } catch (n3) {
          if (i4(n3)) throw n3;
          return W4.getDerivedStateFromError && (X3[f4] = W4.getDerivedStateFromError(n3)), X3.componentDidCatch && X3.componentDidCatch(n3, E3), _3(X3) ? (K3 = I2(e4, r4, w4), null != (X3 = e4[u4]).getChildContext && (r4 = $2({}, r4, X3.getChildContext())), se = O3(K3 = null != K3 && K3.type === S && null == K3.key && null == K3.props.tpl ? K3.props.children : K3, r4, o5, a5, e4, g5, b3, w4)) : j4;
        } finally {
          w4.afterDiff && w4.afterDiff(e4), w4.unmountHook && z3(e4, X3, se, b3, fe, w4);
        }
      }
    }
    K3 = null != K3 && K3.type === S && null == K3.key && null == K3.props.tpl ? K3.props.children : K3;
    var le = X3 && X3.__c && function(t4) {
      if (!i4(t4)) throw t4;
      var n3 = function() {
        return w4.done ? j4 : O3(q5.fallback, r4, o5, a5, e4, g5, b3, w4);
      };
      return Z(g5 ? Q3(n3) : M3(n3), true);
    }, pe2 = B4(b3), he = false;
    try {
      var de = O3(K3, r4, o5, a5, e4, g5, b3, w4);
      return w4.afterDiff && w4.afterDiff(e4), w4.unmountHook && (he = true, z3(e4, X3, de, b3, pe2, w4)), g5 && le && "string" != typeof de ? J3(de).catch(le) : e4._suspended ? Z(de) : de;
    } catch (n3) {
      if (w4.unmounts && !he && N2(e4, X3, w4), i4(n3)) {
        if (!le) throw n3;
        if (!b3 || g5) return le(n3);
      }
      if (!g5 && b3 && b3.onError) {
        var me = (function t4(n4) {
          return b3.onError(n4, e4, function(e5, n5) {
            try {
              return M3(function() {
                return O3(e5, r4, o5, a5, n5, g5, b3, w4);
              });
            } catch (e6) {
              return t4(e6);
            }
          });
        })(n3);
        return void 0 !== me ? me : (w4.catchError && w4.catchError(n3, e4), j4);
      }
      if (!g5) throw n3;
      if (!n3 || "function" != typeof n3.then) throw n3;
      var ve = W4 === S && s5[u4], ye = ve && ve.__m, _e = n3.then(function t4() {
        if (w4.done) return j4;
        ye && (ye[1] = 0);
        try {
          var n4 = M3(function() {
            return O3(K3, r4, o5, a5, e4, g5, b3, w4);
          });
          return e4._suspended ? Z(n4) : n4;
        } catch (e5) {
          if (!e5 || "function" != typeof e5.then) throw e5;
          return e5.then(t4);
        }
      });
      return le ? J3(_e).catch(le) : _e;
    }
  }
  var ge, ke = "<" + W4, be = j4;
  for (var we in q5) {
    var xe = q5[we];
    if ("function" != typeof (xe = G3(xe) ? xe.value : xe) || "class" === we || "className" === we) {
      switch (we) {
        case "children":
          ge = xe;
          continue;
        case "key":
        case "ref":
        case "__self":
        case "__source":
          continue;
        case "htmlFor":
          if ("for" in q5) continue;
          we = "for";
          break;
        case "className":
          if ("class" in q5) continue;
          we = "class";
          break;
        case "defaultChecked":
          we = "checked";
          break;
        case "defaultSelected":
          we = "selected";
          break;
        case "defaultValue":
        case "value":
          switch (we = "value", W4) {
            case "textarea":
              ge = xe;
              continue;
            case "select":
              a5 = xe;
              continue;
            case "option":
              a5 != xe || "selected" in q5 || (ke += " selected");
          }
          break;
        case "dangerouslySetInnerHTML":
          be = xe && xe.__html;
          continue;
        case "style":
          "object" == typeof xe && (xe = H4(xe));
          break;
        case "acceptCharset":
          we = "accept-charset";
          break;
        case "httpEquiv":
          we = "http-equiv";
          break;
        default:
          if (l3.test(we) || "o" == we[0] && "n" == we[1]) continue;
          p3.test(we) ? we = we.replace(p3, "$1:$2").toLowerCase() : "-" !== we[4] && !m3.has(we) || null == xe ? o5 ? d3.test(we) && (we = "panose1" === we ? "panose-1" : we.replace(/([A-Z])/g, "-$1").toLowerCase()) : h3.test(we) && (we = we.toLowerCase()) : xe += j4;
      }
      null != xe && false !== xe && (ke = true === xe || xe === j4 ? ke + " " + we : ke + " " + we + '="' + k3(xe + j4) + '"');
    }
  }
  if (l3.test(W4)) throw new Error(W4 + " is not a valid HTML tag name in " + ke + ">");
  if (be || ("string" == typeof ge ? be = k3(ge) : null != ge && false !== ge && true !== ge && (be = O3(ge, r4, "svg" === W4 || "foreignObject" !== W4 && o5, a5, e4, g5, b3, w4))), w4.afterDiff && w4.afterDiff(e4), w4.unmountHook && w4.unmountHook(e4), !be && R2.has(W4)) return ke + "/>";
  var He = "</" + W4 + ">", Ce = ke + ">";
  return T4(be) ? [Ce].concat(be, [He]) : "string" != typeof be ? [
    Ce,
    be,
    He
  ] : Ce + be + He;
}
var R2 = /* @__PURE__ */ new Set([
  "area",
  "base",
  "br",
  "col",
  "command",
  "embed",
  "hr",
  "img",
  "input",
  "keygen",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr"
]);
function G3(e4) {
  return null !== e4 && "object" == typeof e4 && "function" == typeof e4.peek && "value" in e4;
}
function J3(e4) {
  return Promise.resolve(e4).then(function(e5) {
    return T4(e5) ? Promise.all(e5.map(J3)).then(function(e6) {
      return e6.join(j4);
    }) : e5;
  });
}
function Q3(e4) {
  try {
    return M3(e4);
  } catch (t4) {
    if (!t4 || "function" != typeof t4.then) throw t4;
    return Promise.resolve(t4).then(function() {
      return Q3(e4);
    });
  }
}
var contexts = /* @__PURE__ */ new WeakMap();
function getContext(result) {
  if (contexts.has(result)) return contexts.get(result);
  let ctx = {
    c: 0,
    islandCount: 0,
    get id() {
      return "p" + this.c.toString();
    },
    signals: /* @__PURE__ */ new Map(),
    propsToSignals: /* @__PURE__ */ new Map()
  };
  contexts.set(result, ctx);
  return ctx;
}
function incrementId(ctx) {
  let id = ctx.id;
  ctx.c++;
  return id;
}
function incrementIslandId(ctx) {
  const islandId = ctx.islandCount;
  ctx.islandCount++;
  return islandId;
}
var IslandMask = class extends C {
  constructor(props) {
    super(props);
    this._mask = props.mask;
    this.__m = props.mask;
  }
  render() {
    return this.props.children;
  }
};
function withIslandMask(vNode, maskId) {
  const mask = [maskId, 0];
  vNode._mask = mask;
  vNode.__m = mask;
  return k(IslandMask, { mask: [`P${maskId}`, 0] }, vNode);
}
function isSignal(x4) {
  return x4 != null && typeof x4 === "object" && typeof x4.peek === "function" && "value" in x4;
}
function restoreSignalsOnProps(ctx, props) {
  let propMap;
  if (ctx.propsToSignals.has(props)) propMap = ctx.propsToSignals.get(props);
  else {
    propMap = /* @__PURE__ */ new Map();
    ctx.propsToSignals.set(props, propMap);
  }
  for (const [key, signal] of propMap) props[key] = signal;
  return propMap;
}
function serializeSignals(ctx, props, attrs, map) {
  const signals = {};
  for (const [key, value] of Object.entries(props)) {
    const isPropArray = Array.isArray(value);
    const isPropObject = !isSignal(value) && typeof props[key] === "object" && props[key] !== null && !isPropArray;
    if (isPropObject || isPropArray) (isPropObject ? Object.keys(props[key]) : value).forEach((valueKey, valueIndex) => {
      const signal = isPropObject ? props[key][valueKey] : valueKey;
      if (isSignal(signal)) {
        const keyOrIndex = isPropObject ? valueKey.toString() : valueIndex;
        props[key] = isPropObject ? Object.assign({}, props[key], { [keyOrIndex]: signal.peek() }) : props[key].map((v4, i5) => i5 === valueIndex ? [signal.peek(), i5] : v4);
        const currentMap = map.get(key) || [];
        map.set(key, [...currentMap, [signal, keyOrIndex]]);
        const currentSignals = signals[key] || [];
        signals[key] = [...currentSignals, [getSignalId(ctx, signal), keyOrIndex]];
      }
    });
    else if (isSignal(value)) {
      props[key] = value.peek();
      map.set(key, value);
      signals[key] = getSignalId(ctx, value);
    }
  }
  if (Object.keys(signals).length) attrs["data-preact-signals"] = JSON.stringify(signals);
}
function getSignalId(ctx, item) {
  let id = ctx.signals.get(item);
  if (!id) {
    id = incrementId(ctx);
    ctx.signals.set(item, id);
  }
  return id;
}
var StaticHtml = ({ value, name, hydrate = true }) => {
  if (!value) return null;
  return k(hydrate ? "astro-slot" : "astro-static-slot", {
    name,
    dangerouslySetInnerHTML: { __html: value }
  });
};
StaticHtml.shouldComponentUpdate = () => false;
var require_constants = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  var WIN_SLASH = "\\\\/";
  var WIN_NO_SLASH = `[^${WIN_SLASH}]`;
  var DEFAULT_MAX_EXTGLOB_RECURSION = 0;
  var DOT_LITERAL = "\\.";
  var PLUS_LITERAL = "\\+";
  var QMARK_LITERAL = "\\?";
  var SLASH_LITERAL = "\\/";
  var ONE_CHAR = "(?=.)";
  var QMARK = "[^/]";
  var END_ANCHOR = `(?:${SLASH_LITERAL}|$)`;
  var START_ANCHOR = `(?:^|${SLASH_LITERAL})`;
  var DOTS_SLASH = `${DOT_LITERAL}{1,2}${END_ANCHOR}`;
  var POSIX_CHARS = {
    DOT_LITERAL,
    PLUS_LITERAL,
    QMARK_LITERAL,
    SLASH_LITERAL,
    ONE_CHAR,
    QMARK,
    END_ANCHOR,
    DOTS_SLASH,
    NO_DOT: `(?!${DOT_LITERAL})`,
    NO_DOTS: `(?!${START_ANCHOR}${DOTS_SLASH})`,
    NO_DOT_SLASH: `(?!${DOT_LITERAL}{0,1}${END_ANCHOR})`,
    NO_DOTS_SLASH: `(?!${DOTS_SLASH})`,
    QMARK_NO_DOT: `[^.${SLASH_LITERAL}]`,
    STAR: `${QMARK}*?`,
    START_ANCHOR,
    SEP: "/"
  };
  var WINDOWS_CHARS = {
    ...POSIX_CHARS,
    SLASH_LITERAL: `[${WIN_SLASH}]`,
    QMARK: WIN_NO_SLASH,
    STAR: `${WIN_NO_SLASH}*?`,
    DOTS_SLASH: `${DOT_LITERAL}{1,2}(?:[${WIN_SLASH}]|$)`,
    NO_DOT: `(?!${DOT_LITERAL})`,
    NO_DOTS: `(?!(?:^|[${WIN_SLASH}])${DOT_LITERAL}{1,2}(?:[${WIN_SLASH}]|$))`,
    NO_DOT_SLASH: `(?!${DOT_LITERAL}{0,1}(?:[${WIN_SLASH}]|$))`,
    NO_DOTS_SLASH: `(?!${DOT_LITERAL}{1,2}(?:[${WIN_SLASH}]|$))`,
    QMARK_NO_DOT: `[^.${WIN_SLASH}]`,
    START_ANCHOR: `(?:^|[${WIN_SLASH}])`,
    END_ANCHOR: `(?:[${WIN_SLASH}]|$)`,
    SEP: "\\"
  };
  module.exports = {
    DEFAULT_MAX_EXTGLOB_RECURSION,
    MAX_LENGTH: 65536,
    POSIX_REGEX_SOURCE: {
      __proto__: null,
      alnum: "a-zA-Z0-9",
      alpha: "a-zA-Z",
      ascii: "\\x00-\\x7F",
      blank: " \\t",
      cntrl: "\\x00-\\x1F\\x7F",
      digit: "0-9",
      graph: "\\x21-\\x7E",
      lower: "a-z",
      print: "\\x20-\\x7E ",
      punct: "\\-!\"#$%&'()\\*+,./:;<=>?@[\\]^_`{|}~",
      space: " \\t\\r\\n\\v\\f",
      upper: "A-Z",
      word: "A-Za-z0-9_",
      xdigit: "A-Fa-f0-9"
    },
    REGEX_BACKSLASH: /\\(?![*+?^${}(|)[\]])/g,
    REGEX_NON_SPECIAL_CHARS: /^[^@![\].,$*+?^{}()|\\/]+/,
    REGEX_SPECIAL_CHARS: /[-*+?.^${}(|)[\]]/,
    REGEX_SPECIAL_CHARS_BACKREF: /(\\?)((\W)(\3*))/g,
    REGEX_SPECIAL_CHARS_GLOBAL: /([-*+?.^${}(|)[\]])/g,
    REGEX_REMOVE_BACKSLASH: /(?:\[.*?[^\\]\]|\\(?=.))/g,
    REPLACEMENTS: {
      __proto__: null,
      "***": "*",
      "**/**": "**",
      "**/**/**": "**"
    },
    CHAR_0: 48,
    CHAR_9: 57,
    CHAR_UPPERCASE_A: 65,
    CHAR_LOWERCASE_A: 97,
    CHAR_UPPERCASE_Z: 90,
    CHAR_LOWERCASE_Z: 122,
    CHAR_LEFT_PARENTHESES: 40,
    CHAR_RIGHT_PARENTHESES: 41,
    CHAR_ASTERISK: 42,
    CHAR_AMPERSAND: 38,
    CHAR_AT: 64,
    CHAR_BACKWARD_SLASH: 92,
    CHAR_CARRIAGE_RETURN: 13,
    CHAR_CIRCUMFLEX_ACCENT: 94,
    CHAR_COLON: 58,
    CHAR_COMMA: 44,
    CHAR_DOT: 46,
    CHAR_DOUBLE_QUOTE: 34,
    CHAR_EQUAL: 61,
    CHAR_EXCLAMATION_MARK: 33,
    CHAR_FORM_FEED: 12,
    CHAR_FORWARD_SLASH: 47,
    CHAR_GRAVE_ACCENT: 96,
    CHAR_HASH: 35,
    CHAR_HYPHEN_MINUS: 45,
    CHAR_LEFT_ANGLE_BRACKET: 60,
    CHAR_LEFT_CURLY_BRACE: 123,
    CHAR_LEFT_SQUARE_BRACKET: 91,
    CHAR_LINE_FEED: 10,
    CHAR_NO_BREAK_SPACE: 160,
    CHAR_PERCENT: 37,
    CHAR_PLUS: 43,
    CHAR_QUESTION_MARK: 63,
    CHAR_RIGHT_ANGLE_BRACKET: 62,
    CHAR_RIGHT_CURLY_BRACE: 125,
    CHAR_RIGHT_SQUARE_BRACKET: 93,
    CHAR_SEMICOLON: 59,
    CHAR_SINGLE_QUOTE: 39,
    CHAR_SPACE: 32,
    CHAR_TAB: 9,
    CHAR_UNDERSCORE: 95,
    CHAR_VERTICAL_LINE: 124,
    CHAR_ZERO_WIDTH_NOBREAK_SPACE: 65279,
    /**
    * Create EXTGLOB_CHARS
    */
    extglobChars(chars) {
      return {
        "!": {
          type: "negate",
          open: "(?:(?!(?:",
          close: `))${chars.STAR})`
        },
        "?": {
          type: "qmark",
          open: "(?:",
          close: ")?"
        },
        "+": {
          type: "plus",
          open: "(?:",
          close: ")+"
        },
        "*": {
          type: "star",
          open: "(?:",
          close: ")*"
        },
        "@": {
          type: "at",
          open: "(?:",
          close: ")"
        }
      };
    },
    /**
    * Create GLOB_CHARS
    */
    globChars(win32) {
      return win32 === true ? WINDOWS_CHARS : POSIX_CHARS;
    }
  };
}));
var require_utils = /* @__PURE__ */ __commonJSMin(((exports) => {
  var { REGEX_BACKSLASH, REGEX_REMOVE_BACKSLASH, REGEX_SPECIAL_CHARS, REGEX_SPECIAL_CHARS_GLOBAL } = require_constants();
  exports.isObject = (val) => val !== null && typeof val === "object" && !Array.isArray(val);
  exports.hasRegexChars = (str) => REGEX_SPECIAL_CHARS.test(str);
  exports.isRegexChar = (str) => str.length === 1 && exports.hasRegexChars(str);
  exports.escapeRegex = (str) => str.replace(REGEX_SPECIAL_CHARS_GLOBAL, "\\$1");
  exports.toPosixSlashes = (str) => str.replace(REGEX_BACKSLASH, "/");
  exports.isWindows = () => {
    if (typeof navigator !== "undefined" && navigator.platform) {
      const platform = navigator.platform.toLowerCase();
      return platform === "win32" || platform === "windows";
    }
    if (typeof process !== "undefined" && process.platform) return process.platform === "win32";
    return false;
  };
  exports.removeBackslashes = (str) => {
    return str.replace(REGEX_REMOVE_BACKSLASH, (match) => {
      return match === "\\" ? "" : match;
    });
  };
  exports.escapeLast = (input, char, lastIdx) => {
    const idx = input.lastIndexOf(char, lastIdx);
    if (idx === -1) return input;
    if (input[idx - 1] === "\\") return exports.escapeLast(input, char, idx - 1);
    return `${input.slice(0, idx)}\\${input.slice(idx)}`;
  };
  exports.removePrefix = (input, state = {}) => {
    let output = input;
    if (output.startsWith("./")) {
      output = output.slice(2);
      state.prefix = "./";
    }
    return output;
  };
  exports.wrapOutput = (input, state = {}, options = {}) => {
    let output = `${options.contains ? "" : "^"}(?:${input})${options.contains ? "" : "$"}`;
    if (state.negated === true) output = `(?:^(?!${output}).*$)`;
    return output;
  };
  exports.basename = (path, { windows } = {}) => {
    const segs = path.split(windows ? /[\\/]/ : "/");
    const last = segs[segs.length - 1];
    if (last === "") return segs[segs.length - 2];
    return last;
  };
}));
var require_scan = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  var utils = require_utils();
  var { CHAR_ASTERISK, CHAR_AT, CHAR_BACKWARD_SLASH, CHAR_COMMA, CHAR_DOT, CHAR_EXCLAMATION_MARK, CHAR_FORWARD_SLASH, CHAR_LEFT_CURLY_BRACE, CHAR_LEFT_PARENTHESES, CHAR_LEFT_SQUARE_BRACKET, CHAR_PLUS, CHAR_QUESTION_MARK, CHAR_RIGHT_CURLY_BRACE, CHAR_RIGHT_PARENTHESES, CHAR_RIGHT_SQUARE_BRACKET } = require_constants();
  var isPathSeparator = (code) => {
    return code === CHAR_FORWARD_SLASH || code === CHAR_BACKWARD_SLASH;
  };
  var depth = (token) => {
    if (token.isPrefix !== true) token.depth = token.isGlobstar ? Infinity : 1;
  };
  var scan = (input, options) => {
    const opts = options || {};
    const length = input.length - 1;
    const scanToEnd = opts.parts === true || opts.tokens === true || opts.scanToEnd === true;
    const slashes = [];
    const tokens = [];
    const parts = [];
    let str = input;
    let index = -1;
    let start2 = 0;
    let lastIndex = 0;
    let isBrace = false;
    let isBracket = false;
    let isGlob = false;
    let isExtglob = false;
    let isGlobstar = false;
    let braceEscaped = false;
    let backslashes = false;
    let negated = false;
    let negatedExtglob = false;
    let finished = false;
    let braces = 0;
    let prev;
    let code;
    let token = {
      value: "",
      depth: 0,
      isGlob: false
    };
    const eos = () => index >= length;
    const peek = () => str.charCodeAt(index + 1);
    const advance = () => {
      prev = code;
      return str.charCodeAt(++index);
    };
    while (index < length) {
      code = advance();
      let next;
      if (code === CHAR_BACKWARD_SLASH) {
        backslashes = token.backslashes = true;
        code = advance();
        if (code === CHAR_LEFT_CURLY_BRACE) braceEscaped = true;
        continue;
      }
      if (braceEscaped === true || code === CHAR_LEFT_CURLY_BRACE) {
        braces++;
        while (eos() !== true && (code = advance())) {
          if (code === CHAR_BACKWARD_SLASH) {
            backslashes = token.backslashes = true;
            advance();
            continue;
          }
          if (code === CHAR_LEFT_CURLY_BRACE) {
            braces++;
            continue;
          }
          if (braceEscaped !== true && code === CHAR_DOT && (code = advance()) === CHAR_DOT) {
            isBrace = token.isBrace = true;
            isGlob = token.isGlob = true;
            finished = true;
            if (scanToEnd === true) continue;
            break;
          }
          if (braceEscaped !== true && code === CHAR_COMMA) {
            isBrace = token.isBrace = true;
            isGlob = token.isGlob = true;
            finished = true;
            if (scanToEnd === true) continue;
            break;
          }
          if (code === CHAR_RIGHT_CURLY_BRACE) {
            braces--;
            if (braces === 0) {
              braceEscaped = false;
              isBrace = token.isBrace = true;
              finished = true;
              break;
            }
          }
        }
        if (scanToEnd === true) continue;
        break;
      }
      if (code === CHAR_FORWARD_SLASH) {
        slashes.push(index);
        tokens.push(token);
        token = {
          value: "",
          depth: 0,
          isGlob: false
        };
        if (finished === true) continue;
        if (prev === CHAR_DOT && index === start2 + 1) {
          start2 += 2;
          continue;
        }
        lastIndex = index + 1;
        continue;
      }
      if (opts.noext !== true) {
        if ((code === CHAR_PLUS || code === CHAR_AT || code === CHAR_ASTERISK || code === CHAR_QUESTION_MARK || code === CHAR_EXCLAMATION_MARK) === true && peek() === CHAR_LEFT_PARENTHESES) {
          isGlob = token.isGlob = true;
          isExtglob = token.isExtglob = true;
          finished = true;
          if (code === CHAR_EXCLAMATION_MARK && index === start2) negatedExtglob = true;
          if (scanToEnd === true) {
            let parens = 0;
            while (eos() !== true && (code = advance())) {
              if (code === CHAR_BACKWARD_SLASH) {
                backslashes = token.backslashes = true;
                advance();
                continue;
              }
              if (code === CHAR_LEFT_PARENTHESES) {
                parens++;
                continue;
              }
              if (code === CHAR_RIGHT_PARENTHESES && --parens === 0) {
                finished = true;
                break;
              }
            }
            continue;
          }
          break;
        }
      }
      if (code === CHAR_ASTERISK) {
        if (prev === CHAR_ASTERISK) isGlobstar = token.isGlobstar = true;
        isGlob = token.isGlob = true;
        finished = true;
        if (scanToEnd === true) continue;
        break;
      }
      if (code === CHAR_QUESTION_MARK) {
        isGlob = token.isGlob = true;
        finished = true;
        if (scanToEnd === true) continue;
        break;
      }
      if (code === CHAR_LEFT_SQUARE_BRACKET) {
        while (eos() !== true && (next = advance())) {
          if (next === CHAR_BACKWARD_SLASH) {
            backslashes = token.backslashes = true;
            advance();
            continue;
          }
          if (next === CHAR_RIGHT_SQUARE_BRACKET) {
            isBracket = token.isBracket = true;
            isGlob = token.isGlob = true;
            finished = true;
            break;
          }
        }
        if (scanToEnd === true) continue;
        break;
      }
      if (opts.nonegate !== true && code === CHAR_EXCLAMATION_MARK && index === start2) {
        negated = token.negated = true;
        start2++;
        continue;
      }
      if (opts.noparen !== true && code === CHAR_LEFT_PARENTHESES) {
        isGlob = token.isGlob = true;
        if (scanToEnd === true) {
          let parens = 1;
          while (eos() !== true && (code = advance())) {
            if (code === CHAR_BACKWARD_SLASH) {
              backslashes = token.backslashes = true;
              advance();
              continue;
            }
            if (code === CHAR_LEFT_PARENTHESES) {
              parens++;
              continue;
            }
            if (code === CHAR_RIGHT_PARENTHESES && --parens === 0) {
              finished = true;
              break;
            }
          }
          continue;
        }
        break;
      }
      if (isGlob === true) {
        finished = true;
        if (scanToEnd === true) continue;
        break;
      }
    }
    if (opts.noext === true) {
      isExtglob = false;
      isGlob = false;
    }
    let base = str;
    let prefix = "";
    let glob = "";
    if (start2 > 0) {
      prefix = str.slice(0, start2);
      str = str.slice(start2);
      lastIndex -= start2;
    }
    if (base && isGlob === true && lastIndex > 0) {
      base = str.slice(0, lastIndex);
      glob = str.slice(lastIndex);
    } else if (isGlob === true) {
      base = "";
      glob = str;
    } else base = str;
    if (base && base !== "" && base !== "/" && base !== str) {
      if (isPathSeparator(base.charCodeAt(base.length - 1))) base = base.slice(0, -1);
    }
    if (opts.unescape === true) {
      if (glob) glob = utils.removeBackslashes(glob);
      if (base && backslashes === true) base = utils.removeBackslashes(base);
    }
    const state = {
      prefix,
      input,
      start: start2,
      base,
      glob,
      isBrace,
      isBracket,
      isGlob,
      isExtglob,
      isGlobstar,
      negated,
      negatedExtglob
    };
    if (opts.tokens === true) {
      state.maxDepth = 0;
      if (!isPathSeparator(code)) tokens.push(token);
      state.tokens = tokens;
    }
    if (opts.parts === true || opts.tokens === true) {
      let prevIndex;
      for (let idx = 0; idx < slashes.length; idx++) {
        const n4 = prevIndex !== void 0 ? prevIndex + 1 : start2;
        const i5 = slashes[idx];
        const value2 = input.slice(n4, i5);
        if (opts.tokens) {
          if (idx === 0 && start2 !== 0) {
            tokens[idx].isPrefix = true;
            tokens[idx].value = prefix;
          } else tokens[idx].value = value2;
          depth(tokens[idx]);
          state.maxDepth += tokens[idx].depth;
        }
        if (i5 >= start2) {
          parts.push(value2);
          prevIndex = i5;
        }
      }
      const n3 = prevIndex !== void 0 ? prevIndex + 1 : start2;
      const value = input.slice(n3);
      parts.push(value);
      if (opts.tokens && prevIndex && prevIndex + 1 < input.length) {
        tokens[tokens.length - 1].value = value;
        depth(tokens[tokens.length - 1]);
        state.maxDepth += tokens[tokens.length - 1].depth;
      }
      state.slashes = slashes;
      state.parts = parts;
    }
    return state;
  };
  module.exports = scan;
}));
var require_parse = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  var constants = require_constants();
  var utils = require_utils();
  var { MAX_LENGTH, POSIX_REGEX_SOURCE, REGEX_NON_SPECIAL_CHARS, REGEX_SPECIAL_CHARS_BACKREF, REPLACEMENTS } = constants;
  var expandRange = (args, options) => {
    if (typeof options.expandRange === "function") return options.expandRange(...args, options);
    args.sort();
    const value = `[${args.join("-")}]`;
    try {
      new RegExp(value);
    } catch (ex) {
      return args.map((v4) => utils.escapeRegex(v4)).join("..");
    }
    return value;
  };
  var syntaxError = (type, char) => {
    return `Missing ${type}: "${char}" - use "\\\\${char}" to match literal characters`;
  };
  var splitTopLevel = (input) => {
    const parts = [];
    let bracket = 0;
    let paren = 0;
    let quote = 0;
    let value = "";
    let escaped = false;
    for (const ch of input) {
      if (escaped === true) {
        value += ch;
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        value += ch;
        escaped = true;
        continue;
      }
      if (ch === '"') {
        quote = quote === 1 ? 0 : 1;
        value += ch;
        continue;
      }
      if (quote === 0) {
        if (ch === "[") bracket++;
        else if (ch === "]" && bracket > 0) bracket--;
        else if (bracket === 0) {
          if (ch === "(") paren++;
          else if (ch === ")" && paren > 0) paren--;
          else if (ch === "|" && paren === 0) {
            parts.push(value);
            value = "";
            continue;
          }
        }
      }
      value += ch;
    }
    parts.push(value);
    return parts;
  };
  var isPlainBranch = (branch) => {
    let escaped = false;
    for (const ch of branch) {
      if (escaped === true) {
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        escaped = true;
        continue;
      }
      if (/[?*+@!()[\]{}]/.test(ch)) return false;
    }
    return true;
  };
  var normalizeSimpleBranch = (branch) => {
    let value = branch.trim();
    let changed = true;
    while (changed === true) {
      changed = false;
      if (/^@\([^\\()[\]{}|]+\)$/.test(value)) {
        value = value.slice(2, -1);
        changed = true;
      }
    }
    if (!isPlainBranch(value)) return;
    return value.replace(/\\(.)/g, "$1");
  };
  var hasRepeatedCharPrefixOverlap = (branches) => {
    const values = branches.map(normalizeSimpleBranch).filter(Boolean);
    for (let i5 = 0; i5 < values.length; i5++) for (let j5 = i5 + 1; j5 < values.length; j5++) {
      const a5 = values[i5];
      const b3 = values[j5];
      const char = a5[0];
      if (!char || a5 !== char.repeat(a5.length) || b3 !== char.repeat(b3.length)) continue;
      if (a5 === b3 || a5.startsWith(b3) || b3.startsWith(a5)) return true;
    }
    return false;
  };
  var parseRepeatedExtglob = (pattern, requireEnd = true) => {
    if (pattern[0] !== "+" && pattern[0] !== "*" || pattern[1] !== "(") return;
    let bracket = 0;
    let paren = 0;
    let quote = 0;
    let escaped = false;
    for (let i5 = 1; i5 < pattern.length; i5++) {
      const ch = pattern[i5];
      if (escaped === true) {
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        quote = quote === 1 ? 0 : 1;
        continue;
      }
      if (quote === 1) continue;
      if (ch === "[") {
        bracket++;
        continue;
      }
      if (ch === "]" && bracket > 0) {
        bracket--;
        continue;
      }
      if (bracket > 0) continue;
      if (ch === "(") {
        paren++;
        continue;
      }
      if (ch === ")") {
        paren--;
        if (paren === 0) {
          if (requireEnd === true && i5 !== pattern.length - 1) return;
          return {
            type: pattern[0],
            body: pattern.slice(2, i5),
            end: i5
          };
        }
      }
    }
  };
  var buildCharClassStar = (chars) => {
    return `${chars.length === 1 ? utils.escapeRegex(chars[0]) : `[${chars.map((ch) => utils.escapeRegex(ch)).join("")}]`}*`;
  };
  var getStarExtglobSequenceChars = (pattern) => {
    let index = 0;
    const chars = [];
    while (index < pattern.length) {
      const match = parseRepeatedExtglob(pattern.slice(index), false);
      if (!match || match.type !== "*") return;
      const branches = splitTopLevel(match.body).map((branch2) => branch2.trim());
      if (branches.length !== 1) return;
      const branch = normalizeSimpleBranch(branches[0]);
      if (!branch || branch.length !== 1) return;
      chars.push(branch);
      index += match.end + 1;
    }
    if (chars.length < 1) return;
    return chars;
  };
  var repeatedExtglobRecursion = (pattern) => {
    let depth = 0;
    let value = pattern.trim();
    let match = parseRepeatedExtglob(value);
    while (match) {
      depth++;
      value = match.body.trim();
      match = parseRepeatedExtglob(value);
    }
    return depth;
  };
  var analyzeRepeatedExtglob = (body, options) => {
    if (options.maxExtglobRecursion === false) return { risky: false };
    const max = typeof options.maxExtglobRecursion === "number" ? options.maxExtglobRecursion : constants.DEFAULT_MAX_EXTGLOB_RECURSION;
    const branches = splitTopLevel(body).map((branch) => branch.trim());
    if (branches.length > 1) {
      if (branches.some((branch) => branch === "") || branches.some((branch) => /^[*?]+$/.test(branch)) || hasRepeatedCharPrefixOverlap(branches)) return { risky: true };
    }
    const safeChars = [];
    let sawStarSequence = false;
    let combinable = true;
    for (const branch of branches) {
      const chars = getStarExtglobSequenceChars(branch);
      if (chars) {
        sawStarSequence = true;
        safeChars.push(...chars);
        continue;
      }
      const literal = normalizeSimpleBranch(branch);
      if (literal && literal.length === 1) {
        safeChars.push(literal);
        continue;
      }
      combinable = false;
      if (repeatedExtglobRecursion(branch) > max) return { risky: true };
    }
    if (sawStarSequence) return combinable ? {
      risky: true,
      safeOutput: buildCharClassStar([...new Set(safeChars)])
    } : { risky: true };
    return { risky: false };
  };
  var parse2 = (input, options) => {
    if (typeof input !== "string") throw new TypeError("Expected a string");
    input = REPLACEMENTS[input] || input;
    const opts = { ...options };
    const max = typeof opts.maxLength === "number" ? Math.min(MAX_LENGTH, opts.maxLength) : MAX_LENGTH;
    let len = input.length;
    if (len > max) throw new SyntaxError(`Input length: ${len}, exceeds maximum allowed length: ${max}`);
    const bos = {
      type: "bos",
      value: "",
      output: opts.prepend || ""
    };
    const tokens = [bos];
    const capture = opts.capture ? "" : "?:";
    const PLATFORM_CHARS = constants.globChars(opts.windows);
    const EXTGLOB_CHARS = constants.extglobChars(PLATFORM_CHARS);
    const { DOT_LITERAL, PLUS_LITERAL, SLASH_LITERAL, ONE_CHAR, DOTS_SLASH, NO_DOT, NO_DOT_SLASH, NO_DOTS_SLASH, QMARK, QMARK_NO_DOT, STAR, START_ANCHOR } = PLATFORM_CHARS;
    const globstar = (opts2) => {
      return `(${capture}(?:(?!${START_ANCHOR}${opts2.dot ? DOTS_SLASH : DOT_LITERAL}).)*?)`;
    };
    const nodot = opts.dot ? "" : NO_DOT;
    const qmarkNoDot = opts.dot ? QMARK : QMARK_NO_DOT;
    let star = opts.bash === true ? globstar(opts) : STAR;
    if (opts.capture) star = `(${star})`;
    if (typeof opts.noext === "boolean") opts.noextglob = opts.noext;
    const state = {
      input,
      index: -1,
      start: 0,
      dot: opts.dot === true,
      consumed: "",
      output: "",
      prefix: "",
      backtrack: false,
      negated: false,
      brackets: 0,
      braces: 0,
      parens: 0,
      quotes: 0,
      globstar: false,
      tokens
    };
    input = utils.removePrefix(input, state);
    len = input.length;
    const extglobs = [];
    const braces = [];
    const stack = [];
    let prev = bos;
    let value;
    const eos = () => state.index === len - 1;
    const peek = state.peek = (n3 = 1) => input[state.index + n3];
    const advance = state.advance = () => input[++state.index] || "";
    const remaining = () => input.slice(state.index + 1);
    const consume = (value2 = "", num = 0) => {
      state.consumed += value2;
      state.index += num;
    };
    const append = (token) => {
      state.output += token.output != null ? token.output : token.value;
      consume(token.value);
    };
    const negate = () => {
      let count = 1;
      while (peek() === "!" && (peek(2) !== "(" || peek(3) === "?")) {
        advance();
        state.start++;
        count++;
      }
      if (count % 2 === 0) return false;
      state.negated = true;
      state.start++;
      return true;
    };
    const increment = (type) => {
      state[type]++;
      stack.push(type);
    };
    const decrement = (type) => {
      state[type]--;
      stack.pop();
    };
    const push = (tok) => {
      if (prev.type === "globstar") {
        const isBrace = state.braces > 0 && (tok.type === "comma" || tok.type === "brace");
        const isExtglob = tok.extglob === true || extglobs.length && (tok.type === "pipe" || tok.type === "paren");
        if (tok.type !== "slash" && tok.type !== "paren" && !isBrace && !isExtglob) {
          state.output = state.output.slice(0, -prev.output.length);
          prev.type = "star";
          prev.value = "*";
          prev.output = star;
          state.output += prev.output;
        }
      }
      if (extglobs.length && tok.type !== "paren") extglobs[extglobs.length - 1].inner += tok.value;
      if (tok.value || tok.output) append(tok);
      if (prev && prev.type === "text" && tok.type === "text") {
        prev.output = (prev.output || prev.value) + tok.value;
        prev.value += tok.value;
        return;
      }
      tok.prev = prev;
      tokens.push(tok);
      prev = tok;
    };
    const extglobOpen = (type, value2) => {
      const token = {
        ...EXTGLOB_CHARS[value2],
        conditions: 1,
        inner: ""
      };
      token.prev = prev;
      token.parens = state.parens;
      token.output = state.output;
      token.startIndex = state.index;
      token.tokensIndex = tokens.length;
      const output = (opts.capture ? "(" : "") + token.open;
      increment("parens");
      push({
        type,
        value: value2,
        output: state.output ? "" : ONE_CHAR
      });
      push({
        type: "paren",
        extglob: true,
        value: advance(),
        output
      });
      extglobs.push(token);
    };
    const extglobClose = (token) => {
      const literal = input.slice(token.startIndex, state.index + 1);
      const analysis = analyzeRepeatedExtglob(input.slice(token.startIndex + 2, state.index), opts);
      if ((token.type === "plus" || token.type === "star") && analysis.risky) {
        const safeOutput = analysis.safeOutput ? (token.output ? "" : ONE_CHAR) + (opts.capture ? `(${analysis.safeOutput})` : analysis.safeOutput) : void 0;
        const open = tokens[token.tokensIndex];
        open.type = "text";
        open.value = literal;
        open.output = safeOutput || utils.escapeRegex(literal);
        for (let i5 = token.tokensIndex + 1; i5 < tokens.length; i5++) {
          tokens[i5].value = "";
          tokens[i5].output = "";
          delete tokens[i5].suffix;
        }
        state.output = token.output + open.output;
        state.backtrack = true;
        push({
          type: "paren",
          extglob: true,
          value,
          output: ""
        });
        decrement("parens");
        return;
      }
      let output = token.close + (opts.capture ? ")" : "");
      let rest;
      if (token.type === "negate") {
        let extglobStar = star;
        if (token.inner && token.inner.length > 1 && token.inner.includes("/")) extglobStar = globstar(opts);
        if (extglobStar !== star || eos() || /^\)+$/.test(remaining())) output = token.close = `)$))${extglobStar}`;
        if (token.inner.includes("*") && (rest = remaining()) && /^\.[^\\/.]+$/.test(rest)) output = token.close = `)${parse2(rest, {
          ...options,
          fastpaths: false
        }).output})${extglobStar})`;
        if (token.prev.type === "bos") state.negatedExtglob = true;
      }
      push({
        type: "paren",
        extglob: true,
        value,
        output
      });
      decrement("parens");
    };
    if (opts.fastpaths !== false && !/(^[*!]|[/()[\]{}"])/.test(input)) {
      let backslashes = false;
      let output = input.replace(REGEX_SPECIAL_CHARS_BACKREF, (m4, esc, chars, first, rest, index) => {
        if (first === "\\") {
          backslashes = true;
          return m4;
        }
        if (first === "?") {
          if (esc) return esc + first + (rest ? QMARK.repeat(rest.length) : "");
          if (index === 0) return qmarkNoDot + (rest ? QMARK.repeat(rest.length) : "");
          return QMARK.repeat(chars.length);
        }
        if (first === ".") return DOT_LITERAL.repeat(chars.length);
        if (first === "*") {
          if (esc) return esc + first + (rest ? star : "");
          return star;
        }
        return esc ? m4 : `\\${m4}`;
      });
      if (backslashes === true) {
        if (opts.unescape === true) output = output.replace(/\\/g, "");
        else output = output.replace(/\\+/g, (m4) => {
          return m4.length % 2 === 0 ? "\\\\" : m4 ? "\\" : "";
        });
      }
      if (output === input && opts.contains === true) {
        state.output = input;
        return state;
      }
      state.output = utils.wrapOutput(output, state, options);
      return state;
    }
    while (!eos()) {
      value = advance();
      if (value === "\0") continue;
      if (value === "\\") {
        const next = peek();
        if (next === "/" && opts.bash !== true) continue;
        if (next === "." || next === ";") continue;
        if (!next) {
          value += "\\";
          push({
            type: "text",
            value
          });
          continue;
        }
        const match = /^\\+/.exec(remaining());
        let slashes = 0;
        if (match && match[0].length > 2) {
          slashes = match[0].length;
          state.index += slashes;
          if (slashes % 2 !== 0) value += "\\";
        }
        if (opts.unescape === true) value = advance();
        else value += advance();
        if (state.brackets === 0) {
          push({
            type: "text",
            value
          });
          continue;
        }
      }
      if (state.brackets > 0 && (value !== "]" || prev.value === "[" || prev.value === "[^")) {
        if (opts.posix !== false && value === ":") {
          const inner = prev.value.slice(1);
          if (inner.includes("[")) {
            prev.posix = true;
            if (inner.includes(":")) {
              const idx = prev.value.lastIndexOf("[");
              const pre = prev.value.slice(0, idx);
              const posix = POSIX_REGEX_SOURCE[prev.value.slice(idx + 2)];
              if (posix) {
                prev.value = pre + posix;
                state.backtrack = true;
                advance();
                if (!bos.output && tokens.indexOf(prev) === 1) bos.output = ONE_CHAR;
                continue;
              }
            }
          }
        }
        if (value === "[" && peek() !== ":" || value === "-" && peek() === "]") value = `\\${value}`;
        if (value === "]" && (prev.value === "[" || prev.value === "[^")) value = `\\${value}`;
        if (opts.posix === true && value === "!" && prev.value === "[") value = "^";
        prev.value += value;
        append({ value });
        continue;
      }
      if (state.quotes === 1 && value !== '"') {
        value = utils.escapeRegex(value);
        prev.value += value;
        append({ value });
        continue;
      }
      if (value === '"') {
        state.quotes = state.quotes === 1 ? 0 : 1;
        if (opts.keepQuotes === true) push({
          type: "text",
          value
        });
        continue;
      }
      if (value === "(") {
        increment("parens");
        push({
          type: "paren",
          value
        });
        continue;
      }
      if (value === ")") {
        if (state.parens === 0 && opts.strictBrackets === true) throw new SyntaxError(syntaxError("opening", "("));
        const extglob = extglobs[extglobs.length - 1];
        if (extglob && state.parens === extglob.parens + 1) {
          extglobClose(extglobs.pop());
          continue;
        }
        push({
          type: "paren",
          value,
          output: state.parens ? ")" : "\\)"
        });
        decrement("parens");
        continue;
      }
      if (value === "[") {
        if (opts.nobracket === true || !remaining().includes("]")) {
          if (opts.nobracket !== true && opts.strictBrackets === true) throw new SyntaxError(syntaxError("closing", "]"));
          value = `\\${value}`;
        } else increment("brackets");
        push({
          type: "bracket",
          value
        });
        continue;
      }
      if (value === "]") {
        if (opts.nobracket === true || prev && prev.type === "bracket" && prev.value.length === 1) {
          push({
            type: "text",
            value,
            output: `\\${value}`
          });
          continue;
        }
        if (state.brackets === 0) {
          if (opts.strictBrackets === true) throw new SyntaxError(syntaxError("opening", "["));
          push({
            type: "text",
            value,
            output: `\\${value}`
          });
          continue;
        }
        decrement("brackets");
        const prevValue = prev.value.slice(1);
        if (prev.posix !== true && prevValue[0] === "^" && !prevValue.includes("/")) value = `/${value}`;
        prev.value += value;
        append({ value });
        if (opts.literalBrackets === false || utils.hasRegexChars(prevValue)) continue;
        const escaped = utils.escapeRegex(prev.value);
        state.output = state.output.slice(0, -prev.value.length);
        if (opts.literalBrackets === true) {
          state.output += escaped;
          prev.value = escaped;
          continue;
        }
        prev.value = `(${capture}${escaped}|${prev.value})`;
        state.output += prev.value;
        continue;
      }
      if (value === "{" && opts.nobrace !== true) {
        increment("braces");
        const open = {
          type: "brace",
          value,
          output: "(",
          outputIndex: state.output.length,
          tokensIndex: state.tokens.length
        };
        braces.push(open);
        push(open);
        continue;
      }
      if (value === "}") {
        const brace = braces[braces.length - 1];
        if (opts.nobrace === true || !brace) {
          push({
            type: "text",
            value,
            output: value
          });
          continue;
        }
        let output = ")";
        if (brace.dots === true) {
          const arr = tokens.slice();
          const range = [];
          for (let i5 = arr.length - 1; i5 >= 0; i5--) {
            tokens.pop();
            if (arr[i5].type === "brace") break;
            if (arr[i5].type !== "dots") range.unshift(arr[i5].value);
          }
          output = expandRange(range, opts);
          state.backtrack = true;
        }
        if (brace.comma !== true && brace.dots !== true) {
          const out = state.output.slice(0, brace.outputIndex);
          const toks = state.tokens.slice(brace.tokensIndex);
          brace.value = brace.output = "\\{";
          value = output = "\\}";
          state.output = out;
          for (const t4 of toks) state.output += t4.output || t4.value;
        }
        push({
          type: "brace",
          value,
          output
        });
        decrement("braces");
        braces.pop();
        continue;
      }
      if (value === "|") {
        if (extglobs.length > 0) extglobs[extglobs.length - 1].conditions++;
        push({
          type: "text",
          value
        });
        continue;
      }
      if (value === ",") {
        let output = value;
        const brace = braces[braces.length - 1];
        if (brace && stack[stack.length - 1] === "braces") {
          brace.comma = true;
          output = "|";
        }
        push({
          type: "comma",
          value,
          output
        });
        continue;
      }
      if (value === "/") {
        if (prev.type === "dot" && state.index === state.start + 1) {
          state.start = state.index + 1;
          state.consumed = "";
          state.output = "";
          tokens.pop();
          prev = bos;
          continue;
        }
        push({
          type: "slash",
          value,
          output: SLASH_LITERAL
        });
        continue;
      }
      if (value === ".") {
        if (state.braces > 0 && prev.type === "dot") {
          if (prev.value === ".") prev.output = DOT_LITERAL;
          const brace = braces[braces.length - 1];
          prev.type = "dots";
          prev.output += value;
          prev.value += value;
          brace.dots = true;
          continue;
        }
        if (state.braces + state.parens === 0 && prev.type !== "bos" && prev.type !== "slash") {
          push({
            type: "text",
            value,
            output: DOT_LITERAL
          });
          continue;
        }
        push({
          type: "dot",
          value,
          output: DOT_LITERAL
        });
        continue;
      }
      if (value === "?") {
        if (!(prev && prev.value === "(") && opts.noextglob !== true && peek() === "(" && peek(2) !== "?") {
          extglobOpen("qmark", value);
          continue;
        }
        if (prev && prev.type === "paren") {
          const next = peek();
          let output = value;
          if (prev.value === "(" && !/[!=<:]/.test(next) || next === "<" && !/<([!=]|\w+>)/.test(remaining())) output = `\\${value}`;
          push({
            type: "text",
            value,
            output
          });
          continue;
        }
        if (opts.dot !== true && (prev.type === "slash" || prev.type === "bos")) {
          push({
            type: "qmark",
            value,
            output: QMARK_NO_DOT
          });
          continue;
        }
        push({
          type: "qmark",
          value,
          output: QMARK
        });
        continue;
      }
      if (value === "!") {
        if (opts.noextglob !== true && peek() === "(") {
          if (peek(2) !== "?" || !/[!=<:]/.test(peek(3))) {
            extglobOpen("negate", value);
            continue;
          }
        }
        if (opts.nonegate !== true && state.index === 0) {
          negate();
          continue;
        }
      }
      if (value === "+") {
        if (opts.noextglob !== true && peek() === "(" && peek(2) !== "?") {
          extglobOpen("plus", value);
          continue;
        }
        if (prev && prev.value === "(" || opts.regex === false) {
          push({
            type: "plus",
            value,
            output: PLUS_LITERAL
          });
          continue;
        }
        if (prev && (prev.type === "bracket" || prev.type === "paren" || prev.type === "brace") || state.parens > 0) {
          push({
            type: "plus",
            value
          });
          continue;
        }
        push({
          type: "plus",
          value: PLUS_LITERAL
        });
        continue;
      }
      if (value === "@") {
        if (opts.noextglob !== true && peek() === "(" && peek(2) !== "?") {
          push({
            type: "at",
            extglob: true,
            value,
            output: ""
          });
          continue;
        }
        push({
          type: "text",
          value
        });
        continue;
      }
      if (value !== "*") {
        if (value === "$" || value === "^") value = `\\${value}`;
        const match = REGEX_NON_SPECIAL_CHARS.exec(remaining());
        if (match) {
          value += match[0];
          state.index += match[0].length;
        }
        push({
          type: "text",
          value
        });
        continue;
      }
      if (prev && (prev.type === "globstar" || prev.star === true)) {
        prev.type = "star";
        prev.star = true;
        prev.value += value;
        prev.output = star;
        state.backtrack = true;
        state.globstar = true;
        consume(value);
        continue;
      }
      let rest = remaining();
      if (opts.noextglob !== true && /^\([^?]/.test(rest)) {
        extglobOpen("star", value);
        continue;
      }
      if (prev.type === "star") {
        if (opts.noglobstar === true) {
          consume(value);
          continue;
        }
        const prior = prev.prev;
        const before = prior.prev;
        const isStart = prior.type === "slash" || prior.type === "bos";
        const afterStar = before && (before.type === "star" || before.type === "globstar");
        if (opts.bash === true && (!isStart || rest[0] && rest[0] !== "/")) {
          push({
            type: "star",
            value,
            output: ""
          });
          continue;
        }
        const isBrace = state.braces > 0 && (prior.type === "comma" || prior.type === "brace");
        const isExtglob = extglobs.length && (prior.type === "pipe" || prior.type === "paren");
        if (!isStart && prior.type !== "paren" && !isBrace && !isExtglob) {
          push({
            type: "star",
            value,
            output: ""
          });
          continue;
        }
        while (rest.slice(0, 3) === "/**") {
          const after = input[state.index + 4];
          if (after && after !== "/") break;
          rest = rest.slice(3);
          consume("/**", 3);
        }
        const isEnd = eos() || state.parens > 0 && rest === ")".repeat(state.parens) && !extglobs.some((extglob) => extglob.type === "negate");
        if (prior.type === "bos" && eos()) {
          prev.type = "globstar";
          prev.value += value;
          prev.output = globstar(opts);
          state.output = prev.output;
          state.globstar = true;
          consume(value);
          continue;
        }
        if (prior.type === "slash" && prior.prev.type !== "bos" && !afterStar && isEnd) {
          state.output = state.output.slice(0, -(prior.output + prev.output).length);
          prior.output = `(?:${prior.output}`;
          prev.type = "globstar";
          prev.output = globstar(opts) + (opts.strictSlashes ? ")" : "|$)");
          prev.value += value;
          state.globstar = true;
          state.output += prior.output + prev.output;
          consume(value);
          continue;
        }
        if (prior.type === "slash" && prior.prev.type !== "bos" && rest[0] === "/") {
          const end = rest[1] !== void 0 ? "|$" : "";
          state.output = state.output.slice(0, -(prior.output + prev.output).length);
          prior.output = `(?:${prior.output}`;
          prev.type = "globstar";
          prev.output = `${globstar(opts)}${SLASH_LITERAL}|${SLASH_LITERAL}${end})`;
          prev.value += value;
          state.output += prior.output + prev.output;
          state.globstar = true;
          consume(value + advance());
          push({
            type: "slash",
            value: "/",
            output: ""
          });
          continue;
        }
        if (prior.type === "bos" && rest[0] === "/") {
          prev.type = "globstar";
          prev.value += value;
          prev.output = `(?:^|${SLASH_LITERAL}|${globstar(opts)}${SLASH_LITERAL})`;
          state.output = prev.output;
          state.globstar = true;
          consume(value + advance());
          push({
            type: "slash",
            value: "/",
            output: ""
          });
          continue;
        }
        state.output = state.output.slice(0, -prev.output.length);
        prev.type = "globstar";
        prev.output = globstar(opts);
        prev.value += value;
        state.output += prev.output;
        state.globstar = true;
        consume(value);
        continue;
      }
      const token = {
        type: "star",
        value,
        output: star
      };
      if (opts.bash === true) {
        token.output = ".*?";
        if (prev.type === "bos" || prev.type === "slash") token.output = nodot + token.output;
        push(token);
        continue;
      }
      if (prev && (prev.type === "bracket" || prev.type === "paren") && opts.regex === true) {
        token.output = value;
        push(token);
        continue;
      }
      if (state.index === state.start || prev.type === "slash" || prev.type === "dot") {
        if (prev.type === "dot") {
          state.output += NO_DOT_SLASH;
          prev.output += NO_DOT_SLASH;
        } else if (opts.dot === true) {
          state.output += NO_DOTS_SLASH;
          prev.output += NO_DOTS_SLASH;
        } else {
          state.output += nodot;
          prev.output += nodot;
        }
        if (peek() !== "*") {
          state.output += ONE_CHAR;
          prev.output += ONE_CHAR;
        }
      }
      push(token);
    }
    while (state.brackets > 0) {
      if (opts.strictBrackets === true) throw new SyntaxError(syntaxError("closing", "]"));
      state.output = utils.escapeLast(state.output, "[");
      decrement("brackets");
    }
    while (state.parens > 0) {
      if (opts.strictBrackets === true) throw new SyntaxError(syntaxError("closing", ")"));
      state.output = utils.escapeLast(state.output, "(");
      decrement("parens");
    }
    while (state.braces > 0) {
      if (opts.strictBrackets === true) throw new SyntaxError(syntaxError("closing", "}"));
      state.output = utils.escapeLast(state.output, "{");
      decrement("braces");
    }
    if (opts.strictSlashes !== true && (prev.type === "star" || prev.type === "bracket")) push({
      type: "maybe_slash",
      value: "",
      output: `${SLASH_LITERAL}?`
    });
    if (state.backtrack === true) {
      state.output = "";
      for (const token of state.tokens) {
        state.output += token.output != null ? token.output : token.value;
        if (token.suffix) state.output += token.suffix;
      }
    }
    return state;
  };
  parse2.fastpaths = (input, options) => {
    const opts = { ...options };
    const max = typeof opts.maxLength === "number" ? Math.min(MAX_LENGTH, opts.maxLength) : MAX_LENGTH;
    const len = input.length;
    if (len > max) throw new SyntaxError(`Input length: ${len}, exceeds maximum allowed length: ${max}`);
    input = REPLACEMENTS[input] || input;
    const { DOT_LITERAL, SLASH_LITERAL, ONE_CHAR, DOTS_SLASH, NO_DOT, NO_DOTS, NO_DOTS_SLASH, STAR, START_ANCHOR } = constants.globChars(opts.windows);
    const nodot = opts.dot ? NO_DOTS : NO_DOT;
    const slashDot = opts.dot ? NO_DOTS_SLASH : NO_DOT;
    const capture = opts.capture ? "" : "?:";
    const state = {
      negated: false,
      prefix: ""
    };
    let star = opts.bash === true ? ".*?" : STAR;
    if (opts.capture) star = `(${star})`;
    const globstar = (opts2) => {
      if (opts2.noglobstar === true) return star;
      return `(${capture}(?:(?!${START_ANCHOR}${opts2.dot ? DOTS_SLASH : DOT_LITERAL}).)*?)`;
    };
    const create = (str) => {
      switch (str) {
        case "*":
          return `${nodot}${ONE_CHAR}${star}`;
        case ".*":
          return `${DOT_LITERAL}${ONE_CHAR}${star}`;
        case "*.*":
          return `${nodot}${star}${DOT_LITERAL}${ONE_CHAR}${star}`;
        case "*/*":
          return `${nodot}${star}${SLASH_LITERAL}${ONE_CHAR}${slashDot}${star}`;
        case "**":
          return nodot + globstar(opts);
        case "**/*":
          return `(?:${nodot}${globstar(opts)}${SLASH_LITERAL})?${slashDot}${ONE_CHAR}${star}`;
        case "**/*.*":
          return `(?:${nodot}${globstar(opts)}${SLASH_LITERAL})?${slashDot}${star}${DOT_LITERAL}${ONE_CHAR}${star}`;
        case "**/.*":
          return `(?:${nodot}${globstar(opts)}${SLASH_LITERAL})?${DOT_LITERAL}${ONE_CHAR}${star}`;
        default: {
          const match = /^(.*?)\.(\w+)$/.exec(str);
          if (!match) return;
          const source2 = create(match[1]);
          if (!source2) return;
          return source2 + DOT_LITERAL + match[2];
        }
      }
    };
    let source = create(utils.removePrefix(input, state));
    if (source && opts.strictSlashes !== true) source += `${SLASH_LITERAL}?`;
    return source;
  };
  module.exports = parse2;
}));
var require_picomatch$1 = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  var scan = require_scan();
  var parse2 = require_parse();
  var utils = require_utils();
  var constants = require_constants();
  var isObject = (val) => val && typeof val === "object" && !Array.isArray(val);
  var picomatch = (glob, options, returnState = false) => {
    if (Array.isArray(glob)) {
      const fns = glob.map((input) => picomatch(input, options, returnState));
      const arrayMatcher = (str) => {
        for (const isMatch of fns) {
          const state2 = isMatch(str);
          if (state2) return state2;
        }
        return false;
      };
      return arrayMatcher;
    }
    const isState = isObject(glob) && glob.tokens && glob.input;
    if (glob === "" || typeof glob !== "string" && !isState) throw new TypeError("Expected pattern to be a non-empty string");
    const opts = options || {};
    const posix = opts.windows;
    const regex = isState ? picomatch.compileRe(glob, options) : picomatch.makeRe(glob, options, false, true);
    const state = regex.state;
    delete regex.state;
    let isIgnored = () => false;
    if (opts.ignore) {
      const ignoreOpts = {
        ...options,
        ignore: null,
        onMatch: null,
        onResult: null
      };
      isIgnored = picomatch(opts.ignore, ignoreOpts, returnState);
    }
    const matcher = (input, returnObject = false) => {
      const { isMatch, match, output } = picomatch.test(input, regex, options, {
        glob,
        posix
      });
      const result = {
        glob,
        state,
        regex,
        posix,
        input,
        output,
        match,
        isMatch
      };
      if (typeof opts.onResult === "function") opts.onResult(result);
      if (isMatch === false) {
        result.isMatch = false;
        return returnObject ? result : false;
      }
      if (isIgnored(input)) {
        if (typeof opts.onIgnore === "function") opts.onIgnore(result);
        result.isMatch = false;
        return returnObject ? result : false;
      }
      if (typeof opts.onMatch === "function") opts.onMatch(result);
      return returnObject ? result : true;
    };
    if (returnState) matcher.state = state;
    return matcher;
  };
  picomatch.test = (input, regex, options, { glob, posix } = {}) => {
    if (typeof input !== "string") throw new TypeError("Expected input to be a string");
    if (input === "") return {
      isMatch: false,
      output: ""
    };
    const opts = options || {};
    const format = opts.format || (posix ? utils.toPosixSlashes : null);
    let match = input === glob;
    let output = match && format ? format(input) : input;
    if (match === false) {
      output = format ? format(input) : input;
      match = output === glob;
    }
    if (match === false || opts.capture === true) {
      if (opts.matchBase === true || opts.basename === true) match = picomatch.matchBase(input, regex, options, posix);
      else match = regex.exec(output);
    }
    return {
      isMatch: Boolean(match),
      match,
      output
    };
  };
  picomatch.matchBase = (input, glob, options, posix = options && options.windows) => {
    return (glob instanceof RegExp ? glob : picomatch.makeRe(glob, options)).test(utils.basename(input, { windows: posix }));
  };
  picomatch.isMatch = (str, patterns, options) => picomatch(patterns, options)(str);
  picomatch.parse = (pattern, options) => {
    if (Array.isArray(pattern)) return pattern.map((p4) => picomatch.parse(p4, options));
    return parse2(pattern, {
      ...options,
      fastpaths: false
    });
  };
  picomatch.scan = (input, options) => scan(input, options);
  picomatch.compileRe = (state, options, returnOutput = false, returnState = false) => {
    if (returnOutput === true) return state.output;
    const opts = options || {};
    const prepend = opts.contains ? "" : "^";
    const append = opts.contains ? "" : "$";
    let source = `${prepend}(?:${state.output})${append}`;
    if (state && state.negated === true) source = `^(?!${source}).*$`;
    const regex = picomatch.toRegex(source, options);
    if (returnState === true) regex.state = state;
    return regex;
  };
  picomatch.makeRe = (input, options = {}, returnOutput = false, returnState = false) => {
    if (!input || typeof input !== "string") throw new TypeError("Expected a non-empty string");
    let parsed = {
      negated: false,
      fastpaths: true
    };
    if (options.fastpaths !== false && (input[0] === "." || input[0] === "*")) parsed.output = parse2.fastpaths(input, options);
    if (!parsed.output) parsed = parse2(input, options);
    return picomatch.compileRe(parsed, options, returnOutput, returnState);
  };
  picomatch.toRegex = (source, options) => {
    try {
      const opts = options || {};
      return new RegExp(source, opts.flags || (opts.nocase ? "i" : ""));
    } catch (err) {
      if (options && options.debug === true) throw err;
      return /$^/;
    }
  };
  picomatch.constants = constants;
  module.exports = picomatch;
}));
var import_picomatch = /* @__PURE__ */ __toESM((/* @__PURE__ */ __commonJSMin(((exports, module) => {
  var pico = require_picomatch$1();
  var utils = require_utils();
  function picomatch(glob, options, returnState = false) {
    if (options && (options.windows === null || options.windows === void 0)) options = {
      ...options,
      windows: utils.isWindows()
    };
    return pico(glob, options, returnState);
  }
  Object.assign(picomatch, pico);
  module.exports = picomatch;
})))(), 1);
function ensureArray(thing) {
  if (Array.isArray(thing)) return thing;
  if (thing == null) return [];
  return [thing];
}
function toMatcher(pattern) {
  if (pattern instanceof RegExp) return pattern;
  const normalized = slash(pattern);
  const fn2 = (0, import_picomatch.default)(normalized, { dot: true });
  return { test: (what) => fn2(what) };
}
function createFilter(include, exclude) {
  const includeMatchers = ensureArray(include).map(toMatcher);
  const excludeMatchers = ensureArray(exclude).map(toMatcher);
  if (!includeMatchers.length && !excludeMatchers.length) return (id) => typeof id === "string" && !id.includes("\0");
  return function(id) {
    if (typeof id !== "string") return false;
    if (id.includes("\0")) return false;
    const pathId = slash(id);
    for (const matcher of excludeMatchers) {
      if (matcher instanceof RegExp) matcher.lastIndex = 0;
      if (matcher.test(pathId)) return false;
    }
    for (const matcher of includeMatchers) {
      if (matcher instanceof RegExp) matcher.lastIndex = 0;
      if (matcher.test(pathId)) return true;
    }
    return !includeMatchers.length;
  };
}
var slotName = (str) => str.trim().replace(/[-_]([a-z])/g, (_4, w4) => w4.toUpperCase());
var originalConsoleError;
var consoleFilterRefs = 0;
var filters = /* @__PURE__ */ new WeakMap();
function getFilter(opts) {
  if (!opts) return null;
  let filter = filters.get(opts);
  if (filter === void 0) {
    filter = opts.include || opts.exclude ? createFilter(opts.include, opts.exclude) : null;
    filters.set(opts, filter);
  }
  return filter;
}
async function check(Component$1, props, children, metadata) {
  if (typeof Component$1 !== "function") return false;
  if (Component$1.name === "QwikComponent") return false;
  const componentUrl = metadata?.componentUrl;
  const filter = getFilter(this?.options);
  if (filter && componentUrl && !filter(componentUrl)) return false;
  if (Component$1.prototype != null && typeof Component$1.prototype.render === "function") return C.isPrototypeOf(Component$1);
  useConsoleFilter();
  try {
    const { html } = await renderToStaticMarkup.call(this, Component$1, props, children, void 0);
    if (typeof html !== "string") return false;
    return html === "" ? false : !html.includes("<undefined>");
  } catch {
    return false;
  } finally {
    finishUsingConsoleFilter();
  }
}
function shouldHydrate(metadata) {
  return metadata?.astroStaticSlot ? !!metadata.hydrate : true;
}
async function renderToStaticMarkup(Component, props, { default: children, ...slotted }, metadata) {
  const ctx = getContext(this.result);
  const slots = {};
  for (const [key, value] of Object.entries(slotted)) {
    const name = slotName(key);
    slots[name] = k(StaticHtml, {
      hydrate: shouldHydrate(metadata),
      value,
      name
    });
  }
  let propsMap = restoreSignalsOnProps(ctx, props);
  const newProps = {
    ...props,
    ...slots
  };
  const attrs = {};
  serializeSignals(ctx, props, attrs, propsMap);
  const islandId = incrementIslandId(ctx);
  attrs["data-preact-island-id"] = islandId.toString();
  return {
    attrs,
    html: await A4(withIslandMask(k(Component, newProps, children != null ? k(StaticHtml, {
      hydrate: shouldHydrate(metadata),
      value: children
    }) : children), islandId))
  };
}
function useConsoleFilter() {
  consoleFilterRefs++;
  if (!originalConsoleError) {
    originalConsoleError = console.error;
    try {
      console.error = filteredConsoleError;
    } catch {
    }
  }
}
function finishUsingConsoleFilter() {
  consoleFilterRefs--;
}
function filteredConsoleError(msg, ...rest) {
  if (consoleFilterRefs > 0 && !process.env.ASTRO_INTERNAL_TEST_DISABLE_CONSOLE_FILTER && typeof msg === "string") {
    if (msg.includes("Invalid hook call.") && (msg.includes("https://reactjs.org/link/invalid-hook-call") || msg.includes("https://react.dev/link/invalid-hook-call"))) return;
  }
  originalConsoleError(msg, ...rest);
}
var renderer = {
  name: "@astrojs/preact",
  check,
  renderToStaticMarkup,
  supportsAstroStaticSlot: true
};
var renderers = [Object.assign(Object.assign({
  "name": "@astrojs/preact",
  "clientEntrypoint": "@astrojs/preact/client.js",
  "serverEntrypoint": "@astrojs/preact/server.js"
}, { options: {
  include: void 0,
  exclude: void 0
} }), { ssr: renderer })];
[
  {
    "file": "",
    "links": [],
    "scripts": [],
    "styles": [],
    "routeData": {
      "type": "page",
      "component": "_server-islands.astro",
      "params": ["name"],
      "segments": [[{
        "content": "_server-islands",
        "dynamic": false,
        "spread": false
      }], [{
        "content": "name",
        "dynamic": true,
        "spread": false
      }]],
      "pattern": "^\\/_server-islands\\/([^/]+?)\\/?$",
      "prerender": false,
      "isIndex": false,
      "fallbackRoutes": [],
      "route": "/_server-islands/[name]",
      "origin": "internal",
      "distURL": [],
      "_meta": { "trailingSlash": "ignore" }
    }
  },
  {
    "file": "",
    "links": [],
    "scripts": [],
    "styles": [],
    "routeData": {
      "route": "/_image",
      "component": "node_modules/.pnpm/astro@7.5.2_jiti@2.7.0_yaml@2.9.1/node_modules/astro/dist/assets/endpoint/generic.js",
      "params": [],
      "pathname": "/_image",
      "pattern": "^\\/_image\\/?$",
      "segments": [[{
        "content": "_image",
        "dynamic": false,
        "spread": false
      }]],
      "type": "endpoint",
      "prerender": false,
      "fallbackRoutes": [],
      "distURL": [],
      "isIndex": false,
      "origin": "internal",
      "_meta": { "trailingSlash": "ignore" }
    }
  },
  {
    "file": "",
    "links": [],
    "scripts": [],
    "styles": [],
    "routeData": {
      "route": "/404",
      "isIndex": false,
      "type": "page",
      "pattern": "^\\/404\\/?$",
      "segments": [[{
        "content": "404",
        "dynamic": false,
        "spread": false
      }]],
      "params": [],
      "component": "src/pages/404.astro",
      "pathname": "/404",
      "prerender": false,
      "fallbackRoutes": [],
      "distURL": [],
      "origin": "project",
      "_meta": { "trailingSlash": "ignore" }
    }
  },
  {
    "file": "",
    "links": [],
    "scripts": [],
    "styles": [],
    "routeData": {
      "route": "/about",
      "isIndex": false,
      "type": "page",
      "pattern": "^\\/about\\/?$",
      "segments": [[{
        "content": "about",
        "dynamic": false,
        "spread": false
      }]],
      "params": [],
      "component": "src/pages/about.astro",
      "pathname": "/about",
      "prerender": false,
      "fallbackRoutes": [],
      "distURL": [],
      "origin": "project",
      "_meta": { "trailingSlash": "ignore" }
    }
  },
  {
    "file": "",
    "links": [],
    "scripts": [],
    "styles": [],
    "routeData": {
      "route": "/delay/overview",
      "isIndex": false,
      "type": "page",
      "pattern": "^\\/delay\\/overview\\/?$",
      "segments": [[{
        "content": "delay",
        "dynamic": false,
        "spread": false
      }], [{
        "content": "overview",
        "dynamic": false,
        "spread": false
      }]],
      "params": [],
      "component": "src/pages/delay/overview.astro",
      "pathname": "/delay/overview",
      "prerender": false,
      "fallbackRoutes": [],
      "distURL": [],
      "origin": "project",
      "_meta": { "trailingSlash": "ignore" }
    }
  },
  {
    "file": "",
    "links": [],
    "scripts": [],
    "styles": [],
    "routeData": {
      "route": "/delay",
      "isIndex": false,
      "type": "page",
      "pattern": "^\\/delay\\/?$",
      "segments": [[{
        "content": "delay",
        "dynamic": false,
        "spread": false
      }]],
      "params": [],
      "component": "src/pages/delay.astro",
      "pathname": "/delay",
      "prerender": false,
      "fallbackRoutes": [],
      "distURL": [],
      "origin": "project",
      "_meta": { "trailingSlash": "ignore" }
    }
  },
  {
    "file": "",
    "links": [],
    "scripts": [],
    "styles": [],
    "routeData": {
      "route": "/graph/[...type]",
      "isIndex": false,
      "type": "page",
      "pattern": "^\\/graph(?:\\/(.*?))?\\/?$",
      "segments": [[{
        "content": "graph",
        "dynamic": false,
        "spread": false
      }], [{
        "content": "...type",
        "dynamic": true,
        "spread": true
      }]],
      "params": ["...type"],
      "component": "src/pages/graph/[...type].astro",
      "prerender": false,
      "fallbackRoutes": [],
      "distURL": [],
      "origin": "project",
      "_meta": { "trailingSlash": "ignore" }
    }
  },
  {
    "file": "",
    "links": [],
    "scripts": [],
    "styles": [],
    "routeData": {
      "route": "/job/[...internalJobName]",
      "isIndex": false,
      "type": "page",
      "pattern": "^\\/job(?:\\/(.*?))?\\/?$",
      "segments": [[{
        "content": "job",
        "dynamic": false,
        "spread": false
      }], [{
        "content": "...internalJobName",
        "dynamic": true,
        "spread": true
      }]],
      "params": ["...internalJobName"],
      "component": "src/pages/job/[...internalJobName].astro",
      "prerender": false,
      "fallbackRoutes": [],
      "distURL": [],
      "origin": "project",
      "_meta": { "trailingSlash": "ignore" }
    }
  },
  {
    "file": "",
    "links": [],
    "scripts": [],
    "styles": [],
    "routeData": {
      "route": "/llms-full.txt",
      "isIndex": false,
      "type": "endpoint",
      "pattern": "^\\/llms-full\\.txt$",
      "segments": [[{
        "content": "llms-full.txt",
        "dynamic": false,
        "spread": false
      }]],
      "params": [],
      "component": "src/pages/llms-full.txt.ts",
      "pathname": "/llms-full.txt",
      "prerender": false,
      "fallbackRoutes": [],
      "distURL": [],
      "origin": "project",
      "_meta": { "trailingSlash": "ignore" }
    }
  },
  {
    "file": "",
    "links": [],
    "scripts": [],
    "styles": [],
    "routeData": {
      "route": "/llms.txt",
      "isIndex": false,
      "type": "endpoint",
      "pattern": "^\\/llms\\.txt$",
      "segments": [[{
        "content": "llms.txt",
        "dynamic": false,
        "spread": false
      }]],
      "params": [],
      "component": "src/pages/llms.txt.ts",
      "pathname": "/llms.txt",
      "prerender": false,
      "fallbackRoutes": [],
      "distURL": [],
      "origin": "project",
      "_meta": { "trailingSlash": "ignore" }
    }
  },
  {
    "file": "",
    "links": [],
    "scripts": [],
    "styles": [],
    "routeData": {
      "route": "/locations",
      "isIndex": false,
      "type": "page",
      "pattern": "^\\/locations\\/?$",
      "segments": [[{
        "content": "locations",
        "dynamic": false,
        "spread": false
      }]],
      "params": [],
      "component": "src/pages/locations.astro",
      "pathname": "/locations",
      "prerender": false,
      "fallbackRoutes": [],
      "distURL": [],
      "origin": "project",
      "_meta": { "trailingSlash": "ignore" }
    }
  },
  {
    "file": "",
    "links": [],
    "scripts": [],
    "styles": [],
    "routeData": {
      "route": "/new-test",
      "isIndex": false,
      "type": "page",
      "pattern": "^\\/new-test\\/?$",
      "segments": [[{
        "content": "new-test",
        "dynamic": false,
        "spread": false
      }]],
      "params": [],
      "component": "src/pages/new-test.astro",
      "pathname": "/new-test",
      "prerender": false,
      "fallbackRoutes": [],
      "distURL": [],
      "origin": "project",
      "_meta": { "trailingSlash": "ignore" }
    }
  },
  {
    "file": "",
    "links": [],
    "scripts": [],
    "styles": [],
    "routeData": {
      "route": "/perf",
      "isIndex": false,
      "type": "page",
      "pattern": "^\\/perf\\/?$",
      "segments": [[{
        "content": "perf",
        "dynamic": false,
        "spread": false
      }]],
      "params": [],
      "component": "src/pages/perf.astro",
      "pathname": "/perf",
      "prerender": false,
      "fallbackRoutes": [],
      "distURL": [],
      "origin": "project",
      "_meta": { "trailingSlash": "ignore" }
    }
  },
  {
    "file": "",
    "links": [],
    "scripts": [],
    "styles": [],
    "routeData": {
      "route": "/perf/[...internalJobName]",
      "isIndex": false,
      "type": "page",
      "pattern": "^\\/perf(?:\\/(.*?))?\\/?$",
      "segments": [[{
        "content": "perf",
        "dynamic": false,
        "spread": false
      }], [{
        "content": "...internalJobName",
        "dynamic": true,
        "spread": true
      }]],
      "params": ["...internalJobName"],
      "component": "src/pages/perf/[...internalJobName].astro",
      "prerender": false,
      "fallbackRoutes": [],
      "distURL": [],
      "origin": "project",
      "_meta": { "trailingSlash": "ignore" }
    }
  },
  {
    "file": "",
    "links": [],
    "scripts": [],
    "styles": [],
    "routeData": {
      "route": "/robots.txt",
      "isIndex": false,
      "type": "endpoint",
      "pattern": "^\\/robots\\.txt$",
      "segments": [[{
        "content": "robots.txt",
        "dynamic": false,
        "spread": false
      }]],
      "params": [],
      "component": "src/pages/robots.txt.ts",
      "pathname": "/robots.txt",
      "prerender": false,
      "fallbackRoutes": [],
      "distURL": [],
      "origin": "project",
      "_meta": { "trailingSlash": "ignore" }
    }
  },
  {
    "file": "",
    "links": [],
    "scripts": [],
    "styles": [],
    "routeData": {
      "route": "/sitemap-jobs.xml",
      "isIndex": false,
      "type": "endpoint",
      "pattern": "^\\/sitemap-jobs\\.xml$",
      "segments": [[{
        "content": "sitemap-jobs.xml",
        "dynamic": false,
        "spread": false
      }]],
      "params": [],
      "component": "src/pages/sitemap-jobs.xml.ts",
      "pathname": "/sitemap-jobs.xml",
      "prerender": false,
      "fallbackRoutes": [],
      "distURL": [],
      "origin": "project",
      "_meta": { "trailingSlash": "ignore" }
    }
  },
  {
    "file": "",
    "links": [],
    "scripts": [],
    "styles": [],
    "routeData": {
      "route": "/sitemap-pages.xml",
      "isIndex": false,
      "type": "endpoint",
      "pattern": "^\\/sitemap-pages\\.xml$",
      "segments": [[{
        "content": "sitemap-pages.xml",
        "dynamic": false,
        "spread": false
      }]],
      "params": [],
      "component": "src/pages/sitemap-pages.xml.ts",
      "pathname": "/sitemap-pages.xml",
      "prerender": false,
      "fallbackRoutes": [],
      "distURL": [],
      "origin": "project",
      "_meta": { "trailingSlash": "ignore" }
    }
  },
  {
    "file": "",
    "links": [],
    "scripts": [],
    "styles": [],
    "routeData": {
      "route": "/sitemap.xml",
      "isIndex": false,
      "type": "endpoint",
      "pattern": "^\\/sitemap\\.xml$",
      "segments": [[{
        "content": "sitemap.xml",
        "dynamic": false,
        "spread": false
      }]],
      "params": [],
      "component": "src/pages/sitemap.xml.ts",
      "pathname": "/sitemap.xml",
      "prerender": false,
      "fallbackRoutes": [],
      "distURL": [],
      "origin": "project",
      "_meta": { "trailingSlash": "ignore" }
    }
  },
  {
    "file": "",
    "links": [],
    "scripts": [],
    "styles": [],
    "routeData": {
      "route": "/status",
      "isIndex": false,
      "type": "page",
      "pattern": "^\\/status\\/?$",
      "segments": [[{
        "content": "status",
        "dynamic": false,
        "spread": false
      }]],
      "params": [],
      "component": "src/pages/status.astro",
      "pathname": "/status",
      "prerender": false,
      "fallbackRoutes": [],
      "distURL": [],
      "origin": "project",
      "_meta": { "trailingSlash": "ignore" }
    }
  },
  {
    "file": "",
    "links": [],
    "scripts": [],
    "styles": [],
    "routeData": {
      "route": "/",
      "isIndex": true,
      "type": "page",
      "pattern": "^\\/$",
      "segments": [],
      "params": [],
      "component": "src/pages/index.astro",
      "pathname": "/",
      "prerender": false,
      "fallbackRoutes": [],
      "distURL": [],
      "origin": "project",
      "_meta": { "trailingSlash": "ignore" }
    }
  }
].map(deserializeRouteInfo);
var _page0 = () => Promise.resolve().then(() => (init_generic_CnatBmbx(), generic_CnatBmbx_exports)).then((n3) => n3.t);
var _page1 = () => Promise.resolve().then(() => (init_YJmf68_g(), YJmf68_g_exports));
var _page2 = () => Promise.resolve().then(() => (init_about_4zVhfaYw(), about_4zVhfaYw_exports));
var _page3 = () => Promise.resolve().then(() => (init_overview_BCB6UpgB(), overview_BCB6UpgB_exports));
var _page4 = () => Promise.resolve().then(() => (init_delay_vUK5eSuT(), delay_vUK5eSuT_exports));
var _page5 = () => Promise.resolve().then(() => (init_D1IfvZ91(), D1IfvZ91_exports));
var _page6 = () => Promise.resolve().then(() => (init_BLzHq8bZ(), BLzHq8bZ_exports));
var _page7 = () => Promise.resolve().then(() => (init_llms_full_J2R8lfl(), llms_full_J2R8lfl_exports));
var _page8 = () => Promise.resolve().then(() => (init_llms_BK2GYA3W(), llms_BK2GYA3W_exports));
var _page9 = () => Promise.resolve().then(() => (init_locations_CpIPTFo2(), locations_CpIPTFo2_exports));
var _page10 = () => Promise.resolve().then(() => (init_new_test_CtvbV949(), new_test_CtvbV949_exports));
var _page11 = () => Promise.resolve().then(() => (init_perf_CdrA5ejO(), perf_CdrA5ejO_exports));
var _page12 = () => Promise.resolve().then(() => (init_ClLk6AE5(), ClLk6AE5_exports));
var _page13 = () => Promise.resolve().then(() => (init_robots_9HxPWoW8(), robots_9HxPWoW8_exports));
var _page14 = () => Promise.resolve().then(() => (init_sitemap_jobs_BOj6fAt4(), sitemap_jobs_BOj6fAt4_exports));
var _page15 = () => Promise.resolve().then(() => (init_sitemap_pages_axTxcGcX(), sitemap_pages_axTxcGcX_exports));
var _page16 = () => Promise.resolve().then(() => (init_sitemap_ByEYa3Of(), sitemap_ByEYa3Of_exports));
var _page17 = () => Promise.resolve().then(() => (init_status_B_JlfSxV(), status_B_JlfSxV_exports));
var _page18 = () => Promise.resolve().then(() => (init_index_BvfEGEGb(), index_BvfEGEGb_exports));
var pageMap = /* @__PURE__ */ new Map([
  ["node_modules/.pnpm/astro@7.5.2_jiti@2.7.0_yaml@2.9.1/node_modules/astro/dist/assets/endpoint/generic.js", _page0],
  ["src/pages/404.astro", _page1],
  ["src/pages/about.astro", _page2],
  ["src/pages/delay/overview.astro", _page3],
  ["src/pages/delay.astro", _page4],
  ["src/pages/graph/[...type].astro", _page5],
  ["src/pages/job/[...internalJobName].astro", _page6],
  ["src/pages/llms-full.txt.ts", _page7],
  ["src/pages/llms.txt.ts", _page8],
  ["src/pages/locations.astro", _page9],
  ["src/pages/new-test.astro", _page10],
  ["src/pages/perf.astro", _page11],
  ["src/pages/perf/[...internalJobName].astro", _page12],
  ["src/pages/robots.txt.ts", _page13],
  ["src/pages/sitemap-jobs.xml.ts", _page14],
  ["src/pages/sitemap-pages.xml.ts", _page15],
  ["src/pages/sitemap.xml.ts", _page16],
  ["src/pages/status.astro", _page17],
  ["src/pages/index.astro", _page18]
]);
var _manifest = deserializeManifest({ "rootDir": "../../", "cacheDir": "../../node_modules/.astro/", "outDir": "../", "srcDir": "../../src/", "publicDir": "../../public/", "buildClientDir": "../client/", "buildServerDir": "./", "adapterName": "@deno/astro-adapter", "assetsDir": "_astro", "routes": [{ "file": "", "links": [], "scripts": [], "styles": [], "routeData": { "type": "page", "component": "_server-islands.astro", "params": ["name"], "segments": [[{ "content": "_server-islands", "dynamic": false, "spread": false }], [{ "content": "name", "dynamic": true, "spread": false }]], "pattern": "^\\/_server-islands\\/([^/]+?)\\/?$", "prerender": false, "isIndex": false, "fallbackRoutes": [], "route": "/_server-islands/[name]", "origin": "internal", "distURL": [], "_meta": { "trailingSlash": "ignore" } } }, { "file": "", "links": [], "scripts": [{ "type": "external", "value": "_astro/page.DAczVPFL.js" }], "styles": [], "routeData": { "route": "/_image", "component": "node_modules/.pnpm/astro@7.5.2_jiti@2.7.0_yaml@2.9.1/node_modules/astro/dist/assets/endpoint/generic.js", "params": [], "pathname": "/_image", "pattern": "^\\/_image\\/?$", "segments": [[{ "content": "_image", "dynamic": false, "spread": false }]], "type": "endpoint", "prerender": false, "fallbackRoutes": [], "distURL": [], "isIndex": false, "origin": "internal", "_meta": { "trailingSlash": "ignore" } } }, { "file": "", "links": [], "scripts": [{ "type": "external", "value": "_astro/page.DAczVPFL.js" }], "styles": [{ "type": "inline", "content": ".hero[data-astro-cid-ge2uvauf]{font-size:var(--fs-lg);text-align:center}.title[data-astro-cid-ge2uvauf],.tagline[data-astro-cid-ge2uvauf]{margin-inline:auto}.title[data-astro-cid-ge2uvauf]{font-size:var(--fs-3xl);color:var(--gray-0)}@media (width>=50em){.hero[data-astro-cid-ge2uvauf]{font-size:var(--fs-xl)}.start[data-astro-cid-ge2uvauf]{text-align:start}.start[data-astro-cid-ge2uvauf] .title[data-astro-cid-ge2uvauf],.start[data-astro-cid-ge2uvauf] .tagline[data-astro-cid-ge2uvauf]{margin-inline:unset}.title[data-astro-cid-ge2uvauf]{font-size:var(--fs-5xl)}}\n" }, { "type": "external", "src": "_astro/BaseLayout.Db21bJ19.css" }], "routeData": { "route": "/404", "isIndex": false, "type": "page", "pattern": "^\\/404\\/?$", "segments": [[{ "content": "404", "dynamic": false, "spread": false }]], "params": [], "component": "src/pages/404.astro", "pathname": "/404", "prerender": false, "fallbackRoutes": [], "distURL": [], "origin": "project", "_meta": { "trailingSlash": "ignore" } } }, { "file": "", "links": [], "scripts": [{ "type": "external", "value": "_astro/page.DAczVPFL.js" }], "styles": [{ "type": "external", "src": "_astro/BaseLayout.Db21bJ19.css" }, { "type": "inline", "content": ".hero[data-astro-cid-ge2uvauf]{font-size:var(--fs-lg);text-align:center}.title[data-astro-cid-ge2uvauf],.tagline[data-astro-cid-ge2uvauf]{margin-inline:auto}.title[data-astro-cid-ge2uvauf]{font-size:var(--fs-3xl);color:var(--gray-0)}@media (width>=50em){.hero[data-astro-cid-ge2uvauf]{font-size:var(--fs-xl)}.start[data-astro-cid-ge2uvauf]{text-align:start}.start[data-astro-cid-ge2uvauf] .title[data-astro-cid-ge2uvauf],.start[data-astro-cid-ge2uvauf] .tagline[data-astro-cid-ge2uvauf]{margin-inline:unset}.title[data-astro-cid-ge2uvauf]{font-size:var(--fs-5xl)}}\n.about[data-astro-cid-ta2fbyqs]{flex-direction:column;gap:3.5rem;display:flex}img[data-astro-cid-ta2fbyqs]{box-shadow:var(--elevation-md);border-radius:1.5rem;margin-top:1.5rem}section[data-astro-cid-ta2fbyqs]{color:var(--gray-200);flex-direction:column;gap:.5rem;display:flex}.section-title[data-astro-cid-ta2fbyqs]{font-size:var(--fs-xl);color:var(--gray-0);grid-column-start:1}.content[data-astro-cid-ta2fbyqs]{grid-column:2/4}.content[data-astro-cid-ta2fbyqs] a{text-underline-offset:.25em;transition:text-decoration-color var(--theme-transition);text-decoration:underline 1px #0000}.content[data-astro-cid-ta2fbyqs] a:hover,.content[data-astro-cid-ta2fbyqs] a:focus{text-decoration-color:currentColor}@media (width>=50em){.about[data-astro-cid-ta2fbyqs]{grid-template-columns:1fr 60% 1fr;display:grid}.about[data-astro-cid-ta2fbyqs]>:first-child{grid-column-start:2}section[data-astro-cid-ta2fbyqs]{font-size:var(--fs-lg);display:contents}}\n" }], "routeData": { "route": "/about", "isIndex": false, "type": "page", "pattern": "^\\/about\\/?$", "segments": [[{ "content": "about", "dynamic": false, "spread": false }]], "params": [], "component": "src/pages/about.astro", "pathname": "/about", "prerender": false, "fallbackRoutes": [], "distURL": [], "origin": "project", "_meta": { "trailingSlash": "ignore" } } }, { "file": "", "links": [], "scripts": [{ "type": "external", "value": "_astro/page.DAczVPFL.js" }], "styles": [{ "type": "inline", "content": ".hero[data-astro-cid-ge2uvauf]{font-size:var(--fs-lg);text-align:center}.title[data-astro-cid-ge2uvauf],.tagline[data-astro-cid-ge2uvauf]{margin-inline:auto}.title[data-astro-cid-ge2uvauf]{font-size:var(--fs-3xl);color:var(--gray-0)}@media (width>=50em){.hero[data-astro-cid-ge2uvauf]{font-size:var(--fs-xl)}.start[data-astro-cid-ge2uvauf]{text-align:start}.start[data-astro-cid-ge2uvauf] .title[data-astro-cid-ge2uvauf],.start[data-astro-cid-ge2uvauf] .tagline[data-astro-cid-ge2uvauf]{margin-inline:unset}.title[data-astro-cid-ge2uvauf]{font-size:var(--fs-5xl)}}\n" }, { "type": "external", "src": "_astro/BaseLayout.Db21bJ19.css" }], "routeData": { "route": "/delay/overview", "isIndex": false, "type": "page", "pattern": "^\\/delay\\/overview\\/?$", "segments": [[{ "content": "delay", "dynamic": false, "spread": false }], [{ "content": "overview", "dynamic": false, "spread": false }]], "params": [], "component": "src/pages/delay/overview.astro", "pathname": "/delay/overview", "prerender": false, "fallbackRoutes": [], "distURL": [], "origin": "project", "_meta": { "trailingSlash": "ignore" } } }, { "file": "", "links": [], "scripts": [{ "type": "external", "value": "_astro/page.DAczVPFL.js" }], "styles": [{ "type": "external", "src": "_astro/BaseLayout.Db21bJ19.css" }, { "type": "inline", "content": ".hero[data-astro-cid-ge2uvauf]{font-size:var(--fs-lg);text-align:center}.title[data-astro-cid-ge2uvauf],.tagline[data-astro-cid-ge2uvauf]{margin-inline:auto}.title[data-astro-cid-ge2uvauf]{font-size:var(--fs-3xl);color:var(--gray-0)}@media (width>=50em){.hero[data-astro-cid-ge2uvauf]{font-size:var(--fs-xl)}.start[data-astro-cid-ge2uvauf]{text-align:start}.start[data-astro-cid-ge2uvauf] .title[data-astro-cid-ge2uvauf],.start[data-astro-cid-ge2uvauf] .tagline[data-astro-cid-ge2uvauf]{margin-inline:unset}.title[data-astro-cid-ge2uvauf]{font-size:var(--fs-5xl)}}\n.card[data-astro-cid-mxodym6o]{background:var(--gradient-subtle);border:1px solid var(--gray-800);height:11rem;box-shadow:var(--elevation-sm);font-family:var(--font-brand);font-size:var(--fs-lg);transition:box-shadow var(--theme-transition);border-radius:.75rem;grid-template:auto 1fr/auto 1fr;font-weight:500;text-decoration:none;display:grid;overflow:hidden}.card[data-astro-cid-mxodym6o]:hover{box-shadow:var(--elevation-md)}.title[data-astro-cid-mxodym6o]{z-index:1;background:var(--gray-999);color:var(--gray-200);border-radius:.375rem;grid-area:1/1/2/2;margin:.5rem;padding:.5rem 1rem}img[data-astro-cid-mxodym6o]{object-fit:cover;grid-area:1/1/3/3;width:100%;height:100%}@media (width>=50em){.card[data-astro-cid-mxodym6o]{border-radius:1.5rem;height:22rem}.title[data-astro-cid-mxodym6o]{border-radius:.9375rem}}.grid[data-astro-cid-yvqpge4l]{grid-auto-rows:1fr;gap:1rem;padding:0;list-style:none;display:grid}.grid[data-astro-cid-yvqpge4l].small{grid-template-columns:1fr 1fr;gap:1.5rem}.grid[data-astro-cid-yvqpge4l].small>:last-child:nth-child(odd){grid-column:1/3}@media (width>=75em){.grid[data-astro-cid-yvqpge4l]{grid-template-columns:1fr 1fr 1fr;gap:4rem}.grid[data-astro-cid-yvqpge4l].offset{--row-offset:7.5rem;padding-bottom:var(--row-offset)}.grid[data-astro-cid-yvqpge4l].offset>:nth-child(odd){transform:translateY(var(--row-offset))}.grid[data-astro-cid-yvqpge4l].offset>:last-child:nth-child(odd){grid-column:2/3;transform:none}.grid[data-astro-cid-yvqpge4l].small{flex-wrap:wrap;justify-content:center;gap:2rem;display:flex}.grid[data-astro-cid-yvqpge4l].small>*{flex-basis:20rem}}\n.category-section[data-astro-cid-yipa6tc6]{margin-block:0}.category-section[data-astro-cid-yipa6tc6][open]>summary[data-astro-cid-yipa6tc6] .chevron[data-astro-cid-yipa6tc6]{transform:rotate(180deg)}.category-section[data-astro-cid-yipa6tc6]>summary[data-astro-cid-yipa6tc6]{list-style:none}.category-section[data-astro-cid-yipa6tc6]>summary[data-astro-cid-yipa6tc6]::-webkit-details-marker{display:none}\n" }], "routeData": { "route": "/delay", "isIndex": false, "type": "page", "pattern": "^\\/delay\\/?$", "segments": [[{ "content": "delay", "dynamic": false, "spread": false }]], "params": [], "component": "src/pages/delay.astro", "pathname": "/delay", "prerender": false, "fallbackRoutes": [], "distURL": [], "origin": "project", "_meta": { "trailingSlash": "ignore" } } }, { "file": "", "links": [], "scripts": [{ "type": "external", "value": "_astro/page.DAczVPFL.js" }], "styles": [], "routeData": { "route": "/graph/[...type]", "isIndex": false, "type": "page", "pattern": "^\\/graph(?:\\/(.*?))?\\/?$", "segments": [[{ "content": "graph", "dynamic": false, "spread": false }], [{ "content": "...type", "dynamic": true, "spread": true }]], "params": ["...type"], "component": "src/pages/graph/[...type].astro", "prerender": false, "fallbackRoutes": [], "distURL": [], "origin": "project", "_meta": { "trailingSlash": "ignore" } } }, { "file": "", "links": [], "scripts": [{ "type": "external", "value": "_astro/page.DAczVPFL.js" }], "styles": [{ "type": "external", "src": "_astro/BaseLayout.Db21bJ19.css" }, { "type": "inline", "content": ".hero[data-astro-cid-ge2uvauf]{font-size:var(--fs-lg);text-align:center}.title[data-astro-cid-ge2uvauf],.tagline[data-astro-cid-ge2uvauf]{margin-inline:auto}.title[data-astro-cid-ge2uvauf]{font-size:var(--fs-3xl);color:var(--gray-0)}@media (width>=50em){.hero[data-astro-cid-ge2uvauf]{font-size:var(--fs-xl)}.start[data-astro-cid-ge2uvauf]{text-align:start}.start[data-astro-cid-ge2uvauf] .title[data-astro-cid-ge2uvauf],.start[data-astro-cid-ge2uvauf] .tagline[data-astro-cid-ge2uvauf]{margin-inline:unset}.title[data-astro-cid-ge2uvauf]{font-size:var(--fs-5xl)}}\n.back-link[data-astro-cid-wi6vdr2w]{display:none}@media (width>=50em){.back-link[data-astro-cid-wi6vdr2w]{align-self:flex-start;display:block}}\n" }], "routeData": { "route": "/job/[...internalJobName]", "isIndex": false, "type": "page", "pattern": "^\\/job(?:\\/(.*?))?\\/?$", "segments": [[{ "content": "job", "dynamic": false, "spread": false }], [{ "content": "...internalJobName", "dynamic": true, "spread": true }]], "params": ["...internalJobName"], "component": "src/pages/job/[...internalJobName].astro", "prerender": false, "fallbackRoutes": [], "distURL": [], "origin": "project", "_meta": { "trailingSlash": "ignore" } } }, { "file": "", "links": [], "scripts": [{ "type": "external", "value": "_astro/page.DAczVPFL.js" }], "styles": [], "routeData": { "route": "/llms-full.txt", "isIndex": false, "type": "endpoint", "pattern": "^\\/llms-full\\.txt$", "segments": [[{ "content": "llms-full.txt", "dynamic": false, "spread": false }]], "params": [], "component": "src/pages/llms-full.txt.ts", "pathname": "/llms-full.txt", "prerender": false, "fallbackRoutes": [], "distURL": [], "origin": "project", "_meta": { "trailingSlash": "ignore" } } }, { "file": "", "links": [], "scripts": [{ "type": "external", "value": "_astro/page.DAczVPFL.js" }], "styles": [], "routeData": { "route": "/llms.txt", "isIndex": false, "type": "endpoint", "pattern": "^\\/llms\\.txt$", "segments": [[{ "content": "llms.txt", "dynamic": false, "spread": false }]], "params": [], "component": "src/pages/llms.txt.ts", "pathname": "/llms.txt", "prerender": false, "fallbackRoutes": [], "distURL": [], "origin": "project", "_meta": { "trailingSlash": "ignore" } } }, { "file": "", "links": [], "scripts": [{ "type": "external", "value": "_astro/page.DAczVPFL.js" }], "styles": [{ "type": "external", "src": "_astro/BaseLayout.Db21bJ19.css" }, { "type": "inline", "content": ".status-link[data-astro-cid-oio444uu]{color:var(--status-good);align-items:center;gap:.5rem;padding:.5rem .9rem;font-weight:600;text-decoration:none;display:inline-flex}.status-link[data-astro-cid-oio444uu] .chip-dot[data-astro-cid-oio444uu]{background-color:var(--status-good);border-radius:999rem;width:.55rem;height:.55rem}.stat[data-astro-cid-oio444uu]{flex-direction:column;gap:.25rem;padding:.9rem 1rem;display:flex}.stat-value[data-astro-cid-oio444uu]{font-size:var(--fs-xl);font-variant-numeric:tabular-nums;font-weight:700;line-height:1.1}.stat-of[data-astro-cid-oio444uu]{font-size:var(--fs-base);color:var(--gray-400);font-weight:500}.has-tip[data-astro-cid-oio444uu]{cursor:help;text-underline-offset:3px;text-decoration:underline dotted}.stat-label[data-astro-cid-oio444uu]{font-size:var(--fs-sm);color:var(--gray-400)}.core-card[data-astro-cid-oio444uu]{color:inherit;flex-direction:column;gap:.3rem;padding:.8rem 1rem;text-decoration:none;display:flex}.tag[data-astro-cid-oio444uu]{white-space:nowrap;border-radius:.375rem;padding:.1rem .45rem;font-size:.75rem;font-weight:600;line-height:1.4;display:inline-block}.tag-accent[data-astro-cid-oio444uu]{color:var(--accent-regular);background-color:var(--accent-subtle-overlay)}.theme-dark .tag-accent[data-astro-cid-oio444uu]{color:var(--accent-dark)}.tag-muted[data-astro-cid-oio444uu]{color:var(--gray-400);background-color:var(--surface-bg-hover);font-weight:500}.tag-good[data-astro-cid-oio444uu]{color:var(--status-good);background-color:var(--status-good-bg)}.core-card[data-astro-cid-oio444uu].is-connected{border-color:var(--status-good)}.status-chip-muted[data-astro-cid-oio444uu]{color:var(--gray-400);background-color:var(--surface-bg-hover)}.status-chip-muted[data-astro-cid-oio444uu] .chip-dot[data-astro-cid-oio444uu]{background-color:var(--gray-400)}.filter-chip[data-astro-cid-oio444uu]{border:1px solid var(--surface-border);background:var(--surface-bg);font-size:var(--fs-sm);cursor:pointer;border-radius:999rem;align-items:center;gap:.4rem;padding:.35rem .8rem;font-weight:600;display:inline-flex}.filter-chip[data-astro-cid-oio444uu][aria-pressed=true]{border-color:var(--accent-regular);background:var(--accent-regular);color:#fff}.filter-count[data-astro-cid-oio444uu]{opacity:.7;font-variant-numeric:tabular-nums;font-weight:500}.region-header[data-astro-cid-oio444uu] td[data-astro-cid-oio444uu],.agent-row[data-astro-cid-oio444uu]:hover{background-color:var(--surface-bg-hover)}.agent-row[data-astro-cid-oio444uu].is-inactive>td[data-astro-cid-oio444uu]:not(:nth-child(2)){opacity:.55}\n" }], "routeData": { "route": "/locations", "isIndex": false, "type": "page", "pattern": "^\\/locations\\/?$", "segments": [[{ "content": "locations", "dynamic": false, "spread": false }]], "params": [], "component": "src/pages/locations.astro", "pathname": "/locations", "prerender": false, "fallbackRoutes": [], "distURL": [], "origin": "project", "_meta": { "trailingSlash": "ignore" } } }, { "file": "", "links": [], "scripts": [{ "type": "external", "value": "_astro/page.DAczVPFL.js" }], "styles": [], "routeData": { "route": "/new-test", "isIndex": false, "type": "page", "pattern": "^\\/new-test\\/?$", "segments": [[{ "content": "new-test", "dynamic": false, "spread": false }]], "params": [], "component": "src/pages/new-test.astro", "pathname": "/new-test", "prerender": false, "fallbackRoutes": [], "distURL": [], "origin": "project", "_meta": { "trailingSlash": "ignore" } } }, { "file": "", "links": [], "scripts": [{ "type": "external", "value": "_astro/page.DAczVPFL.js" }], "styles": [{ "type": "external", "src": "_astro/BaseLayout.Db21bJ19.css" }, { "type": "inline", "content": ".hero[data-astro-cid-ge2uvauf]{font-size:var(--fs-lg);text-align:center}.title[data-astro-cid-ge2uvauf],.tagline[data-astro-cid-ge2uvauf]{margin-inline:auto}.title[data-astro-cid-ge2uvauf]{font-size:var(--fs-3xl);color:var(--gray-0)}@media (width>=50em){.hero[data-astro-cid-ge2uvauf]{font-size:var(--fs-xl)}.start[data-astro-cid-ge2uvauf]{text-align:start}.start[data-astro-cid-ge2uvauf] .title[data-astro-cid-ge2uvauf],.start[data-astro-cid-ge2uvauf] .tagline[data-astro-cid-ge2uvauf]{margin-inline:unset}.title[data-astro-cid-ge2uvauf]{font-size:var(--fs-5xl)}}\n.category-section[data-astro-cid-yipa6tc6]{margin-block:0}.category-section[data-astro-cid-yipa6tc6][open]>summary[data-astro-cid-yipa6tc6] .chevron[data-astro-cid-yipa6tc6]{transform:rotate(180deg)}.category-section[data-astro-cid-yipa6tc6]>summary[data-astro-cid-yipa6tc6]{list-style:none}.category-section[data-astro-cid-yipa6tc6]>summary[data-astro-cid-yipa6tc6]::-webkit-details-marker{display:none}\n.perf-table[data-astro-cid-h4uksmkz] th[data-astro-cid-h4uksmkz][data-sort]{white-space:nowrap}.perf-table[data-astro-cid-h4uksmkz] th[data-astro-cid-h4uksmkz] .sort-ind[data-astro-cid-h4uksmkz]{text-align:left;opacity:.9;width:.9em;display:inline-block}.perf-table[data-astro-cid-h4uksmkz] tr[data-astro-cid-h4uksmkz].perf-parent[aria-expanded=true] .chev[data-astro-cid-h4uksmkz]{transform:rotate(90deg)}\n" }], "routeData": { "route": "/perf", "isIndex": false, "type": "page", "pattern": "^\\/perf\\/?$", "segments": [[{ "content": "perf", "dynamic": false, "spread": false }]], "params": [], "component": "src/pages/perf.astro", "pathname": "/perf", "prerender": false, "fallbackRoutes": [], "distURL": [], "origin": "project", "_meta": { "trailingSlash": "ignore" } } }, { "file": "", "links": [], "scripts": [{ "type": "external", "value": "_astro/page.DAczVPFL.js" }], "styles": [{ "type": "external", "src": "_astro/BaseLayout.Db21bJ19.css" }, { "type": "inline", "content": ".hero[data-astro-cid-ge2uvauf]{font-size:var(--fs-lg);text-align:center}.title[data-astro-cid-ge2uvauf],.tagline[data-astro-cid-ge2uvauf]{margin-inline:auto}.title[data-astro-cid-ge2uvauf]{font-size:var(--fs-3xl);color:var(--gray-0)}@media (width>=50em){.hero[data-astro-cid-ge2uvauf]{font-size:var(--fs-xl)}.start[data-astro-cid-ge2uvauf]{text-align:start}.start[data-astro-cid-ge2uvauf] .title[data-astro-cid-ge2uvauf],.start[data-astro-cid-ge2uvauf] .tagline[data-astro-cid-ge2uvauf]{margin-inline:unset}.title[data-astro-cid-ge2uvauf]{font-size:var(--fs-5xl)}}\n.back-link[data-astro-cid-s3tyleqx]{display:none}@media (width>=50em){.back-link[data-astro-cid-s3tyleqx]{align-self:flex-start;display:block}}\n" }], "routeData": { "route": "/perf/[...internalJobName]", "isIndex": false, "type": "page", "pattern": "^\\/perf(?:\\/(.*?))?\\/?$", "segments": [[{ "content": "perf", "dynamic": false, "spread": false }], [{ "content": "...internalJobName", "dynamic": true, "spread": true }]], "params": ["...internalJobName"], "component": "src/pages/perf/[...internalJobName].astro", "prerender": false, "fallbackRoutes": [], "distURL": [], "origin": "project", "_meta": { "trailingSlash": "ignore" } } }, { "file": "", "links": [], "scripts": [{ "type": "external", "value": "_astro/page.DAczVPFL.js" }], "styles": [], "routeData": { "route": "/robots.txt", "isIndex": false, "type": "endpoint", "pattern": "^\\/robots\\.txt$", "segments": [[{ "content": "robots.txt", "dynamic": false, "spread": false }]], "params": [], "component": "src/pages/robots.txt.ts", "pathname": "/robots.txt", "prerender": false, "fallbackRoutes": [], "distURL": [], "origin": "project", "_meta": { "trailingSlash": "ignore" } } }, { "file": "", "links": [], "scripts": [{ "type": "external", "value": "_astro/page.DAczVPFL.js" }], "styles": [], "routeData": { "route": "/sitemap-jobs.xml", "isIndex": false, "type": "endpoint", "pattern": "^\\/sitemap-jobs\\.xml$", "segments": [[{ "content": "sitemap-jobs.xml", "dynamic": false, "spread": false }]], "params": [], "component": "src/pages/sitemap-jobs.xml.ts", "pathname": "/sitemap-jobs.xml", "prerender": false, "fallbackRoutes": [], "distURL": [], "origin": "project", "_meta": { "trailingSlash": "ignore" } } }, { "file": "", "links": [], "scripts": [{ "type": "external", "value": "_astro/page.DAczVPFL.js" }], "styles": [], "routeData": { "route": "/sitemap-pages.xml", "isIndex": false, "type": "endpoint", "pattern": "^\\/sitemap-pages\\.xml$", "segments": [[{ "content": "sitemap-pages.xml", "dynamic": false, "spread": false }]], "params": [], "component": "src/pages/sitemap-pages.xml.ts", "pathname": "/sitemap-pages.xml", "prerender": false, "fallbackRoutes": [], "distURL": [], "origin": "project", "_meta": { "trailingSlash": "ignore" } } }, { "file": "", "links": [], "scripts": [{ "type": "external", "value": "_astro/page.DAczVPFL.js" }], "styles": [], "routeData": { "route": "/sitemap.xml", "isIndex": false, "type": "endpoint", "pattern": "^\\/sitemap\\.xml$", "segments": [[{ "content": "sitemap.xml", "dynamic": false, "spread": false }]], "params": [], "component": "src/pages/sitemap.xml.ts", "pathname": "/sitemap.xml", "prerender": false, "fallbackRoutes": [], "distURL": [], "origin": "project", "_meta": { "trailingSlash": "ignore" } } }, { "file": "", "links": [], "scripts": [{ "type": "external", "value": "_astro/page.DAczVPFL.js" }], "styles": [{ "type": "external", "src": "_astro/BaseLayout.Db21bJ19.css" }, { "type": "inline", "content": ".hero[data-astro-cid-ge2uvauf]{font-size:var(--fs-lg);text-align:center}.title[data-astro-cid-ge2uvauf],.tagline[data-astro-cid-ge2uvauf]{margin-inline:auto}.title[data-astro-cid-ge2uvauf]{font-size:var(--fs-3xl);color:var(--gray-0)}@media (width>=50em){.hero[data-astro-cid-ge2uvauf]{font-size:var(--fs-xl)}.start[data-astro-cid-ge2uvauf]{text-align:start}.start[data-astro-cid-ge2uvauf] .title[data-astro-cid-ge2uvauf],.start[data-astro-cid-ge2uvauf] .tagline[data-astro-cid-ge2uvauf]{margin-inline:unset}.title[data-astro-cid-ge2uvauf]{font-size:var(--fs-5xl)}}\n" }], "routeData": { "route": "/status", "isIndex": false, "type": "page", "pattern": "^\\/status\\/?$", "segments": [[{ "content": "status", "dynamic": false, "spread": false }]], "params": [], "component": "src/pages/status.astro", "pathname": "/status", "prerender": false, "fallbackRoutes": [], "distURL": [], "origin": "project", "_meta": { "trailingSlash": "ignore" } } }, { "file": "", "links": [], "scripts": [{ "type": "external", "value": "_astro/page.DAczVPFL.js" }], "styles": [{ "type": "external", "src": "_astro/BaseLayout.Db21bJ19.css" }, { "type": "inline", "content": ".hero[data-astro-cid-ge2uvauf]{font-size:var(--fs-lg);text-align:center}.title[data-astro-cid-ge2uvauf],.tagline[data-astro-cid-ge2uvauf]{margin-inline:auto}.title[data-astro-cid-ge2uvauf]{font-size:var(--fs-3xl);color:var(--gray-0)}@media (width>=50em){.hero[data-astro-cid-ge2uvauf]{font-size:var(--fs-xl)}.start[data-astro-cid-ge2uvauf]{text-align:start}.start[data-astro-cid-ge2uvauf] .title[data-astro-cid-ge2uvauf],.start[data-astro-cid-ge2uvauf] .tagline[data-astro-cid-ge2uvauf]{margin-inline:unset}.title[data-astro-cid-ge2uvauf]{font-size:var(--fs-5xl)}}\n.overview-strip[data-astro-cid-lcdefpme]{flex-wrap:wrap;gap:.5rem;display:flex}.overview-link[data-astro-cid-lcdefpme]{border:1px solid var(--gray-800);background-color:var(--gray-999_40);color:var(--gray-100);font-size:var(--fs-sm);transition:border-color var(--theme-transition), color var(--theme-transition), background-color var(--theme-transition);border-radius:999rem;align-items:center;padding:.4rem .9rem;font-weight:500;text-decoration:none;display:inline-flex}.overview-link[data-astro-cid-lcdefpme]:hover{border-color:var(--accent-regular);color:var(--accent-regular)}\n" }], "routeData": { "route": "/", "isIndex": true, "type": "page", "pattern": "^\\/$", "segments": [], "params": [], "component": "src/pages/index.astro", "pathname": "/", "prerender": false, "fallbackRoutes": [], "distURL": [], "origin": "project", "_meta": { "trailingSlash": "ignore" } } }], "serverLike": true, "middlewareMode": "classic", "base": "/", "serverIslandRoutePrefix": "/_server-islands/", "trailingSlash": "ignore", "compressHTML": "jsx", "componentMetadata": [["/src/pages/404.astro", { "propagation": "none", "containsHead": true }], ["/src/pages/about.astro", { "propagation": "none", "containsHead": true }], ["/src/pages/delay.astro", { "propagation": "none", "containsHead": true }], ["/src/pages/delay/overview.astro", { "propagation": "none", "containsHead": true }], ["/src/pages/index.astro", { "propagation": "none", "containsHead": true }], ["/src/pages/job/[...internalJobName].astro", { "propagation": "none", "containsHead": true }], ["/src/pages/locations.astro", { "propagation": "none", "containsHead": true }], ["/src/pages/perf.astro", { "propagation": "none", "containsHead": true }], ["/src/pages/perf/[...internalJobName].astro", { "propagation": "none", "containsHead": true }], ["/src/pages/status.astro", { "propagation": "none", "containsHead": true }]], "renderers": [], "clientDirectives": [["idle", "(function(){let e=(e,t)=>{let n=async()=>{await(await e())()},r=typeof t.value==`object`?t.value:void 0,i={timeout:r==null?void 0:r.timeout};`requestIdleCallback`in window?window.requestIdleCallback(n,i):setTimeout(n,i.timeout||200)};(self.Astro||(self.Astro={})).idle=e,window.dispatchEvent(new Event(`astro:idle`))})();"], ["load", "(function(){let e=async e=>{await(await e())()};(self.Astro||(self.Astro={})).load=e,window.dispatchEvent(new Event(`astro:load`))})();"], ["media", "(function(){let e=(e,t)=>{let n=async()=>{await(await e())()};if(t.value){let e=matchMedia(t.value);e.matches?n():e.addEventListener(`change`,n,{once:!0})}};(self.Astro||(self.Astro={})).media=e,window.dispatchEvent(new Event(`astro:media`))})();"], ["only", "(function(){let e=async e=>{await(await e())()};(self.Astro||(self.Astro={})).only=e,window.dispatchEvent(new Event(`astro:only`))})();"], ["visible", "(function(){let e=(e,t,n)=>{let r=async()=>{await(await e())()},i=typeof t.value==`object`?t.value:void 0,a={rootMargin:i==null?void 0:i.rootMargin},o=new IntersectionObserver(e=>{for(let t of e)if(t.isIntersecting){o.disconnect(),r();break}},a);for(let e of n.children)o.observe(e)};(self.Astro||(self.Astro={})).visible=e,window.dispatchEvent(new Event(`astro:visible`))})();"]], "entryModules": { "\0virtual:astro:middleware": "virtual_astro_middleware.mjs", "\0virtual:astro:server-island-manifest": "chunks/_virtual_astro_server-island-manifest_BhTW5IeR.mjs", "\0virtual:astro:session-driver": "chunks/_virtual_astro_session-driver_BWWe3pKI.mjs", "\0virtual:astro:actions/noop-entrypoint": "chunks/noop-entrypoint_CxXy0p4B.mjs", "@deno/astro-adapter/server.ts": "entry.mjs", "\0virtual:astro:page:src/pages/404@_@astro": "chunks/404_YJmf68-g.mjs", "\0virtual:astro:page:src/pages/job/[...internalJobName]@_@astro": "chunks/_.._BLzHq8bZ.mjs", "\0virtual:astro:page:src/pages/perf/[...internalJobName]@_@astro": "chunks/_.._ClLk6AE5.mjs", "\0virtual:astro:page:src/pages/graph/[...type]@_@astro": "chunks/_.._D1IfvZ91.mjs", "\0virtual:astro:page:src/pages/about@_@astro": "chunks/about_4zVhfaYw.mjs", "__vite-optional-peer-dep:@opentelemetry/api:@deno/astro-adapter": "chunks/astro-adapter_DIkJk7yB.mjs", "\0virtual:astro:page:src/pages/delay@_@astro": "chunks/delay_vUK5eSuT.mjs", "\0virtual:astro:page:node_modules/.pnpm/astro@7.5.2_jiti@2.7.0_yaml@2.9.1/node_modules/astro/dist/assets/endpoint/generic@_@js": "chunks/generic_CnatBmbx.mjs", "\0virtual:astro:page:src/pages/index@_@astro": "chunks/index_BvfEGEGb.mjs", "\0virtual:astro:page:src/pages/llms-full.txt@_@ts": "chunks/llms-full__J2R8lfl.mjs", "\0virtual:astro:page:src/pages/llms.txt@_@ts": "chunks/llms_BK2GYA3W.mjs", "\0virtual:astro:page:src/pages/locations@_@astro": "chunks/locations_CpIPTFo2.mjs", "\0virtual:astro:page:src/pages/new-test@_@astro": "chunks/new-test_CtvbV949.mjs", "/node_modules/.pnpm/astro@7.5.2_jiti@2.7.0_yaml@2.9.1/node_modules/astro/dist/assets/services/noop.js": "chunks/noop_XyvSZeBK.mjs", "\0virtual:astro:page:src/pages/delay/overview@_@astro": "chunks/overview_BCB6UpgB.mjs", "\0virtual:astro:page:src/pages/perf@_@astro": "chunks/perf_CdrA5ejO.mjs", "\0virtual:astro:page:src/pages/robots.txt@_@ts": "chunks/robots_9HxPWoW8.mjs", "\0virtual:astro:page:src/pages/sitemap-jobs.xml@_@ts": "chunks/sitemap-jobs_BOj6fAt4.mjs", "\0virtual:astro:page:src/pages/sitemap-pages.xml@_@ts": "chunks/sitemap-pages_axTxcGcX.mjs", "\0virtual:astro:page:src/pages/sitemap.xml@_@ts": "chunks/sitemap_ByEYa3Of.mjs", "\0virtual:astro:page:src/pages/status@_@astro": "chunks/status_B-JlfSxV.mjs", "/src/layouts/BaseLayout.astro?astro&type=script&index=0&lang.ts": "_astro/BaseLayout.astro_astro_type_script_index_0_lang.CTaymENm.js", "/src/components/graph/ErrorGraph.js": "_astro/ErrorGraph.DWa3EV3m.js", "/src/components/Nav.astro?astro&type=script&index=0&lang.ts": "_astro/Nav.astro_astro_type_script_index_0_lang.ks407uw-.js", "/src/components/graph/RegionGraph.js": "_astro/RegionGraph.DPdqJhB_.js", "/src/components/graph/SharedRangeSelector.jsx": "_astro/SharedRangeSelector.CXABH7tg.js", "/src/components/graph/SmartGraph.js": "_astro/SmartGraph.BcZrRjgK.js", "/src/components/graph/Sparkline.jsx": "_astro/Sparkline.D1tzGcCy.js", "/src/components/StatusDashboard.astro?astro&type=script&index=0&lang.ts": "_astro/StatusDashboard.astro_astro_type_script_index_0_lang.Cbg19UlJ.js", "/src/components/ThemeToggle.astro?astro&type=script&index=0&lang.ts": "_astro/ThemeToggle.astro_astro_type_script_index_0_lang.C7v2QkCC.js", "/src/pages/job/[...internalJobName].astro?astro&type=script&index=0&lang.ts": "_astro/_...internalJobName_.astro_astro_type_script_index_0_lang.1qD5KpBv.js", "@astrojs/preact/client.js": "_astro/client.vhJnWGWz.js", "/src/pages/delay.astro?astro&type=script&index=0&lang.ts": "_astro/delay.astro_astro_type_script_index_0_lang.BpnTapQe.js", "/src/pages/delay.astro?astro&type=script&index=1&lang.ts": "_astro/delay.astro_astro_type_script_index_1_lang.DZYBi0wA.js", "/src/pages/locations.astro?astro&type=script&index=0&lang.ts": "_astro/locations.astro_astro_type_script_index_0_lang.5VzuNHu2.js", "astro:scripts/page.js": "_astro/page.DAczVPFL.js", "/src/pages/perf.astro?astro&type=script&index=0&lang.ts": "_astro/perf.astro_astro_type_script_index_0_lang.CSpW2sk0.js", "/node_modules/.pnpm/@preact+signals@2.12.0_preact@10.29.8/node_modules/@preact/signals/dist/signals.module.js": "_astro/signals.module.CFTaCAiK.js", "astro:scripts/before-hydration.js": "" }, "inlinedScripts": [["/src/layouts/BaseLayout.astro?astro&type=script&index=0&lang.ts", "var e=`https://api.bunny.chaika.me`,t=e=>({name:e.internalJobName,title:e.jobName,description:e.jobDescription,currentRunStatus:e.currentRunStatus,currentRunLengthMs:e.currentRunLengthMs,lastRunStatus:e.lastRunStatus,lastRunLengthMs:e.lastRunLengthMs}),n=[{name:`get_status`,title:`Current Bunny delays`,description:`The latest propagation delay (milliseconds) and state of every Bunny (bunny.net) delay job monitored by Action-Delay-API: DNS, edge scripts, edge rules, Shield WAF rules, cache purge and storage replication.`,inputSchema:{type:`object`,properties:{}},execute:async()=>({jobs:((await(await fetch(`${e}/v2/jobs/type/BunnyDelay`)).json()).data??[]).map(e=>({...t(e),url:`${location.origin}/job/${e.internalJobName}/`}))})},{name:`get_job`,title:`Get a job`,description:`One monitored job by its internal name (such as bunnydns, bunnyedgescript, bunnypurge): what it measures and its last and current run in milliseconds.`,inputSchema:{type:`object`,properties:{name:{type:`string`,description:`The internal job name, as returned by get_status.`}},required:[`name`]},execute:async n=>{let r=await fetch(`${e}/v2/jobs/${encodeURIComponent(String(n?.name??``))}`),i=await r.json();if(!r.ok||!i.data)throw Error(i.error?.message??`No such job.`);return t(i.data)}},{name:`search_site`,title:`Search Action-Delay-API for Bunny`,description:`Find Bunny delay jobs, performance tests and probe locations by name. Returns Markdown with links.`,inputSchema:{type:`object`,properties:{query:{type:`string`}},required:[`query`]},execute:async e=>({markdown:await(await fetch(`/.well-known/search?q=${encodeURIComponent(String(e?.query??``))}`)).text()})}],r={type:`object`},i=window.toolManager,a=document.modelContext??navigator.modelContext;for(let e of n)try{i?.registerTool?i.registerTool({name:e.name,title:e.title,execute:e.execute,annotations:{readOnlyHint:!0},naturalLanguageProperties:{description:e.description,inputSchema:e.inputSchema,outputSchema:r}}):a?.registerTool&&a.registerTool({...e,annotations:{readOnlyHint:!0}})}catch{}addEventListener(`load`,()=>document.documentElement.classList.add(`loaded`));"], ["/src/components/Nav.astro?astro&type=script&index=0&lang.ts", "var e=class extends HTMLElement{constructor(){super(),this.appendChild(this.querySelector(`template`).content.cloneNode(!0));let e=this.querySelector(`button`),t=document.getElementById(`menu-content`);t.hidden=!0,t.classList.add(`menu-content`);let n=n=>{e.setAttribute(`aria-expanded`,n?`true`:`false`),t.hidden=!n};e.addEventListener(`click`,()=>n(t.hidden));let r=t=>{n(t.matches),e.hidden=t.matches},i=window.matchMedia(`(min-width: 50em)`);r(i),i.addEventListener(`change`,r)}};customElements.define(`menu-button`,e);"], ["/src/components/ThemeToggle.astro?astro&type=script&index=0&lang.ts", "var e=class extends HTMLElement{constructor(){super();let e=this.querySelector(`button`),t=t=>{document.documentElement.classList[t?`add`:`remove`](`theme-dark`),document.documentElement.classList[t?`add`:`remove`](`dark`),e.setAttribute(`aria-pressed`,String(t));let n=new CustomEvent(`themeChange`,{detail:{dark:t}});window.dispatchEvent(n),console.log(`dispatched!`)};e.addEventListener(`click`,()=>t(!this.isDark())),t(this.isDark())}isDark(){return document.documentElement.classList.contains(`theme-dark`)}};customElements.define(`theme-toggle`,e);"], ["/src/pages/delay.astro?astro&type=script&index=0&lang.ts", '(function(){let e=document.getElementById(`job-filter`);if(!e)return;let t=Array.from(document.querySelectorAll(`[data-category]`)),n=new WeakMap;for(let e of t)n.set(e,e.open);function r(e){let r=(e||``).trim().toLowerCase();for(let e of t){let t=!1;e.querySelectorAll(`[id$="grid"]`).forEach(e=>{let n=e.parentElement,i=e.id.toLowerCase().includes(r);n&&(n.style.display=i?``:`none`),i&&(t=!0)}),e.style.display=t?``:`none`,e.open=r?t:n.get(e)}}e.addEventListener(`input`,e=>r(e.target.value))})();'], ["/src/pages/locations.astro?astro&type=script&index=0&lang.ts", 'var e=document.getElementById(`location-filter`),t=[...document.querySelectorAll(`.filter-chip`)],n=document.getElementById(`location-empty`),r=`all`;function i(){let t=e?.value.trim().toLowerCase()??``,i=0;document.querySelectorAll(`tbody[data-region]`).forEach(e=>{let n=0;e.querySelectorAll(`tr.agent-row`).forEach(e=>{let i=function(e){return r===`active`?e.dataset.status===`active`:r!==`ours`||e.dataset.ours===`1`}(e)&&(!t||(e.textContent?.toLowerCase().includes(t)??!0));e.hidden=!i,i&&n++}),e.hidden=n===0;let a=e.querySelector(`.region-count`);a&&(a.textContent=String(n)),i+=n}),n&&(n.hidden=i!==0)}(async function(){let e=document.querySelector(`[data-api]`)?.dataset.api;if(e)try{let t=(await fetch(`${e}/v2/jobs`,{cache:`no-store`})).headers.get(`X-Location-Header`)?.trim().toUpperCase(),n=t?document.querySelector(`.core-card[data-core="${t}"]`):null;if(!n)return;n.classList.add(`is-connected`),n.querySelector(`[data-connected]`)?.removeAttribute(`hidden`);let r=document.getElementById(`core-connected`);r&&(r.textContent=`Your requests are served from ${n.dataset.label} (${t}).`,r.hidden=!1)}catch{}})(),t.forEach(e=>e.addEventListener(`click`,()=>{r=e.dataset.filter??`all`,t.forEach(t=>t.setAttribute(`aria-pressed`,t===e?`true`:`false`)),i()})),e?.addEventListener(`input`,i);'], ["/src/pages/perf.astro?astro&type=script&index=0&lang.ts", '(function(){let e=Array.from(document.querySelectorAll(`[data-category]`)),t=new Set([`now`,`p50`,`p50-30d`]);function n(e){switch(e){case`name`:return`data-name`;case`provider`:return`data-provider`;case`now`:return`data-now`;case`p50`:return`data-p50`;case`p50-30d`:return`data-p50-30d`;default:return`data-name`}}function r(e,t){return Array.from(e.querySelectorAll(`tr.perf-child`)).filter(e=>e.getAttribute(`data-key`)===t)}function i(e,r,i){let a=e.querySelector(`tbody`);if(!a)return;let o=n(r),s=t.has(r),c=[],l=null;for(let e of Array.from(a.children))e.classList.contains(`perf-parent`)?(l={head:e,kids:[]},c.push(l)):e.classList.contains(`perf-child`)?l?l.kids.push(e):c.push({head:e,kids:[]}):(l=null,c.push({head:e,kids:[]}));c.sort((e,t)=>{let n=e.head.getAttribute(`data-expandable`)===`true`?0:1,r=t.head.getAttribute(`data-expandable`)===`true`?0:1;if(n!==r)return n-r;let a=e.head.getAttribute(o)||``,c=t.head.getAttribute(o)||``,l=s?(parseFloat(a)||0)-(parseFloat(c)||0):a.localeCompare(c);return i?l:-l});for(let e of c){a.appendChild(e.head);for(let t of e.kids)a.appendChild(t)}e.querySelectorAll(`th[data-sort] .sort-ind`).forEach(e=>e.textContent=``);let u=e.querySelector(`th[data-sort="${r}"] .sort-ind`);u&&(u.textContent=i?` \u25B2`:` \u25BC`)}for(let e of document.querySelectorAll(`.perf-table`)){let t=e.querySelector(`tbody`),n={key:`p50`,asc:!0};e.querySelectorAll(`th[data-sort]`).forEach(t=>{t.addEventListener(`click`,()=>{let r=t.getAttribute(`data-sort`);n.asc=n.key!==r||!n.asc,n.key=r,i(e,n.key,n.asc)})}),i(e,n.key,n.asc),e.querySelectorAll(`tr.perf-parent[data-expandable="true"]`).forEach(e=>{e.addEventListener(`click`,n=>{if(n.target.closest(`a`))return;let i=e.getAttribute(`data-key`),a=e.getAttribute(`aria-expanded`)===`true`;e.setAttribute(`aria-expanded`,a?`false`:`true`);for(let e of r(t,i))e.hidden=a})})}let a=document.getElementById(`job-filter`);if(!a)return;let o=new WeakMap;for(let t of e)o.set(t,t.open);function s(t){let n=(t||``).trim().toLowerCase();for(let t of e){let e=!1;t.querySelectorAll(`.perf-table tbody`).forEach(t=>{t.querySelectorAll(`tr.perf-parent`).forEach(i=>{let a=i.getAttribute(`data-key`),o=i.getAttribute(`data-expandable`)===`true`,s=r(t,a),c=(i.getAttribute(`data-name`)||``).includes(n),l=!1;for(let e of s){let t=(e.getAttribute(`data-name`)||``).includes(n),r=n?c||t:!1;e.hidden=!r,r&&(l=!0)}let u=!n||c||l;if(i.style.display=u?``:`none`,!u)for(let e of s)e.hidden=!0;o&&i.setAttribute(`aria-expanded`,l?`true`:`false`),u&&(e=!0)})}),t.style.display=e?``:`none`,t.open=n?e:o.get(t)}}a.addEventListener(`input`,e=>s(e.target.value))})();']], "assets": ["/_astro/BaseLayout.Db21bJ19.css", "/_astro/ErrorGraph.DWa3EV3m.js", "/_astro/RegionGraph.DPdqJhB_.js", "/_astro/SharedRangeSelector.CXABH7tg.js", "/_astro/SmartGraph.BcZrRjgK.js", "/_astro/Sparkline.D1tzGcCy.js", "/_astro/StatusDashboard.astro_astro_type_script_index_0_lang.Cbg19UlJ.js", "/_astro/_...internalJobName_.astro_astro_type_script_index_0_lang.1qD5KpBv.js", "/_astro/chartTheme.8lF7U1Js.js", "/_astro/client.vhJnWGWz.js", "/_astro/delay.astro_astro_type_script_index_1_lang.DZYBi0wA.js", "/_astro/hooks.module.Bfp5hURE.js", "/_astro/jsxRuntime.module.D7oqp6iJ.js", "/_astro/page.DAczVPFL.js", "/_astro/page.DAczVPFL.js", "/_astro/preact.module.Ber2COnz.js", "/_astro/signals.module.CFTaCAiK.js", "/_astro/timeRange.i7Vb5hJs.js", "/apple-touch-icon.png", "/assets/backgrounds/bg-footer-dark-1440w.jpg", "/assets/backgrounds/bg-footer-dark-800w.jpg", "/assets/backgrounds/bg-footer-light-1440w.jpg", "/assets/backgrounds/bg-footer-light-800w.jpg", "/assets/backgrounds/bg-main-dark-1440w.jpg", "/assets/backgrounds/bg-main-dark-800w.jpg", "/assets/backgrounds/bg-main-dark.svg", "/assets/backgrounds/bg-main-light-1440w.jpg", "/assets/backgrounds/bg-main-light-800w.jpg", "/assets/backgrounds/bg-main-light.svg", "/assets/backgrounds/bg-subtle-1-dark-1440w.jpg", "/assets/backgrounds/bg-subtle-1-dark-800w.jpg", "/assets/backgrounds/bg-subtle-1-light-1440w.jpg", "/assets/backgrounds/bg-subtle-1-light-800w.jpg", "/assets/backgrounds/bg-subtle-2-dark-1440w.jpg", "/assets/backgrounds/bg-subtle-2-dark-800w.jpg", "/assets/backgrounds/bg-subtle-2-light-1440w.jpg", "/assets/backgrounds/bg-subtle-2-light-800w.jpg", "/assets/backgrounds/noise.png", "/assets/js/8.0.7/signalr-protocol-msgpack.min.js", "/assets/js/8.0.7/signalr-protocol-msgpack.min.js.map", "/assets/js/8.0.7/signalr.min.js", "/assets/js/8.0.7/signalr.min.js.map", "/assets/stock-1.jpg", "/assets/stock-2.jpg", "/assets/stock-3.jpg", "/assets/stock-4.jpg", "/expand.svg", "/favicon-32.png", "/favicon-animated.svg", "/favicon.svg", "/icon-192.png", "/icon-512.png", "/manifest.webmanifest", "/og.png"], "buildFormat": "directory", "checkOrigin": true, "actionBodySizeLimit": 1048576, "serverIslandBodySizeLimit": 1048576, "allowedDomains": [], "key": "eNngO0W7jRk5Ym684DfqeGHgyWne173nTQ4mSk3g8/M=", "image": {}, "devToolbar": { "enabled": false, "debugInfoOutput": "" }, "logLevel": "info", "shouldInjectCspMetaTags": false, "absoluteServerDir": "file:///Users/tobrien/src/Action-Delay-API/website/Action-Delay-API-website-bunny/dist/server/" }, void 0, import.meta.url);
var manifestRoutes = _manifest.routes;
var manifest = Object.assign(_manifest, {
  renderers,
  actions: () => Promise.resolve().then(() => (init_noop_entrypoint_CxXy0p4B(), noop_entrypoint_CxXy0p4B_exports)),
  middleware: () => Promise.resolve().then(() => (init_virtual_astro_middleware(), virtual_astro_middleware_exports)),
  sessionDriver: () => Promise.resolve().then(() => (init_virtual_astro_session_driver_BWWe3pKI(), virtual_astro_session_driver_BWWe3pKI_exports)),
  serverIslandMappings: () => Promise.resolve().then(() => (init_virtual_astro_server_island_manifest_BhTW5IeR(), virtual_astro_server_island_manifest_BhTW5IeR_exports)),
  routes: manifestRoutes,
  pageMap
});
function getAmbientManifest() {
  const manifest$1 = manifest;
  if (!manifest$1) throw new AstroError(NoManifestAvailable);
  return manifest$1;
}
var renderOptionsSymbol = /* @__PURE__ */ Symbol.for("astro.renderOptions");
function getRenderOptions(request) {
  return Reflect.get(request, renderOptionsSymbol);
}
function setRenderOptions(request, options) {
  Reflect.set(request, renderOptionsSymbol, options);
}
var FORM_CONTENT_TYPES = [
  "application/x-www-form-urlencoded",
  "multipart/form-data",
  "text/plain"
];
var SAFE_METHODS = [
  "GET",
  "HEAD",
  "OPTIONS"
];
function isForbiddenCrossOriginRequest(request, url, isPrerendered) {
  if (isPrerendered) return false;
  if (SAFE_METHODS.includes(request.method)) return false;
  const contentType = request.headers.get("content-type");
  if (contentType && !hasFormLikeHeader(contentType)) return false;
  switch (request.headers.get("sec-fetch-site")) {
    case "":
    case null:
      break;
    case "same-origin":
    case "none":
      return false;
    default:
      return true;
  }
  const origin = request.headers.get("origin");
  if (!origin) return false;
  return origin !== url.origin;
}
function createCrossOriginForbiddenResponse(request) {
  return new Response(`Cross-site ${request.method} form submissions are forbidden`, { status: 403 });
}
function createOriginCheckMiddleware() {
  return defineMiddleware((context, next) => {
    const { request, url, isPrerendered } = context;
    if (isForbiddenCrossOriginRequest(request, url, isPrerendered)) return createCrossOriginForbiddenResponse(request);
    return next();
  });
}
function hasFormLikeHeader(contentType) {
  if (contentType) {
    for (const FORM_CONTENT_TYPE of FORM_CONTENT_TYPES) if (contentType.toLowerCase().includes(FORM_CONTENT_TYPE)) return true;
  }
  return false;
}
var FetchFeatures = {
  redirects: 1,
  sessions: 2,
  actions: 4,
  middleware: 8,
  i18n: 16,
  cache: 32
};
var ALL_FETCH_FEATURES = FetchFeatures.redirects | FetchFeatures.sessions | FetchFeatures.actions | FetchFeatures.middleware | FetchFeatures.i18n | FetchFeatures.cache;
var usedFeatures = /* @__PURE__ */ new WeakMap();
function markFeatureUsed(manifest2, feature) {
  const entry = usedFeatures.get(manifest2);
  if (entry) entry.bits |= feature;
  else usedFeatures.set(manifest2, { bits: feature });
}
function getUsedFeatures(manifest2) {
  return usedFeatures.get(manifest2)?.bits ?? 0;
}
function rejectInvalidEncoding(state) {
  if (state.invalidEncoding) return new Response(null, {
    status: 400,
    statusText: "Bad Request"
  });
}
var MAX_ARRAY_LEN = 2 ** 32 - 1;
var MAX_ARRAY_INDEX = MAX_ARRAY_LEN - 1;
var DevalueError = class extends Error {
  /**
  * @param {string} message
  * @param {string[]} keys
  * @param {any} [value] - The value that failed to be serialized
  * @param {any} [root] - The root value being serialized
  */
  constructor(message, keys, value, root) {
    super(message);
    this.name = "DevalueError";
    this.path = keys.join("");
    this.value = value;
    this.root = root;
  }
};
var MAP_KEY = /* @__PURE__ */ Symbol();
function format_path(keys, format_map_key) {
  const path = [];
  for (let i5 = 0; i5 < keys.length; i5 += 1) {
    const segment = keys[i5];
    if (segment === MAP_KEY) path.push(`.get(${format_map_key(keys[++i5])})`);
    else if (typeof segment === "number") path.push(`[${segment}]`);
    else path.push(stringify_key(segment));
  }
  return path;
}
var object_proto_names = /* @__PURE__ */ Object.getOwnPropertyNames(Object.prototype).sort().join("\0");
function is_plain_object(thing) {
  const proto = Object.getPrototypeOf(thing);
  return proto === Object.prototype || proto === null || Object.getPrototypeOf(proto) === null || Object.getOwnPropertyNames(proto).sort().join("\0") === object_proto_names;
}
function get_type(thing) {
  return Object.prototype.toString.call(thing).slice(8, -1);
}
function is_buffer(thing) {
  return typeof Buffer !== "undefined" && Buffer.isBuffer(thing);
}
var needs_escape = /["<\\\u0000-\u001f\u2028\u2029]/;
var surrogate = /[\ud800-\udfff]/;
var is_well_formed = typeof String.prototype.isWellFormed === "function" ? (str) => str.isWellFormed() : (str) => !surrogate.test(str);
var json_leaves_raw = /[<\u2028\u2029]/g;
var raw_escapes = {
  "<": "\\u003C",
  "\u2028": "\\u2028",
  "\u2029": "\\u2029"
};
function escape_raw(char) {
  return raw_escapes[char];
}
function stringify_string(str) {
  if (!needs_escape.test(str) && is_well_formed(str)) return `"${str}"`;
  return JSON.stringify(str).replace(json_leaves_raw, escape_raw);
}
var MAX_CACHED_KEY_LENGTH = 64;
var quoted_keys = /* @__PURE__ */ new Map();
function quote_key(key) {
  if (key.length > MAX_CACHED_KEY_LENGTH) return stringify_string(key);
  let quoted = quoted_keys.get(key);
  if (quoted === void 0) {
    if (quoted_keys.size >= 1024) quoted_keys.clear();
    quoted = stringify_string(key);
    quoted_keys.set(key, quoted);
  }
  return quoted;
}
function enumerable_symbols(object2) {
  const symbols = Object.getOwnPropertySymbols(object2);
  return symbols.length === 0 ? symbols : symbols.filter((symbol) => Object.getOwnPropertyDescriptor(object2, symbol)?.enumerable);
}
var is_identifier = /^[a-zA-Z_$][a-zA-Z_$0-9]*$/;
function stringify_key(key) {
  return is_identifier.test(key) ? "." + key : "[" + JSON.stringify(key) + "]";
}
function is_valid_array_index(n3) {
  if (!Number.isInteger(n3)) return false;
  if (n3 < 0) return false;
  if (n3 > MAX_ARRAY_INDEX) return false;
  return true;
}
function is_valid_array_len(n3) {
  if (!Number.isInteger(n3)) return false;
  if (n3 < 0) return false;
  if (n3 > MAX_ARRAY_LEN) return false;
  return true;
}
function is_valid_array_index_string(s5) {
  if (s5.length === 0) return false;
  if (s5.length > 1 && s5.charCodeAt(0) === 48) return false;
  for (let i5 = 0; i5 < s5.length; i5++) {
    const c4 = s5.charCodeAt(i5);
    if (c4 < 48 || c4 > 57) return false;
  }
  return is_valid_array_index(+s5);
}
function array_index_cut(keys) {
  for (var i5 = keys.length - 1; i5 >= 0; i5--) if (is_valid_array_index_string(keys[i5])) break;
  return i5 + 1;
}
function valid_array_indices(array) {
  const keys = Object.keys(array);
  keys.length = array_index_cut(keys);
  return keys;
}
function encode_native(array_buffer) {
  return new Uint8Array(array_buffer).toBase64();
}
function decode_native(base64) {
  return Uint8Array.fromBase64(base64).buffer;
}
function encode_buffer(array_buffer) {
  return Buffer.from(array_buffer).toString("base64");
}
function decode_buffer(base64) {
  return Uint8Array.from(Buffer.from(base64, "base64")).buffer;
}
function encode_legacy(array_buffer) {
  const array = new Uint8Array(array_buffer);
  let binary2 = "";
  const chunk_size = 32768;
  for (let i5 = 0; i5 < array.length; i5 += chunk_size) {
    const chunk = array.subarray(i5, i5 + chunk_size);
    binary2 += String.fromCharCode.apply(null, chunk);
  }
  return btoa(binary2);
}
function decode_legacy(base64) {
  const binary_string = atob(base64);
  const len = binary_string.length;
  const array = new Uint8Array(len);
  for (let i5 = 0; i5 < len; i5++) array[i5] = binary_string.charCodeAt(i5);
  return array.buffer;
}
var native = typeof Uint8Array.fromBase64 === "function";
var buffer = typeof process === "object" && process.versions?.node !== void 0;
var encode64 = native ? encode_native : buffer ? encode_buffer : encode_legacy;
var decode64 = native ? decode_native : buffer ? decode_buffer : decode_legacy;
function merge_operations(defaults, overrides) {
  if (!overrides) return defaults;
  const merged = {};
  for (const key of Object.keys(defaults)) merged[key] = overrides[key] ?? defaults[key];
  return merged;
}
var NOT_PLAIN = /* @__PURE__ */ Object.freeze({ kind: "not-plain" });
var SYMBOL_KEYS = /* @__PURE__ */ Object.freeze({ kind: "symbol-keys" });
var default_stringify_operations = /* @__PURE__ */ Object.freeze({
  identify: (value) => value,
  typeOf: (value) => value === null ? "null" : typeof value,
  toPrimitive: (value) => value,
  tagOf: (value) => get_type(value),
  isThenable: (value) => typeof value.then === "function",
  toPromise: (thenable) => Promise.resolve(thenable),
  unbox: (boxed) => boxed.valueOf(),
  toISOString: (date) => isNaN(date.getDate()) ? "" : date.toISOString(),
  toStringValue: (value) => value.toString(),
  regExpInfo: (regexp) => ({
    source: regexp.source,
    flags: regexp.flags
  }),
  valuesOf: (set) => set,
  entriesOf: (map) => map,
  viewInfo: (view) => {
    if (is_buffer(view)) view = new Uint8Array(view);
    return {
      buffer: view.buffer,
      byteOffset: view.byteOffset,
      byteLength: view.byteLength,
      length: view.length,
      bufferByteLength: view.buffer.byteLength
    };
  },
  toArrayBuffer: (buffer2) => buffer2,
  lengthOf: (array) => array.length,
  hasOwn: (value, key) => Object.hasOwn(value, key),
  indicesOf: (array) => valid_array_indices(array),
  shapeOf: (value) => {
    if (!is_plain_object(value)) return NOT_PLAIN;
    if (enumerable_symbols(value).length > 0) return SYMBOL_KEYS;
    return {
      kind: Object.getPrototypeOf(value) === null ? "null-proto" : "plain",
      keys: Object.keys(value)
    };
  },
  get: (value, key) => value[key]
});
var array_buffer_byte_length = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength")?.get;
var shared_array_buffer_byte_length = typeof SharedArrayBuffer === "undefined" ? void 0 : Object.getOwnPropertyDescriptor(SharedArrayBuffer.prototype, "byteLength")?.get;
var default_parse_operations = /* @__PURE__ */ Object.freeze({
  fromPrimitive: (primitive) => primitive,
  fromISOString: (iso) => new Date(iso),
  fromStringValue: (tag, text) => {
    if (tag === "URL") return new URL(text);
    if (tag === "URLSearchParams") return new URLSearchParams(text);
    return Temporal[tag.slice(9)].from(text);
  },
  fromArrayBuffer: (buffer2) => buffer2,
  fromRegExpInfo: (source, flags) => new RegExp(source, flags),
  fromViewInfo: (tag, buffer2, byteOffset, length) => {
    try {
      array_buffer_byte_length.call(buffer2);
    } catch (error2) {
      if (!shared_array_buffer_byte_length) throw error2;
      shared_array_buffer_byte_length.call(buffer2);
    }
    const Constructor = globalThis[tag];
    return byteOffset !== void 0 ? new Constructor(buffer2, byteOffset, length) : new Constructor(buffer2);
  },
  box: (value) => Object(value),
  createArray: (length) => new Array(length),
  createSparseArray: (length) => {
    const array = [];
    array[MAX_ARRAY_INDEX] = void 0;
    delete array[MAX_ARRAY_INDEX];
    array.length = length;
    return array;
  },
  createObject: () => ({}),
  createNullPrototypeObject: () => /* @__PURE__ */ Object.create(null),
  createSet: () => /* @__PURE__ */ new Set(),
  createMap: () => /* @__PURE__ */ new Map(),
  set: (target, key, value) => {
    target[key] = value;
  },
  addValue: (set, value) => {
    set.add(value);
  },
  addEntry: (map, key, value) => {
    map.set(key, value);
  }
});
function invalid() {
  throw new Error("Invalid input");
}
function parse(serialized, revivers, options) {
  return unflatten(JSON.parse(serialized), revivers, options);
}
function unflatten(parsed, revivers, options) {
  const ops = merge_operations(default_parse_operations, options?.operations);
  if (typeof parsed === "number") return hydrate(parsed, true);
  if (!Array.isArray(parsed) || parsed.length === 0) invalid();
  const values = parsed;
  const hydrated = Array(values.length);
  let hydrating = null;
  function get_raw(index) {
    if (!is_valid_array_index(index) || index >= values.length) invalid();
    return values[index];
  }
  function hydrate(index, standalone = false) {
    if (index === -1) return ops.fromPrimitive(void 0);
    if (index === -3) return ops.fromPrimitive(NaN);
    if (index === -4) return ops.fromPrimitive(Infinity);
    if (index === -5) return ops.fromPrimitive(-Infinity);
    if (index === -6) return ops.fromPrimitive(-0);
    if (standalone || typeof index !== "number") invalid();
    if (index in hydrated) return hydrated[index];
    if (index >= values.length) invalid();
    const value = values[index];
    if (!value || typeof value !== "object") hydrated[index] = ops.fromPrimitive(value);
    else if (Array.isArray(value)) {
      if (typeof value[0] === "string") {
        const type = value[0];
        const reviver = revivers && Object.hasOwn(revivers, type) ? revivers[type] : void 0;
        if (reviver) {
          let i5 = value[1];
          if (typeof i5 !== "number") i5 = values.push(value[1]) - 1;
          if (Object.hasOwn(hydrated, i5)) return hydrated[index] = reviver(hydrated[i5]);
          hydrating ??= /* @__PURE__ */ new Set();
          if (hydrating.has(i5)) throw new Error("Invalid circular reference");
          hydrating.add(i5);
          hydrated[index] = reviver(hydrate(i5));
          hydrating.delete(i5);
          return hydrated[index];
        }
        switch (type) {
          case "Date":
            hydrated[index] = ops.fromISOString(value[1]);
            break;
          case "Set":
            const set = ops.createSet();
            hydrated[index] = set;
            for (let i5 = 1; i5 < value.length; i5 += 1) ops.addValue(set, hydrate(value[i5]));
            break;
          case "Map":
            const map = ops.createMap();
            hydrated[index] = map;
            for (let i5 = 1; i5 < value.length; i5 += 2) ops.addEntry(map, hydrate(value[i5]), hydrate(value[i5 + 1]));
            break;
          case "RegExp":
            hydrated[index] = ops.fromRegExpInfo(value[1], value[2]);
            break;
          case "Object": {
            const wrapped_index = value[1];
            if (!(wrapped_index === -3 || wrapped_index === -4 || wrapped_index === -5 || wrapped_index === -6)) {
              const wrapped = get_raw(wrapped_index);
              const is_bigint = Array.isArray(wrapped) && wrapped[0] === "BigInt";
              if ((wrapped === void 0 || typeof wrapped === "object") && !is_bigint) invalid();
            }
            hydrated[index] = ops.box(hydrate(wrapped_index));
            break;
          }
          case "BigInt":
            hydrated[index] = ops.fromPrimitive(BigInt(value[1]));
            break;
          case "null":
            const obj = ops.createNullPrototypeObject();
            hydrated[index] = obj;
            for (let i5 = 1; i5 < value.length; i5 += 2) {
              const key = value[i5];
              if (typeof key !== "string") throw new Error("Cannot parse an object with a non-string key");
              if (key === "__proto__") throw new Error("Cannot parse an object with a `__proto__` property");
              ops.set(obj, key, hydrate(value[i5 + 1]));
            }
            break;
          case "Int8Array":
          case "Uint8Array":
          case "Uint8ClampedArray":
          case "Int16Array":
          case "Uint16Array":
          case "Float16Array":
          case "Int32Array":
          case "Uint32Array":
          case "Float32Array":
          case "Float64Array":
          case "BigInt64Array":
          case "BigUint64Array":
          case "DataView": {
            const buffer_index = value[1];
            const raw = get_raw(buffer_index);
            if (!Array.isArray(raw) || raw[0] !== "ArrayBuffer") invalid();
            const buffer2 = hydrate(buffer_index);
            hydrated[index] = ops.fromViewInfo(type, buffer2, value[2], value[3]);
            break;
          }
          case "ArrayBuffer": {
            const base64 = value[1];
            if (typeof base64 !== "string") throw new Error("Invalid ArrayBuffer encoding");
            hydrated[index] = ops.fromArrayBuffer(decode64(base64));
            break;
          }
          case "URL":
          case "URLSearchParams":
          case "Temporal.Duration":
          case "Temporal.Instant":
          case "Temporal.PlainDate":
          case "Temporal.PlainTime":
          case "Temporal.PlainDateTime":
          case "Temporal.PlainMonthDay":
          case "Temporal.PlainYearMonth":
          case "Temporal.ZonedDateTime":
            hydrated[index] = ops.fromStringValue(type, value[1]);
            break;
          default:
            throw new Error(`Unknown type ${type}`);
        }
      } else if (value[0] === -7) {
        const len = value[1];
        if (!is_valid_array_len(len)) invalid();
        const array = ops.createSparseArray(len);
        hydrated[index] = array;
        for (let i5 = 2; i5 < value.length; i5 += 2) {
          const idx = value[i5];
          if (!is_valid_array_index(idx) || idx >= len) invalid();
          ops.set(array, idx, hydrate(value[i5 + 1]));
        }
      } else {
        const array = ops.createArray(value.length);
        hydrated[index] = array;
        for (let i5 = 0; i5 < value.length; i5 += 1) {
          const n3 = value[i5];
          if (n3 === -2) continue;
          ops.set(array, i5, hydrate(n3));
        }
      }
    } else {
      const object2 = ops.createObject();
      hydrated[index] = object2;
      for (const key of Object.keys(value)) {
        if (key === "__proto__") throw new Error("Cannot parse an object with a `__proto__` property");
        ops.set(object2, key, hydrate(value[key]));
      }
    }
    return hydrated[index];
  }
  return hydrate(0);
}
function stringify(value, reducers, options) {
  const stringified = run(false, value, reducers, options);
  return typeof stringified === "string" ? stringified : `[${stringified.join(",")}]`;
}
function run(async, value, reducers, options) {
  const ops = merge_operations(default_stringify_operations, options?.operations);
  const stringified = [];
  const indexes = /* @__PURE__ */ new Map();
  const custom = [];
  if (reducers) for (const key of Object.getOwnPropertyNames(reducers)) custom.push({
    key,
    fn: reducers[key]
  });
  let keys = [];
  let p4 = 0;
  function error2(message, thing) {
    throw new DevalueError(message, format_path(keys, (key) => {
      const key_type = ops.typeOf(key);
      return key_type !== "object" && key_type !== "function" && key_type !== "symbol" ? stringify_primitive(ops.toPrimitive(key)) : "...";
    }), thing, value);
  }
  function flatten(thing, index2) {
    const type = ops.typeOf(thing);
    if (type === "undefined") return -1;
    let number;
    if (type === "number") {
      number = ops.toPrimitive(thing);
      if (Number.isNaN(number)) return -3;
      if (number === Infinity) return -4;
      if (number === -Infinity) return -5;
      if (number === 0 && 1 / number < 0) return -6;
    }
    const id = ops.identify(thing);
    if (indexes.has(id)) return indexes.get(id);
    index2 ??= p4++;
    indexes.set(id, index2);
    for (const { key, fn: fn2 } of custom) {
      const value2 = fn2(thing);
      if (value2) {
        stringified[index2] = `["${key}",${flatten(value2)}]`;
        return index2;
      }
    }
    if (type === "function") error2(`Cannot stringify a function`, thing);
    else if (type === "symbol") error2(`Cannot stringify a Symbol primitive`, thing);
    let str = "";
    if (type !== "object") str = stringify_primitive(type === "number" ? number : ops.toPrimitive(thing));
    else if (ops.isThenable(thing)) {
      if (!async) error2(`Cannot stringify a Promise or thenable \u2014 use stringifyAsync instead`, thing);
      const prev_keys = keys.slice();
      str = ops.toPromise(thing).then((value2) => {
        keys = prev_keys;
        const i5 = flatten(value2, index2);
        if (i5 < 0) stringified[index2] = i5;
      });
      str.catch(() => {
      });
    } else {
      const tag = ops.tagOf(thing);
      switch (tag) {
        case "Number":
        case "String":
        case "Boolean":
        case "BigInt":
          str = `["Object",${flatten(ops.unbox(thing))}]`;
          break;
        case "Date":
          str = `["Date","${ops.toISOString(thing)}"]`;
          break;
        case "URL":
          str = `["URL",${stringify_string(ops.toStringValue(thing))}]`;
          break;
        case "URLSearchParams":
          str = `["URLSearchParams",${stringify_string(ops.toStringValue(thing))}]`;
          break;
        case "RegExp":
          const { source, flags } = ops.regExpInfo(thing);
          str = flags ? `["RegExp",${stringify_string(source)},"${flags}"]` : `["RegExp",${stringify_string(source)}]`;
          break;
        case "Array": {
          let mostly_dense = false;
          const length = ops.lengthOf(thing);
          str = "[";
          for (let i5 = 0; i5 < length; i5 += 1) {
            if (i5 > 0) str += ",";
            if (ops.hasOwn(thing, i5)) {
              keys.push(i5);
              str += flatten(ops.get(thing, i5));
              keys.pop();
            } else if (mostly_dense) str += -2;
            else {
              const populated_keys = ops.indicesOf(thing);
              const population = populated_keys.length;
              const d4 = String(length).length;
              if ((length - population) * 3 > 4 + d4 + population * (d4 + 1)) {
                str = "[-7," + length;
                for (let j5 = 0; j5 < populated_keys.length; j5++) {
                  const key = populated_keys[j5];
                  keys.push(+key);
                  str += "," + key + "," + flatten(ops.get(thing, key));
                  keys.pop();
                }
                break;
              } else {
                mostly_dense = true;
                str += -2;
              }
            }
          }
          str += "]";
          break;
        }
        case "Set":
          str = '["Set"';
          for (const value2 of ops.valuesOf(thing)) str += `,${flatten(value2)}`;
          str += "]";
          break;
        case "Map":
          str = '["Map"';
          for (const [key, value2] of ops.entriesOf(thing)) {
            keys.push(MAP_KEY, key);
            str += `,${flatten(key)},${flatten(value2)}`;
            keys.pop();
            keys.pop();
          }
          str += "]";
          break;
        case "Int8Array":
        case "Uint8Array":
        case "Uint8ClampedArray":
        case "Int16Array":
        case "Uint16Array":
        case "Float16Array":
        case "Int32Array":
        case "Uint32Array":
        case "Float32Array":
        case "Float64Array":
        case "BigInt64Array":
        case "BigUint64Array": {
          const info2 = ops.viewInfo(thing);
          str = '["' + tag + '",' + flatten(info2.buffer);
          if (info2.byteLength !== info2.bufferByteLength) str += `,${info2.byteOffset},${info2.length}`;
          str += "]";
          break;
        }
        case "DataView": {
          const info2 = ops.viewInfo(thing);
          str = '["' + tag + '",' + flatten(info2.buffer);
          if (info2.byteLength !== info2.bufferByteLength) str += `,${info2.byteOffset},${info2.byteLength}`;
          str += "]";
          break;
        }
        case "ArrayBuffer":
          str = `["ArrayBuffer","${encode64(ops.toArrayBuffer(thing))}"]`;
          break;
        case "Temporal.Duration":
        case "Temporal.Instant":
        case "Temporal.PlainDate":
        case "Temporal.PlainTime":
        case "Temporal.PlainDateTime":
        case "Temporal.PlainMonthDay":
        case "Temporal.PlainYearMonth":
        case "Temporal.ZonedDateTime":
          str = `["${tag}",${stringify_string(ops.toStringValue(thing))}]`;
          break;
        default: {
          const shape = ops.shapeOf(thing);
          if (shape.kind === "not-plain") error2(`Cannot stringify arbitrary non-POJOs`, thing);
          if (shape.kind === "symbol-keys") error2(`Cannot stringify POJOs with symbolic keys`, thing);
          if (shape.kind === "null-proto") {
            str = '["null"';
            for (const key of shape.keys) {
              if (key === "__proto__") error2(`Cannot stringify objects with __proto__ keys`, thing);
              keys.push(key);
              str += `,${quote_key(key)},${flatten(ops.get(thing, key))}`;
              keys.pop();
            }
            str += "]";
          } else {
            str = "{";
            let started = false;
            for (const key of shape.keys) {
              if (key === "__proto__") error2(`Cannot stringify objects with __proto__ keys`, thing);
              if (started) str += ",";
              started = true;
              keys.push(key);
              str += `${quote_key(key)}:${flatten(ops.get(thing, key))}`;
              keys.pop();
            }
            str += "}";
          }
        }
      }
    }
    stringified[index2] = str;
    return index2;
  }
  const index = flatten(value);
  if (index < 0) return `${index}`;
  return stringified;
}
function stringify_primitive(thing) {
  const type = typeof thing;
  if (type === "string") return stringify_string(thing);
  if (thing === void 0) return (-1).toString();
  if (thing === 0 && 1 / thing < 0) return (-6).toString();
  if (type === "bigint") return `["BigInt","${thing}"]`;
  return String(thing);
}
var ACTION_QUERY_PARAMS = {
  actionName: "_action",
  actionPayload: "_astroActionPayload"
};
var codeToStatusMap = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  PAYMENT_REQUIRED: 402,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  NOT_ACCEPTABLE: 406,
  PROXY_AUTHENTICATION_REQUIRED: 407,
  REQUEST_TIMEOUT: 408,
  CONFLICT: 409,
  GONE: 410,
  LENGTH_REQUIRED: 411,
  PRECONDITION_FAILED: 412,
  CONTENT_TOO_LARGE: 413,
  URI_TOO_LONG: 414,
  UNSUPPORTED_MEDIA_TYPE: 415,
  RANGE_NOT_SATISFIABLE: 416,
  EXPECTATION_FAILED: 417,
  MISDIRECTED_REQUEST: 421,
  UNPROCESSABLE_CONTENT: 422,
  LOCKED: 423,
  FAILED_DEPENDENCY: 424,
  TOO_EARLY: 425,
  UPGRADE_REQUIRED: 426,
  PRECONDITION_REQUIRED: 428,
  TOO_MANY_REQUESTS: 429,
  REQUEST_HEADER_FIELDS_TOO_LARGE: 431,
  UNAVAILABLE_FOR_LEGAL_REASONS: 451,
  INTERNAL_SERVER_ERROR: 500,
  NOT_IMPLEMENTED: 501,
  BAD_GATEWAY: 502,
  SERVICE_UNAVAILABLE: 503,
  GATEWAY_TIMEOUT: 504,
  HTTP_VERSION_NOT_SUPPORTED: 505,
  VARIANT_ALSO_NEGOTIATES: 506,
  INSUFFICIENT_STORAGE: 507,
  LOOP_DETECTED: 508,
  NETWORK_AUTHENTICATION_REQUIRED: 511
};
var statusToCodeMap = Object.fromEntries(Object.entries(codeToStatusMap).map(([key, value]) => [value, key]));
var ActionError = class ActionError2 extends Error {
  type = "AstroActionError";
  code = "INTERNAL_SERVER_ERROR";
  status = 500;
  constructor(params) {
    super(params.message);
    this.code = params.code;
    this.status = ActionError2.codeToStatus(params.code);
    if (params.stack) this.stack = params.stack;
  }
  static codeToStatus(code) {
    return codeToStatusMap[code];
  }
  static statusToCode(status) {
    return statusToCodeMap[status] ?? "INTERNAL_SERVER_ERROR";
  }
  static fromJson(body) {
    if (isInputError(body)) return new ActionInputError(body.issues);
    if (isActionError(body)) return new ActionError2(body);
    return new ActionError2({ code: "INTERNAL_SERVER_ERROR" });
  }
};
function isActionError(error2) {
  return typeof error2 === "object" && error2 != null && "type" in error2 && error2.type === "AstroActionError";
}
function isInputError(error2) {
  return typeof error2 === "object" && error2 != null && "type" in error2 && error2.type === "AstroActionInputError" && "issues" in error2 && Array.isArray(error2.issues);
}
var ActionInputError = class extends ActionError {
  type = "AstroActionInputError";
  issues;
  fields;
  constructor(issues) {
    super({
      message: `Failed to validate: ${JSON.stringify(issues, null, 2)}`,
      code: "BAD_REQUEST"
    });
    this.issues = issues;
    this.fields = {};
    for (const issue of issues) if (issue.path.length > 0) {
      const key = issue.path[0].toString();
      this.fields[key] ??= [];
      this.fields[key]?.push(issue.message);
    }
  }
};
function deserializeActionResult(res) {
  if (res.type === "error") {
    let json2;
    try {
      json2 = JSON.parse(res.body);
    } catch {
      return {
        data: void 0,
        error: new ActionError({
          message: res.body,
          code: "INTERNAL_SERVER_ERROR"
        })
      };
    }
    if (Object.assign({
      "ASSETS_PREFIX": void 0,
      "BASE_URL": "/",
      "DEV": false,
      "MODE": "production",
      "PROD": true,
      "SITE": void 0,
      "SSR": true
    }, {})?.PROD) return {
      error: ActionError.fromJson(json2),
      data: void 0
    };
    else {
      const error2 = ActionError.fromJson(json2);
      error2.stack = actionResultErrorStack.get();
      return {
        error: error2,
        data: void 0
      };
    }
  }
  if (res.type === "empty") return {
    data: void 0,
    error: void 0
  };
  return {
    data: parse(res.body, { URL: (href) => new URL(href) }),
    error: void 0
  };
}
var actionResultErrorStack = /* @__PURE__ */ (function actionResultErrorStackFn() {
  let errorStack;
  return {
    set(stack) {
      errorStack = stack;
    },
    get() {
      return errorStack;
    }
  };
})();
function getActionQueryString(name) {
  return `?${new URLSearchParams({ [ACTION_QUERY_PARAMS.actionName]: name }).toString()}`;
}
var ENCODED_DOT = "%2E";
function encodeActionPathKey(key) {
  return encodeURIComponent(key).replaceAll(".", ENCODED_DOT);
}
function hasActionPayload(locals) {
  return "_actionPayload" in locals;
}
function createGetActionResult(locals) {
  return (actionFn) => {
    if (!hasActionPayload(locals) || actionFn.toString() !== getActionQueryString(locals._actionPayload.actionName)) return;
    return deserializeActionResult(locals._actionPayload.actionResult);
  };
}
function createCallAction(context) {
  return (baseAction, input) => {
    Reflect.set(context, ACTION_API_CONTEXT_SYMBOL, true);
    return baseAction.bind(context)(input);
  };
}
var cookieNameRegExp = /^[\u0021-\u003A\u003C\u003E-\u007E]+$/;
var cookieValueRegExp = /^[\u0021-\u003A\u003C-\u007E]*$/;
var cookieOctetInvalidRegExp = /[\u0000-\u0020\u007F-\uFFFF",;\\%]/;
var domainValueRegExp = /^([.]?[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)([.][a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i;
var pathValueRegExp = /^[\u0020-\u003A\u003D-\u007E]*$/;
var NullObject = /* @__PURE__ */ (() => {
  const C4 = function() {
  };
  C4.prototype = /* @__PURE__ */ Object.create(null);
  return C4;
})();
function parseCookie(str, options) {
  const obj = new NullObject();
  const len = str.length;
  if (len < 2) return obj;
  const dec = options?.decode ?? defaultDecode;
  let index = 0;
  do {
    const eqIdx = eqIndex(str, index, len);
    if (eqIdx === len) break;
    const endIdx = endIndex(str, index, len);
    if (eqIdx > endIdx) {
      index = str.lastIndexOf(";", eqIdx - 1) + 1;
      continue;
    }
    const key = valueSlice(str, index, eqIdx);
    if (obj[key] === void 0) obj[key] = dec(valueSlice(str, eqIdx + 1, endIdx));
    index = endIdx + 1;
  } while (index < len);
  return obj;
}
function stringifySetCookie(cookie, options) {
  const enc = options?.encode ?? defaultEncode;
  if (!cookieNameRegExp.test(cookie.name)) throw new TypeError(`cookie name is invalid: ${cookie.name}`);
  const value = cookie.value == null ? "" : enc(cookie.value);
  if (enc !== defaultEncode && !cookieValueRegExp.test(value)) throw new TypeError(`cookie value is invalid: ${cookie.value}`);
  let str = cookie.name + "=" + value;
  if (cookie.maxAge !== void 0) {
    if (!Number.isSafeInteger(cookie.maxAge)) throw new TypeError(`cookie maxAge is invalid: ${cookie.maxAge}`);
    str += "; Max-Age=" + cookie.maxAge;
  }
  if (cookie.domain) {
    if (!domainValueRegExp.test(cookie.domain)) throw new TypeError(`cookie domain is invalid: ${cookie.domain}`);
    str += "; Domain=" + cookie.domain;
  }
  if (cookie.path) {
    if (!pathValueRegExp.test(cookie.path)) throw new TypeError(`cookie path is invalid: ${cookie.path}`);
    str += "; Path=" + cookie.path;
  }
  if (cookie.expires) {
    const year = cookie.expires.getUTCFullYear();
    if (!(year >= 1601 && year <= 9999)) throw new TypeError(`cookie expires is invalid: ${cookie.expires}`);
    str += "; Expires=" + cookie.expires.toUTCString();
  }
  if (cookie.httpOnly) str += "; HttpOnly";
  if (cookie.secure) str += "; Secure";
  if (cookie.partitioned) str += "; Partitioned";
  if (cookie.priority) switch (typeof cookie.priority === "string" ? cookie.priority.toLowerCase() : void 0) {
    case "low":
      str += "; Priority=Low";
      break;
    case "medium":
      str += "; Priority=Medium";
      break;
    case "high":
      str += "; Priority=High";
      break;
    default:
      throw new TypeError(`cookie priority is invalid: ${cookie.priority}`);
  }
  if (cookie.sameSite) switch (typeof cookie.sameSite === "string" ? cookie.sameSite.toLowerCase() : cookie.sameSite) {
    case true:
    case "strict":
      str += "; SameSite=Strict";
      break;
    case "lax":
      str += "; SameSite=Lax";
      break;
    case "none":
      str += "; SameSite=None";
      break;
    default:
      throw new TypeError(`cookie sameSite is invalid: ${cookie.sameSite}`);
  }
  return str;
}
function endIndex(str, min, len) {
  const index = str.indexOf(";", min);
  return index === -1 ? len : index;
}
function eqIndex(str, min, len) {
  const index = str.indexOf("=", min);
  return index === -1 ? len : index;
}
function valueSlice(str, min, max) {
  if (min === max) return "";
  let start2 = min;
  let end = max;
  do {
    const code = str.charCodeAt(start2);
    if (code !== 32 && code !== 9) break;
  } while (++start2 < end);
  while (end > start2) {
    const code = str.charCodeAt(end - 1);
    if (code !== 32 && code !== 9) break;
    end--;
  }
  return str.slice(start2, end);
}
function defaultDecode(str) {
  if (str.indexOf("%") === -1) return str;
  try {
    return decodeURIComponent(str);
  } catch (e4) {
    return str;
  }
}
function defaultEncode(str) {
  return cookieOctetInvalidRegExp.test(str) ? encodeURIComponent(str) : str;
}
var DELETED_EXPIRATION = /* @__PURE__ */ new Date(0);
var DELETED_VALUE = "deleted";
var responseSentSymbol2 = /* @__PURE__ */ Symbol.for("astro.responseSent");
var identity = (value) => value;
var AstroCookie = class {
  value;
  constructor(value) {
    this.value = value;
  }
  json() {
    if (this.value === void 0) throw new Error(`Cannot convert undefined to an object.`);
    return JSON.parse(this.value);
  }
  number() {
    return Number(this.value);
  }
  boolean() {
    if (this.value === "false") return false;
    if (this.value === "0") return false;
    return Boolean(this.value);
  }
};
var AstroCookies = class {
  #request;
  #requestValues;
  #outgoing;
  #consumed;
  #logger;
  constructor(request, logger) {
    this.#request = request;
    this.#requestValues = null;
    this.#outgoing = null;
    this.#consumed = false;
    this.#logger = logger;
  }
  /**
  * Astro.cookies.delete(key) is used to delete a cookie. Using this method will result
  * in a Set-Cookie header added to the response.
  * @param key The cookie to delete
  * @param options Options related to this deletion, such as the path of the cookie.
  */
  delete(key, options) {
    this.#ensureOutgoingMap().set(key, [
      DELETED_VALUE,
      stringifySetCookie({
        ...options,
        name: key,
        value: DELETED_VALUE,
        expires: DELETED_EXPIRATION,
        maxAge: void 0
      }),
      false
    ]);
  }
  /**
  * Astro.cookies.get(key) is used to get a cookie value. The cookie value is read from the
  * request. If you have set a cookie via Astro.cookies.set(key, value), the value will be taken
  * from that set call, overriding any values already part of the request.
  * @param key The cookie to get.
  * @returns An object containing the cookie value as well as convenience methods for converting its value.
  */
  get(key, options = void 0) {
    if (this.#outgoing?.has(key)) {
      let [serializedValue, , isSetValue] = this.#outgoing.get(key);
      if (isSetValue) return new AstroCookie(serializedValue);
      else return;
    }
    const decode = options?.decode ?? decodeURIComponent;
    const values = this.#ensureParsed();
    if (key in values) {
      const value = values[key];
      if (value !== void 0) {
        let decodedValue;
        try {
          decodedValue = decode(value);
        } catch (_error) {
          decodedValue = value;
        }
        return new AstroCookie(decodedValue);
      }
    }
  }
  /**
  * Astro.cookies.has(key) returns a boolean indicating whether this cookie is either
  * part of the initial request or set via Astro.cookies.set(key)
  * @param key The cookie to check for.
  * @param _options This parameter is no longer used.
  * @returns
  */
  has(key, _options) {
    if (this.#outgoing?.has(key)) {
      let [, , isSetValue] = this.#outgoing.get(key);
      return isSetValue;
    }
    return this.#ensureParsed()[key] !== void 0;
  }
  /**
  * Astro.cookies.set(key, value) is used to set a cookie's value. If provided
  * an object it will be stringified via JSON.stringify(value). Additionally you
  * can provide options customizing how this cookie will be set, such as setting httpOnly
  * in order to prevent the cookie from being read in client-side JavaScript.
  * @param key The name of the cookie to set.
  * @param value A value, either a string or other primitive or an object.
  * @param options Options for the cookie, such as the path and security settings.
  */
  set(key, value, options) {
    if (this.#consumed) this.#logger.warn("SKIP_FORMAT", "Astro.cookies.set() was called after the cookies had already been sent to the browser.\nThis may have happened if this method was called in an imported component.\nPlease make sure that Astro.cookies.set() is only called in the frontmatter of the main page.");
    let serializedValue;
    if (typeof value === "string") serializedValue = value;
    else {
      let toStringValue = value.toString();
      if (toStringValue === Object.prototype.toString.call(value)) serializedValue = JSON.stringify(value);
      else serializedValue = toStringValue;
    }
    const { encode, ...attributes } = options ?? {};
    this.#ensureOutgoingMap().set(key, [
      serializedValue,
      stringifySetCookie({
        ...attributes,
        name: key,
        value: serializedValue
      }, { encode }),
      true
    ]);
    if (this.#request[responseSentSymbol2]) throw new AstroError({ ...ResponseSentError });
  }
  /**
  * Merges a new AstroCookies instance into the current instance. Any new cookies
  * will be added to the current instance, overwriting any existing cookies with the same name.
  */
  merge(cookies) {
    const outgoing = cookies.#outgoing;
    if (outgoing) for (const [key, value] of outgoing) this.#ensureOutgoingMap().set(key, value);
  }
  /**
  * Astro.cookies.header() returns an iterator for the cookies that have previously
  * been set by either Astro.cookies.set() or Astro.cookies.delete().
  * This method is primarily used by adapters to set the header on outgoing responses.
  * @returns
  */
  *headers() {
    if (this.#outgoing == null) return;
    for (const [, value] of this.#outgoing) yield value[1];
  }
  /**
  * Marks the cookies as consumed and returns the header values.
  * After consumption, any subsequent `set()` calls will warn.
  */
  consume() {
    this.#consumed = true;
    return this.headers();
  }
  /**
  * @deprecated Use the instance method `cookies.consume()` instead.
  * Kept for backward compatibility with adapters.
  */
  static consume(cookies) {
    return cookies.consume();
  }
  #ensureParsed() {
    if (!this.#requestValues) this.#parse();
    if (!this.#requestValues) this.#requestValues = /* @__PURE__ */ Object.create(null);
    return this.#requestValues;
  }
  #ensureOutgoingMap() {
    if (!this.#outgoing) this.#outgoing = /* @__PURE__ */ new Map();
    return this.#outgoing;
  }
  #parse() {
    const raw = this.#request.headers.get("cookie");
    if (!raw) return;
    this.#requestValues = parseCookie(raw, { decode: identity });
  }
};
var astroCookiesSymbol = /* @__PURE__ */ Symbol.for("astro.cookies");
function attachCookiesToResponse(response, cookies) {
  Reflect.set(response, astroCookiesSymbol, cookies);
}
function getCookiesFromResponse(response) {
  let cookies = Reflect.get(response, astroCookiesSymbol);
  if (cookies != null) return cookies;
  else return;
}
function* getSetCookiesFromResponse(response) {
  const cookies = getCookiesFromResponse(response);
  if (!cookies) return [];
  for (const headerValue of cookies.consume()) yield headerValue;
  return [];
}
function getPattern(segments, base, addTrailingSlash) {
  const pathname = segments.map((segment) => {
    if (segment.length === 1 && segment[0].spread) return "(?:\\/(.*?))?";
    else return "\\/" + segment.map((part) => {
      if (part.spread) return "(.*?)";
      else if (part.dynamic) return "([^/]+?)";
      else return part.content.normalize().replace(/\?/g, "%3F").replace(/#/g, "%23").replace(/%5B/g, "[").replace(/%5D/g, "]").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }).join("");
  }).join("");
  const trailing = addTrailingSlash && segments.length ? getTrailingSlashPattern(addTrailingSlash) : "$";
  let initial = "\\/";
  if (addTrailingSlash === "never" && base !== "/" && pathname !== "") initial = "";
  return new RegExp(`^${pathname || initial}${trailing}`);
}
function getTrailingSlashPattern(addTrailingSlash) {
  if (addTrailingSlash === "always") return "\\/$";
  if (addTrailingSlash === "never") return "$";
  return "\\/?$";
}
function getFunctionExpression(slot) {
  if (!slot) return;
  const expressions = slot?.expressions?.filter((e4) => isRenderInstruction(e4) === false || isRenderTemplateResult(e4));
  if (expressions?.length !== 1) return;
  const expression = expressions[0];
  if (isRenderTemplateResult(expression)) return getFunctionExpression(expression);
  return expression;
}
var Slots = class {
  #result;
  #slots;
  #logger;
  constructor(result, slots, logger) {
    this.#result = result;
    this.#slots = slots;
    this.#logger = logger;
    if (slots) for (const key of Object.keys(slots)) {
      if (this[key] !== void 0) throw new AstroError({
        ...ReservedSlotName,
        message: ReservedSlotName.message(key)
      });
      Object.defineProperty(this, key, {
        get() {
          return true;
        },
        enumerable: true
      });
    }
  }
  has(name) {
    if (!this.#slots) return false;
    return Boolean(this.#slots[name]);
  }
  async render(name, args = []) {
    if (!this.#slots || !this.has(name)) return;
    const result = this.#result;
    if (!Array.isArray(args)) this.#logger.warn(null, `Expected second parameter to be an array, received a ${typeof args}. If you're trying to pass an array as a single argument and getting unexpected results, make sure you're passing your array as an item of an array. Ex: Astro.slots.render('default', [["Hello", "World"]])`);
    else if (args.length > 0) {
      const slotValue = this.#slots[name];
      const component = typeof slotValue === "function" ? await slotValue(result) : await slotValue;
      const expression = getFunctionExpression(component);
      if (expression) {
        const slot = async () => typeof expression === "function" ? expression(...args) : expression;
        return await renderSlotToString(result, slot).then((res) => {
          return res;
        });
      }
      if (typeof component === "function") return await renderJSX(result, component(...args)).then((res) => res instanceof SlotString ? chunkToString(result, res) : res != null ? String(res) : res);
    }
    const content = await renderSlotToString(result, this.#slots[name]);
    return chunkToString(result, content);
  }
};
function deduplicateDirectiveValues(existingDirective, newDirective) {
  const [directiveName, ...existingValues] = existingDirective.split(/\s+/).filter(Boolean);
  const [newDirectiveName, ...newValues] = newDirective.split(/\s+/).filter(Boolean);
  if (directiveName !== newDirectiveName) return;
  return `${directiveName} ${Array.from(/* @__PURE__ */ new Set([...existingValues, ...newValues])).join(" ")}`;
}
function pushDirective(directives, newDirective) {
  if (directives.length === 0) return [newDirective];
  const finalDirectives = [];
  let matched = false;
  for (const directive of directives) {
    if (matched) {
      finalDirectives.push(directive);
      continue;
    }
    const result = deduplicateDirectiveValues(directive, newDirective);
    if (result) {
      finalDirectives.push(result);
      matched = true;
    } else finalDirectives.push(directive);
  }
  if (!matched) finalDirectives.push(newDirective);
  return finalDirectives;
}
function computeFallbackRoute(options) {
  const { pathname, responseStatus, fallback, fallbackType, locales, defaultLocale, strategy } = options;
  if (responseStatus !== 404) return { type: "none" };
  if (!fallback || Object.keys(fallback).length === 0) return { type: "none" };
  const segments = pathname.split("/");
  const urlLocale = segments.find((segment) => {
    for (const locale of locales) if (typeof locale === "string") {
      if (locale === segment) return true;
    } else if (locale.path === segment) return true;
    return false;
  });
  if (!urlLocale) return { type: "none" };
  if (!Object.keys(fallback).includes(urlLocale)) return { type: "none" };
  const pathFallbackLocale = fallback[urlLocale];
  const localeIndex = segments.indexOf(urlLocale);
  let newPathname;
  if (pathFallbackLocale === defaultLocale && strategy === "pathname-prefix-other-locales") {
    segments.splice(localeIndex, 1);
    newPathname = segments.join("/") || "/";
  } else {
    segments[localeIndex] = pathFallbackLocale;
    newPathname = segments.join("/");
  }
  return {
    type: fallbackType,
    pathname: newPathname
  };
}
var I18nRouter = class {
  #strategy;
  #defaultLocale;
  #locales;
  #base;
  #serverIslandRoutePrefix;
  #domains;
  constructor(options) {
    this.#strategy = options.strategy;
    this.#defaultLocale = options.defaultLocale;
    this.#locales = options.locales;
    this.#base = options.base === "/" ? "/" : removeTrailingForwardSlash(options.base || "");
    this.#serverIslandRoutePrefix = `${this.#base === "/" ? "" : this.#base}${options.serverIslandRoutePrefix ?? "/_server-islands/"}`;
    this.#domains = options.domains;
  }
  /**
  * Evaluate routing strategy for a pathname.
  * Returns decision object (not HTTP Response).
  */
  match(pathname, context) {
    if (this.shouldSkipProcessing(pathname, context)) return { type: "continue" };
    switch (this.#strategy) {
      case "manual":
        return { type: "continue" };
      case "pathname-prefix-always":
        return this.matchPrefixAlways(pathname, context);
      case "domains-prefix-always":
        if (this.localeHasntDomain(context.currentLocale, context.currentDomain)) return { type: "continue" };
        return this.matchPrefixAlways(pathname, context);
      case "pathname-prefix-other-locales":
        return this.matchPrefixOtherLocales(pathname, context);
      case "domains-prefix-other-locales":
        if (this.localeHasntDomain(context.currentLocale, context.currentDomain)) return { type: "continue" };
        return this.matchPrefixOtherLocales(pathname, context);
      case "pathname-prefix-always-no-redirect":
        return this.matchPrefixAlwaysNoRedirect(pathname, context);
      case "domains-prefix-always-no-redirect":
        if (this.localeHasntDomain(context.currentLocale, context.currentDomain)) return { type: "continue" };
        return this.matchPrefixAlwaysNoRedirect(pathname, context);
      default:
        return { type: "continue" };
    }
  }
  /**
  * Check if i18n processing should be skipped for this request
  */
  shouldSkipProcessing(pathname, context) {
    for (const page20 of STATUS_CODE_PAGES) if (pathname.includes(page20)) return true;
    if (pathname.startsWith(this.#serverIslandRoutePrefix)) return true;
    if (context.isReroute) return true;
    if (context.routeType && context.routeType !== "page" && context.routeType !== "fallback") return true;
    return false;
  }
  /**
  * Strategy: pathname-prefix-always
  * All locales must have a prefix, including the default locale.
  */
  matchPrefixAlways(pathname, context) {
    if (pathname === this.#base + "/" || pathname === this.#base) return {
      type: "redirect",
      location: `${this.#base === "/" ? "" : this.#base}/${this.#defaultLocale}`
    };
    if (!context.allowUnprefixedPath && !pathHasLocale(pathname, this.#locales)) return { type: "notFound" };
    return { type: "continue" };
  }
  /**
  * Strategy: pathname-prefix-other-locales
  * Default locale has no prefix, other locales must have a prefix.
  */
  matchPrefixOtherLocales(pathname, _context) {
    let pathnameContainsDefaultLocale = false;
    for (const segment of pathname.split("/")) if (normalizeTheLocale(segment) === normalizeTheLocale(this.#defaultLocale)) {
      pathnameContainsDefaultLocale = true;
      break;
    }
    if (pathnameContainsDefaultLocale) return {
      type: "notFound",
      location: pathname.replace(`/${this.#defaultLocale}`, "")
    };
    return { type: "continue" };
  }
  /**
  * Strategy: pathname-prefix-always-no-redirect
  * Like prefix-always but allows root to serve instead of redirecting
  */
  matchPrefixAlwaysNoRedirect(pathname, context) {
    if (pathname === this.#base + "/" || pathname === this.#base) return { type: "continue" };
    if (!context.allowUnprefixedPath && !pathHasLocale(pathname, this.#locales)) return { type: "notFound" };
    return { type: "continue" };
  }
  /**
  * Check if the current locale doesn't belong to the configured domain.
  * Used for domain-based routing strategies.
  */
  localeHasntDomain(currentLocale, currentDomain) {
    if (!this.#domains || !currentDomain) return false;
    if (!currentLocale) return false;
    const localesForDomain = this.#domains[currentDomain];
    if (!localesForDomain) return true;
    return !localesForDomain.includes(currentLocale);
  }
};
function compileI18n(i18n, base, trailingSlash, format, serverIslandRoutePrefix) {
  return {
    config: i18n,
    base,
    trailingSlash,
    format,
    router: new I18nRouter({
      strategy: i18n.strategy,
      defaultLocale: i18n.defaultLocale,
      locales: i18n.locales,
      base,
      serverIslandRoutePrefix,
      domains: i18n.domainLookupTable ? Object.keys(i18n.domainLookupTable).reduce((acc, domain) => {
        const locale = i18n.domainLookupTable[domain];
        if (!acc[domain]) acc[domain] = [];
        acc[domain].push(locale);
        return acc;
      }, {}) : void 0
    })
  };
}
var i18nMemo = createManifestMemo((manifest2) => {
  const config = manifest2.i18n;
  return config && config.strategy !== "manual" ? compileI18n(config, manifest2.base, manifest2.trailingSlash, manifest2.buildFormat, manifest2.serverIslandRoutePrefix) : null;
});
function getI18n(manifest2) {
  return i18nMemo.get(manifest2);
}
async function finalizeI18n(compiled, state, response) {
  markFeatureUsed(state.manifest, FetchFeatures.i18n);
  const i18n = compiled.config;
  if (state.skipErrorReroute && typeof i18n.fallback === "undefined") return response;
  if (state.responseRouteType !== "page" && state.responseRouteType !== "fallback") return response;
  const url = state.url;
  const currentLocale = state.computeCurrentLocale();
  const routeData = state.routeData;
  const isPrerendered = routeData.prerender;
  const routerContext = {
    currentLocale,
    currentDomain: url.hostname,
    routeType: state.responseRouteType,
    isReroute: false,
    allowUnprefixedPath: routeData.origin === "external" && !routeData.segments?.[0]?.some((part) => part.dynamic)
  };
  const routeDecision = compiled.router.match(url.pathname, routerContext);
  switch (routeDecision.type) {
    case "redirect": {
      let location = routeDecision.location;
      if (shouldAppendForwardSlash(compiled.trailingSlash, compiled.format)) location = appendForwardSlash(location);
      return new Response(null, {
        status: routeDecision.status ?? 302,
        headers: { Location: location }
      });
    }
    case "notFound": {
      if (isPrerendered) {
        const prerenderedRes = new Response(response.body, {
          status: 404,
          headers: response.headers
        });
        state.skipErrorReroute = true;
        if (routeDecision.location) prerenderedRes.headers.set("Location", routeDecision.location);
        return prerenderedRes;
      }
      const headers = new Headers();
      if (routeDecision.location) headers.set("Location", routeDecision.location);
      return new Response(null, {
        status: 404,
        headers
      });
    }
  }
  if (i18n.fallback && i18n.fallbackType) {
    const effectiveStatus = isMissingLocalePage(state, routeData, response) ? 404 : response.status;
    const fallbackDecision = computeFallbackRoute({
      pathname: url.pathname,
      responseStatus: effectiveStatus,
      currentLocale,
      fallback: i18n.fallback,
      fallbackType: i18n.fallbackType,
      locales: i18n.locales,
      defaultLocale: i18n.defaultLocale,
      strategy: i18n.strategy,
      base: compiled.base
    });
    switch (fallbackDecision.type) {
      case "redirect":
        return new Response(null, {
          status: 302,
          headers: { Location: fallbackDecision.pathname + url.search }
        });
      case "rewrite":
        try {
          return await state.rewrite(fallbackDecision.pathname + url.search);
        } catch {
          break;
        }
    }
  }
  return response;
}
function isMissingLocalePage(state, routeData, response) {
  if (state.responseRouteType === "fallback") return true;
  return isFallbackRouteMatch(routeData, state.pathname) && response.status === 302 && !response.headers.has("Location");
}
function getAllCodes(locales) {
  const result = [];
  for (const loopLocale of locales) if (typeof loopLocale === "string") result.push(loopLocale);
  else result.push(...loopLocale.codes);
  return result;
}
function parseLocale(header) {
  if (header === "*") return [{
    locale: header,
    qualityValue: void 0
  }];
  const result = [];
  const localeValues = header.split(",").map((str) => str.trim());
  for (const localeValue of localeValues) {
    const split = localeValue.split(";").map((str) => str.trim());
    const localeName = split[0];
    const qualityValue = split[1];
    if (!split) continue;
    if (qualityValue && qualityValue.startsWith("q=")) {
      const qualityValueAsFloat = Number.parseFloat(qualityValue.slice(2));
      if (Number.isNaN(qualityValueAsFloat) || qualityValueAsFloat > 1) result.push({
        locale: localeName,
        qualityValue: void 0
      });
      else result.push({
        locale: localeName,
        qualityValue: qualityValueAsFloat
      });
    } else result.push({
      locale: localeName,
      qualityValue: void 0
    });
  }
  return result;
}
function sortAndFilterLocales(browserLocaleList, locales) {
  const normalizedLocales = getAllCodes(locales).map(normalizeTheLocale);
  return browserLocaleList.filter((browserLocale) => {
    if (browserLocale.locale !== "*") return normalizedLocales.includes(normalizeTheLocale(browserLocale.locale));
    return true;
  }).sort((a5, b3) => {
    const qa = a5.locale === "*" ? a5.qualityValue ?? 0 : a5.qualityValue ?? 1;
    return (b3.locale === "*" ? b3.qualityValue ?? 0 : b3.qualityValue ?? 1) - qa;
  });
}
function computePreferredLocale(request, locales) {
  const acceptHeader = request.headers.get("Accept-Language");
  let result = void 0;
  if (acceptHeader) {
    const firstResult = sortAndFilterLocales(parseLocale(acceptHeader), locales).at(0);
    if (firstResult && firstResult.locale !== "*") {
      outer: for (const currentLocale of locales) if (typeof currentLocale === "string") {
        if (normalizeTheLocale(currentLocale) === normalizeTheLocale(firstResult.locale)) {
          result = currentLocale;
          break;
        }
      } else for (const currentCode of currentLocale.codes) if (normalizeTheLocale(currentCode) === normalizeTheLocale(firstResult.locale)) {
        result = currentCode;
        break outer;
      }
    }
  }
  return result;
}
function computePreferredLocaleList(request, locales) {
  const acceptHeader = request.headers.get("Accept-Language");
  let result = [];
  if (acceptHeader) {
    const browserLocaleList = sortAndFilterLocales(parseLocale(acceptHeader), locales);
    if (browserLocaleList.length === 1 && browserLocaleList.at(0).locale === "*") return getAllCodes(locales);
    else if (browserLocaleList.length > 0) {
      for (const browserLocale of browserLocaleList) for (const loopLocale of locales) if (typeof loopLocale === "string") {
        if (normalizeTheLocale(loopLocale) === normalizeTheLocale(browserLocale.locale)) result.push(loopLocale);
      } else for (const code of loopLocale.codes) if (normalizeTheLocale(code) === normalizeTheLocale(browserLocale.locale)) result.push(code);
    }
  }
  return result;
}
function computeCurrentLocale(pathname, locales, defaultLocale) {
  for (const segment of pathname.split("/").map(normalizeThePath)) for (const locale of locales) if (typeof locale === "string") {
    if (!segment.includes(locale)) continue;
    if (normalizeTheLocale(locale) === normalizeTheLocale(segment)) return locale;
  } else if (locale.path === segment) return locale.codes.at(0);
  else for (const code of locale.codes) if (normalizeTheLocale(code) === normalizeTheLocale(segment)) return code;
  for (const locale of locales) if (typeof locale === "string") {
    if (locale === defaultLocale) return locale;
  } else if (locale.path === defaultLocale) return locale.codes.at(0);
}
function computeCurrentLocaleFromParams(params, locales) {
  const byNormalizedCode = /* @__PURE__ */ new Map();
  const byPath = /* @__PURE__ */ new Map();
  for (const locale of locales) if (typeof locale === "string") byNormalizedCode.set(normalizeTheLocale(locale), locale);
  else {
    byPath.set(locale.path, locale.codes[0]);
    for (const code of locale.codes) byNormalizedCode.set(normalizeTheLocale(code), code);
  }
  for (const value of Object.values(params)) {
    if (!value) continue;
    const pathMatch = byPath.get(value);
    if (pathMatch) return pathMatch;
    const codeMatch = byNormalizedCode.get(normalizeTheLocale(value));
    if (codeMatch) return codeMatch;
  }
}
function prepareResponse(response, { addCookieHeader }) {
  if (addCookieHeader) for (const setCookieHeaderValue of getSetCookiesFromResponse(response)) response.headers.append("set-cookie", setCookieHeaderValue);
  Reflect.set(response, responseSentSymbol, true);
}
var EMPTY_SLOTS = Object.freeze({});
async function handlePages(state, ctx) {
  const { logger, streaming } = state;
  state.resetResponseMetadata();
  let response;
  const componentInstance = await state.loadComponentInstance();
  switch (state.routeData.type) {
    case "endpoint":
      response = await renderEndpoint(componentInstance, ctx, state.routeData.prerender, logger, state);
      break;
    case "page": {
      const props = await state.getProps();
      const actionApiContext = state.getActionAPIContext();
      const result = await state.createResult(componentInstance, actionApiContext);
      try {
        response = await renderPage(result, componentInstance?.default, props, state.slots ?? EMPTY_SLOTS, streaming, state.routeData);
      } catch (e4) {
        result.cancelled = true;
        throw e4;
      }
      state.responseRouteType = "page";
      if (isRoute404(state.routeData.route) || isRoute500(state.routeData.route)) state.skipErrorReroute = true;
      break;
    }
    case "redirect":
      return new Response(null, {
        status: 404,
        headers: { [ASTRO_ERROR_HEADER]: "true" }
      });
    case "fallback":
      state.responseRouteType = "fallback";
      return new Response(null, { status: 500 });
  }
  const responseCookies = getCookiesFromResponse(response);
  if (responseCookies) state.cookies.merge(responseCookies);
  state.response = response;
  return response;
}
function matchRoute$1(pathname, manifest2) {
  if (isRoute404(pathname)) {
    const errorRoute = manifest2.routes.find((route) => isRoute404(route.route));
    if (errorRoute) return errorRoute;
  }
  if (isRoute500(pathname)) {
    const errorRoute = manifest2.routes.find((route) => isRoute500(route.route));
    if (errorRoute) return errorRoute;
  }
  return manifest2.routes.find((route) => {
    return route.pattern.test(pathname) || route.fallbackRoutes.some((fallbackRoute) => fallbackRoute.pattern.test(pathname));
  });
}
function isRoute404or500(route) {
  return isRoute404(route.route) || isRoute500(route.route);
}
function isRouteServerIsland(route) {
  return route.component === SERVER_ISLAND_COMPONENT;
}
function ensure404Route(manifest2) {
  if (!manifest2.routes.some((route) => isRoute404(route.route))) manifest2.routes.push(DEFAULT_404_ROUTE);
  return manifest2;
}
function routeComparator(a5, b3) {
  const commonLength = Math.min(a5.segments.length, b3.segments.length);
  for (let index = 0; index < commonLength; index++) {
    const aSegment = a5.segments[index];
    const bSegment = b3.segments[index];
    const aIsStatic = aSegment.every((part) => !part.dynamic && !part.spread);
    const bIsStatic = bSegment.every((part) => !part.dynamic && !part.spread);
    if (aIsStatic && bIsStatic) {
      const aContent = aSegment.map((part) => part.content).join("");
      const bContent = bSegment.map((part) => part.content).join("");
      if (aContent !== bContent) return aContent.localeCompare(bContent);
    }
    if (aIsStatic !== bIsStatic) return aIsStatic ? -1 : 1;
    const aAllDynamic = aSegment.every((part) => part.dynamic);
    if (aAllDynamic !== bSegment.every((part) => part.dynamic)) return aAllDynamic ? 1 : -1;
    const aHasSpread = aSegment.some((part) => part.spread);
    if (aHasSpread !== bSegment.some((part) => part.spread)) return aHasSpread ? 1 : -1;
  }
  const aLength = a5.segments.length;
  const bLength = b3.segments.length;
  if (aLength !== bLength) {
    const aEndsInRest = a5.segments.at(-1)?.some((part) => part.spread);
    const bEndsInRest = b3.segments.at(-1)?.some((part) => part.spread);
    if (aEndsInRest !== bEndsInRest && Math.abs(aLength - bLength) === 1) {
      if (aLength > bLength && aEndsInRest) return 1;
      if (bLength > aLength && bEndsInRest) return -1;
    }
    return aLength > bLength ? -1 : 1;
  }
  if (a5.type === "endpoint" !== (b3.type === "endpoint")) return a5.type === "endpoint" ? -1 : 1;
  return a5.route.localeCompare(b3.route);
}
var Router = class {
  #routes;
  #base;
  #baseWithoutTrailingSlash;
  #buildFormat;
  #trailingSlash;
  constructor(routes, options) {
    this.#routes = [...routes].sort(routeComparator);
    this.#base = normalizeBase(options.base);
    this.#baseWithoutTrailingSlash = removeTrailingForwardSlash(this.#base);
    this.#buildFormat = options.buildFormat;
    this.#trailingSlash = options.trailingSlash;
  }
  /**
  * Match an input pathname against the route list.
  * If allowWithoutBase is true, a non-base-prefixed path is still considered.
  */
  match(inputPathname, { allowWithoutBase = false } = {}) {
    const normalized = getRedirectForPathname(inputPathname);
    if (normalized.redirect) return {
      type: "redirect",
      location: normalized.redirect,
      status: 301
    };
    if (this.#base !== "/") {
      const baseWithSlash = `${this.#baseWithoutTrailingSlash}/`;
      if (this.#trailingSlash === "always" && (normalized.pathname === this.#baseWithoutTrailingSlash || normalized.pathname === this.#base)) return {
        type: "redirect",
        location: baseWithSlash,
        status: 301
      };
      if (this.#trailingSlash === "never" && normalized.pathname === baseWithSlash) return {
        type: "redirect",
        location: this.#baseWithoutTrailingSlash,
        status: 301
      };
    }
    const baseResult = stripBase(normalized.pathname, this.#base, this.#baseWithoutTrailingSlash, this.#trailingSlash);
    if (!baseResult) {
      if (!allowWithoutBase) return {
        type: "none",
        reason: "outside-base"
      };
    }
    let pathname = baseResult ?? normalized.pathname;
    if (this.#buildFormat === "file") pathname = normalizeFileFormatPathname(pathname);
    const route = this.#routes.find((candidate) => {
      if (candidate.pattern.test(pathname)) return true;
      return candidate.fallbackRoutes.some((fallbackRoute) => fallbackRoute.pattern.test(pathname));
    });
    if (!route) return {
      type: "none",
      reason: "no-match"
    };
    return {
      type: "match",
      route,
      params: getParams(route, pathname),
      pathname
    };
  }
  /**
  * Returns all routes that match the given pathname, in priority order.
  * Used when the first match (e.g. a prerendered route) cannot serve
  * the request and subsequent matches need to be tried.
  */
  matchAll(inputPathname, { allowWithoutBase = false } = {}) {
    const normalized = getRedirectForPathname(inputPathname);
    if (normalized.redirect) return [];
    const baseResult = stripBase(normalized.pathname, this.#base, this.#baseWithoutTrailingSlash, this.#trailingSlash);
    if (!baseResult && !allowWithoutBase) return [];
    let pathname = baseResult ?? normalized.pathname;
    if (this.#buildFormat === "file") pathname = normalizeFileFormatPathname(pathname);
    return this.#routes.filter((candidate) => {
      if (candidate.pattern.test(pathname)) return true;
      return candidate.fallbackRoutes.some((fallbackRoute) => fallbackRoute.pattern.test(pathname));
    });
  }
};
function normalizeBase(base) {
  if (!base) return "/";
  if (base === "/") return base;
  return prependForwardSlash(base);
}
function getRedirectForPathname(pathname) {
  let value = prependForwardSlash(pathname);
  if (value.startsWith("//")) return {
    pathname: value,
    redirect: `/${value.replace(/^\/+/, "")}`
  };
  return { pathname: value };
}
function stripBase(pathname, base, baseWithoutTrailingSlash, trailingSlash) {
  if (base === "/") return pathname;
  const baseWithSlash = `${baseWithoutTrailingSlash}/`;
  if (pathname === baseWithoutTrailingSlash || pathname === base) return trailingSlash === "always" ? null : "/";
  if (pathname === baseWithSlash) return trailingSlash === "never" ? null : "/";
  if (pathname.startsWith(baseWithSlash)) return pathname.slice(baseWithoutTrailingSlash.length);
  return null;
}
function normalizeFileFormatPathname(pathname) {
  if (pathname.endsWith("/index.html")) {
    const trimmed = pathname.slice(0, -11);
    return trimmed === "" ? "/" : trimmed;
  }
  if (pathname.endsWith(".html")) {
    const trimmed = pathname.slice(0, -5);
    return trimmed === "" ? "/" : trimmed;
  }
  return pathname;
}
function compileRouteTable(manifest2, routes) {
  const routesList = ensure404Route({ routes });
  const router = new Router(routesList.routes, {
    base: manifest2.base,
    trailingSlash: manifest2.trailingSlash,
    buildFormat: manifest2.buildFormat
  });
  return {
    routes: routesList.routes,
    router
  };
}
var routeTables = createManifestMemo((manifest2) => compileRouteTable(manifest2, (manifest2.routes ?? []).map((route) => route.routeData)));
function getRouteTable(manifest2) {
  return routeTables.get(manifest2);
}
function updateRouteTable(manifest2, routes) {
  routeTables.set(manifest2, compileRouteTable(manifest2, [...routes]));
}
function matchRoute(manifest2, pathname) {
  const match = getRouteTable(manifest2).router.match(pathname, { allowWithoutBase: true });
  if (match.type !== "match") return void 0;
  return match.route;
}
function matchAllRoutes(manifest2, pathname) {
  return getRouteTable(manifest2).router.matchAll(pathname, { allowWithoutBase: true });
}
var cacheProviderMemo = createAsyncManifestMemo(async (manifest2) => {
  if (manifest2.cacheProvider) {
    const factory = (await manifest2.cacheProvider())?.default || null;
    return factory ? factory(manifest2.cacheConfig?.options) : null;
  }
  return null;
});
function getCacheProvider(manifest2) {
  return cacheProviderMemo.get(manifest2);
}
function defaultSetHeaders(options) {
  const headers = new Headers();
  const directives = [];
  if (options.maxAge !== void 0) directives.push(`max-age=${options.maxAge}`);
  if (options.swr !== void 0) directives.push(`stale-while-revalidate=${options.swr}`);
  if (directives.length > 0) headers.set("CDN-Cache-Control", directives.join(", "));
  if (options.tags && options.tags.length > 0) headers.set("Cache-Tag", options.tags.join(", "));
  if (options.lastModified) headers.set("Last-Modified", options.lastModified.toUTCString());
  if (options.etag) headers.set("ETag", options.etag);
  return headers;
}
function isLiveDataEntry(value) {
  return value != null && typeof value === "object" && "id" in value && "data" in value && "cacheHint" in value;
}
var APPLY_HEADERS = /* @__PURE__ */ Symbol.for("astro:cache:apply");
var IS_ACTIVE = /* @__PURE__ */ Symbol.for("astro:cache:active");
var AstroCache = class {
  #options = {};
  #tags = /* @__PURE__ */ new Set();
  #disabled = false;
  #provider;
  enabled = true;
  constructor(provider) {
    this.#provider = provider;
  }
  set(input) {
    if (input === false) {
      this.#disabled = true;
      this.#tags.clear();
      this.#options = {};
      return;
    }
    this.#disabled = false;
    let options;
    if (isLiveDataEntry(input)) {
      if (!input.cacheHint) return;
      options = input.cacheHint;
    } else options = input;
    if ("maxAge" in options && options.maxAge !== void 0) this.#options.maxAge = options.maxAge;
    if ("swr" in options && options.swr !== void 0) this.#options.swr = options.swr;
    if ("etag" in options && options.etag !== void 0) this.#options.etag = options.etag;
    if (options.lastModified !== void 0) {
      if (!this.#options.lastModified || options.lastModified > this.#options.lastModified) this.#options.lastModified = options.lastModified;
    }
    if (options.tags) for (const tag of options.tags) this.#tags.add(tag);
  }
  get tags() {
    return [...this.#tags];
  }
  /**
  * Get the current cache options (read-only snapshot).
  * Includes all accumulated options: maxAge, swr, tags, etag, lastModified.
  */
  get options() {
    return {
      ...this.#options,
      tags: this.tags
    };
  }
  async invalidate(input) {
    if (!this.#provider) throw new AstroError(CacheNotEnabled);
    let options;
    if (isLiveDataEntry(input)) options = { tags: input.cacheHint?.tags ?? [] };
    else options = input;
    return this.#provider.invalidate(options);
  }
  /** @internal */
  [APPLY_HEADERS](response, request) {
    if (this.#disabled) return;
    const finalOptions = {
      ...this.#options,
      tags: this.tags
    };
    if (finalOptions.maxAge === void 0 && !finalOptions.tags?.length) return;
    const headers = this.#provider?.setHeaders?.(finalOptions, request) ?? defaultSetHeaders(finalOptions);
    for (const [key, value] of headers) response.headers.set(key, value);
    if (!response.headers.has("Cache-Control") && !response.headers.has("Expires") && (response.headers.has("Last-Modified") || response.headers.has("ETag"))) response.headers.set("Cache-Control", "no-cache");
  }
  /** @internal */
  get [IS_ACTIVE]() {
    return !this.#disabled && (this.#options.maxAge !== void 0 || this.#tags.size > 0);
  }
};
function applyCacheHeaders(cache, response, request) {
  if (APPLY_HEADERS in cache) cache[APPLY_HEADERS](response, request);
}
var EMPTY_OPTIONS = Object.freeze({ tags: [] });
var NoopAstroCache = class {
  enabled = false;
  set() {
  }
  get tags() {
    return [];
  }
  get options() {
    return EMPTY_OPTIONS;
  }
  async invalidate() {
  }
};
var hasWarned = false;
var DisabledAstroCache = class {
  enabled = false;
  #logger;
  constructor(logger) {
    this.#logger = logger;
  }
  #warn() {
    if (!hasWarned) {
      hasWarned = true;
      this.#logger?.warn("cache", "`cache.set()` was called but caching is not enabled. Configure a cache provider in your Astro config under `cache` to enable caching.");
    }
  }
  set() {
    this.#warn();
  }
  get tags() {
    return [];
  }
  get options() {
    return EMPTY_OPTIONS;
  }
  async invalidate() {
    throw new AstroError(CacheNotEnabled);
  }
};
var ROUTE_DYNAMIC_SPLIT = /\[(.+?\(.+?\)|.+?)\]/;
var ROUTE_SPREAD = /^\.{3}.+$/;
function getParts(part, file) {
  const result = [];
  part.split(ROUTE_DYNAMIC_SPLIT).map((str, i5) => {
    if (!str) return;
    const dynamic = i5 % 2 === 1;
    const [, content] = dynamic ? /([^(]+)$/.exec(str) || [null, null] : [null, str];
    if (!content || dynamic && !/^(?:\.\.\.)?[\w$]+$/.test(content)) throw new Error(`Invalid route ${file} \u2014 parameter name must match /^[a-zA-Z0-9_$]+$/`);
    result.push({
      content,
      dynamic,
      spread: dynamic && ROUTE_SPREAD.test(content)
    });
  });
  return result;
}
function compileCacheRoutes(routes, base, trailingSlash) {
  const compiled = Object.entries(routes).map(([path, options]) => {
    const segments = removeLeadingForwardSlash(path).split("/").filter(Boolean).map((s5) => getParts(s5, path));
    return {
      pattern: getPattern(segments, base, trailingSlash),
      options,
      segments,
      route: path
    };
  });
  compiled.sort((a5, b3) => routeComparator({
    segments: a5.segments,
    route: a5.route,
    type: "page"
  }, {
    segments: b3.segments,
    route: b3.route,
    type: "page"
  }));
  return compiled;
}
function matchCacheRoute(pathname, compiledRoutes) {
  for (const route of compiledRoutes) if (route.pattern.test(pathname)) return route.options;
  return null;
}
var CACHE_KEY = "cache";
function provideCache(state) {
  const manifest2 = state.manifest;
  if (!manifest2.cacheConfig) {
    state.provide(CACHE_KEY, { create: () => new DisabledAstroCache(state.logger) });
    return;
  }
  if (getEnvironment(manifest2).runtimeMode === "development") {
    state.provide(CACHE_KEY, { create: () => new NoopAstroCache() });
    return;
  }
  return provideCacheAsync(state, manifest2);
}
async function provideCacheAsync(state, manifest2) {
  const cacheProvider = await getCacheProvider(manifest2);
  state.provide(CACHE_KEY, { create() {
    const cache = new AstroCache(cacheProvider);
    if (manifest2.cacheConfig?.routes) {
      const matched = matchCacheRoute(state.pathname, getCompiledCacheRoutes(manifest2));
      if (matched) cache.set(matched);
    }
    return cache;
  } });
}
async function handleCache(state, next) {
  markFeatureUsed(state.manifest, FetchFeatures.cache);
  if (!state.manifest.cacheProvider) return next();
  const cache = state.resolve(CACHE_KEY);
  const cacheProvider = await getCacheProvider(state.manifest);
  if (cacheProvider?.onRequest) {
    const response2 = await cacheProvider.onRequest({
      request: state.request,
      url: new URL(state.request.url),
      waitUntil: state.renderOptions.waitUntil,
      logger: {
        info(msg) {
          state.logger.info("cache", msg);
        },
        warn(msg) {
          state.logger.warn("cache", msg);
        },
        error(msg) {
          state.logger.error("cache", msg);
        }
      }
    }, async () => {
      const res = await next();
      applyCacheHeaders(cache, res, state.request);
      return res;
    });
    response2.headers.delete("CDN-Cache-Control");
    response2.headers.delete("Cache-Tag");
    return response2;
  }
  const response = await next();
  applyCacheHeaders(cache, response, state.request);
  return response;
}
var compiledCacheRoutesMemo = createManifestMemo((manifest2) => manifest2.cacheConfig?.routes ? compileCacheRoutes(manifest2.cacheConfig.routes, manifest2.base, manifest2.trailingSlash) : []);
function getCompiledCacheRoutes(manifest2) {
  return compiledCacheRoutesMemo.get(manifest2);
}
function provideSession(state) {
  markFeatureUsed(state.manifest, FetchFeatures.sessions);
}
function getFirstForwardedValue(multiValueHeader) {
  return multiValueHeader?.toString().split(",").map((e4) => e4.trim())[0];
}
var HOST_RE = /^[\w-]+(?:\.[\w-]+)*(?::\d{1,5})?$/;
function sanitizeHost(host) {
  if (!host) return void 0;
  if (!HOST_RE.test(host)) return void 0;
  return host;
}
function parseHost(host) {
  const sanitized = sanitizeHost(host);
  if (!sanitized) return void 0;
  const [hostname, port] = sanitized.split(":");
  const urlString = `http://${sanitized}`;
  if (!URL.canParse(urlString)) return void 0;
  const url = new URL(urlString);
  if (url.username !== "" || url.password !== "" || url.hostname !== hostname.toLowerCase()) return;
  return {
    host: sanitized,
    hostname: url.hostname,
    port
  };
}
function matchesEntry(entry, protocol, host, forwardedPort) {
  const url = {
    protocol: `${protocol}:`,
    hostname: host.hostname,
    port: host.port ?? ""
  };
  if (forwardedPort !== void 0) return Boolean(entry.port) && matchOrigin({
    ...url,
    port: forwardedPort
  }, entry);
  return matchOrigin(url, entry);
}
function matchesAnyEntry(allowedDomains, protocol, host, forwardedPort) {
  return allowedDomains.some((entry) => matchesEntry(entry, protocol, host, forwardedPort));
}
function validateHost(host, protocol, allowedDomains) {
  if (!allowedDomains || allowedDomains.length === 0) return void 0;
  const parsed = parseHost(host);
  if (!parsed) return void 0;
  return matchesAnyEntry(allowedDomains, protocol, parsed) ? parsed.host : void 0;
}
var PROTOCOL_RE = /^[a-z][a-z0-9+.-]*$/i;
function validateForwardedHeaders(forwardedProtocol, forwardedHost, forwardedPort, allowedDomains, fallback) {
  if (!allowedDomains || allowedDomains.length === 0) return {};
  const protocol = forwardedProtocol && PROTOCOL_RE.test(forwardedProtocol) ? forwardedProtocol.toLowerCase() : void 0;
  const port = forwardedPort && /^\d{1,5}$/.test(forwardedPort) ? forwardedPort : void 0;
  const protocols = protocol ? [protocol, fallback.protocol] : [fallback.protocol];
  const resolve = (host, candidates) => {
    for (const candidate of candidates) {
      if (port !== void 0 && matchesAnyEntry(allowedDomains, candidate, host, port)) return {
        protocol: candidate,
        port
      };
      if (matchesAnyEntry(allowedDomains, candidate, host)) return {
        protocol: candidate,
        port: void 0
      };
    }
  };
  const result = {};
  const parsedForwardedHost = parseHost(forwardedHost);
  const forwardedMatch = parsedForwardedHost && resolve(parsedForwardedHost, protocols);
  if (parsedForwardedHost && forwardedMatch) {
    result.host = parsedForwardedHost.host;
    if (protocol !== void 0 && forwardedMatch.protocol === protocol) result.protocol = protocol;
    if (forwardedMatch.port !== void 0) result.port = forwardedMatch.port;
    return result;
  }
  const parsedFallbackHost = parseHost(fallback.host);
  const fallbackMatch = parsedFallbackHost && resolve(parsedFallbackHost, protocols);
  if (fallbackMatch) {
    if (protocol !== void 0 && fallbackMatch.protocol === protocol) result.protocol = protocol;
    if (fallbackMatch.port !== void 0) result.port = fallbackMatch.port;
  }
  return result;
}
function getOutputFilename(buildFormat, name, routeData) {
  if (routeData.type === "endpoint") return name;
  if (name === "/" || name === "") return name === "" ? "index.html" : "/index.html";
  if (buildFormat === "file" || STATUS_CODE_PAGES.has(name)) return `${removeTrailingForwardSlash(name || "index")}.html`;
  if (buildFormat === "preserve" && !routeData.isIndex) return `${removeTrailingForwardSlash(name || "index")}.html`;
  return `${removeTrailingForwardSlash(name)}/index.html`;
}
async function renderDefaultError(manifest2, request, { status, response: originalResponse, skipMiddleware = false, error: error2, pathname, ...resolvedRenderOptions }, streaming) {
  const resolvedPathname = pathname ?? new FetchState(manifest2, request).pathname;
  const routeTable = getRouteTable(manifest2);
  const errorRouteData = matchRoute$1(getErrorRoutePath(resolvedPathname, status, routeTable.routes, manifest2.i18n?.locales, manifest2.trailingSlash === "always"), routeTable);
  const url = new URL(request.url);
  if (errorRouteData) {
    if (errorRouteData.prerender) {
      const allowedDomains = manifest2.allowedDomains;
      const safeOrigin = validateHost(url.host, url.protocol.replace(":", ""), allowedDomains) ? url.origin : `${url.protocol}//localhost`;
      const statusURL = new URL(`${removeTrailingForwardSlash(manifest2.base)}${getOutputFilename(manifest2.buildFormat, errorRouteData.route, errorRouteData)}`, safeOrigin);
      if (statusURL.toString() !== request.url && resolvedRenderOptions.prerenderedErrorPageFetch) try {
        const newResponse = mergeResponses(await resolvedRenderOptions.prerenderedErrorPageFetch(statusURL.toString()), originalResponse, {
          status,
          removeContentEncodingHeaders: true
        });
        prepareResponse(newResponse, resolvedRenderOptions);
        return newResponse;
      } catch {
        const response2 = mergeResponses(new Response(null, { status }), originalResponse);
        prepareResponse(response2, resolvedRenderOptions);
        return response2;
      }
    }
    const mod = await getEnvironment(manifest2).getComponentByRoute(manifest2, errorRouteData);
    const errorState = new FetchState(manifest2, request);
    if (streaming !== void 0) errorState.streaming = streaming;
    errorState.skipMiddleware = skipMiddleware;
    errorState.clientAddress = resolvedRenderOptions.clientAddress;
    errorState.routeData = errorRouteData;
    errorState.pathname = resolvedPathname;
    errorState.status = status;
    errorState.componentInstance = mod;
    errorState.locals = resolvedRenderOptions.locals ?? {};
    errorState.initialProps = { error: error2 };
    try {
      await provideSession(errorState);
      await provideCache(errorState);
      const response2 = await handleMiddleware(errorState, handlePages);
      if (rewroteToEmptyErrorResponse(skipMiddleware, errorRouteData, errorState.routeData, response2)) return renderDefaultError(manifest2, request, {
        ...resolvedRenderOptions,
        status,
        error: error2,
        response: originalResponse,
        skipMiddleware: true,
        pathname: resolvedPathname
      }, streaming);
      const newResponse = mergeResponses(response2, originalResponse);
      prepareResponse(newResponse, resolvedRenderOptions);
      return newResponse;
    } catch {
      if (skipMiddleware === false) return renderDefaultError(manifest2, request, {
        ...resolvedRenderOptions,
        status,
        error: error2,
        response: originalResponse,
        skipMiddleware: true,
        pathname: resolvedPathname
      }, streaming);
    } finally {
      await errorState.finalizeAll();
    }
  }
  const response = mergeResponses(new Response(null, { status }), originalResponse);
  prepareResponse(response, resolvedRenderOptions);
  return response;
}
function mergeResponses(newResponse, originalResponse, override) {
  let newResponseHeaders = newResponse.headers;
  if (override?.removeContentEncodingHeaders) {
    newResponseHeaders = new Headers(newResponseHeaders);
    newResponseHeaders.delete("Content-Encoding");
    newResponseHeaders.delete("Content-Length");
  }
  if (!originalResponse) {
    if (override !== void 0) return new Response(newResponse.body, {
      status: override.status,
      statusText: newResponse.statusText,
      headers: newResponseHeaders
    });
    return newResponse;
  }
  const status = override?.status ? override.status : originalResponse.status === 200 ? newResponse.status : originalResponse.status;
  try {
    originalResponse.headers.delete("Content-type");
    originalResponse.headers.delete("Content-Length");
    originalResponse.headers.delete("Transfer-Encoding");
  } catch {
  }
  const newHeaders = new Headers();
  const seen = /* @__PURE__ */ new Set();
  for (const [name, value] of originalResponse.headers) {
    newHeaders.append(name, value);
    seen.add(name.toLowerCase());
  }
  for (const [name, value] of newResponseHeaders) {
    const lower = name.toLowerCase();
    if (!seen.has(lower) || lower === "set-cookie") newHeaders.append(name, value);
  }
  const mergedResponse = new Response(newResponse.body, {
    status,
    statusText: status === 200 ? newResponse.statusText : originalResponse.statusText,
    headers: newHeaders
  });
  const originalCookies = getCookiesFromResponse(originalResponse);
  const newCookies = getCookiesFromResponse(newResponse);
  if (originalCookies) {
    if (newCookies) originalCookies.merge(newCookies);
    attachCookiesToResponse(mergedResponse, originalCookies);
  } else if (newCookies) attachCookiesToResponse(mergedResponse, newCookies);
  return mergedResponse;
}
async function renderBuildError(manifest2, request, options) {
  if (options.status === 500) {
    if (options.response) return options.response;
    throw options.error;
  }
  return renderDefaultError(manifest2, request, {
    ...options,
    prerenderedErrorPageFetch: void 0
  });
}
async function renderDevError(manifest2, request, { skipMiddleware = false, error: error2, status, response: _response, pathname, ...resolvedRenderOptions }, { shouldInjectCspMetaTags }) {
  if (isAstroError(error2) && [MiddlewareNoDataOrNextCalled.name, MiddlewareNotAResponse.name].includes(error2.name)) throw error2;
  const resolvedPathname = pathname ?? new FetchState(manifest2, request).pathname;
  const renderRoute = async (routeData) => {
    try {
      const preloadedComponent = await getEnvironment(manifest2).getComponentByRoute(manifest2, routeData);
      const errorState = new FetchState(manifest2, request);
      errorState.skipMiddleware = skipMiddleware;
      errorState.clientAddress = resolvedRenderOptions.clientAddress;
      errorState.shouldInjectCspMetaTags = shouldInjectCspMetaTags ? !!manifest2.csp : false;
      errorState.routeData = routeData;
      errorState.pathname = resolvedPathname;
      errorState.status = status;
      errorState.componentInstance = preloadedComponent;
      errorState.locals = resolvedRenderOptions.locals ?? {};
      errorState.initialProps = { error: error2 };
      await provideCache(errorState);
      const response = await handleMiddleware(errorState, handlePages);
      if (rewroteToEmptyErrorResponse(skipMiddleware, routeData, errorState.routeData, response)) return renderDevError(manifest2, request, {
        ...resolvedRenderOptions,
        status,
        error: error2,
        skipMiddleware: true,
        pathname: resolvedPathname
      }, { shouldInjectCspMetaTags });
      if (error2) getLogger(manifest2).error("router", error2.stack || error2.message);
      return response;
    } catch (_err) {
      if (skipMiddleware === false) return renderDevError(manifest2, request, {
        ...resolvedRenderOptions,
        status: 500,
        skipMiddleware: true,
        error: _err,
        pathname: resolvedPathname
      }, { shouldInjectCspMetaTags });
      throw _err;
    }
  };
  if (status === 404) {
    const custom404 = getCustom404Route(getRouteTable(manifest2));
    if (custom404) return renderRoute(custom404);
  }
  const custom500 = getCustom500Route(getRouteTable(manifest2));
  if (!custom500) throw error2;
  else return renderRoute(custom500);
}
function renderErrorPage(manifest2, request, options, streaming) {
  const env = getEnvironment(manifest2);
  switch (env.errorStrategy) {
    case "dev":
      return renderDevError(manifest2, request, options, { shouldInjectCspMetaTags: env.injectCspMetaTagsOnErrorPages });
    case "build":
      return renderBuildError(manifest2, request, options);
    case "default":
      return renderDefaultError(manifest2, request, options, streaming);
  }
}
function renderErrorFromState(state, request, options) {
  if (state.renderError) return state.renderError(request, options);
  return renderErrorPage(state.manifest, request, options);
}
function rewroteToEmptyErrorResponse(skipMiddleware, errorRouteData, renderedRouteData, response) {
  return skipMiddleware === false && renderedRouteData !== errorRouteData && response.body === null && REROUTABLE_STATUS_CODES.includes(response.status);
}
async function callMiddleware(onRequest2, apiContext, responseFunction) {
  let nextCalled = false;
  let responseFunctionPromise = void 0;
  const next = async (payload) => {
    nextCalled = true;
    responseFunctionPromise = responseFunction(apiContext, payload);
    return responseFunctionPromise;
  };
  const middlewarePromise = onRequest2(apiContext, next);
  return await Promise.resolve(middlewarePromise).then(async (value) => {
    if (nextCalled) {
      if (typeof value !== "undefined") {
        if (value instanceof Response === false) throw new AstroError(MiddlewareNotAResponse);
        return value;
      } else if (responseFunctionPromise) return responseFunctionPromise;
      else throw new AstroError(MiddlewareNotAResponse);
    } else if (typeof value === "undefined")
      throw new AstroError(MiddlewareNoDataOrNextCalled);
    else if (value instanceof Response === false) throw new AstroError(MiddlewareNotAResponse);
    else return value;
  });
}
var resolvedMiddleware = /* @__PURE__ */ new WeakMap();
var middlewareMemo = createAsyncManifestMemo(async (manifest2) => {
  let handler;
  if (manifest2.middleware) {
    const internalMiddlewares = [(await manifest2.middleware()).onRequest ?? NOOP_MIDDLEWARE_FN];
    if (manifest2.checkOrigin) internalMiddlewares.unshift(createOriginCheckMiddleware());
    handler = sequence(...internalMiddlewares);
  } else handler = NOOP_MIDDLEWARE_FN;
  resolvedMiddleware.set(manifest2, handler);
  return handler;
});
function getMiddleware(manifest2) {
  return middlewareMemo.get(manifest2);
}
async function handleMiddleware(state, renderRouteCallback) {
  markFeatureUsed(state.manifest, FetchFeatures.middleware);
  await state.getProps();
  const apiContext = state.getAPIContext();
  state.counter++;
  if (state.counter === 4) return new Response("Loop Detected", {
    status: 508,
    statusText: "Astro detected a loop where you tried to call the rewriting logic more than four times."
  });
  const next = async (ctx, payload) => {
    if (payload) {
      state.logger.debug("router", "Called rewriting to:", payload);
      applyRewriteToState(state, payload, await getEnvironment(state.manifest).tryRewrite(state.manifest, payload, state.request));
    }
    return renderRouteCallback(state, ctx);
  };
  let response;
  if (state.skipMiddleware) response = await next(apiContext);
  else {
    const middleware = await getMiddleware(state.manifest);
    response = await callMiddleware(sequence(middleware), apiContext, next);
  }
  attachCookiesToResponse(response, state.cookies);
  state.response = response;
  return response;
}
function createNormalizedUrl(requestUrl) {
  return normalizeUrl(new URL(requestUrl));
}
function setPathname(url, pathname) {
  if (url.pathname !== pathname) url.pathname = pathname;
}
function normalizeUrl(url) {
  try {
    setPathname(url, validateAndDecodePathname(url.pathname));
  } catch {
    try {
      setPathname(url, decodeURI(url.pathname));
    } catch {
    }
  }
  setPathname(url, collapseDuplicateSlashes(url.pathname));
  return url;
}
function applyRewriteToState(state, payload, { routeData, componentInstance, newUrl, pathname }, { mergeCookies = false } = {}) {
  const oldPathname = state.pathname;
  const isI18nFallback = routeData.fallbackRoutes && routeData.fallbackRoutes.length > 0;
  if (state.manifest.serverLike && !state.routeData.prerender && routeData.prerender && !isI18nFallback) throw new AstroError({
    ...ForbiddenRewrite,
    message: ForbiddenRewrite.message(state.pathname, pathname, routeData.component),
    hint: ForbiddenRewrite.hint(routeData.component)
  });
  state.routeData = routeData;
  state.componentInstance = componentInstance;
  if (payload instanceof Request) state.request = payload;
  else state.request = copyRequest(newUrl, state.request, routeData.prerender, state.logger, state.routeData.route);
  state.url = createNormalizedUrl(state.request.url);
  if (mergeCookies) {
    const newCookies = new AstroCookies(state.request, state.logger);
    if (state.cookies) newCookies.merge(state.cookies);
    state.cookies = newCookies;
  }
  state.params = getParams(routeData, pathname);
  state.pathname = pathname;
  state.isRewriting = true;
  state.status = 200;
  setOriginPathname(state.request, oldPathname, state.manifest.trailingSlash, state.manifest.buildFormat);
  state.invalidateContexts();
}
async function executeRewrite(state, payload) {
  state.logger.debug("router", "Calling rewrite: ", payload);
  applyRewriteToState(state, payload, await getEnvironment(state.manifest).tryRewrite(state.manifest, payload, state.request), { mergeCookies: true });
  return handleMiddleware(state, handlePages);
}
function computePathnameFromDomain(request, url, i18n, base, trailingSlash, allowedDomains, logger, pathnameFromRequest) {
  let pathname = void 0;
  if (i18n && (i18n.strategy === "domains-prefix-always" || i18n.strategy === "domains-prefix-other-locales" || i18n.strategy === "domains-prefix-always-no-redirect")) {
    const requestHost = request.headers.get("Host") ?? void 0;
    const validated = validateForwardedHeaders(getFirstForwardedValue(request.headers.get("X-Forwarded-Proto") ?? void 0), getFirstForwardedValue(request.headers.get("X-Forwarded-Host") ?? void 0), getFirstForwardedValue(request.headers.get("X-Forwarded-Port") ?? void 0), allowedDomains, {
      protocol: url.protocol.slice(0, -1),
      host: requestHost ?? url.host
    });
    const protocol = validated.protocol ? `${validated.protocol}:` : url.protocol;
    const validatedRequestHost = allowedDomains?.length ? validateHost(requestHost, protocol.slice(0, -1), allowedDomains) : requestHost;
    const host = validated.host ?? validatedRequestHost;
    if (host && protocol) try {
      let locale;
      const hostAsUrl = new URL(`${protocol}//${host}`);
      if (hostAsUrl.username || hostAsUrl.password) return;
      hostAsUrl.port = "";
      for (const [domainKey, localeValue] of Object.entries(i18n.domainLookupTable)) {
        const domainKeyAsUrl = new URL(domainKey);
        if (hostAsUrl.host === domainKeyAsUrl.host && hostAsUrl.protocol === domainKeyAsUrl.protocol) {
          locale = localeValue;
          break;
        }
      }
      if (locale) {
        const requestPathname = pathnameFromRequest ?? stripRequestBase(url.pathname, base);
        pathname = prependForwardSlash(joinPaths(normalizeTheLocale(locale), requestPathname));
        if (trailingSlash === "always") pathname = appendForwardSlash(pathname);
        else if (trailingSlash === "never") pathname = removeTrailingForwardSlash(pathname);
        else if (url.pathname.endsWith("/")) pathname = appendForwardSlash(pathname);
      }
    } catch (e4) {
      logger.error("router", `Astro tried to parse ${protocol}//${host} as an URL, but it threw a parsing error. Check the X-Forwarded-Host and X-Forwarded-Proto headers.`);
      logger.error("router", `Error: ${e4}`);
    }
  }
  return pathname;
}
var sites = createManifestMemo((manifest2) => manifest2.site ? new URL(manifest2.site) : void 0);
function getSite(manifest2) {
  return sites.get(manifest2);
}
async function getServerIslands(manifest2) {
  if (manifest2.serverIslandMappings) return manifest2.serverIslandMappings();
  return {
    serverIslandMap: /* @__PURE__ */ new Map(),
    serverIslandNameMap: /* @__PURE__ */ new Map()
  };
}
var slotValuesSymbol = /* @__PURE__ */ Symbol("astro.slotValues");
var INLINE_SCRIPT_RE = /<script\b[^>]*>([\s\S]*?)<\/script>/g;
function getFetchStateFromAPIContext(context) {
  const state = context[fetchStateSymbol];
  if (!state) throw new Error("FetchState not found on APIContext. This is an internal error \u2014 the context was not created through Astro's request pipeline.");
  return state;
}
function isInlineCspHeadContent(element) {
  if (!element.children) return false;
  const props = element.props ?? {};
  return props.href == null && props.src == null;
}
var FetchState = class {
  /** The manifest — the single ambient source of static, build-time data. */
  manifest;
  /** The manifest's identity-stable logger, captured once at construction. */
  logger;
  /**
  * Whether page renders stream. From the facade hooks on the fast path,
  * else the environment's default.
  */
  streaming;
  /**
  * Internal facade hook: late-bound `app.renderError` dispatch. Undefined on
  * bare and custom-handler paths — those fall through to the environment's
  * error strategy (`renderErrorPage`).
  */
  renderError;
  /**
  * Internal facade hook: late-bound `app.logThisRequest` dispatch. Undefined
  * on bare and custom-handler paths — those fall through to the
  * environment's `logRequest` behavior.
  */
  logRequest;
  /**
  * The request to render. Mutated during rewrites so subsequent renders
  * see the rewritten URL.
  */
  request;
  routeData;
  /**
  * The pathname to use for routing and rendering. Starts out as the raw,
  * base-stripped, decoded pathname from the request. May be further
  * normalized by `handleRequest` after routeData is known (in dev, when
  * the matched route has no `.html` extension, `.html` / `/index.html`
  * suffixes are stripped).
  */
  pathname;
  /** Resolved render options (addCookieHeader, clientAddress, locals, etc.). */
  renderOptions;
  /** When the request started, used to log duration. */
  timeStart;
  /**
  * The route's loaded component module. Set before middleware runs; may
  * be swapped during in-flight rewrites from inside the middleware chain.
  */
  componentInstance;
  /**
  * Slot overrides supplied by the container API. `undefined` for HTTP
  * requests — `PagesHandler` coalesces to `{}` on read so we don't
  * allocate an empty object per request.
  */
  slots;
  /**
  * The `Response` produced by handlers, if any. Set after page
  * rendering or middleware completes.
  */
  response;
  /** Explicitly assigned status; `undefined` until a caller sets one. */
  #status;
  /**
  * Default HTTP status for the rendered response. Callers override
  * before rendering runs (e.g. `handleRequest` sets this from
  * `BaseApp.getDefaultStatusCode`; error handlers set `404` / `500`).
  * Reads `200` until assigned.
  */
  get status() {
    return this.#status ?? 200;
  }
  set status(value) {
    this.#status = value;
  }
  /**
  * Sets `status` from the matched route (see `getDefaultStatusCode`)
  * unless a caller already assigned one.
  */
  applyDefaultStatus() {
    if (this.#status === void 0 && this.routeData) this.#status = getDefaultStatusCode(this.manifest, this.routeData, this.pathname);
  }
  /** Whether user middleware should be skipped for this request. */
  skipMiddleware = false;
  /**
  * Set to `true` when the request path was encoded too many times to fully
  * decode, or is not valid percent-encoded UTF-8 (see
  * {@link validateAndDecodePathname}). These requests are rejected with a
  * `400` before middleware or routing run.
  */
  invalidEncoding = false;
  /** A flag that tells the render content if the rewriting was triggered. */
  isRewriting = false;
  /** A safety net in case of loops (rewrite counter). */
  counter = 0;
  /** Cookies for this request. Created lazily on first access. */
  cookies;
  /** Route params derived from routeData + pathname. Computed lazily. */
  #params;
  get params() {
    if (!this.#params && this.routeData) this.#params = getParams(this.routeData, this.pathname);
    return this.#params;
  }
  set params(value) {
    this.#params = value;
  }
  /** Normalized URL for this request. */
  url;
  /** Client address for this request. */
  clientAddress;
  /** Whether this is a partial render (container API). */
  partial;
  /** Internal metadata about the current response route type. */
  responseRouteType;
  /** Internal flag to prevent rerouting this response to an error page. */
  skipErrorReroute = false;
  /** Whether to inject CSP meta tags. */
  shouldInjectCspMetaTags;
  /** Request-scoped locals object, shared with user middleware. */
  locals = {};
  /**
  * Memoized `props` (see `getProps`). `null` means "not yet computed"
  * — using `null` (rather than `undefined`) keeps the hidden class
  * stable and distinct from a valid-but-empty result.
  */
  props = null;
  /** Memoized `ActionAPIContext` (see `getActionAPIContext`). */
  actionApiContext = null;
  /** Memoized `APIContext` (see `getAPIContext`). */
  apiContext = null;
  /** Registered context providers keyed by name. Lazy-initialized on first provide(). */
  #providers;
  /** Cached values from resolved providers. Lazy-initialized on first resolve(). */
  #providersResolvedValues;
  /** Cached promise for lazy component instance loading. */
  #componentInstancePromise;
  /** SSR result for the current page render. */
  result;
  /** Initial props (from container/error handler). */
  initialProps = {};
  /** Memoized Astro page partial. */
  #astroPagePartial;
  /**
  * Locale-prefixed pathname derived from the Host header for domain-based
  * i18n routing (e.g. `/en/boats/1/foo`), or `undefined` when the request
  * isn't served from a locale-mapped domain. When set, `this.pathname` is
  * derived from it so locale/param resolution match the route pattern.
  */
  #domainPathname;
  /** Memoized current locale. */
  #currentLocale;
  /** Memoized preferred locale. */
  #preferredLocale;
  /** Memoized preferred locale list. */
  #preferredLocaleList;
  constructor(manifest2, request, options, hooks) {
    this.manifest = manifest2;
    this.logger = getLogger(manifest2);
    this.streaming = hooks?.streaming ?? getEnvironment(manifest2).defaultStreaming(manifest2);
    this.renderError = hooks?.renderError;
    this.logRequest = hooks?.logRequest;
    this.request = request;
    options ??= getRenderOptions(request);
    this.routeData = options?.routeData;
    const self = this;
    this.renderOptions = {
      ...options ?? {
        addCookieHeader: false,
        clientAddress: void 0,
        prerenderedErrorPageFetch: fetch,
        routeData: void 0,
        waitUntil: void 0
      },
      get locals() {
        return self.locals;
      }
    };
    this.componentInstance = void 0;
    this.slots = void 0;
    const url = new URL(request.url);
    const publicPathname = this.#normalizePathname(url.pathname);
    const pathname = this.#computePathname(publicPathname);
    setPathname(url, publicPathname);
    setPathname(url, collapseDuplicateSlashes(url.pathname));
    const domainPathname = computePathnameFromDomain(request, url, manifest2.i18n, manifest2.base, manifest2.trailingSlash, manifest2.allowedDomains, this.logger, pathname);
    if (domainPathname) {
      this.#domainPathname = domainPathname;
      this.pathname = domainPathname;
    } else this.pathname = pathname;
    this.timeStart = performance.now();
    this.clientAddress = options?.clientAddress;
    this.locals = options?.locals ?? {};
    this.url = url;
    this.cookies = new AstroCookies(request, this.logger);
    if (manifest2.allowedDomains && manifest2.allowedDomains.length > 0 && !this.routeData?.prerender) this.#applyForwardedHeaders();
    if (!Reflect.get(this.request, originPathnameSymbol)) setOriginPathname(this.request, this.pathname, manifest2.trailingSlash, manifest2.buildFormat);
    this.#resolveRouteData();
  }
  /**
  * Triggers a rewrite. Delegates to the rewrites handler module.
  */
  rewrite(payload) {
    return executeRewrite(this, payload);
  }
  /**
  * Creates the SSR result for the current page render.
  */
  async createResult(mod, ctx) {
    const manifest2 = this.manifest;
    const env = getEnvironment(manifest2);
    const { clientDirectives, inlinedScripts, compressHTML } = manifest2;
    const renderers2 = env.getRenderers(manifest2);
    const resolve = (specifier) => env.resolve(manifest2, specifier);
    const routeData = this.routeData;
    const { links, scripts, styles } = await env.headElements(manifest2, routeData);
    const extraStyleHashes = [];
    const extraScriptHashes = [];
    const shouldInjectCspMetaTags = this.shouldInjectCspMetaTags ?? manifest2.shouldInjectCspMetaTags;
    const cspAlgorithm = manifest2.csp?.algorithm ?? "SHA-256";
    if (shouldInjectCspMetaTags) {
      for (const style of styles) {
        if (!isInlineCspHeadContent(style)) continue;
        extraStyleHashes.push(await generateCspDigest(style.children, cspAlgorithm));
      }
      for (const script of scripts) {
        if (!isInlineCspHeadContent(script)) continue;
        extraScriptHashes.push(await generateCspDigest(script.children, cspAlgorithm));
      }
      for (const renderer2 of renderers2) {
        const hydrationScript = renderer2.ssr.renderHydrationScript?.();
        if (!hydrationScript) continue;
        for (const [, content] of hydrationScript.matchAll(INLINE_SCRIPT_RE)) if (content) extraScriptHashes.push(await generateCspDigest(content, cspAlgorithm));
      }
    }
    const componentMetadata = await env.componentMetadata(manifest2, routeData) ?? manifest2.componentMetadata;
    const headers = new Headers({ "Content-Type": "text/html" });
    const partial = typeof this.partial === "boolean" ? this.partial : Boolean(mod.partial);
    const actionResult = hasActionPayload(this.locals) ? deserializeActionResult(this.locals._actionPayload.actionResult) : void 0;
    const status = this.status;
    const response = {
      status: actionResult?.error ? actionResult?.error.status : status,
      statusText: actionResult?.error ? actionResult?.error.type : "OK",
      get headers() {
        return headers;
      },
      set headers(_4) {
        throw new AstroError(AstroResponseHeadersReassigned);
      }
    };
    const state = this;
    const result = {
      base: manifest2.base,
      serverIslandRoutePrefix: manifest2.serverIslandRoutePrefix,
      userAssetsBase: manifest2.userAssetsBase,
      cancelled: false,
      clientDirectives,
      inlinedScripts,
      componentMetadata,
      compressHTML,
      cookies: this.cookies,
      createAstro: (props, slots) => state.createAstro(result, props, slots, ctx),
      links,
      params: this.params,
      partial,
      pathname: this.pathname,
      logger: env.logsStreamErrors ? astroToRuntimeLogger(this.logger) : void 0,
      renderers: renderers2,
      resolve,
      response,
      request: this.request,
      scripts,
      styles,
      actionResult,
      async getServerIslandNameMap() {
        return (await getServerIslands(manifest2)).serverIslandNameMap ?? /* @__PURE__ */ new Map();
      },
      key: manifest2.key,
      trailingSlash: manifest2.trailingSlash,
      _metadata: {
        hasHydrationScript: false,
        rendererSpecificHydrationScripts: /* @__PURE__ */ new Set(),
        hasRenderedHead: false,
        renderedScripts: /* @__PURE__ */ new Set(),
        hasDirectives: /* @__PURE__ */ new Set(),
        hasRenderedServerIslandRuntime: false,
        headInTree: false,
        extraHead: [],
        extraStyleHashes,
        extraScriptHashes,
        propagators: /* @__PURE__ */ new Set(),
        routeHasPropagation: false,
        pendingSlotEvaluations: [],
        templateDepth: 0
      },
      cspDestination: manifest2.csp?.cspDestination ?? (routeData.prerender ? "meta" : "header"),
      shouldInjectCspMetaTags,
      cspAlgorithm,
      directives: manifest2.csp?.directives ? [...manifest2.csp.directives] : [],
      scriptHashes: manifest2.csp?.scriptHashes ? [...manifest2.csp.scriptHashes] : [],
      scriptResources: manifest2.csp?.scriptResources ? [...manifest2.csp.scriptResources] : [],
      styleHashes: manifest2.csp?.styleHashes ? [...manifest2.csp.styleHashes] : [],
      styleResources: manifest2.csp?.styleResources ? [...manifest2.csp.styleResources] : [],
      isStrictDynamic: manifest2.csp?.isStrictDynamic ?? false,
      scriptDirective: {
        resources: manifest2.csp?.scriptDirective ? [...manifest2.csp.scriptDirective.resources] : [],
        hashes: manifest2.csp?.scriptDirective ? [...manifest2.csp.scriptDirective.hashes] : [],
        strictDynamic: manifest2.csp?.scriptDirective?.strictDynamic ?? false
      },
      styleDirective: {
        resources: manifest2.csp?.styleDirective ? [...manifest2.csp.styleDirective.resources] : [],
        hashes: manifest2.csp?.styleDirective ? [...manifest2.csp.styleDirective.hashes] : []
      },
      speculationRulesContent: manifest2.csp?.speculationRulesContent,
      importMapContent: manifest2.csp?.importMapContent,
      internalFetchHeaders: manifest2.internalFetchHeaders
    };
    this.result = result;
    return result;
  }
  /**
  * Creates the Astro global object for a component render.
  */
  createAstro(result, props, slotValues, apiContext) {
    let astroPagePartial;
    if (this.isRewriting) this.#astroPagePartial = this.createAstroPagePartial(result, apiContext);
    this.#astroPagePartial ??= this.createAstroPagePartial(result, apiContext);
    astroPagePartial = this.#astroPagePartial;
    const Astro = Object.create(astroPagePartial);
    Astro.props = props;
    Astro.self = null;
    Astro[slotValuesSymbol] = slotValues;
    return Astro;
  }
  /**
  * Creates the Astro page-level partial (prototype for Astro global).
  */
  createAstroPagePartial(result, apiContext) {
    const state = this;
    const { cookies, locals, params, logger, url } = this;
    const { response } = result;
    const redirect = (path, status = 302) => {
      if (state.request[responseSentSymbol]) throw new AstroError({ ...ResponseSentError });
      return new Response(null, {
        status,
        headers: { Location: path }
      });
    };
    const rewrite = async (reroutePayload) => {
      return await state.rewrite(reroutePayload);
    };
    const callAction = createCallAction(apiContext);
    const partial = {
      generator: ASTRO_GENERATOR,
      routePattern: this.routeData.route,
      isPrerendered: this.routeData.prerender,
      cookies,
      get slots() {
        const slotsByAstro = result._metadata.slotsByAstro ??= /* @__PURE__ */ new WeakMap();
        let slots = slotsByAstro.get(this);
        if (slots === void 0) {
          slots = new Slots(result, this[slotValuesSymbol] ?? null, logger);
          slotsByAstro.set(this, slots);
        }
        return slots;
      },
      get clientAddress() {
        return state.getClientAddress();
      },
      get currentLocale() {
        return state.computeCurrentLocale();
      },
      params,
      get preferredLocale() {
        return state.computePreferredLocale();
      },
      get preferredLocaleList() {
        return state.computePreferredLocaleList();
      },
      locals,
      redirect,
      rewrite,
      request: this.request,
      response,
      site: getSite(this.manifest),
      getActionResult: createGetActionResult(locals),
      get callAction() {
        return callAction;
      },
      url,
      get originPathname() {
        return getOriginPathname(state.request);
      },
      get csp() {
        return state.getCsp();
      },
      get logger() {
        return astroToRuntimeLogger(logger);
      }
    };
    this.defineProviderGetters(partial);
    return partial;
  }
  getClientAddress() {
    const { clientAddress } = this;
    const routeData = this.routeData;
    if (routeData.prerender) throw new AstroError({
      ...PrerenderClientAddressNotAvailable,
      message: PrerenderClientAddressNotAvailable.message(routeData.component)
    });
    if (clientAddress) return clientAddress;
    if (this.manifest.adapterName) throw new AstroError({
      ...ClientAddressNotAvailable,
      message: ClientAddressNotAvailable.message(this.manifest.adapterName)
    });
    throw new AstroError(StaticClientAddressNotAvailable);
  }
  getCookies() {
    return this.cookies;
  }
  getCsp() {
    const state = this;
    if (!this.manifest.csp) {
      if (getEnvironment(this.manifest).runtimeMode === "production") this.logger.warn("csp", `context.csp was used when rendering the route ${s.green(state.routeData.route)}, but CSP was not configured. For more information, see https://docs.astro.build/en/reference/configuration-reference/#securitycsp`);
      return;
    }
    const warnedFallback = /* @__PURE__ */ new Set();
    const warnFallback = (family, kind) => {
      if (kind === "default" || !state.result) return;
      const defaultResources = (family === "script" ? state.result.scriptDirective : state.result.styleDirective).resources.map(normalizeCspResourceEntry).filter((entry) => entry.kind === "default").map((entry) => entry.resource);
      if (defaultResources.length === 0) return;
      const key = `${family}:${kind}`;
      if (warnedFallback.has(key)) return;
      warnedFallback.add(key);
      const general = `${family}-src`;
      const specific = `${general}-${kind === "element" ? "elem" : "attr"}`;
      state.logger.warn("csp", `A resource was added to \`${specific}\`, but \`${general}\` also defines custom resources (${defaultResources.join(" ")}). Because \`${specific}\` overrides \`${general}\` for its scope (browsers do not fall back), those resources will not apply there. Add them to \`${specific}\` as well if needed.`);
    };
    return {
      insertDirective(payload) {
        if (state.result) state.result.directives = pushDirective(state.result.directives, payload);
      },
      insertScriptResource(payload) {
        if (!state.result) return;
        warnFallback("script", normalizeCspResourceEntry(payload).kind);
        state.result.scriptDirective.resources.push(payload);
      },
      insertStyleResource(payload) {
        if (!state.result) return;
        warnFallback("style", normalizeCspResourceEntry(payload).kind);
        state.result.styleDirective.resources.push(payload);
      },
      insertStyleHash(payload) {
        state.result?.styleDirective.hashes.push(payload);
      },
      insertScriptHash(payload) {
        state.result?.scriptDirective.hashes.push(payload);
      }
    };
  }
  computeCurrentLocale() {
    const { url, manifest: { i18n }, routeData } = this;
    if (!i18n || !routeData) return;
    const { defaultLocale, locales, strategy } = i18n;
    const fallbackTo = strategy === "pathname-prefix-other-locales" || strategy === "domains-prefix-other-locales" ? defaultLocale : void 0;
    if (this.#currentLocale) return this.#currentLocale;
    let computedLocale;
    if (isRouteServerIsland(routeData)) {
      let referer = this.request.headers.get("referer");
      if (referer) {
        if (URL.canParse(referer)) referer = new URL(referer).pathname;
        computedLocale = computeCurrentLocale(referer, locales, defaultLocale);
      }
    } else {
      let pathname = routeData.pathname;
      if (this.#domainPathname) pathname = this.pathname;
      else if (url && !routeData.pattern.test(url.pathname)) {
        for (const fallbackRoute of routeData.fallbackRoutes) if (fallbackRoute.pattern.test(url.pathname)) {
          pathname = fallbackRoute.pathname;
          break;
        }
      }
      pathname = pathname && !isRoute404or500(routeData) ? pathname : url.pathname ?? this.pathname;
      computedLocale = computeCurrentLocale(pathname, locales, defaultLocale);
      if (routeData.params.length > 0) {
        const localeFromParams = computeCurrentLocaleFromParams(this.params, locales);
        if (localeFromParams) computedLocale = localeFromParams;
      }
    }
    this.#currentLocale = computedLocale ?? fallbackTo;
    return this.#currentLocale;
  }
  computePreferredLocale() {
    const { manifest: { i18n }, request } = this;
    if (!i18n) return;
    return this.#preferredLocale ??= computePreferredLocale(request, i18n.locales);
  }
  computePreferredLocaleList() {
    const { manifest: { i18n }, request } = this;
    if (!i18n) return;
    return this.#preferredLocaleList ??= computePreferredLocaleList(request, i18n.locales);
  }
  /**
  * Lazily loads the route's component module. Returns the cached
  * instance if already loaded. The promise is cached so concurrent
  * callers share the same load.
  */
  async loadComponentInstance() {
    if (this.componentInstance) return this.componentInstance;
    if (this.#componentInstancePromise) return this.#componentInstancePromise;
    this.#componentInstancePromise = getEnvironment(this.manifest).getComponentByRoute(this.manifest, this.routeData).then((mod) => {
      this.componentInstance = mod;
      return mod;
    });
    return this.#componentInstancePromise;
  }
  /**
  * Registers a context provider under the given key. Handlers call
  * this to contribute values to the request context (e.g. sessions).
  * The `create` factory is called lazily on the first `resolve(key)`.
  */
  provide(key, provider) {
    (this.#providers ??= /* @__PURE__ */ new Map()).set(key, provider);
  }
  /**
  * Lazily resolves a provider registered under `key`. Calls
  * `provider.create()` on first access and caches the result.
  * Returns `undefined` if no provider was registered for the key.
  */
  resolve(key) {
    if (this.#providersResolvedValues?.has(key)) return this.#providersResolvedValues.get(key);
    const provider = this.#providers?.get(key);
    if (!provider) return void 0;
    const value = provider.create();
    (this.#providersResolvedValues ??= /* @__PURE__ */ new Map()).set(key, value);
    return value;
  }
  /**
  * Runs all registered `finalize` callbacks. Should be called after
  * the response is produced, typically in a `finally` block.
  *
  * Returns synchronously (no promise allocation) when nothing needs
  * finalizing — important for the hot path where sessions are not used.
  */
  finalizeAll() {
    if (!this.#providersResolvedValues || this.#providersResolvedValues.size === 0) return;
    let chain;
    for (const [key, provider] of this.#providers) if (provider.finalize && this.#providersResolvedValues.has(key)) {
      const result = provider.finalize(this.#providersResolvedValues.get(key));
      if (result) chain = chain ? chain.then(() => result) : result;
    }
    return chain;
  }
  /**
  * Adds lazy getters to `target` for each registered provider key.
  * Used by context creation (APIContext, Astro global) so that
  * provider values like `session` and `cache` appear as properties
  * without hard-coding the keys.
  *
  * Always defines a `session` getter (returning `undefined` when no
  * provider is registered) so `ctx.session` / `Astro.session` is a
  * present property regardless of whether the sessions handler was
  * included in the pipeline.
  */
  defineProviderGetters(target) {
    const state = this;
    if (this.#providers) for (const key of this.#providers.keys()) Object.defineProperty(target, key, {
      get: () => state.resolve(key),
      enumerable: true,
      configurable: true
    });
    if (!this.#providers?.has("session")) {
      let warned = false;
      Object.defineProperty(target, "session", {
        get() {
          if (!warned) {
            warned = true;
            state.logger.warn("session", "`Astro.session` was accessed but no session storage is configured. Either configure the storage manually or use an adapter that provides session storage. For more information, see https://docs.astro.build/en/guides/sessions/");
          }
        },
        enumerable: true,
        configurable: true
      });
    }
  }
  /**
  * Resolves the route to use for this request and stores it on
  * `this.routeData`. If the adapter (or the dev server) provided a
  * `routeData` via render options it's already set and this is a
  * no-op. Otherwise we use the app's synchronous route matcher and
  * fall back to a `404.astro` route so middleware can still run.
  *
  * Called eagerly from the constructor so individual handlers
  * (actions, pages, middleware, etc.) always see a resolved route
  * without the caller needing an extra setup step.
  *
  * Once routeData is known, finalizes `this.pathname`: in dev, if the
  * matched route has no `.html` extension, strip `.html` / `/index.html`
  * suffixes so the rendering pipeline sees the canonical pathname.
  */
  /**
  * Strip `.html` / `/index.html` suffixes from the pathname so the
  * rendering pipeline sees the canonical route path. Only applies to
  * page routes where `.html` is framework-injected. Endpoint routes
  * preserve `.html` because any such suffix is user-provided (e.g.
  * from `getStaticPaths` params). Skipped when the matched route
  * itself has an `.html` extension in its definition.
  */
  #stripHtmlExtension() {
    if (this.routeData && this.routeData.type === "page" && !routeHasHtmlExtension(this.routeData)) {
      const original = this.pathname;
      this.pathname = this.pathname.replace(/\/index\.html$/, "/").replace(/\.html$/, "");
      if (this.manifest.trailingSlash === "always" && this.pathname !== "" && !this.pathname.endsWith("/")) this.pathname += "/";
      if (this.pathname !== original && this.routeData.pattern.test(original) && !this.routeData.pattern.test(this.pathname)) this.pathname = original;
    }
  }
  #resolveRouteData() {
    if (this.routeData) {
      this.#stripHtmlExtension();
      return;
    }
    const matched = matchRoute(this.manifest, this.pathname);
    if (matched && matched.prerender && this.manifest.serverLike) {
      if (matched.params.length > 0) {
        const allMatches = matchAllRoutes(this.manifest, this.pathname);
        this.routeData = allMatches.find((r4) => !r4.prerender);
      } else this.routeData = void 0;
    } else this.routeData = matched;
    this.logger.debug("router", "Astro matched the following route for " + this.request.url);
    this.logger.debug("router", "RouteData:\n" + this.routeData);
    if (!this.routeData) {
      const custom404 = getCustom404Route(getRouteTable(this.manifest));
      if (custom404 && !custom404.prerender) this.routeData = custom404;
    }
    if (!this.routeData) {
      this.logger.debug("router", "Astro hasn't found routes that match " + this.request.url);
      this.logger.debug("router", "Here's the available routes:\n", getRouteTable(this.manifest));
      return;
    }
    this.#stripHtmlExtension();
  }
  /**
  * Strips the manifest's base from a normalized request pathname and prepends
  * a forward slash.
  *
  * Mirrors `BaseApp.removeBase`: the router matches against this stripped path
  * while middleware reads the un-stripped `context.url.pathname`, so both must
  * strip the base identically.
  */
  #computePathname(normalizedPathname) {
    return prependForwardSlash(stripRequestBase(normalizedPathname, this.manifest.base));
  }
  /**
  * Decodes and normalizes the public request pathname before deriving the
  * separate pathname used for route matching.
  */
  #normalizePathname(pathname) {
    try {
      pathname = validateAndDecodePathname(pathname);
    } catch {
      this.invalidEncoding = true;
    }
    return collapseDuplicateSlashes(pathname);
  }
  /**
  * Reads X-Forwarded-Proto, X-Forwarded-Host, and X-Forwarded-Port
  * from the request headers, validates them against the manifest's
  * `allowedDomains`, and updates `this.url` accordingly. Also resolves
  * `clientAddress` from X-Forwarded-For when the host is trusted.
  *
  * Only called when `allowedDomains` is configured — without it,
  * forwarded headers are never trusted.
  */
  #applyForwardedHeaders() {
    const headers = this.request.headers;
    const allowedDomains = this.manifest.allowedDomains;
    const validated = validateForwardedHeaders(getFirstForwardedValue(headers.get("x-forwarded-proto") ?? void 0), getFirstForwardedValue(headers.get("x-forwarded-host") ?? void 0), getFirstForwardedValue(headers.get("x-forwarded-port") ?? void 0), allowedDomains, {
      protocol: this.url.protocol.slice(0, -1),
      host: this.url.host
    });
    if (!validated.protocol && !validated.host && !validated.port) return;
    if (validated.protocol) this.url.protocol = validated.protocol + ":";
    if (validated.host) {
      const forwardedUrl = new URL(`${this.url.protocol}//${validated.host}`);
      this.url.hostname = forwardedUrl.hostname;
      this.url.port = forwardedUrl.port;
    }
    if (validated.port) this.url.port = validated.port;
    if (validated.host !== void 0 && !this.clientAddress) {
      const forwardedFor = getFirstForwardedValue(this.request.headers.get("x-forwarded-for") ?? void 0);
      if (forwardedFor) this.clientAddress = forwardedFor;
    }
    this.request = new Request(this.url, this.request);
  }
  /**
  * Returns the resolved `props` for this render, computing them lazily
  * from the route + component module on first access. If the
  * `initialProps` already carries user-supplied props (e.g. the
  * container API) those are used verbatim.
  */
  async getProps() {
    if (this.props !== null) return this.props;
    if (Object.keys(this.initialProps).length > 0) {
      this.props = this.initialProps;
      return this.props;
    }
    const mod = await this.loadComponentInstance();
    this.props = await getProps({
      mod,
      routeData: this.routeData,
      routeCache: getRouteCache(this.manifest),
      pathname: this.pathname,
      logger: this.logger,
      serverLike: this.manifest.serverLike,
      base: this.manifest.base,
      trailingSlash: this.manifest.trailingSlash
    });
    return this.props;
  }
  /**
  * Returns the `ActionAPIContext` for this render, creating it lazily.
  * Used by middleware, actions, and page dispatch.
  */
  getActionAPIContext() {
    if (this.actionApiContext !== null) return this.actionApiContext;
    const state = this;
    const ctx = {
      get cookies() {
        return state.cookies;
      },
      routePattern: this.routeData.route,
      isPrerendered: this.routeData.prerender,
      get clientAddress() {
        return state.getClientAddress();
      },
      get currentLocale() {
        return state.computeCurrentLocale();
      },
      generator: ASTRO_GENERATOR,
      get locals() {
        return state.locals;
      },
      set locals(_4) {
        throw new AstroError(LocalsReassigned);
      },
      params: this.params,
      get preferredLocale() {
        return state.computePreferredLocale();
      },
      get preferredLocaleList() {
        return state.computePreferredLocaleList();
      },
      request: this.request,
      site: getSite(this.manifest),
      url: this.url,
      get originPathname() {
        return getOriginPathname(state.request);
      },
      get csp() {
        return state.getCsp();
      },
      get logger() {
        return astroToRuntimeLogger(state.logger);
      }
    };
    this.defineProviderGetters(ctx);
    this.actionApiContext = ctx;
    return this.actionApiContext;
  }
  /**
  * Returns the `APIContext` for this render, creating it lazily from
  * the memoized props + action context.
  *
  * Called before `getProps()` has resolved, the context carries
  * `props: null` and is not memoized; the next call after `getProps()`
  * fills in `props` on the same object. Callers that read `props`
  * must await `getProps()` first.
  */
  getAPIContext() {
    if (this.apiContext !== null) return this.apiContext;
    const actionApiContext = this.getActionAPIContext();
    const state = this;
    const redirect = (path, status = 302) => new Response(null, {
      status,
      headers: { Location: path }
    });
    const rewrite = async (reroutePayload) => {
      return await state.rewrite(reroutePayload);
    };
    actionApiContext[fetchStateSymbol] = this;
    const apiContext = Object.assign(actionApiContext, {
      props: this.props,
      redirect,
      rewrite,
      getActionResult: createGetActionResult(actionApiContext.locals),
      callAction: createCallAction(actionApiContext)
    });
    if (this.props !== null) this.apiContext = apiContext;
    return apiContext;
  }
  /**
  * Invalidates the cached `APIContext` so the next `getAPIContext()`
  * call re-derives it from the (possibly mutated) state. Used
  * after an in-flight rewrite swaps the route / request / params.
  */
  invalidateContexts() {
    this.props = null;
    this.actionApiContext = null;
    this.apiContext = null;
  }
  resetResponseMetadata() {
    this.responseRouteType = void 0;
    this.skipErrorReroute = false;
  }
};
var FORBIDDEN_PATH_KEYS = /* @__PURE__ */ new Set([
  "__proto__",
  "constructor",
  "prototype"
]);
var NOOP_ACTIONS_MOD = { server: {} };
var actionsMemo = createAsyncManifestMemo(async (manifest2) => manifest2.actions ? await manifest2.actions() : NOOP_ACTIONS_MOD);
function getActions(manifest2) {
  return actionsMemo.get(manifest2);
}
async function getAction(manifest2, path) {
  const pathKeys = path.split(".").map((key) => decodeURIComponent(key));
  if (pathKeys.map(encodeActionPathKey).join(".") !== path) throw new AstroError({
    ...ActionNotFoundError,
    message: ActionNotFoundError.message(path)
  });
  let { server: server2 } = await getActions(manifest2);
  if (!server2 || !(typeof server2 === "object")) throw new TypeError(`Expected \`server\` export in actions file to be an object. Received ${typeof server2}.`);
  for (const key of pathKeys) {
    if (typeof server2 === "function") throw new AstroError({
      ...ActionNotFoundError,
      message: ActionNotFoundError.message(pathKeys.join("."))
    });
    if (FORBIDDEN_PATH_KEYS.has(key)) throw new AstroError({
      ...ActionNotFoundError,
      message: ActionNotFoundError.message(pathKeys.join("."))
    });
    if (!Object.hasOwn(server2, key)) throw new AstroError({
      ...ActionNotFoundError,
      message: ActionNotFoundError.message(pathKeys.join("."))
    });
    server2 = server2[key];
  }
  if (typeof server2 !== "function") throw new TypeError(`Expected handler for action ${pathKeys.join(".")} to be a function. Received ${typeof server2}.`);
  return server2;
}
function getActionContext(context) {
  const callerInfo = getCallerInfo(context);
  const actionResultAlreadySet = Boolean(context.locals._actionPayload);
  let action = void 0;
  if (callerInfo && context.request.method === "POST" && !actionResultAlreadySet) action = {
    calledFrom: callerInfo.from,
    name: callerInfo.name,
    handler: async () => {
      const { manifest: manifest2 } = getFetchStateFromAPIContext(context);
      const callerInfoName = shouldAppendForwardSlash(manifest2.trailingSlash, manifest2.buildFormat) ? removeTrailingForwardSlash(callerInfo.name) : callerInfo.name;
      let baseAction;
      try {
        baseAction = await getAction(manifest2, callerInfoName);
      } catch (error2) {
        if (error2 instanceof Error && "name" in error2 && typeof error2.name === "string" && error2.name === ActionNotFoundError.name) return {
          data: void 0,
          error: new ActionError({ code: "NOT_FOUND" })
        };
        if (error2 instanceof URIError) return {
          data: void 0,
          error: new ActionError({ code: "NOT_FOUND" })
        };
        throw error2;
      }
      const bodySizeLimit = manifest2.actionBodySizeLimit;
      let input;
      try {
        input = await parseRequestBody(context.request, bodySizeLimit);
      } catch (e4) {
        if (e4 instanceof ActionError) return {
          data: void 0,
          error: e4
        };
        if (e4 instanceof TypeError) return {
          data: void 0,
          error: new ActionError({ code: "UNSUPPORTED_MEDIA_TYPE" })
        };
        if (e4 instanceof SyntaxError) return {
          data: void 0,
          error: new ActionError({
            code: "BAD_REQUEST",
            message: "Invalid JSON request body"
          })
        };
        throw e4;
      }
      const omitKeys = [
        "props",
        "getActionResult",
        "callAction",
        "redirect"
      ];
      const actionAPIContext = Object.create(Object.getPrototypeOf(context), Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(context)).filter(([key]) => !omitKeys.includes(key))));
      Reflect.set(actionAPIContext, ACTION_API_CONTEXT_SYMBOL, true);
      return baseAction.bind(actionAPIContext)(input);
    }
  };
  function setActionResult(actionName, actionResult) {
    context.locals._actionPayload = {
      actionResult,
      actionName
    };
  }
  return {
    action,
    setActionResult,
    serializeActionResult,
    deserializeActionResult
  };
}
function getCallerInfo(ctx) {
  if (ctx.routePattern === "/_actions/[...path]") return {
    from: "rpc",
    name: new URL(ctx.request.url).pathname.replace(/^.*\/_actions\//, "")
  };
  const queryParam = ctx.url.searchParams.get(ACTION_QUERY_PARAMS.actionName);
  if (queryParam) return {
    from: "form",
    name: queryParam
  };
}
async function parseRequestBody(request, bodySizeLimit) {
  const contentType = request.headers.get("content-type");
  const contentLengthHeader = request.headers.get("content-length");
  const contentLength = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) : void 0;
  const hasContentLength = typeof contentLength === "number" && Number.isFinite(contentLength);
  if (!contentType) return void 0;
  if (hasContentLength && contentLength > bodySizeLimit) throw new ActionError({
    code: "CONTENT_TOO_LARGE",
    message: `Request body exceeds ${bodySizeLimit} bytes`
  });
  try {
    if (hasContentType(contentType, formContentTypes)) {
      if (!hasContentLength) {
        const body = await readBodyWithLimit(request.clone(), bodySizeLimit);
        return await new Request(request.url, {
          method: request.method,
          headers: request.headers,
          body: toArrayBuffer(body)
        }).formData();
      }
      return await request.clone().formData();
    }
    if (hasContentType(contentType, ["application/json"])) {
      if (contentLength === 0) return void 0;
      if (!hasContentLength) {
        const body = await readBodyWithLimit(request.clone(), bodySizeLimit);
        if (body.byteLength === 0) return void 0;
        return JSON.parse(new TextDecoder().decode(body));
      }
      return await request.clone().json();
    }
  } catch (e4) {
    if (e4 instanceof BodySizeLimitError) throw new ActionError({
      code: "CONTENT_TOO_LARGE",
      message: `Request body exceeds ${bodySizeLimit} bytes`
    });
    throw e4;
  }
  throw new TypeError("Unsupported content type");
}
var ACTION_API_CONTEXT_SYMBOL = /* @__PURE__ */ Symbol.for("astro.actionAPIContext");
var formContentTypes = ["application/x-www-form-urlencoded", "multipart/form-data"];
function hasContentType(contentType, expected) {
  const type = contentType.split(";")[0].toLowerCase();
  return expected.some((t4) => type === t4);
}
function serializeActionResult(res) {
  if (res.error) {
    if (Object.assign({
      "ASSETS_PREFIX": void 0,
      "BASE_URL": "/",
      "DEV": false,
      "MODE": "production",
      "PROD": true,
      "SITE": void 0,
      "SSR": true
    }, {})?.DEV) actionResultErrorStack.set(res.error.stack);
    let body2;
    if (res.error instanceof ActionInputError) body2 = {
      type: res.error.type,
      issues: res.error.issues,
      fields: res.error.fields
    };
    else body2 = {
      ...res.error,
      message: res.error.message
    };
    return {
      type: "error",
      status: res.error.status,
      contentType: "application/json",
      body: JSON.stringify(body2)
    };
  }
  if (res.data === void 0) return {
    type: "empty",
    status: 204
  };
  let body;
  try {
    body = stringify(res.data, { URL: (value) => value instanceof URL && value.href });
  } catch (e4) {
    let hint = ActionsReturnedInvalidDataError.hint;
    if (res.data instanceof Response) hint = REDIRECT_STATUS_CODES.includes(res.data.status) ? "If you need to redirect when the action succeeds, trigger a redirect where the action is called. See the Actions guide for server and client redirect examples: https://docs.astro.build/en/guides/actions." : "If you need to return a Response object, try using a server endpoint instead. See https://docs.astro.build/en/guides/endpoints/#server-endpoints-api-routes";
    throw new AstroError({
      ...ActionsReturnedInvalidDataError,
      message: ActionsReturnedInvalidDataError.message(String(e4)),
      hint
    });
  }
  return {
    type: "data",
    status: 200,
    contentType: "application/json+devalue",
    body
  };
}
function toArrayBuffer(buffer2) {
  const copy = new Uint8Array(buffer2.byteLength);
  copy.set(buffer2);
  return copy.buffer;
}
function handleAction(apiContext, state) {
  markFeatureUsed(state.manifest, FetchFeatures.actions);
  const invalidEncodingResponse = rejectInvalidEncoding(state);
  if (invalidEncodingResponse) return Promise.resolve(invalidEncodingResponse);
  if (apiContext.isPrerendered) return;
  const { action, setActionResult } = getActionContext(apiContext);
  if (!action) return;
  if (state.manifest.checkOrigin && isForbiddenCrossOriginRequest(apiContext.request, apiContext.url, apiContext.isPrerendered)) return Promise.resolve(createCrossOriginForbiddenResponse(apiContext.request));
  return executeAction(action, setActionResult);
}
async function executeAction(action, setActionResult) {
  const serialized = serializeActionResult(await action.handler());
  if (action.calledFrom === "rpc") {
    if (serialized.type === "empty") return new Response(null, { status: serialized.status });
    return new Response(serialized.body, {
      status: serialized.status,
      headers: { "Content-Type": serialized.contentType }
    });
  }
  setActionResult(action.name, serialized);
}
function redirectTemplate({ status, absoluteLocation, relativeLocation, from }) {
  const delay = status === 302 ? 2 : 0;
  const rel = escape(String(relativeLocation));
  return `<!doctype html>
<title>Redirecting to: ${rel}</title>
<meta http-equiv="refresh" content="${delay};url=${rel}">
<meta name="robots" content="noindex">
<link rel="canonical" href="${escape(String(absoluteLocation))}">
<body>
	<a href="${rel}">Redirecting ${from ? `from <code>${escape(from)}</code> ` : ""}to <code>${rel}</code></a>
</body>`;
}
function handleTrailingSlash(state) {
  const invalidEncodingResponse = rejectInvalidEncoding(state);
  if (invalidEncodingResponse) return invalidEncodingResponse;
  const url = new URL(state.request.url);
  const redirect = redirectTrailingSlash(state.manifest.trailingSlash, url.pathname);
  if (redirect === url.pathname) return;
  const addCookieHeader = state.renderOptions.addCookieHeader;
  const status = state.request.method === "GET" ? 301 : 308;
  const location = redirect + url.search;
  const response = new Response(redirectTemplate({
    status,
    relativeLocation: location,
    absoluteLocation: location,
    from: state.request.url
  }), {
    status,
    headers: { location }
  });
  prepareResponse(response, { addCookieHeader });
  return response;
}
function redirectTrailingSlash(trailingSlash, pathname) {
  if (pathname === "/" || isInternalPath(pathname)) return pathname;
  const path = collapseDuplicateTrailingSlashes(pathname, trailingSlash !== "never");
  if (path !== pathname) return path;
  if (trailingSlash === "ignore") return pathname;
  if (trailingSlash === "always" && !hasFileExtension(pathname)) return appendForwardSlash(pathname);
  if (trailingSlash === "never") return removeTrailingForwardSlash(pathname);
  return pathname;
}
function handleNotFound(state) {
  const invalidEncodingResponse = rejectInvalidEncoding(state);
  if (invalidEncodingResponse) return Promise.resolve(invalidEncodingResponse);
  if (state.routeData) return;
  return renderErrorFromState(state, state.request, {
    ...state.renderOptions,
    status: 404,
    pathname: state.pathname
  });
}
function isExternalURL(url) {
  return url.startsWith("http://") || url.startsWith("https://") || url.startsWith("//");
}
function redirectIsExternal(redirect) {
  if (typeof redirect === "string") return isExternalURL(redirect);
  else return isExternalURL(redirect.destination);
}
function computeRedirectStatus(method, redirect, redirectRoute) {
  return redirectRoute && typeof redirect === "object" ? redirect.status : method === "GET" ? 301 : 308;
}
function resolveRedirectTarget(params, redirect, redirectRoute, trailingSlash) {
  if (typeof redirectRoute !== "undefined") return getRouteGenerator(redirectRoute.segments, trailingSlash)(params) || redirectRoute?.pathname || "/";
  else if (typeof redirect === "string") {
    if (redirectIsExternal(redirect)) return redirect;
    else {
      let target = redirect;
      for (const param of Object.keys(params)) {
        const paramValue = params[param];
        target = target.replace(`[${param}]`, () => paramValue).replace(`[...${param}]`, () => paramValue);
      }
      return target;
    }
  } else if (typeof redirect === "undefined") return "/";
  return redirect.destination;
}
async function renderRedirect(state) {
  markFeatureUsed(state.manifest, FetchFeatures.redirects);
  const { redirect, redirectRoute } = state.routeData;
  const status = computeRedirectStatus(state.request.method, redirect, redirectRoute);
  const headers = { location: encodeURI(resolveRedirectTarget(state.params, redirect, redirectRoute, state.manifest.trailingSlash)) };
  if (redirect && redirectIsExternal(redirect)) {
    if (typeof redirect === "string") return Response.redirect(redirect, status);
    else return Response.redirect(redirect.destination, status);
  }
  return new Response(null, {
    status,
    headers
  });
}
function redirectDelayFor(status) {
  return status === 302 ? 2 : 0;
}
async function renderRedirectPage(manifest2, request, props) {
  const route = getRouteTable(manifest2).routes.find((candidate) => isRoute3xx(candidate.route));
  if (!route) return;
  const state = new FetchState(manifest2, request);
  try {
    state.skipMiddleware = true;
    state.routeData = route;
    state.pathname = route.route;
    state.status = 200;
    state.componentInstance = await getEnvironment(manifest2).getComponentByRoute(manifest2, route);
    state.initialProps = { ...props };
    return await (await handleMiddleware(state, handlePages)).text();
  } catch (err) {
    state.logger.error("redirects", `Failed to render \`src/pages/3xx.astro\` for the redirect from \`${props.from}\` to \`${props.to}\`. Falling back to the built-in redirect page.
${err instanceof Error ? err.stack ?? err.message : String(err)}`);
    return;
  } finally {
    try {
      const finalize = state.finalizeAll();
      if (finalize) await finalize;
    } catch (err) {
      state.logger.error("redirects", `Failed to finalize the \`src/pages/3xx.astro\` render for the redirect from \`${props.from}\` to \`${props.to}\`.
${err instanceof Error ? err.stack ?? err.message : String(err)}`);
    }
  }
}
function logRequestFromState(state, payload) {
  if (state.logRequest) state.logRequest(payload);
  else getEnvironment(state.manifest).logRequest(state.manifest, payload);
}
function actionsAndPages(state, ctx) {
  if (!state.skipMiddleware) {
    const actionResult = handleAction(ctx, state);
    if (actionResult) return actionResult.then((response) => response ?? handlePages(state, ctx));
  }
  return handlePages(state, ctx);
}
async function withRedirectPageBody(state, response) {
  const status = response.status;
  if (status < 300 || status >= 400 || response.body !== null) return response;
  if (!getEnvironment(state.manifest).rendersRedirectPage()) return response;
  const to = response.headers.get("location");
  if (!to) return response;
  const html = await renderRedirectPage(state.manifest, state.request, {
    from: state.pathname,
    to,
    status,
    delay: redirectDelayFor(status)
  });
  if (html === void 0) return response;
  const headers = new Headers(response.headers);
  if (!headers.has("content-type")) headers.set("content-type", "text/html");
  return new Response(html, {
    status,
    statusText: response.statusText,
    headers
  });
}
async function handleRequest(state) {
  await getResolvedLogger(state.manifest);
  markFeatureUsed(state.manifest, ALL_FETCH_FEATURES);
  const invalidEncodingResponse = rejectInvalidEncoding(state);
  if (invalidEncodingResponse) return invalidEncodingResponse;
  const trailingSlashRedirect = handleTrailingSlash(state);
  if (trailingSlashRedirect) return trailingSlashRedirect;
  const notFoundResponse = handleNotFound(state);
  if (notFoundResponse) return notFoundResponse;
  return render(state);
}
async function render(state) {
  const routeData = state.routeData;
  const pathname = state.pathname;
  const request = state.request;
  const { addCookieHeader } = state.renderOptions;
  state.status = getDefaultStatusCode(state.manifest, routeData, pathname);
  let response;
  let finalizeError;
  try {
    const sessionP = state.manifest.sessionConfig ? provideSession(state) : void 0;
    const cacheP = provideCache(state);
    if (sessionP || cacheP) await Promise.all([sessionP, cacheP]);
    markFeatureUsed(state.manifest, FetchFeatures.sessions);
    if (routeData.type === "redirect") {
      const redirectResponse = await withRedirectPageBody(state, await renderRedirect(state));
      logRequestFromState(state, {
        pathname,
        method: request.method,
        statusCode: redirectResponse.status,
        isRewrite: false,
        timeStart: state.timeStart
      });
      prepareResponse(redirectResponse, { addCookieHeader });
      state.logger.flush();
      return redirectResponse;
    }
    const i18n = getI18n(state.manifest);
    if (!state.manifest.cacheProvider) {
      markFeatureUsed(state.manifest, FetchFeatures.cache);
      response = await handleMiddleware(state, actionsAndPages);
      if (i18n) response = await finalizeI18n(i18n, state, response);
    } else {
      const runPipeline = async () => {
        let res = await handleMiddleware(state, actionsAndPages);
        if (i18n) res = await finalizeI18n(i18n, state, res);
        return res;
      };
      response = await handleCache(state, runPipeline);
    }
    logRequestFromState(state, {
      pathname,
      method: request.method,
      statusCode: response.status,
      isRewrite: state.isRewriting,
      timeStart: state.timeStart
    });
  } catch (err) {
    state.logger.error(null, err.stack || err.message || String(err));
    return renderErrorFromState(state, request, {
      ...state.renderOptions,
      status: 500,
      error: err,
      pathname: state.pathname
    });
  } finally {
    try {
      const finalize = state.finalizeAll();
      if (finalize) await finalize;
    } catch (err) {
      finalizeError = err;
      state.logger.error(null, err.stack || err.message || String(err));
    }
  }
  if (finalizeError) return renderErrorFromState(state, request, {
    ...state.renderOptions,
    status: 500,
    error: finalizeError,
    pathname: state.pathname
  });
  if (REROUTABLE_STATUS_CODES.includes(response.status) && response.body === null && !state.skipErrorReroute) return renderErrorFromState(state, request, {
    ...state.renderOptions,
    response,
    status: response.status,
    error: response.status === 500 ? null : void 0,
    pathname: state.pathname
  });
  response = await withRedirectPageBody(state, response);
  prepareResponse(response, { addCookieHeader });
  state.logger.flush();
  return response;
}
var DefaultFetchHandler = class {
  #manifest;
  /**
  * `BaseApp` passes itself so states resolve that app's manifest ahead of
  * the ambient one; generated builds construct the handler with no
  * arguments and use the ambient manifest.
  */
  constructor(app2) {
    this.#manifest = app2?.manifest;
  }
  fetch = (request) => {
    const options = getRenderOptions(request);
    return handleRequest(new FetchState(this.#manifest ?? getAmbientManifest(), request, options));
  };
};
var _virtual_astro_fetchable_default = new DefaultFetchHandler();
function safeDecodePathname(manifest2, pathname) {
  try {
    return validateAndDecodePathname(pathname);
  } catch (e4) {
    new AstroIntegrationLogger(getLogger(manifest2).options, manifest2.adapterName).debug(e4.toString());
    try {
      return decodeURI(pathname);
    } catch {
      return pathname;
    }
  }
}
function matchRequest(manifest2, request, allowPrerenderedRoutes = false) {
  const url = new URL(request.url);
  if (manifest2.assets.has(url.pathname)) return void 0;
  let pathname = computePathnameFromDomain(request, url, manifest2.i18n, manifest2.base, manifest2.trailingSlash, manifest2.allowedDomains, getLogger(manifest2));
  if (!pathname) pathname = prependForwardSlash(stripRequestBase(url.pathname, manifest2.base));
  pathname = safeDecodePathname(manifest2, pathname);
  const routeData = matchRoute(manifest2, pathname);
  if (!routeData) return void 0;
  if (allowPrerenderedRoutes) return routeData;
  if (routeData.prerender) {
    if (routeData.params.length > 0) return matchAllRoutes(manifest2, pathname).find((r4) => !r4.prerender);
    return;
  }
  return routeData;
}
var BaseApp = class BaseApp2 {
  manifest;
  #adapterLogger;
  baseWithoutTrailingSlash;
  /**
  * The streaming flag passed to the constructor, surfaced through the
  * protected `resolveStreaming()` hook and fed into the internal
  * `FetchState` facade hooks on the fast path.
  */
  #streaming;
  /**
  * The handler that turns incoming `Request` objects into `Response`s.
  * Defaults to a `DefaultFetchHandler` pinned to this app and can be
  * overridden via `setFetchHandler` — typically by the bundled
  * entrypoint after importing `virtual:astro:fetchable`.
  */
  #fetchHandler;
  #errorHandler;
  /**
  * Whether a custom fetch handler (from `src/fetch.ts`) has been set
  * via `setFetchHandler`. When false, the `DefaultFetchHandler` is
  * in use and all features are implicitly active.
  */
  #hasCustomFetchHandler = false;
  /**
  * Whether the missing-feature check has already run. We only want
  * to warn once — after the first request in dev, or at build end.
  */
  #featureCheckDone = false;
  get logger() {
    return getLogger(this.manifest);
  }
  /**
  * Route data derived from the manifest, used for route matching. Reads and
  * writes go through the single per-manifest route table, so HMR updates are
  * visible to every consumer at once.
  */
  get manifestData() {
    return getRouteTable(this.manifest);
  }
  set manifestData(routesList) {
    updateRouteTable(this.manifest, routesList.routes);
  }
  get adapterLogger() {
    const currentOptions = this.logger.options;
    if (!this.#adapterLogger || this.#adapterLogger.options !== currentOptions) this.#adapterLogger = new AstroIntegrationLogger(currentOptions, this.manifest.adapterName);
    return this.#adapterLogger;
  }
  constructor(manifest2, streaming = true) {
    this.manifest = manifest2;
    this.baseWithoutTrailingSlash = removeTrailingForwardSlash(manifest2.base);
    this.#streaming = streaming;
    getRouteTable(manifest2);
    getLogger(manifest2);
    this.#fetchHandler = new DefaultFetchHandler(this);
    this.#errorHandler = this.createErrorHandler();
  }
  /**
  * Resolves the user-configured logger destination from the manifest and
  * returns the logger. Lazy and only resolves once; safe to call before
  * the first render (adapters use this to log startup messages through
  * the configured destination).
  */
  getLogger() {
    return getResolvedLogger(this.manifest);
  }
  /**
  * The streaming flag fed into the internal `FetchState` facade hooks on
  * the fast path. Returns the constructor flag by
  * default; `BuildApp` overrides this to return `undefined` so streaming
  * falls through to the environment default (`manifest.serverLike`).
  */
  resolveStreaming() {
    return this.#streaming;
  }
  /**
  * Override the fetch handler used to dispatch requests. Entrypoints
  * call this with the default export of `virtual:astro:fetchable` to
  * plug in a user-authored handler from `src/fetch.ts`.
  */
  setFetchHandler(handler) {
    this.#fetchHandler = handler;
    this.#hasCustomFetchHandler = !(handler instanceof DefaultFetchHandler);
  }
  /**
  * Returns the error handler used by this app. The default is a thin
  * bridge over the functional error API — strategy selection (production
  * default / dev / build) is environment-driven inside `renderErrorPage`.
  * External subclasses can override this to customize error rendering.
  */
  createErrorHandler() {
    return { renderError: (request, options) => renderErrorPage(this.manifest, request, options, this.resolveStreaming()) };
  }
  /**
  * Resets the cached adapter logger so it picks up a new logger instance.
  * Used by BuildApp when the logger is replaced via setOptions().
  */
  resetAdapterLogger() {
    this.#adapterLogger = void 0;
  }
  getAllowedDomains() {
    return this.manifest.allowedDomains;
  }
  matchesAllowedDomains(forwardedHost, protocol) {
    return BaseApp2.validateForwardedHost(forwardedHost, this.manifest.allowedDomains, protocol);
  }
  static validateForwardedHost(forwardedHost, allowedDomains, protocol) {
    return validateHost(forwardedHost, protocol || "https", allowedDomains) !== void 0;
  }
  set setManifestData(newManifestData) {
    updateRouteTable(this.manifest, newManifestData.routes);
  }
  removeBase(pathname) {
    return stripRequestBase(pathname, this.manifest.base);
  }
  /**
  * Fully decodes a pathname, falling back to a single decode and then the raw pathname
  * when validation fails. Adapter matching runs before `render()`, so it must not throw
  * for request input that render-time validation handles.
  */
  safeDecodePathname(pathname) {
    try {
      return validateAndDecodePathname(pathname);
    } catch (e4) {
      this.adapterLogger.debug(e4.toString());
      try {
        return decodeURI(pathname);
      } catch {
        return pathname;
      }
    }
  }
  /**
  * Extracts the base-stripped, decoded pathname from a request.
  * Used by adapters to compute the pathname for dev-mode route matching.
  */
  getPathnameFromRequest(request) {
    const url = new URL(request.url);
    const pathname = prependForwardSlash(this.removeBase(url.pathname));
    return this.safeDecodePathname(pathname);
  }
  /**
  * Given a `Request`, it returns the `RouteData` that matches its `pathname`. By default, prerendered
  * routes aren't returned, even if they are matched.
  *
  * When `allowPrerenderedRoutes` is `true`, the function returns matched prerendered routes too.
  * @param request
  * @param allowPrerenderedRoutes
  */
  match(request, allowPrerenderedRoutes = false) {
    return matchRequest(this.manifest, request, allowPrerenderedRoutes);
  }
  /**
  * A matching route function to use in the development server.
  * Contrary to the `.match` function, this function resolves props and params, returning the correct
  * route based on the priority, segments. It also returns the correct, resolved pathname.
  * @param pathname
  */
  devMatch(pathname) {
  }
  computePathnameFromDomain(request) {
    return computePathnameFromDomain(request, new URL(request.url), this.manifest.i18n, this.manifest.base, this.manifest.trailingSlash, this.manifest.allowedDomains, this.logger);
  }
  async render(request, { addCookieHeader = false, clientAddress = Reflect.get(request, clientAddressSymbol), locals, prerenderedErrorPageFetch = fetch, routeData, waitUntil } = {}) {
    await getResolvedLogger(this.manifest);
    if (routeData) {
      this.logger.debug("router", "The adapter " + this.manifest.adapterName + " provided a custom RouteData for ", request.url);
      this.logger.debug("router", "RouteData");
      this.logger.debug("router", routeData);
    }
    if (locals) {
      if (typeof locals !== "object") {
        const error2 = new AstroError(LocalsNotAnObject);
        this.logger.error(null, error2.stack);
        return this.renderError(request, {
          addCookieHeader,
          clientAddress,
          prerenderedErrorPageFetch,
          locals: void 0,
          routeData,
          waitUntil,
          status: 500,
          error: error2
        });
      }
    }
    if (!routeData) {
      const domainPathname = this.computePathnameFromDomain(request);
      if (domainPathname) routeData = matchRoute(this.manifest, this.safeDecodePathname(domainPathname));
    }
    const resolvedOptions = {
      addCookieHeader,
      clientAddress,
      prerenderedErrorPageFetch,
      locals,
      routeData,
      waitUntil
    };
    let response;
    if (this.#fetchHandler instanceof DefaultFetchHandler) response = await handleRequest(new FetchState(this.manifest, request, resolvedOptions, {
      streaming: this.resolveStreaming(),
      renderError: (req, opts) => this.renderError(req, opts),
      logRequest: (payload) => this.logThisRequest(payload)
    }));
    else {
      setRenderOptions(request, resolvedOptions);
      response = await this.#fetchHandler.fetch(request);
    }
    this.#warnMissingFeatures();
    if (response.headers.get("X-Astro-Error")) {
      response.headers.delete(ASTRO_ERROR_HEADER);
      return this.renderError(request, {
        addCookieHeader,
        clientAddress,
        prerenderedErrorPageFetch,
        locals,
        routeData,
        waitUntil,
        response,
        status: response.status,
        error: response.status === 500 ? null : void 0
      });
    }
    return response;
  }
  setCookieHeaders(response) {
    return getSetCookiesFromResponse(response);
  }
  /**
  * Reads all the cookies written by `Astro.cookie.set()` onto the passed response.
  * For example,
  * ```ts
  * for (const cookie_ of App.getSetCookieFromResponse(response)) {
  *     const cookie: string = cookie_
  * }
  * ```
  * @param response The response to read cookies from.
  * @returns An iterator that yields key-value pairs as equal-sign-separated strings.
  */
  static getSetCookieFromResponse = getSetCookiesFromResponse;
  /**
  * If it is a known error code, try sending the according page (e.g. 404.astro / 500.astro).
  * This also handles pre-rendered /404 or /500 routes.
  *
  * Delegates to the app's configured `ErrorHandler`. To customize behavior
  * for a specific environment, override `createErrorHandler()` rather than
  * this method.
  */
  async renderError(request, options) {
    return this.#errorHandler.renderError(request, options);
  }
  /**
  * One-shot check: after the first request with a custom `src/fetch.ts`,
  * compare `usedFeatures` against the manifest and warn about any
  * configured features the user's pipeline doesn't call.
  */
  #warnMissingFeatures() {
    if (this.#featureCheckDone || !this.#hasCustomFetchHandler) return;
    this.#featureCheckDone = true;
    const manifest2 = this.manifest;
    const missing = [];
    const used = getUsedFeatures(this.manifest);
    if (manifest2.routes.some((r4) => r4.routeData.type === "redirect") && !(used & FetchFeatures.redirects)) missing.push("redirects");
    if (manifest2.sessionConfig && !(used & FetchFeatures.sessions)) missing.push("sessions");
    if (manifest2.actions && !(used & FetchFeatures.actions)) missing.push("actions");
    if (manifest2.middleware && !(used & FetchFeatures.middleware)) missing.push("middleware");
    if (manifest2.i18n && manifest2.i18n.strategy !== "manual" && !(used & FetchFeatures.i18n)) missing.push("i18n");
    if (manifest2.cacheConfig && !(used & FetchFeatures.cache)) missing.push("cache");
    for (const feature of missing) this.logger.warn("router", `Your project uses ${feature}, but your custom src/fetch.ts does not call the ${feature}() handler. This feature will not work unless your fetch handler calls it.`);
  }
  getDefaultStatusCode(routeData, pathname) {
    return getDefaultStatusCode(this.manifest, routeData, pathname);
  }
  getManifest() {
    return this.manifest;
  }
  logThisRequest({ pathname, method, statusCode, isRewrite, timeStart }) {
    const timeEnd = performance.now();
    this.logRequest({
      pathname,
      method,
      statusCode,
      isRewrite,
      reqTime: timeEnd - timeStart
    });
  }
};
var App = class extends BaseApp {
  isDev() {
    return false;
  }
  logRequest(_options) {
  }
};
var createApp$1 = ({ streaming } = {}) => {
  const app2 = new App(manifest, streaming);
  app2.setFetchHandler(_virtual_astro_fetchable_default);
  return app2;
};
var app = createApp$1();
var _server = void 0;
var _startPromise = void 0;
async function start() {
  let trace;
  const handler = async (request) => {
    if (trace === void 0) try {
      trace = (await Promise.resolve().then(() => (init_astro_adapter_DIkJk7yB(), astro_adapter_DIkJk7yB_exports))).trace;
    } catch {
      trace = null;
    }
    const routeData = app.match(request);
    if (routeData) {
      const span = trace?.getActiveSpan();
      span?.updateName(`${request.method} ${routeData.route}`);
      span?.setAttribute("http.route", routeData.route);
      span?.setAttribute("astro.prerendered", routeData.prerender);
      span?.setAttribute("astro.type", routeData.type);
      const hostname = request.headers.get("x-real-ip") || "0.0.0.0";
      Reflect.set(request, /* @__PURE__ */ Symbol.for("astro.clientAddress"), hostname);
      const response2 = await app.render(request, { routeData });
      if (app.setCookieHeaders) for (const setCookieHeader of app.setCookieHeaders(response2)) response2.headers.append("Set-Cookie", setCookieHeader);
      return response2;
    }
    const response = await app.render(request);
    if (app.setCookieHeaders) for (const setCookieHeader of app.setCookieHeaders(response)) response.headers.append("Set-Cookie", setCookieHeader);
    return response;
  };
  const port = 8085;
  Bunny.v1.serve(handler);
  // _startPromise = _server.finished;
  console.error(`Server running on port ${port}`);
}
start();
async function stop() {
  if (_server) {
    _server.shutdown();
    _server = void 0;
  }
  await Promise.resolve(_startPromise);
}
function running() {
  return _server !== void 0;
}
function handle(request) {
  return app.render(request);
}
export {
  handle,
  running,
  start,
  stop
};
/**
* shortdash - https://github.com/bibig/node-shorthash
*
* @license
*
* (The MIT License)
*
* Copyright (c) 2013 Bibig <bibig@me.com>
*
* Permission is hereby granted, free of charge, to any person
* obtaining a copy of this software and associated documentation
* files (the "Software"), to deal in the Software without
* restriction, including without limitation the rights to use,
* copy, modify, merge, publish, distribute, sublicense, and/or sell
* copies of the Software, and to permit persons to whom the
* Software is furnished to do so, subject to the following
* conditions:
*
* The above copyright notice and this permission notice shall be
* included in all copies or substantial portions of the Software.
*
* THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
* EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES
* OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
* NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
* HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
* WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
* FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
* OTHER DEALINGS IN THE SOFTWARE.
*/
