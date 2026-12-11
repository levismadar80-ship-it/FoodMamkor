# MEH-4424: `EXPECTED_TABLES` 76 to 78

> **Superseded 08/12/2026, never applied.** The CI thread retires the hand-kept
> `EXPECTED_TABLES` number: `pr-checks.yml` now compares the migrated database
> with `Base.metadata` (`scripts/ci/schema_tables.py`). Register row: `dead`.

Revision `4adbd83a87df` (ADR-045 phase 1) adds two tables:
`producer_order_destinations` and `product_order_destination_deliveries`.
`alembic upgrade head` on a local Postgres 16 ends with 78 base tables besides
`alembic_version` (08/12/2026).

`.github/workflows/**` is denied to CC's Edit/Write (security.md). The change
is committed on `feature/meh-4424-order-destinations-schema` through the
GitHub web editor (Claude in Chrome, the keeper thread), then checked byte for
byte against the prepared file
`/mnt/project-files/ci-patches/meh-4424-pr-checks.yml`.

## The change

```diff
@@ -646,7 +646,9 @@
           # MEH-4210: holiday_campaigns (holiday emails to subscribers) — 74 -> 75.
           # MEH-4237: product_tags (who set each diet tag) — 75 -> 76.
-          EXPECTED_TABLES=76
+          # MEH-4424: producer_order_destinations, product_order_destination_deliveries
+          # (where else a business's new orders go, ADR-045) — 76 -> 78.
+          EXPECTED_TABLES=78
```

Nothing else in the file changes.

## How to check it

- sha256 of the whole file after the change (against staging `ef504c87e`):
  `b1a7a5f32ef6d694a4b2b926816eaca7a31680a16a19079d850cd27e88df7a69`.
- If another PR moves `EXPECTED_TABLES` first, rebase the number, not the
  comment lines: 78 becomes that number + 2.
