import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { readTurtleDocument, writeTurtleDocument } from "@red-cup-engineering/turtle-engineering-services-section/source-codec";

test("expand declarations, nested lists and property lists in source order", () => {
  const source = '@base <https://Example.org/a/b> . @prefix : <../vocab#> . <#s> :p ([ a :Item ] ("Hi"@EN)) .';
  const triples = readTurtleDocument(source);
  assert.equal(writeTurtleDocument(triples), [
    '_:b0 <http://www.w3.org/1999/02/22-rdf-syntax-ns#first> _:b1 .\n',
    '_:b1 <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <https://Example.org/vocab#Item> .\n',
    '_:b0 <http://www.w3.org/1999/02/22-rdf-syntax-ns#rest> _:b2 .\n',
    '_:b3 <http://www.w3.org/1999/02/22-rdf-syntax-ns#first> "Hi"@en .\n',
    '_:b2 <http://www.w3.org/1999/02/22-rdf-syntax-ns#first> _:b3 .\n',
    '_:b3 <http://www.w3.org/1999/02/22-rdf-syntax-ns#rest> <http://www.w3.org/1999/02/22-rdf-syntax-ns#nil> .\n',
    '_:b2 <http://www.w3.org/1999/02/22-rdf-syntax-ns#rest> <http://www.w3.org/1999/02/22-rdf-syntax-ns#nil> .\n',
    '<https://Example.org/a/b#s> <https://Example.org/vocab#p> _:b0 .\n',
  ].join(""));
});

test("retain typed lexical values, reject invalid terms and scope blank labels per document", () => {
  const source = '_:same <urn:p> +01.00, 1e0, true, "\\u000b"; <urn:q> _:same .';
  const triples = readTurtleDocument(source);
  assert.deepEqual(triples.map(row => row.o.value), ["+01.00", "1e0", "true", "\u000b", "b0"]);
  assert.equal(triples[0].o.datatype, "http://www.w3.org/2001/XMLSchema#decimal");
  assert.deepEqual(readTurtleDocument(writeTurtleDocument(triples)), triples);
  assert.throws(() => readTurtleDocument("<relative> <urn:p> <urn:o> ."), /absolute/);
  assert.throws(() => readTurtleDocument("<urn:s> missing:p <urn:o> ."), /undefined prefix/);
});

const fixtures = process.env.TURTLE11_TEST_DIRECTORY;
const canonicalizer = process.env.RDFC_TEST_MODULE;
test("W3C Turtle 1.1 syntax and graph fixtures", { skip: !(fixtures && canonicalizer) }, async () => {
  const { canonicalizeNQuads } = await import(canonicalizer);
  const read = name => readFile(join(fixtures, name), "utf8");
  const manifest = await read("manifest.ttl");
  const base = /mf:assumedTestBase\s*<([^>]+)>/u.exec(manifest)[1];
  const cases = [...manifest.matchAll(/rdf:type rdft:(TestTurtle\w+)\s*;(?:(?!mf:action)[\s\S])*mf:action\s*<([^>]+)>\s*(?:;\s*mf:result\s*<([^>]+)>)?/gu)];
  assert.equal(cases.length, 313);
  for (const [, role, input, result] of cases) {
    const text = "@base <" + base + input + "> .\n" + await read(input);
    if (role.includes("Negative")) {
      assert.throws(() => readTurtleDocument(text), SyntaxError, input);
      continue;
    }
    const triples = readTurtleDocument(text);
    if (result) {
      // Language tags have no case-sensitive RDF identity.
      const expected = (await read(result)).replace(/"@([A-Za-z0-9-]+)(?= \.)/gu, (_, tag) => '"@' + tag.toLowerCase());
      const opts = { maxWorkFactor: 5 };
      assert.equal(await canonicalizeNQuads(writeTurtleDocument(triples), opts), await canonicalizeNQuads(expected, opts), input);
    }
  }
});
