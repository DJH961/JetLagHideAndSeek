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

## Notifications on closed phones (optional)

Without this, phones are only notified while the app is open in the background.
With it, the server also knows the role (hider or seeker) and a push address of
each phone that turned notifications on, and still nothing of the content.

You do this once, on a computer with [Node.js](https://nodejs.org) installed.
Open a terminal in the `worker` folder.

1. Install and sign in (a browser window opens for the sign in):

    ```sh
    npm install
    npx wrangler login
    ```

2. Make a pair of keys. This prints two lines, "Public" and "Private":

    ```sh
    node -e "const k=require('crypto').generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'});const b=s=>Buffer.from(s,'base64url');console.log('Public: '+Buffer.concat([Buffer.from([4]),b(k.x),b(k.y)]).toString('base64url'));console.log('Private: '+k.d)"
    ```

3. Open `wrangler.toml` in a text editor. Paste the public key between the
   quotes after `VAPID_PUBLIC_KEY =` and save.

4. Hand the private key to Cloudflare. Run this, and paste the private key when
   it asks for the value:

    ```sh
    npx wrangler secret put VAPID_PRIVATE_KEY
    ```

    Do not write the private key into any file of this project.

5. Publish the server:

    ```sh
    npx wrangler deploy
    ```

6. Check it: open `https://<your-server>.workers.dev/push/key` in a browser.
   It should show the public key. Then, on a phone, join a room, turn on
   "Notify me" and press "Send a test".

The app needs no new build. If you ever make new keys, repeat steps 3 to 5;
phones pick up the new key when the app is next opened.

Allowed origins are `https://djh961.github.io`, `http://localhost:*` and
`http://127.0.0.1:*` (see `src/logic.ts`). Data is deleted 30 days after the
last change.
