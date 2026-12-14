# Netlify Functions: shape, routing and hard limits

Sources (read 2026-12-14):
- Get started with functions: https://docs.netlify.com/build/functions/get-started/
- Functions configuration: https://docs.netlify.com/build/functions/configuration/
- Background Functions overview: https://docs.netlify.com/build/functions/background-functions/

## The modern function shape
- A function is a file in `netlify/functions/` (the default folder). `hello.mjs`, `hello/hello.mjs` and `hello/index.mjs` all make a function called `hello`.
- The default export "receives a web platform `Request` and a Netlify-specific `Context`, and returns a web platform `Response`."
- `export const config = { path: "/hello" }` routes the function to that URL. Without `path` it is served at `/.netlify/functions/<name>`.
- If a `.js` and a `.ts` file share a name, "the JavaScript function is deployed and the TypeScript file is ignored."
- Keep the functions directory **outside** the publish directory "so that your source files aren't deployed as part of your site."

```js
// netlify/functions/recipe.mjs
export default async (req, context) => Response.json({ ok: true });
export const config = { path: "/api/meal/:id", method: ["GET"] };
```

## Routing options in `config`
- `path` takes a string or an array of paths, with `:placeholders` and `*` wildcards.
- `excludedPath` makes exceptions to a `path` pattern. Each entry starts with `/`.
- `preferStatic: true` lets a static file that exists at the same URL win over the function.
- `method: ["GET", "POST"]` restricts the HTTP methods. By default a function "responds to every HTTP method."

## Default values and hard limits (the table on the configuration page)
| Setting | Default | Configurable? |
|---|---|---|
| Region | `cmh` (US East, Ohio) | Yes |
| Memory | 1024 MB | Yes (1024–4096 MB) |
| Synchronous execution limit | **60 seconds** | No |
| Scheduled execution limit | 30 seconds | No |
| Background execution limit | **15 minutes** | No |
| Buffered request/response payload | **6 MB** | No |
| Streamed response payload | **20 MB** | No |
| Background request/response payload | **256 KB** | No |

The 6 MB limit has a footnote: binary request bodies are Base64-encoded, "which adds approximately 30% overhead", so binary uploads effectively get 4.5 MB.

## Background functions (used for long Agent Console jobs)
- Turn one on with `config.background = true`, or with the older `-background` filename suffix, which still works.
- The client gets an **empty `202`** at once, and the function keeps running for up to 15 minutes.
- "If function invocation returns an error, a retry happens after one minute. If it fails again, another retry happens two minutes later." Background jobs must therefore be **idempotent**: key them by job ID in Blobs.
- "Background functions don't support response streaming because they don't return responses." Write progress to Blobs, and have the browser poll a normal function.

## What this means for our project
- `/api/chat` streams its answer from a synchronous function. Stop at about 50 s so the 60 s limit never cuts the reply off in the middle; see the agent-console-engineer's `01-sse-relay.mjs`.
- Agent jobs that run longer go to a background function. That function writes `jobs/<id>` to Blobs; the browser polls `/api/jobs/:id`.
- The request body of a background function is capped at 256 KB, so send it a job ID, not a whole conversation.
