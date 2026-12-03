/** RDF 1.1 Turtle document grammar. Terms retain their expanded RDF lexical values. */
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const XSD = "http://www.w3.org/2001/XMLSchema#";
const MAX_TRIPLES = 32768;
const MAX_NESTING = 256;
const UCHAR = "\\\\(?:u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8})";
const PN_BASE = "A-Za-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD\\u{10000}-\\u{EFFFF}";
const PN_U = PN_BASE + "_";
const PN = PN_U + "0-9\\-\\u00B7\\u0300-\\u036F\\u203F-\\u2040";
const PLX = "(?:%[0-9A-Fa-f]{2}|\\\\[_~.\\-!$&'()*+,;=/?#@%])";
const LOCAL = "(?:[" + PN_U + ":0-9]|" + PLX + ")(?:(?:[" + PN + ".:]|" + PLX + ")*(?:[" + PN + ":]|" + PLX + "))?";
const PREFIX = "[" + PN_BASE + "](?:[" + PN + ".]*[" + PN + "])?";
const iriToken = new RegExp("<(?:[^\\u0000-\\u0020<>\"{}|^\\x60\\\\]|" + UCHAR + ")*>", "uy");
const prefixedToken = new RegExp("(" + PREFIX + ")?:(" + LOCAL + ")?", "uy");
const blankToken = new RegExp("_:([" + PN_U + "0-9](?:[" + PN + ".]*[" + PN + "])?)", "uy");
const numericToken = /([+-]?(?:[0-9]+\.[0-9]*|\.[0-9]+|[0-9]+)[eE][+-]?[0-9]+)|([+-]?[0-9]*\.[0-9]+)|([+-]?[0-9]+)/uy;
const languageToken = /@[A-Za-z]+(?:-[A-Za-z0-9]+)*/uy;
const white = /(?:[ \t\r\n]+|#[^\r\n]*)+/uy;
const scheme = /^[A-Za-z][A-Za-z0-9+.-]*:/u;
const badIri = /[\u0000-\u0020<>"{}|^\x60\\]|%(?![0-9A-Fa-f]{2})/u;
const simpleEscapes = {t:"\t", b:"\b", n:"\n", r:"\r", f:"\f", '"':'"', "'":"'", "\\":"\\"};

const named = value => ({ kind: "iri", value });
const data = (value, datatype) => ({ kind: "literal", value, datatype });

function removeDots(path) {
  let remaining = path;
  let output = "";
  while (remaining) {
    if (remaining.startsWith("../")) remaining = remaining.slice(3);
    else if (remaining.startsWith("./")) remaining = remaining.slice(2);
    else if (remaining.startsWith("/./")) remaining = remaining.slice(2);
    else if (remaining === "/.") remaining = "/";
    else if (remaining.startsWith("/../") || remaining === "/..") {
      remaining = remaining.length === 3 ? "/" : remaining.slice(3);
      output = output.slice(0, Math.max(0, output.lastIndexOf("/")));
    } else if (remaining === "." || remaining === "..") remaining = "";
    else {
      const slash = remaining.indexOf("/", remaining.startsWith("/") ? 1 : 0);
      const end = slash < 0 ? remaining.length : slash;
      output += remaining.slice(0, end);
      remaining = remaining.slice(end);
    }
  }
  return output;
}

const uriParts = /^(?:([A-Za-z][A-Za-z0-9+.-]*:))?(?:(\/\/[^/?#]*))?([^?#]*)(\?[^#]*)?(#.*)?$/u;
function resolveIri(reference, base) {
  if (scheme.test(reference)) return reference;
  if (!base) return reference;
  const [, , authority, path, query, fragment] = uriParts.exec(reference);
  const [, protocol, baseAuthority, basePath, baseQuery] = uriParts.exec(base);
  if (authority !== undefined) return protocol + authority + removeDots(path) + (query ?? "") + (fragment ?? "");
  if (!path) return protocol + (baseAuthority ?? "") + basePath + (query ?? baseQuery ?? "") + (fragment ?? "");
  const merged = path.startsWith("/") ? path : ((baseAuthority !== undefined && !basePath ? "/" : basePath.slice(0, basePath.lastIndexOf("/") + 1)) + path);
  return protocol + (baseAuthority ?? "") + removeDots(merged) + (query ?? "") + (fragment ?? "");
}

class Parser {
  constructor(text, statements) {
    this.text = text;
    this.offset = text.startsWith("\uFEFF") ? 1 : 0;
    this.statements = statements;
    this.hasComment = false;
    this.base = undefined;
    this.prefixes = new Map();
    this.triples = [];
    this.blanks = new Map();
    this.labels = new Map();
    this.depth = 0;
  }

  fail(reason) {
    throw new SyntaxError("Turtle at offset " + this.offset + ": " + reason);
  }

  match(pattern) {
    pattern.lastIndex = this.offset;
    const result = pattern.exec(this.text);
    if (result) this.offset = pattern.lastIndex;
    return result;
  }

  space() {
    const whitespace = this.match(white);
    if (this.statements && whitespace?.[0].includes("#")) this.hasComment = true;
  }

  take(value) {
    this.space();
    if (!this.text.startsWith(value, this.offset)) return false;
    this.offset += value.length;
    return true;
  }

  require(value) {
    if (!this.take(value)) this.fail("expected " + value);
  }

  peek() {
    this.space();
    return this.text[this.offset];
  }

  decode(raw) {
    return raw.replace(/\\(?:u([0-9A-Fa-f]{4})|U([0-9A-Fa-f]{8})|([tbnrf"'\\]))/gu, (_, short, long, simple) => {
      if (simple) return simpleEscapes[simple];
      const scalar = Number.parseInt(short ?? long, 16);
      if (scalar > 0x10ffff || scalar >= 0xd800 && scalar <= 0xdfff) this.fail("invalid Unicode escape");
      return String.fromCodePoint(scalar);
    });
  }

  iriReference() {
    const match = this.match(iriToken);
    if (!match) this.fail("expected an IRI reference");
    const value = this.decode(match[0].slice(1, -1));
    if (badIri.test(value)) this.fail("invalid RDF IRI");
    return resolveIri(value, this.base);
  }

  iri() {
    if (this.peek() === "<") return this.iriReference();
    const match = this.match(prefixedToken);
    if (!match) this.fail("expected an IRI or prefixed name");
    const prefix = match[1] ?? "";
    if (!this.prefixes.has(prefix)) this.fail("undefined prefix " + prefix);
    const local = (match[2] ?? "").replace(/\\(.)/gu, "$1");
    return this.prefixes.get(prefix) + local;
  }

  keyword(word) {
    const token = new RegExp(word + "(?![" + PN + ":])", "uy");
    return this.match(token);
  }

  directive() {
    const match = this.match(/(?:@(prefix|base)|(?:(PREFIX)|(BASE)))(?=[ \t\r\n])/iuy);
    if (!match) return false;
    if (match[1] && match[1] !== match[1].toLowerCase()) this.fail("invalid directive case");
    this.space();
    if (match[1] === "prefix" || match[2]) {
      const label = this.match(prefixedToken);
      if (!label || label[2]) this.fail("expected a prefix label");
      this.space();
      this.prefixes.set(label[1] ?? "", this.iriReference());
    } else {
      this.base = this.iriReference();
    }
    if (match[1]) this.require(".");
    return true;
  }

  newBlank() {
    return { kind: "blank", value: Symbol() };
  }

  namedBlank(id) {
    if (!this.labels.has(id)) this.labels.set(id, this.newBlank());
    return this.labels.get(id);
  }

  assign(term) {
    if (term.kind === "blank") {
      if (!this.blanks.has(term.value)) this.blanks.set(term.value, "b" + this.blanks.size);
      return { kind: "blank", value: this.blanks.get(term.value) };
    }
    if (term.kind === "iri" && (!scheme.test(term.value) || badIri.test(term.value))) this.fail("Turtle requires an absolute RDF IRI");
    if (term.datatype && (!scheme.test(term.datatype) || badIri.test(term.datatype))) this.fail("Turtle requires an absolute RDF datatype IRI");
    return term;
  }

  emit(s, p, o) {
    if (this.triples.length >= MAX_TRIPLES) throw new RangeError("Turtle exceeds " + MAX_TRIPLES + " triples");
    this.triples.push({ s: this.assign(s), p: this.assign(p), o: this.assign(o) });
  }

  string() {
    const quote = this.text[this.offset];
    const delimiter = this.text.startsWith(quote.repeat(3), this.offset) ? quote.repeat(3) : quote;
    this.offset += delimiter.length;
    const start = this.offset;
    while (this.offset < this.text.length) {
      if (this.text.startsWith(delimiter, this.offset)) {
        const value = this.decode(this.text.slice(start, this.offset));
        this.offset += delimiter.length;
        const language = this.match(languageToken);
        if (language) return {kind:"literal",value,language: language[0].slice(1).toLowerCase()};
        if (this.take("^^")) {
          const datatype = this.iri();
          if (datatype !== XSD + "string") return data(value, datatype);
        }
        return {kind:"literal",value};
      }
      const char = this.text[this.offset];
      if (char === "\\") {
        if (!this.match(/\\(?:[tbnrf"'\\]|u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8})/uy)) this.fail("invalid literal escape");
        continue;
      }
      if (delimiter.length === 1 && /[\r\n]/u.test(char)) this.fail("newline in short literal");
      this.offset++;
    }
    this.fail("unterminated literal");
  }

  collection(receive) {
    if (this.take(")")) {
      const nil = named(RDF + "nil");
      receive?.(nil);
      return nil;
    }
    const head = this.newBlank();
    let cursor = head;
    while (true) {
      this.term(true, item => this.emit(cursor, named(RDF + "first"), item));
      const end = this.take(")");
      const next = end ? named(RDF + "nil") : this.newBlank();
      if (end) receive?.(head);
      this.emit(cursor, named(RDF + "rest"), next);
      if (end) return head;
      cursor = next;
    }
  }

  term(object = false, receive) {
    const finish = value => {
      receive?.(value);
      return value;
    };
    const char = this.peek();
    if (char === "[" || char === "(") {
      if (++this.depth > MAX_NESTING) throw new RangeError("Turtle nesting exceeds " + MAX_NESTING);
      this.offset++;
      let term;
      if (char === "(") term = this.collection(receive);
      else {
        term = finish(this.newBlank());
        if (!this.take("]")) {
          this.predicates(term);
          this.require("]");
        }
      }
      this.depth--;
      return term;
    }
    const blank = this.match(blankToken);
    if (blank) return finish(this.namedBlank(blank[1]));
    if (object) {
      if (char === '"' || char === "'") return finish(this.string());
      const numeric = this.match(numericToken);
      if (numeric) return finish(data(numeric[0], XSD + (numeric[1] ? "double" : numeric[2] ? "decimal" : "integer")));
      const bool = this.keyword("true") ?? this.keyword("false");
      if (bool) return finish(data(bool[0], XSD + "boolean"));
    }
    return finish(named(this.iri()));
  }

  predicates(subject) {
    for (;;) {
      this.space();
      const predicate = this.keyword("a") ? named(RDF + "type") : named(this.iri());
      do {
        this.emit(subject, predicate, this.term(true));
      } while (this.take(","));
      if (!this.take(";")) return;
      while (this.take(";")) {}
      if (this.peek() === "." || this.peek() === "]") return;
    }
  }

  read() {
    while (this.peek() !== undefined) {
      if (this.directive()) continue;
      const start = this.offset;
      const firstTriple = this.triples.length;
      this.hasComment = false;
      const hasPropertyList = this.peek() === "[" && !/\[[ \t\r\n]*(?:#[^\r\n]*[\r\n][ \t\r\n]*)*\]/uy.test(this.text.slice(this.offset));
      const subject = this.term();
      if (!hasPropertyList || this.peek() !== ".") this.predicates(subject);
      this.require(".");
      this.statements?.push({
        start, end: this.offset, firstTriple, tripleCount: this.triples.length - firstTriple,
        hasComment: this.hasComment,
      });
    }
    return this.triples;
  }
}

export function parseRdfTurtle(source) {
  return new Parser(source).read();
}

export function inspectRdfTurtle(source) {
  const statements = [];
  const parser = new Parser(source, statements);
  const triples = parser.read();
  return { triples, statements, prefixes: Object.fromEntries(parser.prefixes), base: parser.base };
}
