# Work of Proof

A Work of Proof is the work done to make a change fail, and the record of what
happened when it did not.

It is deliberately not called a proof of work. A proof of work demonstrates that
effort was spent; a Work of Proof demonstrates that the effort was spent trying to
break the thing rather than trying to confirm it. Effort spent confirming a change
produces a claim, not a proof.

## The rule

[GOVERNANCE.md](GOVERNANCE.md) says not to infer `verified` from repetition alone.
The same holds one level down:

```text
A check that has never been made to fail is `probable`, not `supported`.
```

A green run shows that the check did not object to this input. It does not show
that the check would have objected to anything. Those are different claims, and
only the second one is worth a gate.

## What belongs in one

- The failure modes named in the [Work of Concept](WORK-OF-CONCEPT.md), each one
  provoked, each one with the observed result. A failure mode that was named and
  not provoked is reported as `NOT RUN`, not quietly dropped.
- Failure modes found while provoking the others. These are usually the valuable
  ones, because they were not anticipated.
- Exact commit IDs and run IDs. A green run on another commit says nothing about
  this one, as [AGENTS.md](../AGENTS.md) already requires for release evidence.
- The limits of the proof, stated by the person who ran it. Every proof has them.

## What does not belong in one

- "Tests pass." That is a claim. The Work of Proof is what the tests were made to
  catch and whether they caught it.
- A result that cannot be reproduced from the artifacts named in it.
- A proof reused across artifacts. [EDGE-PROVENANCE-ACCEPTANCE.md](EDGE-PROVENANCE-ACCEPTANCE.md)
  states this for signatures; it holds here for the same reason.

## Worked example

`scripts/check-manni-boundary.sh` guards an architecture boundary: the audio module
must not be able to reach a DMX universe. The gate passed on the first attempt. The
Work of Proof was fifteen deliberate attempts to defeat it, and three of them
succeeded:

| Attempt | Result before the proof |
|---|---|
| `const dmxOut = 0;` | passed the gate: `/\bdmx\b/i` does not match `dmxOut` |
| `function writeUniverse(){}` | passed: `/\buniverse\b/i` does not match `writeUniverse` |
| DMX path assembled at load time | passed: the test took its baseline after the module had already run |

None of the three would have been found by reading the gate, by running it, or by
running it again. The gate was `probable` while it was green and became `supported`
only once it had been made red on purpose. The two refinements that came out of it
are in the gate today.

## Second example, from this document's own pull request

The pull request that introduced this document also claimed, in
[AGENTS.md](../AGENTS.md), that `npm test` covered the archive YAML check. The
evidence for that claim was a grep: `test/db-schema.test.mjs` has a case named
`DB-SCHEMA-03: archive object type constrained to schema.yml object types`.

The name was the whole of it. That case inserts into SQLite against
`db/schema.sql` and never opens `archive/schema.yml`. Breaking the file on
purpose settles it in one run: `npm test` passes 238 of 238 and `npm run lint`
exits 0. An automated reviewer caught the claim before the merge.

A label is not a proof, and a grep is not a Work of Proof. The cost of finding
out was one deliberately broken file and three minutes.

## Status

A Work of Proof can raise a claim about the work to `supported`. It cannot raise it
to `verified`: that needs independent human review, which is a separate step and a
separate person. A proof written by whoever made the change is still a proof, but it
is not a review, and it never grades itself.
