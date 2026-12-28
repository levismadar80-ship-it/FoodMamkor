# MEH-2109: `EXPECTED_TABLES` 76 to 77

The agent-usage count (Sapir chose «טבלה חדשה + מסך במנהל», 07/12/2026) adds
one table, `agent_usage_daily` (revision `e5b1a7c3d9f4`): one count per Israel
day × MCP server × assistant family or tool, shown on the admin analytics page.

`.github/workflows/**` is denied to CC's Edit/Write (security.md). The change
is committed on `feature/meh-2109-agent-usage` through the GitHub web editor
(Claude in Chrome), then checked byte for byte against the prepared file.

## The change

```diff
@@ -587,7 +587,8 @@
           # MEH-4237: product_tags (who set each diet tag) — 75 -> 76.
-          EXPECTED_TABLES=76
+          # MEH-2109: agent_usage_daily (AI assistants calling the MCP servers) — 76 -> 77.
+          EXPECTED_TABLES=77
 
           TABLE_COUNT=$(psql -h localhost -U postgres -d mehamakor_test -tAc \
```

Nothing else in the file changes. The result parses as YAML.

## How to check it

- Measured 07/12: `alembic upgrade head` on an empty database gives 77 tables
  besides `alembic_version` (76 after `downgrade -1`), `alembic check` reports
  no drift, and `alembic heads` prints one head.
- Prepared file: `/mnt/project-files/release/patches/pr-checks-expected-tables-77.yml`,
  sha256 `37f6ea2ac0c87cf64f72e78804f86258bc390752c8c7a081c73b7a6fd4ae5109`
  (from `pr-checks.yml` at staging 3382f466ea). If `pr-checks.yml` moves
  before this is committed, re-make the file and the hash; don't restore this one.
