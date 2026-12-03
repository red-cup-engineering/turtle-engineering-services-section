import { inspectRdfTurtle, parseRdfTurtle } from "./read-rdf-turtle.mjs";
import {
  decodeUtf8Source, defineSourceCodec, encodeUtf8Source,
} from "@red-cup-engineering/typed-content/source-codec";

const MAX_SOURCE_BYTES = 1048576;
const MAX_TRIPLES = 32768;
const XSD_STRING = "http://www.w3.org/2001/XMLSchema#string";
const RDF_LANGUAGE_STRING = "http://www.w3.org/1999/02/22-rdf-syntax-ns#langString";
const LANGUAGE = /^[a-z]+(?:-[a-z0-9]+)*$/iu;
const BAD_IRI = /[\u0000-\u0020<>"{}|^`\\]|%(?![\da-f]{2})/iu;

function scalarText(value) {
  if (typeof value !== "string" || !value.isWellFormed()) throw new TypeError("RDF terms require Unicode scalar text");
  return value;
}

function absoluteIri(value) {
  if (!/^[a-z][a-z0-9+.-]*:/iu.test(scalarText(value)) || BAD_IRI.test(value))
    throw new TypeError(`Turtle requires an absolute RDF IRI: ${JSON.stringify(value)}`);
  return value;
}

function localBlankNodes() {
  const labels = new Map();
  return value => {
    if (!labels.has(value)) labels.set(value, `b${labels.size}`);
    return labels.get(value);
  };
}

/** Parse one Turtle source using its base directives and preserve RDF term types. */
export function readTurtleDocument(text) {
  return parseRdfTurtle(scalarText(text));
}

/** Inspect an admitted Turtle source and map emitted triples to top-level
 * statement ranges using UTF-16 offsets into the supplied source text. */
export function inspectTurtleDocument(text) {
  const source = scalarText(text);
  if (source.length > MAX_SOURCE_BYTES || encodeUtf8Source(source).byteLength > MAX_SOURCE_BYTES)
    throw new RangeError("Turtle source exceeds the native byte limit");
  return inspectRdfTurtle(source);
}

function writeTerm(term, position, blank) {
  if (!term || Object.getPrototypeOf(term) !== Object.prototype || typeof term.kind !== "string")
    throw new TypeError(`Turtle requires an RDF term at ${position}`);
  const allowed = term.kind === "literal" ? ["kind", "value", "language", "datatype"] : ["kind", "value"];
  if (Object.keys(term).some(key => !allowed.includes(key)))
    throw new TypeError(`unexpected RDF term field at ${position}`);
  const value = scalarText(term.value);
  if (term.kind === "iri") return "<" + absoluteIri(value) + ">";
  if (term.kind === "blank" && position !== "predicate" && value) return "_:" + blank(value);
  if (term.kind !== "literal" || position !== "object") throw new TypeError(`invalid RDF ${position}`);
  const escaped = value.replace(/[\u0000-\u001F\u007F"\\]/gu, char => {
    if (char === "\u007F") return "\\u007F";
    return JSON.stringify(char).slice(1, -1).replace(/u[0-9a-f]{4}$/u, code => "u" + code.slice(1).toUpperCase());
  });
  const quoted = '"' + escaped + '"';
  const { language, datatype } = term;
  if (language !== undefined) {
    if (datatype !== undefined || typeof language !== "string" || !LANGUAGE.test(language))
      throw new TypeError("RDF literal language requires a language tag");
    return quoted + "@" + language.toLowerCase();
  }
  if (datatype === RDF_LANGUAGE_STRING) throw new TypeError("RDF langString requires a language tag");
  return datatype === undefined || datatype === XSD_STRING ? quoted : quoted + "^^<" + absoluteIri(datatype) + ">";
}

/** Emit legal Turtle statements with local blank labels and no external base. */
export function writeTurtleDocument(triples) {
  if (!Array.isArray(triples)) throw new TypeError("Turtle requires an array of RDF triples");
  if (triples.length > MAX_TRIPLES) throw new RangeError(`Turtle exceeds ${MAX_TRIPLES} triples`);
  const blank = localBlankNodes();
  return triples.map(triple => {
    if (!triple || Object.getPrototypeOf(triple) !== Object.prototype ||
        Object.keys(triple).length !== 3 || !["s", "p", "o"].every(key => Object.hasOwn(triple, key)))
      throw new TypeError("Turtle triple requires s, p and o");
    return [writeTerm(triple.s, "subject", blank), writeTerm(triple.p, "predicate", blank),
      writeTerm(triple.o, "object", blank)].join(" ") + " .\n";
  }).join("");
}

export const turtleSourceCodec = defineSourceCodec({
  id: "turtle.rdf-triples/v1", mediaType: "text/turtle", maxBytes: MAX_SOURCE_BYTES, valueIdentity: "exact",
  decode: bytes => readTurtleDocument(decodeUtf8Source(bytes)),
  encode: triples => encodeUtf8Source(writeTurtleDocument(triples)),
});
