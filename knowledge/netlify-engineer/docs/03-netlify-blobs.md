# Netlify Blobs: our only database

Source (read 2026-12-14): https://docs.netlify.com/build/data-and-storage/netlify-blobs/

## API we use (`@netlify/blobs`)
- `getStore(name)` or `getStore({ name, consistency: "strong" })` returns a site-wide store. Inside Functions, `siteID` and `token` "are all set for you".
- `set(key, value, { metadata, onlyIfMatch, onlyIfNew })` and `setJSON(key, value, {...})` resolve to `{ modified, etag }`:
  - `modified` says "whether the operation has actually generated a new entry";
  - `etag` is "omitted" when nothing was written.
- `get(key, { consistency, type })` takes `type` `"json"`, `"text"`, `"arrayBuffer"`, `"blob"` or `"stream"`, and returns `null` when the key is missing.
- `getWithMetadata(key, { etag })` returns `{ data, etag, metadata }`. `data` is `null` when your cached `etag` is still fresh.
- `delete(key)`, `list({ prefix })`.

## Conditional writes, our concurrency control
- `onlyIfNew`: "the write will only succeed if the entry does not exist". Use it to create a job or proposal exactly once.
- `onlyIfMatch: etag`: "the write will only succeed if the entry exists and has an ETag matching this value". Use it for compare-and-swap: the daily approval counter, a proposal moving from `pending` to `approved`.
- Without these, "If multiple write calls to the same key are issued, the last write wins."

## Consistency
- The default is **eventual**: "Updates and deletions are guaranteed to be propagated to all edge locations within 60 seconds."
- New blobs are "globally available immediately".
- Choose `consistency: "strong"` for a whole store or for one read. It means "slower reads". Use it for sessions, counters and proposal state; the recipe cache can stay eventual.

## Limits
- A store name can be at most 64 bytes; an object key at most 600 bytes.
- One object can be at most 5 GB.
- Keys may contain any Unicode, but characters such as `à` take 2 bytes.

## Our stores
| Store | Keys | Consistency | Write rule |
|---|---|---|---|
| `sessions` | `sha256(token)` | strong | `onlyIfNew` on create |
| `proposals` | `<uuid>` | strong | `onlyIfMatch` on every state change |
| `jobs` | `<uuid>` | strong | `onlyIfNew` create, `onlyIfMatch` progress |
| `counters` | `approvals/<YYYY-MM-DD>` | strong | `onlyIfMatch` increment, cap 10 (D3) |
| `mealdb-cache` | `lookup/<id>`, `filter/<ing>` | eventual | plain `setJSON` with metadata `{ fetchedAt }` |

`examples/03-blobs-conditional-writes.mjs` checks the counter and proposal rules against an in-memory store that behaves the way the docs describe.
