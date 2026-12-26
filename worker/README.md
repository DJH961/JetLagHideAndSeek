# Sharing service

Cloudflare Worker with one SQLite-backed Durable Object per snapshot or room
(works on the free plan). It only stores data that was encrypted on the phone.
The HTTP contract is in `../src/lib/share/types.ts`.

## Deploy

```sh
cd worker
npm install
npx wrangler login
npx wrangler deploy
```

Then put the printed `https://jetlag-share.<account>.workers.dev` URL into
`SHARE_API_URL` in `../src/lib/share/config.ts`.

## Develop

```sh
npx wrangler dev   # http://localhost:8787
npm run typecheck
```

Allowed origins are `https://djh961.github.io`, `http://localhost:*` and
`http://127.0.0.1:*` (see `src/logic.ts`). Data is deleted 30 days after the
last change.
