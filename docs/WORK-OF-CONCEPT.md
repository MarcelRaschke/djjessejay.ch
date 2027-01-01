# Work of Concept

A Work of Concept is the argument for a change, written before the change exists.

It is deliberately not called a proof of concept. A proof of concept claims to have
proved something; a Work of Concept claims only to have thought something through.
The work is the argument, and the argument is not evidence.

## Relation to Claim Discipline

[GOVERNANCE.md](GOVERNANCE.md) separates claim, evidence and verification for
assertions about the artist. The same separation applies to assertions about the
work, with one step added in front:

```text
Concept != Claim
Claim    != Proof
Proof    != Verification
```

A Work of Concept sits before the first line. It describes something that does not
yet exist, so no amount of detail in it can raise the confidence of a claim about
the finished change. [CLAUDE.md](../CLAUDE.md) already states the
governing rule for the archive: generated content is never evidence. A Work of
Concept is generated content by definition, including one a human wrote.

## Status ceiling

A Work of Concept may support a claim at `probable` and never above it. Length,
confidence of tone, and the number of people who agreed with it do not move that
ceiling. Only a [Work of Proof](WORK-OF-PROOF.md) does.

## What belongs in one

- The problem in one paragraph, stated so that someone who disagrees can say where.
- The boundary the change is supposed to hold, in terms that can later be tested.
  "Safer" cannot be tested. "The audio module cannot reach a DMX universe" can.
- The alternatives considered, and why they were set aside. An alternative with no
  stated reason was not considered.
- What would make this the wrong idea. If nothing could, the concept is not yet
  understood well enough to act on.
- The failure modes that a Work of Proof will have to provoke. Naming them here,
  before the implementation exists, keeps the later proof from being shaped to fit
  whatever happened to work.

## What does not belong in one

- Results. A Work of Concept that reports results is a [Work of Proof](WORK-OF-PROOF.md)
  wearing the wrong name, or a claim with no proof behind it.
- Commit IDs, run IDs, or test output. Those bind to artifacts that do not exist yet.
- The word `verified`, in any sense.

## Lifecycle

```text
Work of Concept
-> implementation
-> Work of Proof
-> human review
-> pull request
-> CI validation
-> merge
```

A Work of Concept is not retired when the change merges. It is the record of what
the change was meant to do, which is what a later reader needs in order to tell a
regression from a deliberate narrowing. Keep it, and mark it superseded rather than
deleting it, as the archive does with any other claim.
