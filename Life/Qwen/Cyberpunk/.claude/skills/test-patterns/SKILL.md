---
name: test-patterns
description: "How tests are written in this project: framework, fixtures, mocking strategy. Load when writing or reviewing tests."
---

# Test patterns

- Framework: [your framework]
- One test file per source file, named `*.test.*`.
- Fixtures live in `tests/fixtures/`; never inline large objects.
- Mock external services at the boundary, not internal functions.

Adapt to your stack.