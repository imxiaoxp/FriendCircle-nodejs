// EdgeOne Makers Cloud Function entry for FriendCircle (imxiaoxp/FriendCircle-nodejs).
//
// The app is a single-file Node server that binds its own port and serves every
// route itself, so the function starts it on a loopback port once per cold start
// and proxies each invocation to it. Real Node req/res, so cookies, redirects,
// form posts and the visit counter behave as on a normal host.

import fs from 'node:fs';
import { OWO_B64 } from './owo-embed.mjs';

process.env.PORT = process.env.PORT || '8123';
const INTERNAL_PORT = Number(process.env.PORT);
const INTERNAL_BASE = `http://127.0.0.1:${INTERNAL_PORT}`;

let ready = null;
// The server reads public/OwO.json from disk to turn {:code:} back into emoji
// images. The platform serves that file statically, but the process itself needs
// a readable copy under a writable path, so it is written out once per container.
const APP_DIR = '/tmp/fc-app';

function prepareAppDir() {
    try {
        const publicDir = `${APP_DIR}/public`;
        fs.mkdirSync(publicDir, { recursive: true });
        const owo = `${publicDir}/OwO.json`;
        if (!fs.existsSync(owo)) fs.writeFileSync(owo, Buffer.from(OWO_B64, 'base64'));
        fs.mkdirSync(`${APP_DIR}/data`, { recursive: true });
    } catch (error) {
        console.error('app dir preparation failed:', error && error.message);
    }
}


function ensureServer() {
    if (!ready) {
        ready = (async () => {
            prepareAppDir();
            await import('./server.js');
            const deadline = Date.now() + 25000;
            while (Date.now() < deadline) {
                try {
                    await fetch(`${INTERNAL_BASE}/__fc_warmup__`, { method: 'GET' });
                    return;
                } catch {
                    await new Promise((resolve) => setTimeout(resolve, 100));
                }
            }
            throw new Error('FriendCircle did not start listening in time');
        })();
    }
    return ready;
}

const CLIENT_IP_HEADERS = ['eo-connecting-ip', 'x-real-ip', 'x-forwarded-for', 'true-client-ip'];
const DROP_HEADERS = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'set-cookie']);

export async function onRequest(context) {
    const request = context.request;
    try {
        await ensureServer();
        const url = new URL(request.url);

        const headers = new Headers(request.headers);
        let clientIp = null;
        for (const name of CLIENT_IP_HEADERS) {
            const value = headers.get(name);
            if (value) { clientIp = value.split(',')[0].trim(); break; }
        }
        if (clientIp) headers.set('x-forwarded-for', clientIp);
        headers.set('x-forwarded-proto', url.protocol.replace(':', ''));
        // Keep the public Host header: the app derives absolute URLs (RSS links,
        // share links, mail links) from req.headers.host. Rewriting it to the
        // loopback address made feed.xml advertise http://127.0.0.1:8123/.
        if (!headers.get('host')) headers.set('host', url.host);

        const withBody = request.method !== 'GET' && request.method !== 'HEAD';
        const upstream = await fetch(`${INTERNAL_BASE}${url.pathname}${url.search}`, {
            method: request.method,
            headers,
            body: withBody ? Buffer.from(await request.arrayBuffer()) : undefined,
            redirect: 'manual',
        });

        const outHeaders = new Headers();
        upstream.headers.forEach((value, key) => {
            if (!DROP_HEADERS.has(key)) outHeaders.set(key, value);
        });
        // Several Set-Cookie headers must stay separate; forEach would join them.
        for (const cookie of upstream.headers.getSetCookie?.() ?? []) {
            outHeaders.append('set-cookie', cookie);
        }

        return new Response(Buffer.from(await upstream.arrayBuffer()), {
            status: upstream.status,
            headers: outHeaders,
        });
    } catch (error) {
        return new Response(JSON.stringify({
            error: 'Edge function failure',
            detail: String((error && error.message) || error),
        }), { status: 500, headers: { 'content-type': 'application/json; charset=utf-8' } });
    }
}

export default onRequest;
