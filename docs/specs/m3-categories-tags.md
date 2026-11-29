# M3 Categories & tags

## Goal

A user can classify each Expense with a Category, label it with Tags, and filter the expense list. Learning topic: relations and many-to-many in SQLAlchemy 2.0, partial unique indexes, data migrations (seeding), and building filtered queries.

Terms follow [GLOSSARY.md](../../GLOSSARY.md): Category, Global category, Tag.

## Scope

- `categories` table with seeded Global categories; CRUD for the user's own Categories.
- `category_id` on expenses.
- `tags` and `expense_tags` tables; CRUD for Tags.
- `tag_ids` on expense create and update; `tags` in the expense response.
- Expense list filters.

## Out of scope

- Totals or summaries per Category (MCP in M6 computes them client-side; API reports are "Later").
- Filtering for expenses with no Category.
- Renaming or deleting Global categories through the API.

## References

- `spec.md` section 6.2 (categories), 6.3 (tags), 6.4 (`category_id`), 6.5 (expense_tags).
- `spec.md` section 7.1 (ownership, error codes), 7.3 (expense body, filters), 7.4 (categories), 7.5 (tags).

## Decisions

- **Case-insensitive name uniqueness.** A user's Category name must not equal, ignoring case, a Global category name or another of their own Categories. A Tag name must not equal, ignoring case, another of their Tags. Violations return `409`. Unique indexes on `lower(name)` enforce it within one user and within the Global categories. A clash between a user's Category and a Global category spans two `user_id` values, so no index can catch it and the service checks it. `spec.md` sections 6.2, 6.3, 7.4 and 7.5 are updated.
- **Seeding is a data migration.** The Global categories are inserted by an Alembic migration with fixed UUIDs, so downgrade can remove exactly those rows.

## Acceptance criteria

Categories:
- `GET /categories` returns the Global categories plus the user's own, each with `is_global`.
- Creating a Category named `groceries` when the Global category `Groceries` exists returns `409`.
- Creating two Categories whose names differ only in case returns `409` on the second.
- `PATCH` or `DELETE` on a Global category returns `403`.
- User B gets `404` on `GET`, `PATCH` and `DELETE` of user A's Category.
- Deleting a Category keeps its Expenses, with `category_id` set to `null`.

Expenses with Categories:
- An Expense can be created and patched with a Global category or the user's own Category.
- A `category_id` that is unknown or belongs to another user returns `422`.
- `PATCH` with `"category_id": null` removes the Category.

Tags:
- Tag CRUD works for the owner; user B gets `404` on user A's Tag.
- Creating a Tag whose name differs from an existing one only in case returns `409`.
- Deleting a Tag removes it from every Expense; the Expenses remain.

Expenses with Tags:
- Creating an Expense with `tag_ids` returns it with `tags` (id and name).
- `PATCH` with `tag_ids` replaces the whole set; `PATCH` without `tag_ids` leaves it unchanged; `"tag_ids": []` clears it.
- A `tag_id` that is unknown or belongs to another user returns `422`.

Filters on `GET /expenses`:
- `category_id`, `tag_id`, `is_planned` and `currency` each narrow the list, and combine with AND.
- `start_date` and `end_date` are inclusive.
- `total` reflects the filtered count, not the user's whole list.
- Filtering by another user's `category_id` or `tag_id` returns an empty list, not their expenses.

## Tickets

Each ticket is a vertical slice: migration, API and tests together, verifiable on its own.

1. **Filter expenses by date range, planned status and currency** (#13). Introduces the filtering mechanism. Blocked by nothing.
2. **Browse Global categories** (#14). Table, seed and `GET /categories`. Blocked by nothing.
3. **Manage tags** (#15). Tag tables and `/tags` CRUD. Blocked by nothing.
4. **Manage own categories** (#16). `POST`, `PATCH`, `DELETE /categories` with `403`, `404` and `409` rules. Blocked by 2.
5. **Categorize expenses and filter by category** (#17). `category_id` on expenses and the `category_id` filter. Blocked by 1 and 4.
6. **Tag expenses and filter by tag** (#18). `tag_ids` on expenses, `tags` in the response and the `tag_id` filter. Blocked by 1 and 3.

## Open questions

None.
