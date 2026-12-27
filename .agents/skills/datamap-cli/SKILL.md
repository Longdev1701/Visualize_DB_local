---
name: datamap-cli
description: >-
  Use this skill when the user asks to visualize CSV, Excel (.xlsx), JSON/NDJSON,
  or SQL schemas and datasets into interactive HTML ERD diagrams, SVG charts,
  inspect table structures/profiling, check PK/FK/NOT NULL data integrity,
  run SQL queries across local files, compare two datasets, or push live updates
  to an open DataMap browser view.
---

# DataMap CLI — Antigravity Workspace Skill

Use `datamap` (if linked via `npm link`) or `node cli.cjs` from the repository root to inspect, validate, query, compare, and visualize data into self-contained HTML artifacts or live browser previews. Zero external dependencies.

## Standard Agent Workflow

1. **Inspect schema, column profiling & auto-suggested relationships**:
   ```bash
   node cli.cjs inspect <files...> --profile --suggest-links --json
   ```
2. **Validate PK / UNIQUE / NOT NULL / FK integrity**:
   ```bash
   node cli.cjs check <files...> --auto-link --json
   # Add --strict to return exit code 2 when violations exist
   ```
3. **Render a single-file interactive HTML diagram**:
   - **Full Interactive Web App (`--mode app`, default)** — uses layered Sugiyama layout + channel routing + non-overlapping badges automatically (add `--spacing wide` for 8+ tables):
     ```bash
     node cli.cjs render <files...> --auto-link --spacing wide --theme dark --title "Schema ERD" --out erd.html --json
     ```
   - **Lightweight SVG + Profiling Report (`--mode report`)**:
     ```bash
     node cli.cjs render <files...> --auto-link --mode report --out report.html --json
     ```
   - **From `stdin` pipe**:
     ```bash
     cat dump.sql | node cli.cjs render --stdin sql --structure-only --out schema.html
     ```
   - Add `--open` on local machines to launch the generated HTML in the default browser.

## Additional Commands

- **SQL across local CSV/XLSX/JSON/SQL files**:
  ```bash
  node cli.cjs query <files...> --sql "SELECT ..." --format table|json|csv|html [--out result.html]
  ```
- **Compare two columns** (`<file>#<table>:<col>` for multi-table SQL/XLSX):
  ```bash
  node cli.cjs compare left.csv:user_id right.csv:id --ignore-case --norm-num --format html --out diff.html
  ```
- **Export DDL, Mermaid ERD, SVG, or DataMap JSON**:
  ```bash
  node cli.cjs export <files...> --auto-link --format postgres|mysql|mssql|mermaid|svg|json [--out file]
  ```
- **Live Browser Sync (`127.0.0.1` + SSE)**:
  ```bash
  node cli.cjs serve <files...> --auto-link --watch --open
  node cli.cjs push <files...> --mode merge --message "Updated from agent"
  ```
