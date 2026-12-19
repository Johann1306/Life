---
name: code-conventions
description: "Project coding conventions: naming, imports, error handling, file layout. Load when writing or reviewing code."
---

# Code conventions

- Naming: camelCase for variables and functions, PascalCase for types and components.
- Imports: group by stdlib / external / internal, one blank line between groups.
- Errors: never swallow an exception; log with context and rethrow or convert to a typed error.
- File layout: one exported symbol per file unless the file is a barrel index.

Replace these with your actual project rules. Keep this file under 500 lines; move long examples to a `reference.md` sibling.