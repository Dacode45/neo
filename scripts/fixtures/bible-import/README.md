# Fixture for the Novel Studio import

Everything here is invented for `scripts/bible-import.test.js`.

- `source/` is a Novel Studio story folder. It holds only `bible/`, because the import reads nothing else.
- `book/` is the NEO book that gets the tables. `ch-title` is a dedication page, so the first story chapter is `ch-a`.

One passage in `inventory-log.csv` is not in the NEO chapter on purpose.
