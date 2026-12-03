# @red-cup-engineering/turtle-engineering-services-section

<!-- 561-group-standards:badges:start -->
[![Red Cup Engineering](https://img.shields.io/badge/561%20Group-Red%20Cup%20Engineering-c0392b)](https://github.com/red-cup-engineering)
[![License: MIT](https://img.shields.io/badge/license-MIT-c0392b)](LICENSE)
[![Indigenous data: CARE](https://img.shields.io/badge/Indigenous%20data-CARE-4b6f44)](https://github.com/red-cup-engineering/.github/blob/main/GOVERNANCE.md)
[![Tips welcome](https://img.shields.io/badge/tips-welcome-d4a017)](https://github.com/561-group/.github/blob/main/TIPS.md)
<!-- 561-group-standards:badges:end -->

Proof-path section for Turtle RDF serialization.

Proof-path section for Turtle RDF serialization.

The `./source-codec` export reads RDF 1.1 Turtle into ordered RDF terms
and writes absolute-IRI N-Triples, a Turtle syntax subset. Prefixes, base
directives, property lists and collections expand within a single document.
The codec keeps its existing byte and triple bounds and limits nested
collections and property lists to 256 levels.

Run `node --test test/rdf-turtle.test.mjs` for source codec tests. To
include the [W3C RDF 1.1 Turtle fixtures](https://github.com/w3c/rdf-tests/tree/c68f23406f98e880073304552177a43836735e63/rdf/rdf11/rdf-turtle),
set `TURTLE11_TEST_DIRECTORY` to that directory at the linked commit
and `RDFC_TEST_MODULE` to the qualified RDF canonicalizer module.
