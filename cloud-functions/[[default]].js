import{createRequire as __ocr}from"node:module";globalThis.require=__ocr(import.meta.url);
var __getOwnPropNames = Object.getOwnPropertyNames;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};

// server.js
var server_exports = {};
function esc(t) {
  return String(null == t ? "" : t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function md5(t) {
  return crypto.createHash("md5").update(String(t)).digest("hex");
}
function hmac(t) {
  return crypto.createHmac("sha256", state.secret).update(String(t)).digest("hex");
}
function safeEqual(t, e) {
  const n = Buffer.from(String(t)), r = Buffer.from(String(e));
  return n.length === r.length && crypto.timingSafeEqual(n, r);
}
function bjDateKey(t) {
  const e = Date.now() + 288e5 - 864e5 * (t || 0);
  return new Date(e).toISOString().slice(0, 10);
}
function fmtDate(t) {
  return new Date(1e3 * (Number(t) + 28800)).toISOString().slice(0, 10);
}
function makeAdmin(t) {
  const e = crypto.randomBytes(16).toString("hex");
  return { salt: e, hash: crypto.scryptSync(t, e, 64).toString("hex") };
}
function verifyAdmin(t, e) {
  return !!(e && e.salt && e.hash) && safeEqual(crypto.scryptSync(String(t), e.salt, 64).toString("hex"), e.hash);
}
function emptyState() {
  return { installed: false, site: { title: "FriendCircle", description: "", nickname: "", signature: "", cover: "", coverType: "auto", avatar: "", avatarSource: "gravatar", mail: "", darkMode: "auto", inlineComments: 5, bgm: "", loginBg: "", friends: "", biliCookie: "", counterEnabled: "0", registerEnabled: "0", counterPosition: "bottom-right", counterRefresh: 0, mailEnabled: "0", captchaEnabled: "0", notifyComment: "1", notifyReply: "1", smtpHost: "", smtpPort: 465, smtpSecure: "ssl", smtpUser: "", smtpPass: "", smtpFrom: "", smtpFromName: "" }, posts: [], comments: [], likes: {}, pages: [], visits: {}, counterTotal: 0, secret: crypto.randomBytes(32).toString("hex"), users: [], nextUid: 1, adminEnvHash: crypto.createHash("sha256").update(ENV_PASSWORD).digest("hex") };
}
function normalizeState(t) {
  if (!t || !Array.isArray(t.posts)) return null;
  if (t.secret || (t.secret = crypto.randomBytes(32).toString("hex")), t.pages || (t.pages = []), t.likes || (t.likes = {}), t.comments || (t.comments = []), t.visits || (t.visits = {}), Array.isArray(t.users) || (t.users = []), !t.users.length) {
    const e2 = t.admin && t.admin.salt ? t.admin : makeAdmin(ENV_PASSWORD), n = t.site && t.site.nickname || "admin";
    t.users.push({ uid: 1, username: "admin", nickname: n, mail: t.site && t.site.mail || "", salt: e2.salt, hash: e2.hash, role: "admin", created: Math.floor(Date.now() / 1e3) });
  }
  delete t.admin, t.users.forEach(function(t2, e2) {
    t2.uid || (t2.uid = e2 + 1), t2.role || (t2.role = "user"), t2.nickname || (t2.nickname = t2.username || "user" + t2.uid), t2.username || (t2.username = t2.nickname), t2.mail || (t2.mail = "");
  }), t.nextUid || (t.nextUid = t.users.reduce(function(t2, e2) {
    return Math.max(t2, Number(e2.uid) || 0);
  }, 0) + 1);
  const e = t.users.find(function(t2) {
    return "admin" === t2.role;
  }) || t.users[0];
  return t.posts.forEach(function(t2) {
    t2.uid || (t2.uid = e.uid);
  }), t.site && (null == t.site.inlineComments && (t.site.inlineComments = 5), null == t.site.counterEnabled && (t.site.counterEnabled = "0"), null == t.site.registerEnabled && (t.site.registerEnabled = "0"), t.site.defaultsV || (3 === Number(t.site.inlineComments) && (t.site.inlineComments = 5), "1" === t.site.counterEnabled && (t.site.counterEnabled = "0"), t.site.defaultsV = 2)), "number" != typeof t.counterTotal && (t.counterTotal = 0), "boolean" != typeof t.installed && (t.installed = true), t;
}
function openDb() {
  if (db) return db;
  if (dbUnavailable) return null;
  let t;
  try {
    t = __require("sqlite").DatabaseSync;
  } catch (t2) {
    return dbUnavailable = true, console.warn("\u5F53\u524D Node.js \u4E0D\u652F\u6301 node:sqlite\uFF08\u9700\u8981 22.5+\uFF09\uFF0C\u672C\u5730\u6301\u4E45\u5316\u5DF2\u505C\u7528"), null;
  }
  return fs.mkdirSync(DATA_DIR, { recursive: true }), db = new t(DATA_DB), db.exec("PRAGMA journal_mode = WAL"), db.exec("CREATE TABLE IF NOT EXISTS fc_data (k TEXT PRIMARY KEY, v TEXT NOT NULL)"), migrateJson(db), db;
}
function migrateJson(t) {
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    const e = t.prepare("SELECT v FROM fc_data WHERE k = ?").get(DB_KEY);
    if (e && e.v) return;
    const n = normalizeState(JSON.parse(fs.readFileSync(DATA_FILE, "utf8")));
    if (!n) return;
    t.prepare("INSERT INTO fc_data (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(DB_KEY, JSON.stringify(n)), fs.renameSync(DATA_FILE, DATA_FILE + ".bak"), console.log("\u5DF2\u8FC1\u79FB\u65E7\u7248 JSON \u6570\u636E\u5230 SQLite\uFF1A" + DATA_DB);
  } catch (t2) {
    console.error("\u65E7\u7248 JSON \u6570\u636E\u8FC1\u79FB\u5931\u8D25:", t2.message);
  }
}
function loadState() {
  const t = openDb();
  if (t) try {
    const e2 = t.prepare("SELECT v FROM fc_data WHERE k = ?").get(DB_KEY);
    if (e2 && e2.v) {
      const t2 = normalizeState(JSON.parse(String(e2.v)));
      if (t2) return t2;
    }
  } catch (t2) {
    console.error("\u8BFB\u53D6\u672C\u5730\u6570\u636E\u5931\u8D25\uFF0C\u5DF2\u65B0\u5EFA\u7A7A\u767D\u7AD9\u70B9:", t2.message);
  }
  const e = emptyState();
  return writeLocal(e), e;
}
function writeLocal(t) {
  try {
    const e = openDb();
    if (!e) return;
    e.prepare("INSERT INTO fc_data (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(DB_KEY, JSON.stringify(t));
  } catch (t2) {
    console.error("save state failed:", t2.message);
  }
}
function saveState(t) {
  writeLocal(t || state), kvReady && scheduleKvPush();
}
function cleanStorage(t) {
  const e = t || {};
  let n = String(e.type || "").toLowerCase();
  !n && e.url && e.token && (n = "upstash"), -1 === STORAGE_TYPES.indexOf(n) && (n = "sqlite");
  const r = String(e.key || "friendcircle:data").trim() || "friendcircle:data";
  if ("upstash" === n) {
    const t2 = String(e.url || "").trim().replace(/\/+$/, ""), a = String(e.token || "").trim();
    return t2 && a ? { type: n, url: t2, token: a, key: r } : null;
  }
  if ("redis" === n) {
    const t2 = String(e.host || "").trim();
    return t2 ? { type: n, host: t2, port: Number(e.port) || 6379, username: String(e.username || e.user || "").trim(), password: String(e.password || ""), db: Math.max(0, Number(e.db) || 0), key: r, tls: !!e.tls } : null;
  }
  if ("mysql" === n || "postgres" === n) {
    const t2 = String(e.host || "").trim(), a = String(e.database || "").trim();
    return t2 && a ? { type: n, host: t2, port: Number(e.port) || ("mysql" === n ? 3306 : 5432), user: String(e.user || e.username || "").trim(), password: String(e.password || ""), database: a, table: String(e.table || "fc_data").trim() || "fc_data", key: r, ssl: !!e.ssl } : null;
  }
  if ("supabase" === n) {
    const t2 = String(e.url || "").trim().replace(/\/+$/, ""), a = String(e.token || "").trim();
    return t2 && a ? { type: n, url: t2, token: a, table: String(e.table || "friendcircle").trim() || "friendcircle", key: r } : null;
  }
  return { type: "sqlite" };
}
function sqlTable(t) {
  const e = String(t.table || "fc_data");
  if (!/^[A-Za-z0-9_]+$/.test(e)) throw new Error("\u8868\u540D\u53EA\u80FD\u5305\u542B\u5B57\u6BCD\u3001\u6570\u5B57\u548C\u4E0B\u5212\u7EBF");
  return e;
}
function httpJsonRequest(t, e) {
  return new Promise(function(n, r) {
    let a;
    try {
      a = new URL(t);
    } catch (t2) {
      return void r(t2);
    }
    const i = e.payload || null, o = "http:" === a.protocol, s = (o ? http : https).request({ hostname: a.hostname, port: a.port || (o ? 80 : 443), path: a.pathname + a.search, method: e.method || "GET", headers: e.headers || {}, timeout: e.timeout || 8e3 }, function(t2) {
      const e2 = [];
      t2.on("data", function(t3) {
        e2.push(t3);
      }), t2.on("end", function() {
        const r2 = Buffer.concat(e2).toString("utf8");
        let a2 = null;
        try {
          a2 = JSON.parse(r2);
        } catch (t3) {
        }
        n({ status: t2.statusCode || 0, body: a2, text: r2 });
      });
    });
    s.on("timeout", function() {
      s.destroy(new Error("\u5B58\u50A8\u8BF7\u6C42\u8D85\u65F6"));
    }), s.on("error", r), i && s.write(i), s.end();
  });
}
function upstashRequest(t, e, n, r) {
  const a = r ? Buffer.from(r, "utf8") : null;
  return httpJsonRequest(t.url + n, { method: e, timeout: 6e3, payload: a, headers: { Authorization: "Bearer " + t.token, "Content-Type": "text/plain; charset=utf-8", "Content-Length": a ? a.length : 0 } });
}
function supabaseBase(t) {
  let e = String(t.url || "").trim().replace(/\/+$/, "");
  return /\/rest\/v1$/i.test(e) || (e += "/rest/v1"), e;
}
function supabaseError(t) {
  const e = t && t.body || {}, n = String(e.code || ""), r = String(e.message || e.hint || e.details || t && t.text || "").trim();
  return "42P01" === n || "PGRST205" === n || /does not exist|not find the table/i.test(r) ? "\u6570\u636E\u8868\u4E0D\u5B58\u5728\uFF0C\u8BF7\u5148\u5728 Supabase SQL Editor \u6267\u884C\u5EFA\u8868\u8BED\u53E5" : "42501" === n || t && (401 === t.status || 403 === t.status) ? "\u5BC6\u94A5\u65E0\u6548\u6216\u65E0\u8BBF\u95EE\u6743\u9650\uFF08\u5EFA\u8BAE\u4F7F\u7528 service_role key\uFF09" : "Supabase \u8FD4\u56DE HTTP " + (t && t.status || 0) + (r ? "\uFF1A" + r : "");
}
function supabaseRequest(t, e, n, r, a) {
  const i = null == r ? null : Buffer.from(r, "utf8"), o = { apikey: t.token, Authorization: "Bearer " + t.token, Accept: "application/json", "Content-Type": "application/json" };
  return i && (o["Content-Length"] = i.length), a && Object.keys(a).forEach(function(t2) {
    o[t2] = a[t2];
  }), httpJsonRequest(supabaseBase(t) + n, { method: e, timeout: 8e3, payload: i, headers: o });
}
function respEncode(t) {
  const e = [Buffer.from("*" + t.length + "\r\n")];
  return t.forEach(function(t2) {
    const n = Buffer.from(String(t2), "utf8");
    e.push(Buffer.from("$" + n.length + "\r\n"), n, Buffer.from("\r\n"));
  }), Buffer.concat(e);
}
function respParse(t, e) {
  const n = t.indexOf("\r\n", e);
  if (-1 === n) return null;
  const r = t.slice(e, n).toString("utf8"), a = r.charAt(0), i = n + 2;
  if ("+" === a) return { value: r.slice(1), next: i };
  if ("-" === a) return { value: new Error(r.slice(1)), next: i };
  if (":" === a) return { value: Number(r.slice(1)), next: i };
  if ("$" === a) {
    const e2 = Number(r.slice(1));
    return -1 === e2 ? { value: null, next: i } : t.length < i + e2 + 2 ? null : { value: t.slice(i, i + e2).toString("utf8"), next: i + e2 + 2 };
  }
  if ("*" === a) {
    const e2 = Number(r.slice(1));
    if (-1 === e2) return { value: null, next: i };
    let n2 = i;
    const a2 = [];
    for (let r2 = 0; r2 < e2; r2 += 1) {
      const e3 = respParse(t, n2);
      if (!e3) return null;
      a2.push(e3.value), n2 = e3.next;
    }
    return { value: a2, next: n2 };
  }
  return null;
}
function redisExec(t, e) {
  return new Promise(function(n, r) {
    const a = t.tls ? tls.connect({ host: t.host, port: t.port, servername: t.host }) : net.connect({ host: t.host, port: t.port }), i = [];
    t.password && i.push(t.username ? ["AUTH", t.username, t.password] : ["AUTH", t.password]), t.db && i.push(["SELECT", String(t.db)]), e.forEach(function(t2) {
      i.push(t2);
    });
    let o = Buffer.alloc(0);
    const s = [];
    let l = false;
    const c = function(t2) {
      if (!l) {
        l = true;
        try {
          a.destroy();
        } catch (t3) {
        }
        t2 ? r(t2) : n(s);
      }
    };
    a.setTimeout(8e3, function() {
      c(new Error("Redis \u8FDE\u63A5\u8D85\u65F6"));
    }), a.on("error", c), a.on(t.tls ? "secureConnect" : "connect", function() {
      a.write(Buffer.concat(i.map(respEncode)));
    }), a.on("data", function(t2) {
      o = Buffer.concat([o, t2]);
      let e2, n2 = 0;
      for (; e2 = respParse(o, n2); ) {
        if (n2 = e2.next, e2.value instanceof Error) return void c(e2.value);
        if (s.push(e2.value), s.length >= i.length) return void c();
      }
      o = o.slice(n2);
    });
  });
}
async function redisGet(t) {
  const e = await redisExec(t, [["GET", t.key]]), n = e[e.length - 1];
  return "string" == typeof n ? n : "";
}
async function mysqlOpen(t) {
  let e;
  try {
    e = __require("mysql2/promise");
  } catch (t2) {
    throw new Error("\u672A\u5B89\u88C5 mysql2 \u9A71\u52A8\uFF0C\u8BF7\u5728\u9879\u76EE\u76EE\u5F55\u6267\u884C npm i mysql2");
  }
  const n = await e.createConnection({ host: t.host, port: t.port, user: t.user, password: t.password, database: t.database, charset: "utf8mb4", ssl: t.ssl ? { rejectUnauthorized: false } : void 0, connectTimeout: 8e3 }), r = "`" + sqlTable(t) + "`";
  return await n.query("CREATE TABLE IF NOT EXISTS " + r + " (k VARCHAR(191) PRIMARY KEY, v LONGTEXT) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"), { conn: n, table: r };
}
async function pgOpen(t) {
  let e;
  try {
    e = __require("pg");
  } catch (t2) {
    throw new Error("\u672A\u5B89\u88C5 pg \u9A71\u52A8\uFF0C\u8BF7\u5728\u9879\u76EE\u76EE\u5F55\u6267\u884C npm i pg");
  }
  const n = new e.Client({ host: t.host, port: t.port, user: t.user, password: t.password, database: t.database, ssl: t.ssl ? { rejectUnauthorized: false } : void 0, connectionTimeoutMillis: 8e3 });
  await n.connect();
  const r = '"' + sqlTable(t) + '"';
  return await n.query("CREATE TABLE IF NOT EXISTS " + r + " (k text PRIMARY KEY, v text)"), { client: n, table: r };
}
async function storagePull(t) {
  if (!t || "sqlite" === t.type) return null;
  let e = "";
  if ("upstash" === t.type) {
    const n = await upstashRequest(t, "GET", "/get/" + encodeURIComponent(t.key));
    if (n.status >= 300) throw new Error("\u5B58\u50A8\u8FD4\u56DE HTTP " + n.status);
    e = n.body && "string" == typeof n.body.result ? n.body.result : "";
  } else if ("redis" === t.type) e = await redisGet(t);
  else if ("mysql" === t.type) {
    const n = await mysqlOpen(t);
    try {
      const r = await n.conn.query("SELECT v FROM " + n.table + " WHERE k = ?", [t.key]);
      e = r[0] && r[0][0] ? String(r[0][0].v || "") : "";
    } finally {
      try {
        await n.conn.end();
      } catch (t2) {
      }
    }
  } else if ("postgres" === t.type) {
    const n = await pgOpen(t);
    try {
      const r = await n.client.query("SELECT v FROM " + n.table + " WHERE k = $1", [t.key]);
      e = r.rows[0] ? String(r.rows[0].v || "") : "";
    } finally {
      try {
        await n.client.end();
      } catch (t2) {
      }
    }
  } else if ("supabase" === t.type) {
    const n = sqlTable(t), r = "?select=value&key=eq." + encodeURIComponent(t.key) + "&limit=1", a = await supabaseRequest(t, "GET", "/" + n + r);
    if (a.status >= 300) throw new Error(supabaseError(a));
    const i = Array.isArray(a.body) ? a.body : [], o = i[0] ? i[0].value : null;
    e = null == o ? "" : "string" == typeof o ? o : JSON.stringify(o);
  }
  if (!e) return null;
  try {
    return normalizeState(JSON.parse(e));
  } catch (t2) {
    throw new Error("\u8FDC\u7AEF\u6570\u636E\u4E0D\u662F\u5408\u6CD5 JSON");
  }
}
async function storagePush(t, e) {
  if (!t || "sqlite" === t.type) return false;
  const n = JSON.stringify(e);
  if ("upstash" === t.type) {
    const e2 = await upstashRequest(t, "POST", "/set/" + encodeURIComponent(t.key), n);
    if (e2.status >= 300) throw new Error("\u5B58\u50A8\u8FD4\u56DE HTTP " + e2.status);
    return true;
  }
  if ("redis" === t.type) return await redisExec(t, [["SET", t.key, n]]), true;
  if ("mysql" === t.type) {
    const e2 = await mysqlOpen(t);
    try {
      await e2.conn.query("INSERT INTO " + e2.table + " (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [t.key, n]);
    } finally {
      try {
        await e2.conn.end();
      } catch (t2) {
      }
    }
    return true;
  }
  if ("postgres" === t.type) {
    const e2 = await pgOpen(t);
    try {
      await e2.client.query("INSERT INTO " + e2.table + " (k, v) VALUES ($1, $2) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v", [t.key, n]);
    } finally {
      try {
        await e2.client.end();
      } catch (t2) {
      }
    }
    return true;
  }
  if ("supabase" === t.type) {
    const e2 = sqlTable(t), r = JSON.stringify([{ key: t.key, value: n }]), a = await supabaseRequest(t, "POST", "/" + e2, r, { Prefer: "resolution=merge-duplicates,return=minimal" });
    if (a.status >= 300) throw new Error(supabaseError(a));
    return true;
  }
  return false;
}
async function storageTest(t) {
  try {
    if (!t) return { ok: false, message: "\u5B58\u50A8\u914D\u7F6E\u4E0D\u5B8C\u6574" };
    if ("sqlite" === t.type) return { ok: true, message: "\u672C\u5730 SQLite \u6570\u636E\u5E93\u53EF\u7528" };
    if ("upstash" === t.type) {
      const e = await upstashRequest(t, "GET", "/get/" + encodeURIComponent(t.key));
      return e.status >= 300 ? { ok: false, message: "Upstash \u8FD4\u56DE HTTP " + e.status } : { ok: true, message: "Upstash \u8FDE\u63A5\u6B63\u5E38" };
    }
    if ("redis" === t.type) {
      const e = await redisExec(t, [["PING"]]), n = e[e.length - 1];
      return "PONG" !== String(n).toUpperCase() ? { ok: false, message: "Redis \u65E0\u54CD\u5E94" } : { ok: true, message: "Redis \u8FDE\u63A5\u6B63\u5E38" };
    }
    if ("mysql" === t.type) {
      const e = await mysqlOpen(t);
      try {
        await e.conn.end();
      } catch (t2) {
      }
      return { ok: true, message: "MySQL \u8FDE\u63A5\u6B63\u5E38" };
    }
    if ("postgres" === t.type) {
      const e = await pgOpen(t);
      try {
        await e.client.end();
      } catch (t2) {
      }
      return { ok: true, message: "PostgreSQL \u8FDE\u63A5\u6B63\u5E38" };
    }
    if ("supabase" === t.type) {
      const e = sqlTable(t), n = await supabaseRequest(t, "GET", "/" + e + "?select=key&limit=1");
      return n.status >= 300 ? { ok: false, message: supabaseError(n) } : { ok: true, message: "Supabase \u8FDE\u63A5\u6B63\u5E38" };
    }
    return { ok: false, message: "\u672A\u77E5\u5B58\u50A8\u7C7B\u578B" };
  } catch (t2) {
    return { ok: false, message: t2.message || String(t2) };
  }
}
async function kvPull() {
  return storagePull(storageCfg);
}
async function kvPushNow() {
  try {
    return await storagePush(storageCfg, state);
  } catch (t) {
    return console.error("\u5B58\u50A8\u5199\u5165\u5931\u8D25:", t.message), false;
  }
}
function scheduleKvPush() {
  storageCfg && "sqlite" !== storageCfg.type && (kvDirty = true, kvPushTimer || kvPushing || (kvPushTimer = setTimeout(function() {
    kvPushTimer = null, flushKv();
  }, 300)));
}
async function flushKv() {
  if (!storageCfg || "sqlite" === storageCfg.type || kvPushing || !kvDirty) return;
  kvPushing = true, kvDirty = false;
  const t = await kvPushNow();
  kvPushing = false, t ? kvDirty && scheduleKvPush() : (kvDirty = true, kvPushTimer || (kvPushTimer = setTimeout(function() {
    kvPushTimer = null, flushKv();
  }, 3e3)));
}
async function pullBeforeWrite() {
  if (storageCfg && "sqlite" !== storageCfg.type && kvReady && !kvDirty && !kvPushing) try {
    const t = await kvPull();
    t && (state = t, writeLocal(state));
  } catch (t) {
    console.error("\u5B58\u50A8\u8BFB\u53D6\u5931\u8D25:", t.message);
  }
}
async function bootKv() {
  if (!storageCfg || "sqlite" === storageCfg.type) return kvReady = true, kvNote = dbUnavailable ? "\u672C\u5730 SQLite \u4E0D\u53EF\u7528\uFF08Node \u7248\u672C\u8FC7\u4F4E\uFF09\uFF0C\u4EC5\u5185\u5B58\u7F13\u5B58" : "", void console.log("\u6301\u4E45\u5316: " + (dbUnavailable ? "\u672C\u5730 SQLite \u4E0D\u53EF\u7528\uFF08Node \u7248\u672C\u8FC7\u4F4E\uFF09\uFF0C\u4EC5\u5185\u5B58\u7F13\u5B58" : "\u672C\u5730 SQLite"));
  try {
    const t = await kvPull();
    if (t) state = t, writeLocal(state), console.log("\u6301\u4E45\u5316: \u5DF2\u4ECE " + storageCfg.type + " \u6062\u590D\u6570\u636E");
    else {
      const t2 = await kvPushNow();
      t2 || (kvNote = storageCfg.type + " \u8FDE\u63A5\u5931\u8D25\uFF0C\u6682\u7528\u672C\u5730 SQLite"), console.log(t2 ? "\u6301\u4E45\u5316: \u5DF2\u521D\u59CB\u5316 " + storageCfg.type + " \u6570\u636E" : "\u6301\u4E45\u5316: " + storageCfg.type + " \u4E0D\u53EF\u7528\uFF0C\u6682\u7528\u672C\u5730 SQLite");
    }
  } catch (t) {
    kvNote = storageCfg.type + " \u521D\u59CB\u5316\u5931\u8D25\uFF1A" + t.message, console.error("\u6301\u4E45\u5316\u521D\u59CB\u5316\u5931\u8D25:", t.message);
  }
  kvReady = true;
}
function envStr(t) {
  const e = process.env[t];
  return null == e ? "" : String(e).trim();
}
function envFlag(t) {
  const e = envStr(t).toLowerCase();
  return "1" === e || "true" === e || "yes" === e || "on" === e;
}
function pickEnv(t) {
  for (let e = 0; e < t.length; e += 1) {
    const n = envStr(t[e]);
    if (n) return n;
  }
  return "";
}
function dbUrlRaw(t) {
  let e;
  try {
    e = new URL(t);
  } catch (t2) {
    return null;
  }
  const n = e.protocol.replace(":", "").toLowerCase();
  let r = "";
  if ("postgres" === n || "postgresql" === n ? r = "postgres" : "mysql" === n || "mariadb" === n ? r = "mysql" : "redis" !== n && "rediss" !== n || (r = "redis"), !r) return null;
  const a = "rediss" === n || /require|verify/i.test(String(e.searchParams.get("sslmode") || "")) || /^(1|true|yes)$/i.test(String(e.searchParams.get("ssl") || ""));
  return "redis" === r ? { type: "redis", host: e.hostname, port: e.port || 6379, username: decodeURIComponent(e.username || ""), password: decodeURIComponent(e.password || ""), db: (e.pathname || "").replace(/^\/+/, "") || 0, tls: a } : { type: r, host: e.hostname, port: e.port || ("mysql" === r ? 3306 : 5432), user: decodeURIComponent(e.username || ""), password: decodeURIComponent(e.password || ""), database: decodeURIComponent((e.pathname || "").replace(/^\/+/, "")), ssl: a };
}
function storageFromEnv() {
  const t = envStr("FC_KV_KEY") || "friendcircle:data", e = envStr("FC_KV_TABLE"), n = envFlag("FC_DB_SSL") || envFlag("DB_SSL"), r = pickEnv(["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "FC_SUPABASE_URL"]), a = pickEnv(["SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SERVICE_KEY", "SUPABASE_SECRET_KEY", "SUPABASE_KEY", "SUPABASE_ANON_KEY", "FC_SUPABASE_KEY", "FC_SUPABASE_SECRET_KEY"]), i = pickEnv(["DATABASE_URL", "FC_DATABASE_URL"]), o = pickEnv(["REDIS_URL", "FC_REDIS_URL"]);
  let s = envStr("FC_STORAGE_TYPE").toLowerCase();
  if (s || (r && a ? s = "supabase" : /^postgres(ql)?:\/\//i.test(i) ? s = "postgres" : /^(mysql|mariadb):\/\//i.test(i) ? s = "mysql" : /^rediss?:\/\//i.test(o) ? s = "redis" : envStr("UPSTASH_REDIS_REST_URL") && envStr("UPSTASH_REDIS_REST_TOKEN") ? s = "upstash" : envStr("PGHOST") && envStr("PGDATABASE") ? s = "postgres" : envStr("MYSQL_HOST") && envStr("MYSQL_DATABASE") ? s = "mysql" : envStr("REDIS_HOST") && (s = "redis")), !s || "file" === s || "sqlite" === s) return null;
  let l = null;
  if ("upstash" === s) {
    const t2 = pickEnv(["UPSTASH_REDIS_REST_URL", "FC_UPSTASH_URL"]), e2 = pickEnv(["UPSTASH_REDIS_REST_TOKEN", "FC_UPSTASH_TOKEN"]);
    t2 && e2 && (l = { type: "upstash", url: t2, token: e2 });
  } else if ("redis" === s) {
    const t2 = o ? dbUrlRaw(o) : null;
    if (t2 && "redis" === t2.type && (l = t2), !l) {
      const t3 = pickEnv(["REDIS_HOST", "FC_REDIS_HOST"]);
      t3 && (l = { type: "redis", host: t3, port: pickEnv(["REDIS_PORT", "FC_REDIS_PORT"]) || 6379, username: pickEnv(["REDIS_USERNAME", "REDIS_USER", "FC_REDIS_USERNAME"]), password: pickEnv(["REDIS_PASSWORD", "FC_REDIS_PASSWORD"]), db: pickEnv(["REDIS_DB", "FC_REDIS_DB"]) || 0, tls: envFlag("REDIS_TLS") || n });
    }
  } else if ("mysql" === s || "postgres" === s) {
    const t2 = "mysql" === s, e2 = i ? dbUrlRaw(i) : null;
    if (e2 && e2.type === s && (l = e2), !l) {
      const e3 = pickEnv(t2 ? ["MYSQL_HOST", "FC_MYSQL_HOST"] : ["PGHOST", "FC_PG_HOST"]), r2 = pickEnv(t2 ? ["MYSQL_DATABASE", "FC_MYSQL_DATABASE"] : ["PGDATABASE", "FC_PG_DATABASE"]);
      e3 && r2 && (l = { type: s, host: e3, port: pickEnv(t2 ? ["MYSQL_PORT", "FC_MYSQL_PORT"] : ["PGPORT", "FC_PG_PORT"]) || (t2 ? 3306 : 5432), user: pickEnv(t2 ? ["MYSQL_USER", "FC_MYSQL_USER"] : ["PGUSER", "FC_PG_USER"]), password: pickEnv(t2 ? ["MYSQL_PASSWORD", "FC_MYSQL_PASSWORD"] : ["PGPASSWORD", "FC_PG_PASSWORD"]), database: r2, table: pickEnv(t2 ? ["MYSQL_TABLE", "FC_MYSQL_TABLE"] : ["PGTABLE", "FC_PG_TABLE"]), ssl: n });
    }
  } else "supabase" === s && r && a && (l = { type: "supabase", url: r, token: a, table: pickEnv(["SUPABASE_TABLE", "FC_SUPABASE_TABLE"]) || e });
  return l ? (l.key = t, !l.table && e && (l.table = e), !n || "mysql" !== l.type && "postgres" !== l.type || (l.ssl = true), cleanStorage(l)) : null;
}
function applyStorageConfig() {
  let t = null;
  const e = state.storage || {};
  return (e.type || e.url || e.host) && (t = cleanStorage(e)), t || (t = storageFromEnv(), t && console.log("\u5B58\u50A8\u914D\u7F6E: \u5DF2\u4ECE\u73AF\u5883\u53D8\u91CF\u8BFB\u53D6\uFF08" + t.type + "\uFF09")), storageCfg = t || { type: "sqlite" }, storageCfg;
}
function opt(t, e) {
  const n = state.site[t];
  return null == n || "" === n ? e : String(n);
}
function parseLines(t, e) {
  const n = [];
  return String(t || "").split(/\r\n|\r|\n/).forEach(function(t2) {
    if (!(t2 = t2.trim())) return;
    const r = t2.split("|").slice(0, e).map(function(t3) {
      return t3.trim();
    });
    r[0] && n.push(r);
  }), n;
}
function bgmSongs() {
  return parseLines(opt("bgm", ""), 2).map(function(t) {
    let e = t[1];
    if (!e) {
      e = (t[0].split("?")[0].split("/").pop() || t[0]).replace(/\.[a-z0-9]+$/i, "");
      try {
        e = decodeURIComponent(e);
      } catch (t2) {
      }
    }
    return { url: t[0], name: e };
  });
}
function friendList() {
  return parseLines(opt("friends", ""), 3).map(function(t) {
    let e = t[0], n = t[1] || "", r = t[2] || "";
    const a = e.match(/^(.*?)(https?:\/\/\S+)$/i);
    return a && (e = a[1].trim(), !r && n && /^https?:\/\//i.test(n) && (r = n), n = a[2]), /^https?:\/\//i.test(n) ? (e || (e = n.replace(/^https?:\/\//i, "").split("/")[0]), { name: e, url: n, avatar: /^https?:\/\//i.test(r) ? r : "" }) : null;
  }).filter(Boolean);
}
function avatarSourcePair() {
  const t = { gravatar: ["https://gravatar.com/avatar/", "?s=128&r=X&d=mp"], cravatar: ["https://cravatar.com/avatar/", "?s=128&r=X&d=mp"], weavatar: ["https://weavatar.com/avatar/", "?s=128&r=X&d=mp"], loli: ["https://gravatar.loli.net/avatar/", "?s=128&r=X&d=mp"], lty: ["https://api.lty.fun/avatar/", "?s=128&r=X"] };
  return t[opt("avatarSource", "gravatar")] || t.gravatar;
}
function mailAvatar(t) {
  const e = avatarSourcePair();
  return e[0] + md5(String(t).trim().toLowerCase()) + e[1];
}
function ownerMail() {
  const t = state.users.find(function(t2) {
    return "admin" === t2.role;
  }) || state.users[0];
  return (t && t.mail ? String(t.mail).trim() : "") || String(opt("mail", "") || "").trim();
}
function ownerAvatar() {
  const t = String(opt("avatar", "") || "").trim();
  if (t && "data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2064%2064%22%3E%3Ccircle%20cx%3D%2232%22%20cy%3D%2232%22%20r%3D%2232%22%20fill%3D%22%23e8edf7%22%2F%3E%3Ccircle%20cx%3D%2232%22%20cy%3D%2225%22%20r%3D%2211%22%20fill%3D%22%23a9b8d4%22%2F%3E%3Cpath%20d%3D%22M12%2060c2-13%2010-20%2020-20s18%207%2020%2020z%22%20fill%3D%22%23a9b8d4%22%2F%3E%3C%2Fsvg%3E" !== t) return t;
  const e = ownerMail();
  return e ? mailAvatar(e) : "data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2064%2064%22%3E%3Ccircle%20cx%3D%2232%22%20cy%3D%2232%22%20r%3D%2232%22%20fill%3D%22%23e8edf7%22%2F%3E%3Ccircle%20cx%3D%2232%22%20cy%3D%2225%22%20r%3D%2211%22%20fill%3D%22%23a9b8d4%22%2F%3E%3Cpath%20d%3D%22M12%2060c2-13%2010-20%2020-20s18%207%2020%2020z%22%20fill%3D%22%23a9b8d4%22%2F%3E%3C%2Fsvg%3E";
}
function siteMailAvatar() {
  const t = ownerMail();
  return t ? mailAvatar(t) : "data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2064%2064%22%3E%3Ccircle%20cx%3D%2232%22%20cy%3D%2232%22%20r%3D%2232%22%20fill%3D%22%23e8edf7%22%2F%3E%3Ccircle%20cx%3D%2232%22%20cy%3D%2225%22%20r%3D%2211%22%20fill%3D%22%23a9b8d4%22%2F%3E%3Cpath%20d%3D%22M12%2060c2-13%2010-20%2020-20s18%207%2020%2020z%22%20fill%3D%22%23a9b8d4%22%2F%3E%3C%2Fsvg%3E";
}
function loginAvatar() {
  const t = ownerMail();
  return t ? mailAvatar(t) : ownerAvatar();
}
function mailConfigured() {
  return !("1" !== opt("mailEnabled", "0") || !String(opt("smtpHost", "") || "").trim() || !String(opt("smtpFrom", "") || "").trim() && !String(opt("smtpUser", "") || "").trim());
}
function smtpFromAddress() {
  return String(opt("smtpFrom", "") || opt("smtpUser", "") || "").trim();
}
function b64(t) {
  return Buffer.from(String(null == t ? "" : t), "utf8").toString("base64");
}
function mailHeaderText(t) {
  const e = String(null == t ? "" : t);
  return /^[\x20-\x7E]*$/.test(e) ? e : "=?UTF-8?B?" + b64(e) + "?=";
}
function SmtpConn(t, e) {
  this.host = e, this.buf = "", this.acc = [], this.waiters = [], this.ready = [], this.error = null, this.attach(t);
}
function smtpConnect(t, e, n) {
  return new Promise(function(r, a) {
    let i;
    function o() {
      i.removeListener("error", a), r(i);
    }
    i = "ssl" === n ? tls.connect({ host: t, port: e, servername: t }, o) : net.connect({ host: t, port: e }, o), i.once("error", a), i.setTimeout(2e4, function() {
      i.destroy(new Error("SMTP \u8FDE\u63A5\u8D85\u65F6"));
    });
  });
}
function buildMailData(t, e, n) {
  const r = smtpFromAddress(), a = String(opt("smtpFromName", "") || opt("title", "") || "").trim(), i = (r.split("@")[1] || "localhost").replace(/[^A-Za-z0-9.-]/g, "") || "localhost";
  return ["From: " + (a ? mailHeaderText(a) + " <" + r + ">" : r), "To: <" + t + ">", "Subject: " + mailHeaderText(e), "Date: " + (/* @__PURE__ */ new Date()).toUTCString(), "Message-ID: <" + crypto.randomBytes(8).toString("hex") + "@" + i + ">", "MIME-Version: 1.0", "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", b64(n).replace(/(.{76})/g, "$1\r\n")].join("\r\n");
}
async function sendMail(t, e, n) {
  const r = String(opt("smtpHost", "") || "").trim(), a = Number(opt("smtpPort", 465)) || 465, i = String(opt("smtpSecure", "ssl")), o = -1 !== ["ssl", "starttls", "none"].indexOf(i) ? i : "ssl", s = String(opt("smtpUser", "") || "").trim(), l = String(opt("smtpPass", "") || ""), c = smtpFromAddress();
  if (!r) throw new Error("\u672A\u914D\u7F6E SMTP \u670D\u52A1\u5668");
  if (!c) throw new Error("\u672A\u914D\u7F6E\u53D1\u4EF6\u4EBA\u90AE\u7BB1");
  const d = new SmtpConn(await smtpConnect(r, a, o), r);
  try {
    let a2 = await d.read();
    if (!/^220/.test(a2)) throw new Error("SMTP \u8FDE\u63A5\u5931\u8D25\uFF1A" + a2);
    if (a2 = await d.cmd("EHLO " + (os.hostname() || "friendcircle")), !/^2/.test(a2)) throw new Error("SMTP \u63E1\u624B\u5931\u8D25\uFF1A" + a2);
    if ("starttls" === o) {
      if (a2 = await d.cmd("STARTTLS"), !/^220/.test(a2)) throw new Error("STARTTLS \u5931\u8D25\uFF1A" + a2);
      const t2 = await new Promise(function(t3, e2) {
        const n2 = tls.connect({ socket: d.sock, servername: r }, function() {
          t3(n2);
        });
        n2.once("error", e2);
      });
      if (d.attach(t2), a2 = await d.cmd("EHLO " + (os.hostname() || "friendcircle")), !/^2/.test(a2)) throw new Error("SMTP \u63E1\u624B\u5931\u8D25\uFF1A" + a2);
    }
    if (s) {
      if (a2 = await d.cmd("AUTH LOGIN"), !/^334/.test(a2)) throw new Error("SMTP \u670D\u52A1\u5668\u4E0D\u652F\u6301 AUTH LOGIN");
      if (a2 = await d.cmd(b64(s)), !/^334/.test(a2)) throw new Error("SMTP \u8BA4\u8BC1\u5931\u8D25\uFF1A" + a2);
      if (a2 = await d.cmd(b64(l)), !/^235/.test(a2)) throw new Error("SMTP \u767B\u5F55\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u8D26\u53F7\u4E0E\u5BC6\u7801/\u6388\u6743\u7801\uFF1A" + a2);
    }
    if (a2 = await d.cmd("MAIL FROM:<" + c + ">"), !/^250/.test(a2)) throw new Error("\u53D1\u4EF6\u4EBA\u88AB\u62D2\u7EDD\uFF1A" + a2);
    if (a2 = await d.cmd("RCPT TO:<" + t + ">"), !/^(250|251)/.test(a2)) throw new Error("\u6536\u4EF6\u4EBA\u88AB\u62D2\u7EDD\uFF1A" + a2);
    if (a2 = await d.cmd("DATA"), !/^354/.test(a2)) throw new Error("SMTP \u62D2\u7EDD\u53D1\u9001\u90AE\u4EF6\uFF1A" + a2);
    if (await d.write(buildMailData(t, e, n) + "\r\n.\r\n"), a2 = await d.read(), !/^250/.test(a2)) throw new Error("\u90AE\u4EF6\u53D1\u9001\u5931\u8D25\uFF1A" + a2);
    try {
      await d.cmd("QUIT");
    } catch (t2) {
    }
  } finally {
    d.close();
  }
}
function queueMail(t, e, n) {
  sendMail(t, e, n).catch(function(e2) {
    console.error("\u90AE\u4EF6\u53D1\u9001\u5931\u8D25\uFF08" + t + "\uFF09\uFF1A" + (e2 && e2.message ? e2.message : e2));
  });
}
function issueMailCode(t, e) {
  const n = Date.now(), r = t + ":" + String(e).trim().toLowerCase(), a = mailCodes.get(r);
  if (a && n - a.sentAt < 6e4) return { error: "\u9A8C\u8BC1\u7801\u53D1\u9001\u8FC7\u4E8E\u9891\u7E41\uFF0C\u8BF7 1 \u5206\u949F\u540E\u518D\u8BD5" };
  mailCodes.forEach(function(t2, e2) {
    n > t2.expires + 36e5 && mailCodes.delete(e2);
  });
  const i = String(crypto.randomInt(1e5, 1e6));
  return mailCodes.set(r, { code: i, expires: n + 6e5, sentAt: n, tries: 0 }), { code: i };
}
function dropMailCode(t, e) {
  mailCodes.delete(t + ":" + String(e).trim().toLowerCase());
}
function checkMailCode(t, e, n) {
  const r = t + ":" + String(e).trim().toLowerCase(), a = mailCodes.get(r);
  return a ? Date.now() > a.expires ? (mailCodes.delete(r), "\u9A8C\u8BC1\u7801\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u65B0\u83B7\u53D6") : (a.tries++, a.tries > 6 ? (mailCodes.delete(r), "\u9A8C\u8BC1\u7801\u9519\u8BEF\u6B21\u6570\u8FC7\u591A\uFF0C\u8BF7\u91CD\u65B0\u83B7\u53D6") : safeEqual(String(n || "").trim(), a.code) ? (mailCodes.delete(r), "") : "\u90AE\u7BB1\u9A8C\u8BC1\u7801\u4E0D\u6B63\u786E") : "\u8BF7\u5148\u83B7\u53D6\u90AE\u7BB1\u9A8C\u8BC1\u7801";
}
function captchaSvg(t) {
  const e = 120, n = ["#4f6ef7", "#7c3aed", "#0f766e", "#b45309"], r = ["#c7d2fe", "#ddd6fe", "#fbcfe8", "#bfdbfe"];
  function a(t2, e2) {
    return t2 + crypto.randomInt(0, Math.max(1, e2 - t2));
  }
  function i(t2) {
    return t2[crypto.randomInt(0, t2.length)];
  }
  let o = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40" viewBox="0 0 120 40"><rect width="100%" height="100%" fill="#eef2ff" rx="8"/>';
  for (let t2 = 0; t2 < 4; t2++) o += '<line x1="' + a(0, e) + '" y1="' + a(0, 40) + '" x2="' + a(0, e) + '" y2="' + a(0, 40) + '" stroke="' + i(r) + '" stroke-width="1.2"/>';
  for (let t2 = 0; t2 < 12; t2++) o += '<circle cx="' + a(0, e) + '" cy="' + a(0, 40) + '" r="1" fill="#94a3b8"/>';
  return t.split("").forEach(function(t2, e2) {
    const r2 = 18 + 24 * e2, s = 27 + a(-3, 3), l = a(-16, 16);
    o += '<text x="' + r2 + '" y="' + s + '" font-family="Arial,Helvetica,sans-serif" font-size="22" font-weight="700" fill="' + i(n) + '" transform="rotate(' + l + " " + r2 + " " + s + ')">' + t2 + "</text>";
  }), o + "</svg>";
}
function issueCaptcha() {
  const t = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let e = "";
  for (let n2 = 0; n2 < 4; n2++) e += t[crypto.randomInt(0, 32)];
  const n = crypto.randomBytes(16).toString("hex"), r = Date.now();
  return captchas.forEach(function(t2, e2) {
    r > t2.expires && captchas.delete(e2);
  }), captchas.size > 5e3 && captchas.clear(), captchas.set(n, { code: e, expires: r + 3e5, tries: 0 }), { id: n, svg: captchaSvg(e) };
}
function checkCaptcha(t, e) {
  const n = String(t || ""), r = captchas.get(n);
  return r ? Date.now() > r.expires ? (captchas.delete(n), "\u4EBA\u673A\u9A8C\u8BC1\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u70B9\u51FB\u201C\u6362\u4E00\u5F20\u201D\u540E\u91CD\u8BD5") : (r.tries++, r.tries > 5 ? (captchas.delete(n), "\u4EBA\u673A\u9A8C\u8BC1\u9519\u8BEF\u6B21\u6570\u8FC7\u591A\uFF0C\u8BF7\u70B9\u51FB\u201C\u6362\u4E00\u5F20\u201D\u540E\u91CD\u8BD5") : String(e || "").trim().toUpperCase() !== r.code ? "\u4EBA\u673A\u9A8C\u8BC1\u7801\u4E0D\u6B63\u786E" : (captchas.delete(n), "")) : "\u4EBA\u673A\u9A8C\u8BC1\u5DF2\u5931\u6548\uFF0C\u8BF7\u70B9\u51FB\u201C\u6362\u4E00\u5F20\u201D\u540E\u91CD\u8BD5";
}
function mailHtmlWrap(t) {
  return '<div style="max-width:560px;margin:0 auto;padding:26px 24px;border-radius:16px;background:#f5f7fb;font:14px/1.7 -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,PingFang SC,Microsoft YaHei,sans-serif;color:#111827">' + t + "</div>";
}
function codeMailHtml(t, e) {
  return mailHtmlWrap('<h2 style="margin:0 0 12px;font-size:18px">\u90AE\u7BB1\u9A8C\u8BC1\u7801</h2><p style="margin:0 0 10px">\u4F60\u6B63\u5728' + ("reset" === e ? "\u91CD\u7F6E\u5BC6\u7801" : "\u6CE8\u518C\u8D26\u53F7") + '\uFF0C\u672C\u6B21\u9A8C\u8BC1\u7801\u4E3A\uFF1A</p><p style="margin:16px 0;font-size:30px;font-weight:700;letter-spacing:8px;color:#4f6ef7">' + t + '</p><p style="margin:0;color:#6b7280;font-size:13px">\u9A8C\u8BC1\u7801 10 \u5206\u949F\u5185\u6709\u6548\uFF0C\u8BF7\u52FF\u6CC4\u9732\u7ED9\u4ED6\u4EBA\u3002\u82E5\u975E\u672C\u4EBA\u64CD\u4F5C\uFF0C\u8BF7\u5FFD\u7565\u672C\u90AE\u4EF6\u3002</p>');
}
function commentMailHtml(t, e, n, r) {
  const a = opt("title", "FriendCircle"), i = r + "/post/" + e.cid + "/", o = "reply" === t ? "\u56DE\u590D\u4E86\u4F60\u7684\u8BC4\u8BBA" : "\u53D1\u8868\u4E86\u65B0\u8BC4\u8BBA", s = esc(String(n.text || "").slice(0, 500)).replace(/\n/g, "<br>");
  return mailHtmlWrap('<h2 style="margin:0 0 12px;font-size:18px">' + ("reply" === t ? "\u6536\u5230\u4E00\u6761\u65B0\u56DE\u590D" : "\u6536\u5230\u4E00\u6761\u65B0\u8BC4\u8BBA") + '</h2><p style="margin:0 0 10px"><strong>' + esc(n.author) + "</strong> \u5728\u300A" + esc(e.title || "\u65E0\u6807\u9898\u52A8\u6001") + "\u300B\u4E0B" + o + '\uFF1A</p><div style="margin:12px 0;padding:12px 14px;border-left:3px solid #4f6ef7;background:#fff;border-radius:8px;color:#374151">' + s + '</div><p style="margin:16px 0 0"><a href="' + esc(i) + '" style="color:#4f6ef7">\u524D\u5F80 ' + esc(a) + " \u67E5\u770B</a></p>");
}
function notifyCommentMail(t, e, n, r) {
  if (!mailConfigured()) return;
  const a = String(e.mail || "").trim().toLowerCase();
  if (n) {
    if ("1" !== opt("notifyReply", "1")) return;
    const a2 = state.comments.find(function(e2) {
      return e2.coid === Number(n) && e2.cid === t.cid;
    });
    if (!a2) return;
    const i2 = String(a2.mail || "").trim();
    if (!i2 || i2.toLowerCase() === String(e.mail || "").trim().toLowerCase()) return;
    return void queueMail(i2, "\u3010" + opt("title", "FriendCircle") + "\u3011\u6709\u4EBA\u56DE\u590D\u4E86\u4F60\u7684\u8BC4\u8BBA", commentMailHtml("reply", t, e, r));
  }
  if ("1" !== opt("notifyComment", "1")) return;
  const i = findUser(t.uid) || state.users.find(function(t2) {
    return "admin" === t2.role;
  }), o = i && i.mail ? String(i.mail).trim() : "";
  o && o.toLowerCase() !== a && queueMail(o, "\u3010" + opt("title", "FriendCircle") + "\u3011\u6536\u5230\u4E00\u6761\u65B0\u8BC4\u8BBA", commentMailHtml("comment", t, e, r));
}
function loadOwo() {
  const t = {};
  try {
    const e = JSON.parse(fs.readFileSync(path.join(PUBLIC, "OwO.json"), "utf8"));
    Object.keys(e).forEach(function(n) {
      const r = e[n];
      r && Array.isArray(r.container) && r.container.forEach(function(e2) {
        e2 && e2.text && e2.icon && (t[e2.text] = String(e2.icon).replace(/<img\b/i, '<img class="fc-owo-emoji"'));
      });
    });
  } catch (t2) {
  }
  return t;
}
function owoReplace(t) {
  return null === owoMap && (owoMap = loadOwo()), String(t).replace(/\{:([^:{}\s]{1,100}):\}/g, function(t2, e) {
    return owoMap[e] || t2;
  });
}
function commentText(t) {
  return owoReplace(esc(t).replace(/\r\n|\r|\n/g, "<br>"));
}
function mdEscape(t) {
  return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function mdInline(t) {
  if (!t) return "";
  const e = [], n = [];
  let r = String(t);
  return r = r.replace(/`([^`\n]+)`/g, function(t2, n2) {
    return e.push(n2), "\0C" + (e.length - 1) + "\0";
  }), r = r.replace(/<\/?[a-zA-Z][^>]*>/g, function(t2) {
    return n.push(t2), "\0H" + (n.length - 1) + "\0";
  }), r = r.replace(/!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+["']([^"']*)["'])?\s*\)/g, function(t2, e2, n2, r2) {
    return '<img src="' + esc(n2) + '" alt="' + esc(e2) + '"' + (r2 ? ' title="' + esc(r2) + '"' : "") + ">";
  }), r = r.replace(/\[([^\]]+)\]\(\s*([^)\s]+)(?:\s+["']([^"']*)["'])?\s*\)/g, function(t2, e2, n2, r2) {
    return '<a href="' + esc(n2) + '" target="_blank" rel="noopener noreferrer nofollow"' + (r2 ? ' title="' + esc(r2) + '"' : "") + ">" + e2 + "</a>";
  }), mdFnCtx && (r = r.replace(/\[\^([^\]\s]+)\]/g, function(t2, e2) {
    if (!Object.prototype.hasOwnProperty.call(mdFnCtx.map, e2)) return t2;
    let n2 = mdFnCtx.used.indexOf(e2);
    return -1 === n2 && (mdFnCtx.used.push(e2), n2 = mdFnCtx.used.length - 1), '<sup class="fc-fn-ref" id="fnref-' + esc(e2) + '"><a href="#fn-' + esc(e2) + '">[' + (n2 + 1) + "]</a></sup>";
  })), r = r.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>"), r = r.replace(/__([^_\n]+)__/g, "<strong>$1</strong>"), r = r.replace(/~~([^~\n]+)~~/g, "<del>$1</del>"), r = r.replace(/(^|[^*\w])\*([^*\n]+)\*/g, "$1<em>$2</em>"), r = r.replace(/(^|[^_\w])_([^_\n]+)_/g, "$1<em>$2</em>"), r = r.replace(/\u0000H(\d+)\u0000/g, function(t2, e2) {
    return n[Number(e2)];
  }), r = r.replace(/\u0000C(\d+)\u0000/g, function(t2, n2) {
    return "<code>" + mdEscape(e[Number(n2)]) + "</code>";
  }), r;
}
function mdIsBlockStart(t) {
  const e = t.trim();
  return "" === e || /^```/.test(e) || /^#{1,6}\s+/.test(e) || /^(?:[-*+]|\d+[.)])\s+/.test(e) || /^>\s?/.test(e) || /^(?:-\s*){3,}$/.test(e) || /^\s*\|.*\|\s*$/.test(e) || /^(?:\*\s*){3,}$/.test(e) || /^(?:_\s*){3,}$/.test(e) || "<" === e.charAt(0) || /^\u0000B\d+\u0000$/.test(e);
}
function mdProtectHtmlBlocks(t, e) {
  const n = new RegExp("^\\s*<(div|table|figure|section|article|details|iframe|video|audio|ul|ol|blockquote|form|fieldset)\\b", "i"), r = t.split("\n"), a = [];
  let i = 0;
  for (; i < r.length; ) {
    const t2 = r[i].match(n);
    if (!t2) {
      a.push(r[i]), i++;
      continue;
    }
    const o = t2[1].toLowerCase(), s = new RegExp("<" + o + "\\b", "gi"), l = new RegExp("</" + o + "\\s*>", "gi");
    let c = 0, d = i, u = false;
    for (; d < r.length; d++) {
      const t3 = (r[d].match(s) || []).length, e2 = (r[d].match(l) || []).length;
      if (c += t3 - e2, c <= 0 && (t3 || e2)) {
        u = true;
        break;
      }
    }
    u ? (e.push(r.slice(i, d + 1).join("\n")), a.push("\0B" + (e.length - 1) + "\0"), i = d + 1) : (a.push(r[i]), i++);
  }
  return a.join("\n");
}
function collectFootnotes(t) {
  const e = {}, n = [], r = [];
  let a = false;
  return t.split("\n").forEach(function(t2) {
    if (/^\s*```/.test(t2)) return a = !a, void r.push(t2);
    if (!a) {
      const a2 = t2.match(/^\[\^([^\]\s]+)\]:[ \t]*(.+?)\s*$/);
      if (a2) return Object.prototype.hasOwnProperty.call(e, a2[1]) || (e[a2[1]] = a2[2], n.push(a2[1])), void r.push("");
    }
    r.push(t2);
  }), { text: r.join("\n"), map: e, order: n };
}
function footnoteHtml(t) {
  return t.used.length ? '<section class="fc-footnotes"><h4>\u811A\u6CE8</h4><ol>' + t.used.map(function(e) {
    return '<li id="fn-' + esc(e) + '"><span>' + mdInline(t.map[e]) + '</span> <a class="fc-fn-back" href="#fnref-' + esc(e) + '" aria-label="\u8FD4\u56DE\u6B63\u6587">\u21A9</a></li>';
  }).join("") + "</ol></section>" : "";
}
function markdownToHtml(t) {
  if (mdFnCtx) return mdRender(t);
  const e = collectFootnotes(String(null == t ? "" : t).replace(/\r\n?/g, "\n")), n = { map: e.map, order: e.order, used: [] };
  let r;
  mdFnCtx = n;
  try {
    r = mdRender(e.text);
  } finally {
    mdFnCtx = null;
  }
  return r + footnoteHtml(n);
}
function mdRender(t) {
  let e = String(null == t ? "" : t).replace(/\r\n?/g, "\n");
  const n = [];
  e = e.replace(/<(pre|script|style|textarea)\b[\s\S]*?<\/\1\s*>/gi, function(t2) {
    return n.push(t2), "\0B" + (n.length - 1) + "\0";
  }), e = mdProtectHtmlBlocks(e, n);
  const r = e.split("\n"), a = [];
  let i = 0;
  const o = function(t2) {
    let e2 = String(t2).trim();
    return "|" === e2.charAt(0) && (e2 = e2.slice(1)), "|" === e2.charAt(e2.length - 1) && (e2 = e2.slice(0, -1)), e2.split("|").map(function(t3) {
      return t3.trim();
    });
  }, s = function(t2) {
    return /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(t2);
  }, l = function(t2) {
    return t2.replace(/\t/g, "  ").match(/^\s*/)[0].length;
  }, c = function(t2) {
    return /^\s*(?:[-*+]|\d+[.)])\s+/.test(t2);
  }, d = function(t2) {
    return /^\s*\d+[.)]\s+/.test(t2) ? "ol" : "ul";
  }, u = function(t2) {
    const e2 = t2.match(/^\[([ xX])\]\s+([\s\S]*)$/);
    return e2 ? '<li class="fc-task"><input type="checkbox" disabled' + ("x" === e2[1].toLowerCase() ? " checked" : "") + "> " + mdInline(e2[2]) + "</li>" : "<li>" + mdInline(t2) + "</li>";
  }, p = function(t2, e2) {
    const n2 = d(r[t2]);
    let a2 = "<" + n2 + ">";
    for (; t2 < r.length && c(r[t2]); ) {
      const i2 = l(r[t2]);
      if (i2 < e2) break;
      if (i2 > e2) {
        const e3 = p(t2, i2);
        a2 = a2.replace(/<\/li>$/, "") + e3.html + "</li>", t2 = e3.idx;
        continue;
      }
      if (d(r[t2]) !== n2) break;
      a2 += u(r[t2].replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "")), t2++;
    }
    return { html: a2 + "</" + n2 + ">", idx: t2 };
  };
  for (; i < r.length; ) {
    const t2 = r[i], e2 = t2.trim();
    if ("" === e2) {
      i++;
      continue;
    }
    const d2 = e2.match(/^\u0000B(\d+)\u0000$/);
    if (d2) {
      a.push(n[Number(d2[1])]), i++;
      continue;
    }
    const u2 = t2.match(/^\s*```\s*([\w+#.-]*)\s*$/);
    if (u2) {
      const t3 = u2[1], e3 = [];
      for (i++; i < r.length && !/^\s*```\s*$/.test(r[i]); ) e3.push(r[i]), i++;
      i < r.length && i++, a.push("<pre><code" + (t3 ? ' class="language-' + esc(t3) + '"' : "") + ">" + mdEscape(e3.join("\n")) + "</code></pre>");
      continue;
    }
    const m = t2.match(/^\s*(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (m) {
      const t3 = m[1].length;
      a.push("<h" + t3 + ">" + mdInline(m[2]) + "</h" + t3 + ">"), i++;
      continue;
    }
    if (/^\s*(?:-\s*){3,}$/.test(t2) || /^\s*(?:\*\s*){3,}$/.test(t2) || /^\s*(?:_\s*){3,}$/.test(t2)) {
      a.push("<hr>"), i++;
      continue;
    }
    if (-1 !== t2.indexOf("|") && i + 1 < r.length && s(r[i + 1])) {
      const e3 = o(t2), n2 = o(r[i + 1]).map(function(t3) {
        const e4 = ":" === t3.charAt(0), n3 = ":" === t3.charAt(t3.length - 1);
        return e4 && n3 ? "center" : n3 ? "right" : e4 ? "left" : "";
      });
      i += 2;
      const s2 = [];
      for (; i < r.length && "" !== r[i].trim() && -1 !== r[i].indexOf("|"); ) s2.push(o(r[i])), i++;
      let l2 = "<table><thead><tr>" + e3.map(function(t3, e4) {
        return "<th" + (n2[e4] ? ' style="text-align:' + n2[e4] + '"' : "") + ">" + mdInline(t3) + "</th>";
      }).join("") + "</tr></thead>";
      s2.length && (l2 += "<tbody>" + s2.map(function(t3) {
        return "<tr>" + e3.map(function(e4, r2) {
          return "<td" + (n2[r2] ? ' style="text-align:' + n2[r2] + '"' : "") + ">" + mdInline(t3[r2] || "") + "</td>";
        }).join("") + "</tr>";
      }).join("") + "</tbody>"), a.push('<div class="fc-table-wrap">' + l2 + "</table></div>");
      continue;
    }
    if (/^\s*>\s?/.test(t2)) {
      const t3 = [];
      for (; i < r.length && /^\s*>\s?/.test(r[i]); ) t3.push(r[i].replace(/^\s*>\s?/, "")), i++;
      a.push("<blockquote>" + markdownToHtml(t3.join("\n")) + "</blockquote>");
      continue;
    }
    if (c(t2)) {
      const e3 = p(i, l(t2));
      a.push(e3.html), i = e3.idx;
      continue;
    }
    if ("<" === e2.charAt(0)) {
      a.push(t2), i++;
      continue;
    }
    const f = [];
    for (; i < r.length && !mdIsBlockStart(r[i]); ) f.push(r[i].trim()), i++;
    f.length && a.push("<p>" + mdInline(f.join(" ")) + "</p>");
  }
  return a.join("\n").replace(/\u0000B(\d+)\u0000/g, function(t2, e2) {
    return n[Number(e2)];
  });
}
function parseAtts(t) {
  const e = {}, n = /([\w-]+)\s*=\s*"([^"]*)"|([\w-]+)\s*=\s*'([^']*)'|([\w-]+)\s*=\s*([^\s'"]+)/g;
  let r;
  for (; null !== (r = n.exec(t)); ) r[1] ? e[r[1]] = r[2] : r[3] ? e[r[3]] = r[4] : r[5] && (e[r[5]] = r[6]);
  return e;
}
function cleanValue(t) {
  return String(t).replace(/\\\//g, "/").replace(/<[^>]*>/g, "").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, "&").trim();
}
function aplayerHtml(t, e, n, r, a) {
  return '<div class="aplayer fc-aplayer" data-name="' + esc(t) + '" data-artist="' + esc(e) + '" data-url="' + esc(n) + '" data-cover="' + esc(r) + '" data-lrc="' + esc(a) + '"></div>';
}
function isUrl(t) {
  return /^(?:https?:)?\/\//i.test(t) || /^\//.test(t);
}
function mediaParse(t) {
  return String(t).split(/(<pre\b[\s\S]*?<\/pre>|<code\b[\s\S]*?<\/code>)/i).map(function(t2) {
    return /^<(?:pre|code)\b/i.test(t2) ? t2 : mediaParseSegment(t2);
  }).join("");
}
function mediaParseSegment(t) {
  let e = String(t);
  return -1 === e.indexOf("[") || (e = e.replace(/\[Music\s*(\{[\s\S]*?\})\s*\/\]/gi, function(t2, e2) {
    try {
      const n = JSON.parse(cleanValue(e2)), r = n.url ? cleanValue(n.url) : "";
      return r ? aplayerHtml(n.name || n.title || "", n.artist || n.author || "", r, n.pic || "", n.lrc || "") : t2;
    } catch (e3) {
      return t2;
    }
  }), e = e.replace(/\[Music\s*\]\s*([^\[\]\s]+)\s*\[\/Music\]/gi, function(t2, e2) {
    const n = cleanValue(e2);
    return /^https?:\/\//i.test(n) ? '<div class="aplayer fc-aplayer fc-aplayer-api" data-api="' + esc(n) + '"></div>' : t2;
  }), e = e.replace(/\[Music[^\]]*api="([^"]+)"[^\]]*\/\]/gi, function(t2, e2) {
    const n = cleanValue(e2);
    return /^https?:\/\//i.test(n) ? '<div class="aplayer fc-aplayer fc-aplayer-api" data-api="' + esc(n) + '"></div>' : t2;
  }), e = e.replace(/\[Music([^\]]*)\]/gi, function(t2, e2) {
    const n = parseAtts(e2), r = n.url ? cleanValue(n.url) : "";
    return r ? aplayerHtml(n.title ? cleanValue(n.title) : "", n.author ? cleanValue(n.author) : "", r, n.pic ? cleanValue(n.pic) : "", n.lrc ? cleanValue(n.lrc) : "") : t2;
  }), e = e.replace(/\[(?:play|video)\]([\s\S]*?)\[\/(?:play|video)\]/gi, function(t2, e2) {
    const n = e2.replace(/<br\s*\/?>/gi, "\n"), r = [], a = [];
    if (n.split(/\s*\n\s*/).forEach(function(t3) {
      if (!(t3 = cleanValue(t3.replace(/｜/g, "|")))) return;
      let e3 = "", n2 = t3;
      if (-1 !== t3.indexOf("|")) {
        const r2 = t3.indexOf("|"), a2 = t3.slice(0, r2).trim(), i2 = t3.slice(r2 + 1).trim();
        isUrl(i2) ? (n2 = i2, e3 = a2) : isUrl(a2) && (n2 = a2, e3 = i2);
      }
      if (isUrl(n2)) {
        const t4 = biliBvidFromUrl(n2);
        t4 && (n2 = "/tools/mpd?bvid=" + encodeURIComponent(t4)), r.push(n2), a.push(e3);
      }
    }), !r.length) return t2;
    const i = r.map(function(t3) {
      return esc(t3);
    }).join("&#10;");
    if (1 === r.length) return '<div class="play-player-wrapper"><div class="fc-video" data-url="' + esc(r[0]) + '" data-urls="' + i + '"></div></div>';
    let o = '<div class="play-container"><div class="play-player-wrapper"><div class="fc-video" data-url="' + esc(r[0]) + '" data-urls="' + i + '"></div></div><div class="video-tabs">';
    return r.forEach(function(t3, e3) {
      const n2 = a[e3] || String(e3 + 1);
      o += '<span class="video-tab' + (0 === e3 ? " active" : "") + '" data-url="' + esc(t3) + '" title="' + esc(n2) + '">' + esc(n2) + "</span>";
    }), o + "</div></div>";
  }), e = e.replace(/\[Video([^\]]*)\]/gi, function(t2, e2) {
    const n = parseAtts(e2);
    let r = n.url ? cleanValue(n.url) : "";
    if (!r) return t2;
    const a = biliBvidFromUrl(r);
    a && (r = "/tools/mpd?bvid=" + encodeURIComponent(a));
    const i = n.pic ? cleanValue(n.pic) : "";
    return '<div class="play-player-wrapper"><div class="fc-video" data-url="' + esc(r) + '"' + (i ? ' data-pic="' + esc(i) + '"' : "") + "></div></div>";
  }), e = e.replace(/\[\/?Meting\]/gi, "")), e;
}
function extractDivBlock(t, e) {
  const n = t.indexOf(e);
  if (n < 0) return "";
  let r = 0, a = n;
  for (; a < t.length; ) {
    const e2 = t.indexOf("<div", a), i = t.indexOf("</div>", a);
    if (-1 === i) break;
    if (-1 !== e2 && e2 < i) r++, a = e2 + 4;
    else if (r--, a = i + 6, 0 === r) return t.slice(n, a);
  }
  return "";
}
function extractPlayers(t) {
  const e = ['<div class="aplayer', '<div class="play-container', '<div class="play-player-wrapper', '<div class="fc-video'];
  let n = "", r = String(t);
  for (; ; ) {
    let t2 = "";
    for (let n2 = 0; n2 < e.length; n2++) {
      const a = extractDivBlock(r, e[n2]);
      if (a) {
        t2 = a;
        break;
      }
    }
    if (!t2) break;
    n += t2 + "\n", r = r.split(t2).join("");
  }
  return [n, r];
}
function linkBlank(t) {
  return -1 === String(t).indexOf("<a") ? t : String(t).replace(/<a\s([^>]*)>/gi, function(t2, e) {
    return /target=/i.test(e) || /\bhref\s*=\s*["']#/i.test(e) ? t2 : "<a " + e + ' target="_blank" rel="noopener noreferrer nofollow">';
  });
}
function momentText(t, e) {
  let n = String(t);
  n = n.replace(/<table\b[\s\S]*?<\/table\s*>/gi, ""), n = n.replace(/<(script|style|iframe|object|embed|video|audio)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ""), n = n.replace(/<(script|style|iframe|object|embed|video|audio|input|button|form)\b[^>]*\/?>/gi, "");
  const r = e ? "p|div|h[1-6]|li|blockquote|section|article" : "p|div|h[1-6]|li|blockquote|pre|section|article";
  n = n.replace(new RegExp("</(?:" + r + ")>", "gi"), "<br>");
  const a = ["b", "strong", "i", "em", "u", "s", "del", "strike", "code", "mark", "span", "a", "sub", "sup", "small", "br", "pre"];
  return n = n.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g, function(t2, e2) {
    return -1 !== a.indexOf(e2.toLowerCase()) ? t2 : "";
  }), n = linkBlank(n.trim()), n = n.replace(/^(?:\s*<br>\s*)+/, "").replace(/(?:\s*<br>\s*)+$/, ""), n;
}
function images(t, e) {
  const n = [], r = /<img[^>]*\ssrc="([^"]*)"[^>]*>/gi;
  let a;
  for (; null !== (a = r.exec(String(t))) && (n.push(a[1]), !(e && n.length >= e)); ) ;
  return n;
}
function approvedComments(t) {
  return state.comments.filter(function(e) {
    return e.cid === t && "approved" === e.status;
  }).sort(function(t2, e) {
    return t2.created - e.created;
  });
}
function commentsHtml(t, e, n, r) {
  const a = approvedComments(t), i = null == r ? a : a.slice(-r);
  if (!i.length) return "";
  const o = {};
  i.forEach(function(t2) {
    if (t2.parent) {
      const e2 = state.comments.find(function(e3) {
        return e3.coid === t2.parent;
      });
      e2 && (o[t2.coid] = e2.author);
    }
  });
  let s = '<ul class="fc-comments">';
  return i.forEach(function(t2) {
    const e2 = esc(t2.author);
    let n2 = e2;
    t2.url && /^https?:\/\//i.test(t2.url) && (n2 = '<a href="' + esc(t2.url) + '" target="_blank" rel="noopener noreferrer nofollow">' + e2 + "</a>");
    let r2 = "";
    if (t2.parent) {
      const e3 = state.comments.find(function(e4) {
        return e4.coid === t2.parent;
      });
      e3 && (r2 = '&nbsp;\u56DE\u590D <span class="fc-comment-name">' + esc(e3.author) + "</span>");
    }
    s += '<li data-coid="' + t2.coid + '" data-author="' + esc(t2.author) + '" title="\u56DE\u590D"><div class="fc-comment-body"><span class="fc-comment-name">' + n2 + "</span>" + r2 + '&nbsp;\uFF1A<span class="fc-comment-text">' + commentText(t2.text) + "</span></div></li>";
  }), s += "</ul>", n > i.length && (s += '<a class="fc-comments-more" href="' + esc(e) + '#comments">\u67E5\u770B\u66F4\u591A\u8BC4\u8BBA</a>'), s;
}
function commentForm(t, e, n) {
  if (!t.commentsOpen) return '<div class="fc-inline-form fc-inline-closed">\u8BC4\u8BBA\u5DF2\u5173\u95ED</div>';
  const r = e.me, a = !!r, i = a || !(!e.author || !e.mail), o = hmac("c:" + t.cid), s = a ? r.mail ? mailAvatar(r.mail) : ownerAvatar() : i ? mailAvatar(e.mail) : "";
  let l = '<form class="fc-inline-form" hidden method="post" data-cid="' + t.cid + '" data-permalink="/post/' + t.cid + '/" data-url="/comments-ajax.php" data-has-info="' + (i ? "1" : "0") + '"' + (a ? ' data-owner="1"' : "") + (n ? ' data-listall="1"' : "") + ">";
  return l += '<input type="hidden" name="_" value="' + o + '">', l += '<input type="hidden" name="parent" value="">', l += '<p class="fc-reply-bar" hidden></p>', l += '<input type="hidden" name="author" value="' + esc(a ? r.nickname || r.username : e.author) + '">', l += '<input type="hidden" name="mail" value="' + esc(a ? r.mail || "" : e.mail) + '">', l += '<input type="hidden" name="url" value="' + esc(a ? "" : e.url) + '">', l += '<div class="fc-inline-row">', s && (l += '<img class="fc-inline-avatar" src="' + esc(s) + '" alt="">'), l += '<textarea class="fc-inline-input" name="text" rows="1" placeholder="' + esc(a ? "\u4EE5 " + (r.nickname || r.username) + " \u8EAB\u4EFD\u8BC4\u8BBA" : "\u8BC4\u8BBA") + '"></textarea>', l += '<button type="button" class="owo-trigger" aria-label="\u63D2\u5165\u8868\u60C5" title="\u63D2\u5165\u8868\u60C5" data-owo="/OwO.json"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5s1.2 1.8 3.5 1.8 3.5-1.8 3.5-1.8" /><line x1="9" y1="9.5" x2="9.01" y2="9.5" /><line x1="15" y1="9.5" x2="15.01" y2="9.5" /></svg></button>', l += '<button type="button" class="fc-inline-send">\u53D1\u9001</button>', l += "</div>", l += '<div class="owo-box" hidden></div>', l += "</form>", l;
}
function cardHtml(t, e, n) {
  const r = markdownToHtml(mediaParse(t.text));
  let a, i = "";
  if (e) a = owoReplace(linkBlank(r));
  else {
    const t2 = extractPlayers(r);
    i = t2[0].replace(/<div class="video-tabs">[\s\S]*?<\/div>/g, ""), a = owoReplace(momentText(t2[1], true));
  }
  const o = Number(state.likes[String(t.cid)] || 0), s = approvedComments(t.cid).length, l = "/post/" + t.cid + "/", c = state.users.find(function(e2) {
    return Number(e2.uid) === Number(t.uid);
  }), d = c && (c.nickname || c.username) || t.author || opt("nickname", "\u5C0F\u7FBD"), u = "/author/" + encodeURIComponent(d), p = c && c.mail ? mailAvatar(c.mail) : siteMailAvatar(), m = t.location || "";
  let f = '<article class="fc-card" data-cid="' + t.cid + '">';
  if (f += '<div class="fc-card-side"><div class="fc-card-avatar"><a href="' + esc(u) + '" title="' + esc(d) + '"><img src="' + esc(p) + '" alt="' + esc(d) + '" loading="lazy"></a></div>', e && (f += '<a class="fc-back-float" href="/" title="\u8FD4\u56DE" aria-label="\u8FD4\u56DE"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg></a>'), f += "</div>", f += '<div class="fc-card-body">', f += '<div class="fc-card-head">', f += '<div class="fc-card-name"><p><a href="' + esc(u) + '">' + esc(d) + "</a></p></div>", f += e ? '<div class="fc-text fc-detail-text">' + a + "</div>" : '<div class="fc-text fc-fold">' + a + "</div>", e || (f += '<a class="fc-fulltext" href="' + l + '" hidden>\u5168\u6587</a>'), f += "</div>", e || (f += i), !e) {
    const t2 = images(r), e2 = t2.slice(0, 9), n2 = t2.length - e2.length;
    e2.length && (f += '<div class="fc-gallery"' + (n2 > 0 ? ' data-images="' + esc(JSON.stringify(t2)) + '"' : "") + ">", e2.forEach(function(t3, e3) {
      f += '<div class="fc-photo"><img src="' + esc(t3) + '" alt="" loading="lazy">', 8 === e3 && n2 > 0 && (f += '<span class="fc-photo-more">+' + n2 + "</span>"), f += "</div>";
    }), f += "</div>");
  }
  return m && (f += '<div class="fc-location"><a>' + esc(m) + "</a></div>"), f += '<div class="fc-card-footer">', f += '<div class="fc-card-time"><a href="' + l + '"><span data-time="' + t.created + '">' + fmtDate(t.created) + "</span></a></div>", f += '<div class="fc-card-actions">', f += '<div class="fc-action-capsule">', f += '<button class="pill-btn like-btn" type="button" data-cid="' + t.cid + '" data-url="/like.php" aria-label="\u8D5E"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg><span class="pill-text">\u8D5E</span></button><p></p>', f += '<button class="pill-btn comment-btn" type="button" data-cid="' + t.cid + '" aria-label="\u8BC4\u8BBA"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg><span class="pill-text">\u8BC4\u8BBA</span></button>', f += "</div>", f += '<div class="fc-action-dots" title="\u8D5E\u3001\u8BC4\u8BBA"><p class="fc-action-icon"></p><p></p></div>', f += "</div></div>", f += '<div class="fc-panel"' + (e ? ' id="comments"' : "") + (o > 0 || s > 0 ? "" : " hidden") + ">", f += '<div class="fc-likes"' + (o <= 0 ? " hidden" : "") + '><div class="fc-likes-icon"><svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></div><ul class="fc-likes-list"><li><span class="like-count">' + o + "</span>&nbsp;\u4EBA\u70B9\u8D5E</li></ul></div>", f += '<div class="fc-inline-list">' + commentsHtml(t.cid, l, s, e ? null : Math.max(1, Number(opt("inlineComments", 5)) || 5)) + "</div>", f += commentForm(t, n, e), f += "</div>", f += "</div></article>", f;
}
function coverHtml(t) {
  const e = opt("cover", ""), n = opt("coverType", "auto"), r = "video" === n || "image" !== n && /\.(mp4|webm|ogv|mov|m4v)$/i.test(e);
  let a = '<div class="fc-header"><div class="fc-topbar" id="fc-topbar"><div class="fc-topbar-left">';
  a += '<a class="topbar-icon" href="/admin" title="\u540E\u53F0\u7BA1\u7406"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg></a>';
  const i = bgmSongs();
  i.length && (a += '<div class="fc-music" id="fc-music" data-songs="' + esc(JSON.stringify(i)) + '"><button class="topbar-icon" id="fc-music-toggle" type="button" aria-label="\u64AD\u653E/\u6682\u505C"><svg class="icon-play" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M7 4.5v15l13-7.5z" /></svg><svg class="icon-pause" viewBox="0 0 24 24" fill="currentColor" stroke="none"><rect x="6" y="4" width="4.5" height="16" rx="1" /><rect x="13.5" y="4" width="4.5" height="16" rx="1" /></svg></button><div class="fc-music-info" id="fc-music-info" hidden><span class="fc-music-eq"><i></i><i></i><i></i><i></i></span><span class="fc-music-name" id="fc-music-name"></span></div><button class="topbar-icon" id="fc-music-next" type="button" aria-label="\u6362\u4E00\u9996"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></svg></button><audio id="fc-bgm" preload="none"></audio></div>'), a += '</div><div class="fc-topbar-right">', friendList().length && (a += '<button class="topbar-icon" id="fc-flink-open" type="button" aria-label="\u53CB\u60C5\u94FE\u63A5"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg></button>'), a += "</div></div>", a += r ? '<div class="fc-cover"><video class="fc-cover-video" src="' + esc(e) + '" muted autoplay loop playsinline></video></div>' : e ? `<div class="fc-cover" style="background-image:url('` + esc(e) + `')"></div>` : '<div class="fc-cover fc-cover-gradient"></div>', a += "</div>";
  const o = opt("nickname", opt("title", "FriendCircle")), s = avatarSourcePair(), l = t ? loginAvatar() : ownerAvatar();
  a += '<div class="fc-profile"><div class="fc-profile-row" data-default-name="' + esc(o) + '" data-default-avatar="' + esc(l) + '" data-avatar-pre="' + esc(s[0]) + '" data-avatar-suf="' + esc(s[1]) + '"><h4>' + esc(o) + '</h4><a href="/admin"><img src="' + esc(l) + '" alt="' + esc(o) + '"></a></div>';
  const c = opt("signature", "");
  return c && (a += '<div class="fc-signature"><p>' + esc(c) + "</p></div>"), a += "</div>", a;
}
function counterBar() {
  if ("1" !== opt("counterEnabled", "0")) return "";
  const t = counterStats(), e = opt("counterPosition", "bottom-right").replace(/[^a-z-]/g, ""), n = Number(opt("counterRefresh", 0)) || 0;
  return '<div class="fc-vc-bar fc-vc-' + e + '" id="fc-vc-counter"' + (n > 0 ? ' data-refresh="' + n + '" data-endpoint="/?counter_stats=json"' : "") + '><span class="fc-vc-dot"></span><div class="fc-vc-item"><span class="fc-vc-label">\u4ECA\u65E5\u8BBF\u95EE</span><span class="fc-vc-number" data-key="today" data-value="' + t.today + '"></span></div><div class="fc-vc-item"><span class="fc-vc-label">\u6628\u65E5\u8BBF\u95EE</span><span class="fc-vc-number" data-key="yesterday" data-value="' + t.yesterday + '"></span></div><div class="fc-vc-item"><span class="fc-vc-label">\u603B\u8BBF\u95EE</span><span class="fc-vc-number" data-key="total" data-value="' + t.total + '"></span></div><div class="fc-vc-pop" aria-hidden="true"><div class="fc-vc-pop-row"><span class="fc-vc-label">\u8FD1 7 \u5929</span><span class="fc-vc-number" data-key="week" data-value="' + t.week + '"></span></div><div class="fc-vc-pop-row"><span class="fc-vc-label">\u8FD1 30 \u5929</span><span class="fc-vc-number" data-key="month" data-value="' + t.month + '"></span></div></div></div>';
}
function flinkModal() {
  const t = friendList();
  if (!t.length) return "";
  let e = '<div class="fc-flink-modal" id="fc-flink-modal" hidden><div class="fc-flink-card"><div class="fc-flink-head"><span class="fc-flink-title">\u8054\u7CFB\u4EBA</span><button class="fc-flink-close" type="button" aria-label="\u5173\u95ED"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg></button></div><div class="fc-flink-list">';
  return t.forEach(function(t2) {
    e += '<a class="fc-flink-item" href="' + esc(t2.url) + '" target="_blank" rel="noopener noreferrer nofollow"><img class="fc-flink-avatar" src="' + esc(t2.avatar || "data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2064%2064%22%3E%3Ccircle%20cx%3D%2232%22%20cy%3D%2232%22%20r%3D%2232%22%20fill%3D%22%23e8edf7%22%2F%3E%3Ccircle%20cx%3D%2232%22%20cy%3D%2225%22%20r%3D%2211%22%20fill%3D%22%23a9b8d4%22%2F%3E%3Cpath%20d%3D%22M12%2060c2-13%2010-20%2020-20s18%207%2020%2020z%22%20fill%3D%22%23a9b8d4%22%2F%3E%3C%2Fsvg%3E") + `" alt="" loading="lazy" onerror="this.onerror=null;this.src='data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2064%2064%22%3E%3Ccircle%20cx%3D%2232%22%20cy%3D%2232%22%20r%3D%2232%22%20fill%3D%22%23e8edf7%22%2F%3E%3Ccircle%20cx%3D%2232%22%20cy%3D%2225%22%20r%3D%2211%22%20fill%3D%22%23a9b8d4%22%2F%3E%3Cpath%20d%3D%22M12%2060c2-13%2010-20%2020-20s18%207%2020%2020z%22%20fill%3D%22%23a9b8d4%22%2F%3E%3C%2Fsvg%3E';"><span class="fc-flink-name">` + esc(t2.name) + "</span></a>";
  }), e += '</div><p class="fc-flink-count">\u5171 ' + t.length + " \u4E2A\u670B\u53CB</p></div></div>", e;
}
function shell(t) {
  return '<!DOCTYPE html>\n<html lang="zh-CN" data-prismjs-copy="\u590D\u5236" data-prismjs-copy-success="\u5DF2\u590D\u5236" data-prismjs-copy-error="Press Ctrl+C to copy">\n<head>\n<meta charset="UTF-8">\n<meta name="referrer" content="same-origin">\n<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">\n<title>' + esc(t.archiveTitle ? t.archiveTitle + " - " + opt("title", "FriendCircle") : opt("title", "FriendCircle")) + '</title>\n<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2064%2064%22%3E%3Crect%20width%3D%2264%22%20height%3D%2264%22%20rx%3D%2216%22%20fill%3D%22%234f6ef7%22%2F%3E%3Ctext%20x%3D%2232%22%20y%3D%2241%22%20font-family%3D%22Arial%2CHelvetica%2Csans-serif%22%20font-size%3D%2226%22%20font-weight%3D%22700%22%20fill%3D%22%23ffffff%22%20text-anchor%3D%22middle%22%3EFC%3C%2Ftext%3E%3C%2Fsvg%3E">\n<link rel="stylesheet" href="https://registry.npmmirror.com/aplayer/1.10.1/files/dist/APlayer.min.css">\n<script>(function(){var mode=' + JSON.stringify(opt("darkMode", "auto")) + ';try{var saved=localStorage.getItem("fc-theme-mode");var dark;if(mode==="dark"){dark=true;}else if(mode==="light"){dark=false;}else{dark=saved?saved==="dark":(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches);}if(dark)document.documentElement.setAttribute("data-theme","dark");}catch(e){}})();</script>\n<link rel="stylesheet" href="/style.min.css">\n<style>.fc-text p{margin:.45em 0}.fc-text>:first-child{margin-top:0}.fc-text>:last-child{margin-bottom:0}.fc-text h1,.fc-text h2,.fc-text h3,.fc-text h4,.fc-text h5,.fc-text h6{font-weight:600;line-height:1.4;margin:1em 0 .45em}.fc-text h1{font-size:1.4em}.fc-text h2{font-size:1.25em}.fc-text h3{font-size:1.12em}.fc-text h4{font-size:1.02em}.fc-text h5{font-size:.96em}.fc-text h6{font-size:.9em;color:var(--texths)}.fc-text ul,.fc-text ol{padding-left:1.45em;margin:.4em 0}.fc-text li{margin:.18em 0}.fc-text blockquote{margin:.6em 0;padding:.5em .9em;border-left:3px solid var(--theme);background:var(--fgxys);color:var(--texths);border-radius:0 6px 6px 0}.fc-text blockquote p{margin:.2em 0}.fc-text code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.9em;background:var(--fgxys);padding:1px 5px;border-radius:4px}.fc-text pre{margin:.6em 0;padding:12px 14px;background:var(--fgxys);border-radius:8px;overflow:auto;line-height:1.6}.fc-text pre code{background:none;padding:0;font-size:12.5px;border-radius:0}.fc-table-wrap{margin:.6em 0;overflow-x:auto}.fc-text table{border-collapse:collapse;width:100%;font-size:13.5px}.fc-text th,.fc-text td{border:1px solid rgba(127,127,127,.35);padding:6px 10px;text-align:left}.fc-text th{background:var(--fgxys);font-weight:600}.fc-text hr{border:0;border-top:1px solid rgba(127,127,127,.35);margin:16px 0}.fc-text img{max-width:100%;height:auto;border-radius:6px}.fc-text a:hover{text-decoration:underline}.fc-text .fc-task{list-style:none;margin-left:-1.2em}.fc-text .fc-task input{margin-right:6px;vertical-align:-1px}.fc-text del{opacity:.75}.fc-footnotes{margin-top:1.2em;padding-top:.8em;border-top:1px dashed rgba(127,127,127,.35);font-size:.88em;color:var(--texths)}.fc-footnotes h4{font-size:.95em;margin:0 0 .4em}.fc-footnotes ol{padding-left:1.4em;margin:0}.fc-footnotes li{margin:.25em 0}.fc-fn-ref{font-size:.75em;line-height:0;vertical-align:super}.fc-fn-ref a{text-decoration:none}.fc-fn-back{text-decoration:none;margin-left:4px}</style>\n<link rel="stylesheet" href="https://registry.npmmirror.com/prismjs/1.29.0/files/plugins/line-numbers/prism-line-numbers.min.css">\n<script src="https://registry.npmmirror.com/prismjs/1.29.0/files/components/prism-core.min.js"></script>\n<script src="https://registry.npmmirror.com/prismjs/1.29.0/files/plugins/autoloader/prism-autoloader.min.js"></script>\n<script>Prism.plugins.autoloader.languages_path = "https://registry.npmmirror.com/prismjs/1.29.0/files/components/";</script>\n<script src="https://registry.npmmirror.com/prismjs/1.29.0/files/plugins/line-numbers/prism-line-numbers.min.js"></script>\n<script src="https://registry.npmmirror.com/prismjs/1.29.0/files/plugins/toolbar/prism-toolbar.min.js"></script>\n<script src="https://registry.npmmirror.com/prismjs/1.29.0/files/plugins/copy-to-clipboard/prism-copy-to-clipboard.min.js"></script>\n</head>\n<body>\n<div class="centent">\n<main class="fc-page">\n' + coverHtml(!!t.admin) + (t.body || "") + "</main>\n</div>\n" + counterBar() + '<div class="fc-float"><button class="fc-float-btn" id="fc-backtop" type="button" aria-label="\u8FD4\u56DE\u9876\u90E8" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15" /></svg></button>' + (t.admin ? '<a class="fc-float-btn" id="fc-float-publish" href="/admin/new" aria-label="\u53D1\u5E03\u52A8\u6001" title="\u53D1\u5E03\u52A8\u6001" style="color:inherit;text-decoration:none;display:flex;align-items:center;justify-content:center"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z" /></svg></a>' : "") + '<button class="fc-float-btn" id="fc-search-open" type="button" aria-label="\u641C\u7D22"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.5" y2="16.5" /></svg></button><button class="fc-float-btn" id="fc-theme-toggle" type="button" aria-label="\u5207\u6362\u6697\u8272\u6A21\u5F0F"><svg class="icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg><svg class="icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" /></svg></button>' + (t.admin ? "" : '<button class="fc-float-btn" id="fc-forget" type="button" aria-label="\u6E05\u9664\u4F60\u7684\u4E2A\u4EBA\u4FE1\u606F" title="\u6E05\u9664\u4F60\u7684\u4E2A\u4EBA\u4FE1\u606F" data-forget-url="/forget.php" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="8.5" cy="7" r="4" /><line x1="18" y1="8" x2="23" y2="13" /><line x1="23" y1="8" x2="18" y2="13" /></svg></button>') + "</div>\n" + flinkModal() + '<div class="fc-search-modal" id="fc-search-modal"><form class="fc-search-bar" method="get" action="/"><svg class="fc-search-bar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg><input class="fc-search-input" type="text" name="s" placeholder="\u641C\u7D22\u52A8\u6001..." autocomplete="off" maxlength="100"><button class="fc-search-close" type="button" aria-label="\u5173\u95ED">&times;</button></form></div>\n<script>window.fcPjaxEnabled = true;</script>\n<script>window.fcVideoAuto = true;</script>\n<script src="https://registry.npmmirror.com/aplayer/1.10.1/files/dist/APlayer.min.js"></script>\n<script src="https://registry.npmmirror.com/artplayer/5.2.3/files/dist/artplayer.js"></script>\n<script src="https://registry.npmmirror.com/blueimp-md5/2.19.0/files/js/md5.min.js"></script>\n<script src="/app.min.js?v=' + APP_VER() + '"></script>\n</body>\n</html>';
}
function requestCtx(t) {
  const e = parseCookies(t), n = currentUser(t);
  return { author: e.__typecho_remember_author || "", mail: e.__typecho_remember_mail || "", url: e.__typecho_remember_url || "", isAdmin: !!n, me: n };
}
function listBody(t, e, n, r, a, i, o, s) {
  let l = "";
  a || (l += '<div class="fc-detail-bar fc-archive-bar"><a class="fc-detail-back" href="/"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg>\u4E3B\u9875</a><span class="fc-detail-title">' + esc(r) + "</span></div>"), l += '<div class="fc-list" id="fc-list">', t.forEach(function(t2) {
    l += cardHtml(t2, false, o);
  }), l += "</div>", t.length || (l += '<div class="fc-empty">\u8FD8\u6CA1\u6709\u52A8\u6001\uFF0C\u5FEB\u53BB\u53D1\u5E03\u7B2C\u4E00\u6761\u5427</div>');
  let c = "";
  return e < n && (new URLSearchParams(i || "").set("page", String(e + 1)), c = s + "?page=" + (e + 1) + (i ? "&" + i : "")), l += '<div class="footer"><span class="footer-text" id="fc-loadmore" data-next="' + esc(c) + '">' + (c ? "\u52A0\u8F7D\u66F4\u591A.." : "\u6CA1\u6709\u66F4\u591A\u4E86") + "</span></div>", l;
}
function counterStats() {
  const t = bjDateKey(0), e = bjDateKey(1), n = function(t2) {
    let e2 = 0;
    for (let n2 = 0; n2 < t2; n2++) {
      const t3 = bjDateKey(n2), r = state.visits[t3];
      r && (e2 += Object.keys(r).length);
    }
    return e2;
  };
  return { today: Object.keys(state.visits[t] || {}).length, yesterday: Object.keys(state.visits[e] || {}).length, week: n(7), month: n(30), total: Number(state.counterTotal || 0) };
}
function recordVisit(t) {
  const e = String(t.headers["user-agent"] || "");
  if (/bot|spider|crawler|slurp|bingpreview|headless/i.test(e)) return;
  const n = String(t.headers["x-forwarded-for"] || "").split(",")[0].trim() || t.socket && t.socket.remoteAddress || "", r = crypto.createHash("sha1").update(n + "|" + e).digest("hex"), a = bjDateKey(0);
  state.visits[a] || (state.visits[a] = {}), state.visits[a][r] || (state.visits[a][r] = Math.floor(Date.now() / 1e3), state.counterTotal = Number(state.counterTotal || 0) + 1, saveState());
  const i = bjDateKey(90);
  Object.keys(state.visits).forEach(function(t2) {
    t2 < i && delete state.visits[t2];
  });
}
function send(t, e, n, r) {
  const a = Object.assign({ "Content-Type": "text/plain; charset=utf-8" }, r || {});
  t.writeHead(e, a), t.end(n);
}
function htmlSend(t, e, n) {
  send(t, n || 200, e, { "Content-Type": "text/html; charset=utf-8" });
}
function jsonSend(t, e, n) {
  let r = 200, a = e, i = n;
  "number" == typeof e && (r = e, a = n, i = void 0), send(t, r, JSON.stringify(a), Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, i || {}));
}
function redirect(t, e, n) {
  const r = { Location: e };
  n && (r["Set-Cookie"] = n), send(t, 303, "", r);
}
function parseCookies(t) {
  const e = {};
  return (t.headers.cookie || "").split(";").forEach(function(t2) {
    const n = t2.indexOf("=");
    if (n < 0) return;
    const r = t2.slice(0, n).trim();
    let a = t2.slice(n + 1).trim();
    try {
      a = decodeURIComponent(a);
    } catch (t3) {
    }
    e[r] = a;
  }), e;
}
function readBody(t) {
  return new Promise(function(e) {
    let n = "";
    t.on("data", function(t2) {
      n += t2, n.length > 1e6 && (n = n.slice(0, 1e6));
    }), t.on("end", function() {
      e(new URLSearchParams(n));
    });
  });
}
function findUser(t) {
  return state.users.find(function(e) {
    return Number(e.uid) === Number(t);
  }) || null;
}
function findUserByLogin(t) {
  const e = String(t || "").trim().toLowerCase();
  return e && (state.users.find(function(t2) {
    return String(t2.username).toLowerCase() === e;
  }) || state.users.find(function(t2) {
    return String(t2.mail || "").trim().toLowerCase() === e;
  })) || null;
}
function findUserByMail(t) {
  const e = String(t || "").trim().toLowerCase();
  return e && state.users.find(function(t2) {
    return String(t2.mail || "").trim().toLowerCase() === e;
  }) || null;
}
function isSuper(t) {
  return !(!t || "admin" !== t.role);
}
function currentUser(t) {
  const e = parseCookies(t).fc_admin;
  if (!e) return null;
  if (safeEqual(e, hmac("admin"))) return state.users.find(function(t2) {
    return "admin" === t2.role;
  }) || null;
  const n = e.indexOf(".");
  if (n <= 0) return null;
  const r = Number(e.slice(0, n));
  return r && safeEqual(e.slice(n + 1), hmac("admin:" + r)) ? findUser(r) : null;
}
function isAdmin(t) {
  return !!currentUser(t);
}
function adminCookie(t, e) {
  return "fc_admin=" + t + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + e;
}
function sessionCookie(t, e) {
  return adminCookie(t.uid + "." + hmac("admin:" + t.uid), e);
}
function canManagePost(t, e) {
  return !!t && !!e && (isSuper(t) || Number(e.uid) === Number(t.uid));
}
function commentBack(t) {
  const e = /^\/admin\/comments(?:\?([^#]*))?$/.exec(String(t || ""));
  if (!e) return "/admin/comments";
  const n = new URLSearchParams(e[1] || ""), r = [], a = n.get("status");
  "approved" !== a && "pending" !== a || r.push("status=" + a);
  const i = Math.floor(Number(n.get("page") || 0));
  return i > 1 && r.push("page=" + i), "/admin/comments" + (r.length ? "?" + r.join("&") : "");
}
function validUsername(t) {
  return /^[A-Za-z0-9_\u4e00-\u9fa5]{2,20}$/.test(String(t || ""));
}
function nameTaken(t, e) {
  const n = String(t || "").trim().toLowerCase();
  return !!n && state.users.some(function(t2) {
    return !(null != e && Number(t2.uid) === Number(e) || String(t2.username).toLowerCase() !== n && String(t2.nickname || "").toLowerCase() !== n);
  });
}
function csrf() {
  return hmac("csrf");
}
function csrfInput() {
  return '<input type="hidden" name="csrf" value="' + csrf() + '">';
}
function mailTaken(t, e) {
  const n = String(t || "").trim().toLowerCase();
  return !!n && state.users.some(function(t2) {
    return (null == e || Number(t2.uid) !== Number(e)) && String(t2.mail || "").trim().toLowerCase() === n;
  });
}
function serveStatic(t, e, n) {
  let r = null;
  if ((-1 !== ROOT_FILES.indexOf(n) || 0 === n.indexOf("/assets/") || 0 === n.indexOf("/img/")) && (r = n.slice(1)), !r) return false;
  const a = path.normalize(path.join(PUBLIC, r));
  return 0 !== a.indexOf(PUBLIC) ? (send(e, 403, "Forbidden"), true) : (fs.readFile(a, function(t2, n2) {
    if (t2) return void send(e, 404, "Not Found");
    const r2 = path.extname(a).toLowerCase();
    send(e, 200, n2, { "Content-Type": MIME[r2] || "application/octet-stream", "Cache-Control": "public, max-age=86400" });
  }), true);
}
function adminShell(t, e, n, r, a) {
  return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>' + esc(t) + (n ? "" : "\u767B\u5F55" === t ? " - " + esc(opt("title", "\u670B\u53CB\u5708")) : " - \u540E\u53F0") + '</title><script>(function(){try{var t=localStorage.getItem("fc_admin_theme");if(t!=="light"&&t!=="dark"){t=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";}document.documentElement.setAttribute("data-theme",t);}catch(e){}})();</script><style>*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;min-height:100vh;overflow-x:hidden;color:#111827;font:14px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue","PingFang SC","Microsoft YaHei",sans-serif;background:#f5f7fb;background-image:radial-gradient(900px 420px at 8% -8%,#e7edff 0,transparent 60%),radial-gradient(760px 380px at 100% 0,#f3e9ff 0,transparent 55%)}body.login-page{background-attachment:fixed;background-size:cover;background-position:center;background-repeat:no-repeat}body.login-page.has-bg{background-image:linear-gradient(rgba(245,247,251,.7),rgba(245,247,251,.82)),var(--fc-login-bg)}html[data-theme=dark] body.login-page.has-bg{background-image:linear-gradient(rgba(8,12,18,.78),rgba(8,12,18,.87)),var(--fc-login-bg)}a{color:#4f6ef7;text-decoration:none;transition:color .18s}a:hover{color:#3352e0;text-decoration:none}.wrap{max-width:1040px;margin:0 auto;padding:26px 18px 72px}.top{position:sticky;top:12px;z-index:30;display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-bottom:22px;padding:12px 18px;background:rgba(255,255,255,.86);backdrop-filter:blur(14px);border:1px solid rgba(226,230,238,.9);border-radius:18px;box-shadow:0 10px 30px rgba(17,24,39,.06)}.top h1{display:flex;align-items:center;gap:10px;font-size:17px;letter-spacing:.2px;margin:0}.top h1 img.top-logo{width:28px;height:28px;border-radius:9px;object-fit:contain;box-shadow:0 6px 16px rgba(17,24,39,.16)}.top nav{display:flex;align-items:center;gap:2px;flex-wrap:wrap}.top nav a{padding:6px 11px;border-radius:999px;color:#4b5563;font-size:13px}.top nav a:hover{background:#eef2ff;color:#3352e0;text-decoration:none}.top .who{display:inline-flex;align-items:center;gap:6px;margin:0 4px;padding:4px 10px;border-radius:999px;background:#f1f4ff;color:#3b4a7a;font-size:12.5px;font-weight:600}.top .who em{font-style:normal;padding:1px 6px;border-radius:999px;background:linear-gradient(135deg,#4f6ef7,#8b5cf6);color:#fff;font-size:10.5px;letter-spacing:.3px}.card{background:#fff;border:1px solid #eef0f5;border-radius:18px;padding:22px;box-shadow:0 12px 34px rgba(17,24,39,.06);margin-bottom:18px}.card h2{font-size:16px;margin:0 0 16px}.card-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px}.card-head h2{margin:0}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:11px 10px;border-bottom:1px solid #f0f2f6;vertical-align:middle}tr:last-child td{border-bottom:0}tbody tr{transition:background .15s}tbody tr:hover{background:#fafbff}th{color:#6b7280;font-weight:600;font-size:12px;letter-spacing:.4px;text-transform:uppercase}.table-wrap{max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}label{display:block;margin-bottom:13px;font-size:13px;color:#4b5563;font-weight:500}input[type=text],input[type=password],input[type=email],textarea,select{width:100%;margin-top:6px;padding:10px 12px;border:1px solid #dfe3ea;border-radius:10px;font:inherit;background:#fff;color:#111827;transition:border-color .18s,box-shadow .18s}input:focus,textarea:focus,select:focus{outline:none;border-color:#7c93f8;box-shadow:0 0 0 3px rgba(79,110,247,.14)}textarea{resize:vertical;min-height:110px}.row{display:flex;gap:16px;flex-wrap:wrap}.row>label{flex:1;min-width:220px}.md-editor{margin-top:5px;border:1px solid #dfe3ea;border-radius:12px;background:#fff}.md-editor:focus-within{border-color:#7c93f8;box-shadow:0 0 0 3px rgba(79,110,247,.14)}.md-bar{display:flex;align-items:center;flex-wrap:wrap;gap:2px;padding:5px 6px;background:#f7f8fa;border-bottom:1px solid #e5e7eb;border-radius:7px 7px 0 0}.md-bar button{display:inline-flex;align-items:center;justify-content:center;min-width:28px;height:28px;padding:0 6px;border:0;border-radius:6px;background:transparent;color:#1f2329;cursor:pointer;font:inherit;font-size:12px;line-height:1}.md-bar button:hover{background:#e9ebef}.md-bar button:active{background:#dcdfe4}.md-bar svg{width:16px;height:16px}.md-bar .md-chev{width:10px;height:10px;margin-left:2px}.md-sep{width:1px;height:18px;margin:0 4px;background:#e1e4e8}.md-drop{position:relative;display:inline-flex}.md-menu{display:none;position:absolute;top:32px;left:0;z-index:20;min-width:132px;padding:4px;background:#fff;border:1px solid #e5e7eb;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.12)}.md-menu.open{display:block}.md-menu button{display:flex;justify-content:flex-start;width:100%;height:auto;padding:6px 10px;font-size:13px;border-radius:6px}.md-emoji{display:none;position:absolute;top:32px;right:0;z-index:20;width:340px;max-width:calc(100vw - 16px);max-height:320px;overflow:auto;padding:8px;background:#fff;border:1px solid #e5e7eb;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.12)}.md-emoji.open{display:block}@media (max-width:640px){.md-emoji{position:fixed;left:8px;right:8px;bottom:8px;top:auto;width:auto;max-width:none;max-height:52vh;z-index:60}}.md-owo-tabs{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px}.md-owo-tabs button{height:24px;min-width:0;padding:0 8px;font-size:12px;border-radius:12px;background:#f2f3f5;justify-content:center}.md-owo-tabs button.active{background:#e3edff;color:#3370ff}.md-owo-page{display:none;grid-template-columns:repeat(8,1fr);gap:4px}.md-owo-page.active{display:grid}.md-owo-page button{height:40px;min-width:0;padding:0;justify-content:center}.md-owo-page img{width:32px;height:32px;object-fit:contain;vertical-align:middle}.md-owo-msg{padding:14px 4px;text-align:center;color:#8a8f99;font-size:12px}.md-editor textarea{width:100%;margin:0;padding:12px;border:0;border-radius:0 0 7px 7px;outline:none;resize:vertical;background:transparent;min-height:320px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px}.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:9px 18px;border:0;border-radius:10px;background:linear-gradient(135deg,#4f6ef7,#6d5cff);color:#fff;cursor:pointer;font:inherit;font-weight:600;font-size:13.5px;box-shadow:0 8px 18px rgba(79,110,247,.24);transition:transform .15s,box-shadow .15s,background .15s}.btn:hover{background:linear-gradient(135deg,#4361e8,#5d4bf0);box-shadow:0 10px 22px rgba(79,110,247,.32);text-decoration:none;color:#fff}.btn:active{transform:translateY(1px)}.btn.gray{background:#eef0f5;color:#374151;box-shadow:none}.btn.gray:hover{background:#e3e7ef;color:#111827}.btn.danger{background:linear-gradient(135deg,#f5555f,#e03b45);box-shadow:0 8px 18px rgba(239,68,68,.22)}.btn.danger:hover{background:linear-gradient(135deg,#e9444e,#cf2f39)}.btn.block{width:100%}.msg{padding:11px 14px;border-radius:12px;margin-bottom:16px;font-size:13px;border:1px solid transparent}.msg.err{background:#fef2f2;color:#b91c1c;border-color:#fee2e2}.msg.ok{background:#f0fdf4;color:#15803d;border-color:#dcfce7}.muted{color:#8a90a0;font-size:12px}.login{max-width:420px;margin:7vh auto;padding:28px}.login-brand{text-align:center;margin-bottom:18px}.login-logo{display:block;width:52px;height:52px;margin:0 auto 12px;object-fit:contain}.login-brand h2{margin:0 0 4px;font-size:19px}.login-tabs{display:flex;gap:6px;padding:4px;margin-bottom:18px;background:#f2f4f9;border-radius:12px}.login-tabs button{flex:1;padding:8px 0;border:0;border-radius:9px;background:transparent;color:#6b7280;font:inherit;font-weight:600;cursor:pointer;transition:.18s}.login-tabs button.active{background:#fff;color:#3352e0;box-shadow:0 4px 12px rgba(17,24,39,.08)}.badge{display:inline-flex;align-items:center;padding:3px 10px;border-radius:999px;background:#f1f3f7;color:#6b7280;font-size:12px;font-weight:600}.badge-admin{background:linear-gradient(135deg,#eef2ff,#f5ecff);color:#4f46e5}.kv{display:flex;align-items:center;justify-content:space-between;padding:9px 0;border-bottom:1px dashed #eef0f5;font-size:13px;color:#6b7280}.kv strong{color:#111827;font-weight:600}@media (max-width:640px){.wrap{padding:16px 12px 60px}.top{position:static;padding:12px 14px;border-radius:16px}.card{padding:16px;border-radius:16px}td,th{padding:9px 6px;font-size:12.5px}.top .who{display:none}.table-wrap table{min-width:560px}body.login-page{background-attachment:scroll}}.theme-toggle{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;padding:0;margin-left:6px;border:1px solid #e2e6ee;border-radius:999px;background:#fff;color:#4b5563;cursor:pointer;transition:.18s}.theme-toggle:hover{background:#eef2ff;color:#3352e0}.theme-toggle svg{width:15px;height:15px}.theme-toggle .sun{display:none}html[data-theme=dark]{color-scheme:dark}html[data-theme=dark] body{color:#e6e9ef;background:#0b0f16;background-image:radial-gradient(900px 420px at 8% -8%,#16213f 0,transparent 60%),radial-gradient(760px 380px at 100% 0,#241a3f 0,transparent 55%)}html[data-theme=dark] a{color:#8ba4ff}html[data-theme=dark] a:hover{color:#a9bcff}html[data-theme=dark] .top{background:rgba(22,27,36,.86);border-color:#242b38;box-shadow:0 10px 30px rgba(0,0,0,.35)}html[data-theme=dark] .top nav a{color:#b6bdc9}html[data-theme=dark] .top nav a:hover{background:#1c2432;color:#c7d2ff}html[data-theme=dark] .top .who{background:#1a2230;color:#aab4c6}html[data-theme=dark] .theme-toggle{background:#161e2a;border-color:#2a3342;color:#c3cad6}html[data-theme=dark] .theme-toggle:hover{background:#1e2735;color:#c7d2ff}html[data-theme=dark] .theme-toggle .sun{display:block}html[data-theme=dark] .theme-toggle .moon{display:none}html[data-theme=dark] .card{background:#121822;border-color:#202836;box-shadow:0 12px 34px rgba(0,0,0,.38)}html[data-theme=dark] td,th{border-bottom-color:#1f2632}html[data-theme=dark] tbody tr:hover{background:#161d29}html[data-theme=dark] th{color:#93a0b3}html[data-theme=dark] label{color:#a7b0bf}html[data-theme=dark] input[type=text],html[data-theme=dark] input[type=password],html[data-theme=dark] input[type=email],html[data-theme=dark] textarea,html[data-theme=dark] select{background:#0e141c;border-color:#283040;color:#e6e9ef}html[data-theme=dark] input::placeholder,html[data-theme=dark] textarea::placeholder{color:#5f6b7d}html[data-theme=dark] .md-editor{background:#0e141c;border-color:#283040}html[data-theme=dark] .md-bar{background:#151c26;border-bottom-color:#283040}html[data-theme=dark] .md-bar button{color:#c3cad6}html[data-theme=dark] .md-bar button:hover{background:#1e2735}html[data-theme=dark] .md-bar button:active{background:#26303f}html[data-theme=dark] .md-sep{background:#2a3342}html[data-theme=dark] .md-menu,html[data-theme=dark] .md-emoji{background:#141b25;border-color:#283040;box-shadow:0 12px 30px rgba(0,0,0,.5)}html[data-theme=dark] .md-owo-tabs button{background:#1c2431;color:#b7c0ce}html[data-theme=dark] .md-owo-tabs button.active{background:#233258;color:#a9bcff}html[data-theme=dark] .btn.gray{background:#1c2431;color:#c7ced9}html[data-theme=dark] .btn.gray:hover{background:#25303f;color:#fff}html[data-theme=dark] .msg.err{background:#2a1416;color:#fca5a5;border-color:#3b1d21}html[data-theme=dark] .msg.ok{background:#10231a;color:#86efac;border-color:#173a28}html[data-theme=dark] .muted{color:#8b97a8}html[data-theme=dark] .login-tabs{background:#161e2a}html[data-theme=dark] .login-tabs button{color:#9aa5b5}html[data-theme=dark] .login-tabs button.active{background:#232e40;color:#c7d2ff;box-shadow:0 4px 12px rgba(0,0,0,.3)}html[data-theme=dark] .badge{background:#1c2431;color:#a7b0bf}html[data-theme=dark] .badge-admin{background:linear-gradient(135deg,#1e2749,#2a1f45);color:#a5b4fc}html[data-theme=dark] .kv{border-bottom-color:#1f2632;color:#8b97a8}html[data-theme=dark] .kv strong{color:#e6e9ef}</style></head><body' + (r ? ' class="' + r + '"' : "") + (a ? ' style="' + a + '"' : "") + '><div class="wrap">' + e + '</div><script>(function(){var b=document.getElementById("fcThemeBtn");if(!b)return;b.addEventListener("click",function(){var t=document.documentElement.getAttribute("data-theme")==="dark"?"light":"dark";document.documentElement.setAttribute("data-theme",t);try{localStorage.setItem("fc_admin_theme",t);}catch(e){}});})();</script>' + ajaxFormScript() + "</body></html>";
}
function ajaxFormScript() {
  return '<script>(function(){function showErr(f,msg){var p=f.parentNode,box=p.querySelector(".fc-ajax-msg");if(!box){box=document.createElement("div");box.className="msg err fc-ajax-msg";p.insertBefore(box,f);}var olds=p.querySelectorAll(".msg.err");for(var i=0;i<olds.length;i++){if(olds[i]!==box)olds[i].style.display="none";}box.textContent=msg;box.style.display="";}function bind(id){var f=document.getElementById(id);if(!f||f.getAttribute("data-ajax")==="1")return;f.setAttribute("data-ajax","1"),f.setAttribute("autocomplete","off");try{var nav=performance.getEntriesByType&&performance.getEntriesByType("navigation")[0];if(nav&&nav.type==="reload")f.reset();}catch(x){}f.addEventListener("submit",function(ev){ev.preventDefault();if(f.getAttribute("data-busy")==="1")return;var btn=f.querySelector("button[type=submit]"),oldText=btn?btn.textContent:"";f.setAttribute("data-busy","1");if(btn){btn.disabled=true;btn.textContent="\u5904\u7406\u4E2D...";}function done(err){f.removeAttribute("data-busy");if(btn){btn.disabled=false;btn.textContent=oldText;}if(err){var ps=f.querySelectorAll("input[type=password]");for(var i=0;i<ps.length;i++){ps[i].value="";}showErr(f,err);}}fetch(f.getAttribute("action"),{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(new FormData(f)).toString(),credentials:"same-origin"}).then(function(r){var finalPath=new URL(r.url).pathname,actionPath=new URL(f.getAttribute("action"),location.href).pathname;if(finalPath!==actionPath){window.location.href=r.url;return;}return r.text().then(function(html){var msg="\u63D0\u4EA4\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u586B\u5199\u5185\u5BB9";try{var d=new DOMParser().parseFromString(html,"text/html"),e=d.querySelector(".msg.err");if(e&&e.textContent.trim())msg=e.textContent.trim();}catch(x){}done(msg);});}).catch(function(){done("\u7F51\u7EDC\u9519\u8BEF\uFF0C\u8BF7\u91CD\u8BD5");});});}["fcInstallForm","fcLoginForm","fcRegisterForm","fcResetForm"].forEach(bind);})();</script>';
}
function mailCodeScript(t, e) {
  return "<script>(function(){var f=document.getElementById(" + JSON.stringify(t) + ');if(!f)return;var btn=f.querySelector("[data-send-code]"),msg=f.querySelector("[data-code-msg]"),capImg=f.querySelector("[data-captcha-img]"),capRefresh=f.querySelector("[data-captcha-refresh]"),busy=false,capId="",needCap=!!capImg;if(!btn)return;function tip(t,ok){if(!msg)return;msg.textContent=t||"";msg.style.color=ok?"#15803d":"#b91c1c";}function loadCap(){if(!capImg)return Promise.resolve();capImg.textContent="\u52A0\u8F7D\u4E2D...";return fetch("/admin/captcha",{cache:"no-store"}).then(function(r){return r.json();}).then(function(d){if(d&&d.id){capId=d.id;capImg.innerHTML=d.svg;}else{capId="";tip("\u4EBA\u673A\u9A8C\u8BC1\u52A0\u8F7D\u5931\u8D25\uFF0C\u8BF7\u5237\u65B0\u9875\u9762");}}).catch(function(){capId="";tip("\u4EBA\u673A\u9A8C\u8BC1\u52A0\u8F7D\u5931\u8D25\uFF0C\u8BF7\u5237\u65B0\u9875\u9762");});}loadCap();if(capRefresh)capRefresh.addEventListener("click",function(){loadCap();});btn.addEventListener("click",function(){if(busy)return;var m=f.querySelector("input[name=mail]"),c=f.querySelector("input[name=csrf]"),ci=f.querySelector("input[name=captcha]"),mail=m?m.value.trim():"",cap=ci?ci.value.trim():"";if(!mail){tip("\u8BF7\u5148\u586B\u5199\u90AE\u7BB1");return;}if(needCap&&!capId){tip("\u4EBA\u673A\u9A8C\u8BC1\u672A\u52A0\u8F7D\uFF0C\u8BF7\u70B9\u51FB\u6362\u4E00\u5F20");return;}if(needCap&&!cap){tip("\u8BF7\u586B\u5199\u56FE\u4E2D\u7684\u4EBA\u673A\u9A8C\u8BC1\u7801");if(ci)ci.focus();return;}busy=true;btn.disabled=true;tip("\u6B63\u5728\u53D1\u9001...",true);fetch("/admin/mail-code",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:"scene=' + e + '&mail="+encodeURIComponent(mail)+"&captchaId="+encodeURIComponent(capId)+"&captcha="+encodeURIComponent(cap)+"&csrf="+encodeURIComponent(c?c.value:"")}).then(function(r){return r.json();}).then(function(d){busy=false;if(ci)ci.value="";if(d&&d.ok){tip(d.message||"\u9A8C\u8BC1\u7801\u5DF2\u53D1\u9001",true);var n=60;btn.textContent=n+"s";var t=setInterval(function(){n--;if(n<=0){clearInterval(t);btn.disabled=false;btn.textContent="\u83B7\u53D6\u9A8C\u8BC1\u7801";}else{btn.textContent=n+"s";}},1000);}else{btn.disabled=false;tip(d&&d.error?d.error:"\u53D1\u9001\u5931\u8D25");}capId="";loadCap();}).catch(function(){busy=false;btn.disabled=false;tip("\u7F51\u7EDC\u9519\u8BEF\uFF0C\u8BF7\u91CD\u8BD5");capId="";loadCap();});});})();</script>';
}
function loginPage(t, e, n) {
  const r = "1" === opt("registerEnabled", "0"), a = r && "register" === e, i = mailConfigured(), o = String(opt("loginBg", "") || "").trim(), s = o ? encodeURI(o).replace(/'/g, "%27").replace(/"/g, "%22") : "", l = '<div style="display:flex;gap:8px;margin-top:6px"><input type="text" name="code" inputmode="numeric" placeholder="6 \u4F4D\u90AE\u7BB1\u9A8C\u8BC1\u7801" style="margin-top:0;flex:1" required><button type="button" class="btn gray" data-send-code="register" style="white-space:nowrap;padding:9px 14px">\u83B7\u53D6\u9A8C\u8BC1\u7801</button></div>' + ("1" === opt("captchaEnabled", "0") ? '<div style="display:flex;gap:8px;align-items:center;margin-top:8px"><span data-captcha-img style="display:inline-flex;border-radius:8px;overflow:hidden;line-height:0;min-height:40px;min-width:120px"></span><button type="button" class="btn gray" data-captcha-refresh style="padding:6px 10px;font-size:12px">\u6362\u4E00\u5F20</button></div><input type="text" name="captcha" placeholder="\u8BF7\u8F93\u5165\u56FE\u4E2D 4 \u4F4D\u5B57\u7B26" autocomplete="off" maxlength="8" style="margin-top:8px">' : "") + '<span class="muted" data-code-msg></span>';
  return adminShell("\u767B\u5F55", '<div class="card login"><div class="login-brand"><img class="login-logo" src="data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2064%2064%22%3E%3Crect%20width%3D%2264%22%20height%3D%2264%22%20rx%3D%2216%22%20fill%3D%22%234f6ef7%22%2F%3E%3Ctext%20x%3D%2232%22%20y%3D%2241%22%20font-family%3D%22Arial%2CHelvetica%2Csans-serif%22%20font-size%3D%2226%22%20font-weight%3D%22700%22%20fill%3D%22%23ffffff%22%20text-anchor%3D%22middle%22%3EFC%3C%2Ftext%3E%3C%2Fsvg%3E" alt="Logo"><h2>' + esc(opt("title", "\u670B\u53CB\u5708")) + "</h2></div>" + (t ? '<div class="msg err">' + esc(t) + "</div>" : "") + (n ? '<div class="msg ok">' + esc(n) + "</div>" : "") + (r ? '<div class="login-tabs"><button type="button" data-tab="login" class="' + (a ? "" : "active") + '">\u767B\u5F55</button><button type="button" data-tab="register" class="' + (a ? "active" : "") + '">\u6CE8\u518C</button></div>' : "") + '<form method="post" action="/admin/login" id="fcLoginForm"' + (a ? " hidden" : "") + ">" + csrfInput() + '<label>\u8D26\u53F7<input type="text" name="username" placeholder="\u8D26\u53F7\u6216\u90AE\u7BB1" autocomplete="username" autofocus required></label><label>\u5BC6\u7801<input type="password" name="password" autocomplete="current-password" required></label><button class="btn block" type="submit">\u767B\u5F55</button>' + (i ? '<p class="muted" style="text-align:center;margin:10px 0 0"><a href="/admin/forgot">\u5FD8\u8BB0\u5BC6\u7801\uFF1F</a></p>' : "") + "</form>" + (r ? '<form method="post" action="/admin/register" id="fcRegisterForm"' + (a ? "" : " hidden") + ">" + csrfInput() + '<label>\u8D26\u53F7<input type="text" name="username" placeholder="2-20 \u4F4D\u5B57\u6BCD\u3001\u6570\u5B57\u3001\u4E0B\u5212\u7EBF\u6216\u4E2D\u6587" autocomplete="username" required></label><label>\u6635\u79F0<input type="text" name="nickname" placeholder="\u663E\u793A\u5728\u52A8\u6001\u5361\u7247\u4E0A\uFF0C\u7559\u7A7A\u5219\u540C\u8D26\u53F7"></label><label>\u90AE\u7BB1<input type="email" name="mail" placeholder="' + (i ? "\u7528\u4E8E\u63A5\u6536\u9A8C\u8BC1\u7801\u4E0E\u8BC4\u8BBA\u63D0\u9192" : "\u9009\u586B\uFF0C\u7528\u4E8E Gravatar \u5934\u50CF") + '"' + (i ? " required" : "") + "></label>" + (i ? "<label>\u90AE\u7BB1\u9A8C\u8BC1\u7801" + l + "</label>" : "") + '<label>\u5BC6\u7801<input type="password" name="password" placeholder="\u81F3\u5C11 8 \u4F4D" autocomplete="new-password" required></label><label>\u786E\u8BA4\u5BC6\u7801<input type="password" name="password2" autocomplete="new-password" required></label><button class="btn block" type="submit">\u6CE8\u518C\u5E76\u767B\u5F55</button></form>' : "") + "</div>" + (r ? '<script>(function(){var tabs=document.querySelectorAll(".login-tabs button"),lf=document.getElementById("fcLoginForm"),rf=document.getElementById("fcRegisterForm");if(!tabs.length)return;function show(k){tabs.forEach(function(b){b.classList.toggle("active",b.getAttribute("data-tab")===k);});lf.hidden=k!=="login";rf.hidden=k!=="register";var f=k==="login"?lf:rf;var i=f.querySelector("input[name=username]");if(i)i.focus();}tabs.forEach(function(b){b.addEventListener("click",function(){show(b.getAttribute("data-tab"));});});})();</script>' + (i ? mailCodeScript("fcRegisterForm", "register") : "") : ""), false, "login-page" + (s ? " has-bg" : ""), s ? "--fc-login-bg:url('" + s + "')" : "");
}
function forgotPage(t) {
  const e = mailConfigured(), n = String(opt("loginBg", "") || "").trim(), r = n ? encodeURI(n).replace(/'/g, "%27").replace(/"/g, "%22") : "";
  return adminShell("\u627E\u56DE\u5BC6\u7801", '<div class="card login"><div class="login-brand"><img class="login-logo" src="data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2064%2064%22%3E%3Crect%20width%3D%2264%22%20height%3D%2264%22%20rx%3D%2216%22%20fill%3D%22%234f6ef7%22%2F%3E%3Ctext%20x%3D%2232%22%20y%3D%2241%22%20font-family%3D%22Arial%2CHelvetica%2Csans-serif%22%20font-size%3D%2226%22%20font-weight%3D%22700%22%20fill%3D%22%23ffffff%22%20text-anchor%3D%22middle%22%3EFC%3C%2Ftext%3E%3C%2Fsvg%3E" alt="Logo"><h2>\u627E\u56DE\u5BC6\u7801</h2></div>' + (t ? '<div class="msg err">' + esc(t) + "</div>" : "") + (e ? '<p class="muted" style="margin:0 0 14px">\u8F93\u5165\u6CE8\u518C\u90AE\u7BB1\uFF0C\u83B7\u53D6\u9A8C\u8BC1\u7801\u540E\u5373\u53EF\u8BBE\u7F6E\u65B0\u5BC6\u7801\u3002</p><form method="post" action="/admin/reset" id="fcResetForm">' + csrfInput() + '<label>\u6CE8\u518C\u90AE\u7BB1<input type="email" name="mail" placeholder="\u8D26\u53F7\u7ED1\u5B9A\u7684\u90AE\u7BB1" autofocus required></label><label>\u90AE\u7BB1\u9A8C\u8BC1\u7801<div style="display:flex;gap:8px;margin-top:6px"><input type="text" name="code" inputmode="numeric" placeholder="6 \u4F4D\u90AE\u7BB1\u9A8C\u8BC1\u7801" style="margin-top:0;flex:1" required><button type="button" class="btn gray" data-send-code="reset" style="white-space:nowrap;padding:9px 14px">\u83B7\u53D6\u9A8C\u8BC1\u7801</button></div>' + ("1" === opt("captchaEnabled", "0") ? '<div style="display:flex;gap:8px;align-items:center;margin-top:8px"><span data-captcha-img style="display:inline-flex;border-radius:8px;overflow:hidden;line-height:0;min-height:40px;min-width:120px"></span><button type="button" class="btn gray" data-captcha-refresh style="padding:6px 10px;font-size:12px">\u6362\u4E00\u5F20</button></div><input type="text" name="captcha" placeholder="\u8BF7\u8F93\u5165\u56FE\u4E2D 4 \u4F4D\u5B57\u7B26" autocomplete="off" maxlength="8" style="margin-top:8px">' : "") + '<span class="muted" data-code-msg></span></label><label>\u65B0\u5BC6\u7801<input type="password" name="password" placeholder="\u81F3\u5C11 8 \u4F4D" autocomplete="new-password" required></label><label>\u786E\u8BA4\u65B0\u5BC6\u7801<input type="password" name="password2" autocomplete="new-password" required></label><button class="btn block" type="submit">\u91CD\u7F6E\u5BC6\u7801</button></form>' + mailCodeScript("fcResetForm", "reset") : '<div class="msg err">\u7AD9\u70B9\u5C1A\u672A\u5F00\u542F\u90AE\u4EF6\u529F\u80FD\uFF0C\u6682\u65F6\u65E0\u6CD5\u901A\u8FC7\u90AE\u7BB1\u627E\u56DE\u5BC6\u7801\uFF0C\u8BF7\u8054\u7CFB\u7BA1\u7406\u5458\u3002</div>') + '<p class="muted" style="text-align:center;margin:14px 0 0"><a href="/admin/login">\u8FD4\u56DE\u767B\u5F55</a></p></div>', false, "login-page" + (r ? " has-bg" : ""), r ? "--fc-login-bg:url('" + r + "')" : "");
}
function installPage(t) {
  const e = storageFromEnv(), n = e ? { upstash: "Upstash Redis", redis: "Redis", mysql: "MySQL", postgres: "PostgreSQL", supabase: "Supabase" }[e.type] || e.type : "";
  return adminShell("\u5B89\u88C5", '<div class="card login"><h2>\u521D\u59CB\u5316\u5B89\u88C5</h2>' + (t ? '<div class="msg err">' + esc(t) + "</div>" : "") + '<p class="muted" style="margin:0 0 14px">\u5B89\u88C5\u65F6\u521B\u5EFA\u7684\u7B2C\u4E00\u4E2A\u8D26\u53F7\u4E3A\u7BA1\u7406\u5458\uFF0C\u53EF\u7BA1\u7406\u5168\u90E8\u52A8\u6001\u4E0E\u8BC4\u8BBA\uFF1B\u5176\u4ED6\u8D26\u53F7\u53EA\u80FD\u7BA1\u7406\u81EA\u5DF1\u7684\u5185\u5BB9\u3002</p><form method="post" action="/install" id="fcInstallForm">' + csrfInput() + '<label>\u7AD9\u70B9\u540D\u79F0<input type="text" name="title" placeholder="\u4F8B\u5982\uFF1A\u5927\u53D4\u7684\u65E5\u5E38" required autofocus></label><label>\u7BA1\u7406\u5458\u8D26\u53F7<input type="text" name="username" placeholder="2-20 \u4F4D\u5B57\u6BCD\u3001\u6570\u5B57\u3001\u4E0B\u5212\u7EBF\u6216\u4E2D\u6587" required></label><label>\u535A\u4E3B\u6635\u79F0<input type="text" name="nickname" placeholder="\u663E\u793A\u5728\u52A8\u6001\u5361\u7247\u4E0A\u7684\u540D\u5B57" required></label><label>\u535A\u4E3B\u90AE\u7BB1<input type="email" name="mail" placeholder="\u7528\u4E8E\u9ED8\u8BA4\u663E\u793A Gravatar \u5934\u50CF" required></label><label>\u7AD9\u70B9\u7B7E\u540D<input type="text" name="signature" placeholder="\u9009\u586B\uFF0C\u4E00\u53E5\u8BDD\u4ECB\u7ECD"></label><label>\u7BA1\u7406\u5BC6\u7801<input type="password" name="password" placeholder="\u81F3\u5C11 8 \u4F4D" required></label><label>\u786E\u8BA4\u5BC6\u7801<input type="password" name="password2" required></label><h3 style="margin:20px 0 8px">\u5B58\u50A8\u914D\u7F6E</h3><p class="muted" style="margin:0 0 10px">\u9ED8\u8BA4\u4FDD\u5B58\u5728\u670D\u52A1\u5668\u672C\u5730 SQLite \u6570\u636E\u5E93\uFF08data/data.db\uFF09\uFF1B\u4E5F\u53EF\u4F7F\u7528 Upstash\u3001Redis\u3001MySQL\u3001PostgreSQL \u6216 Supabase\u3002\u5B89\u88C5\u65F6\u4F1A\u5148\u6D4B\u8BD5\u8FDE\u63A5\u3002</p>' + (e ? '<p class="muted" style="margin:0 0 10px">\u5DF2\u68C0\u6D4B\u5230\u73AF\u5883\u53D8\u91CF\u4E2D\u7684\u5B58\u50A8\u914D\u7F6E\uFF08' + esc(n) + "\uFF09\uFF0C\u9ED8\u8BA4\u4F7F\u7528\u5B83\uFF1B\u91CD\u65B0\u90E8\u7F72\u540E\u4F1A\u81EA\u52A8\u4ECE\u8FDC\u7AEF\u6062\u590D\u6570\u636E\u3002</p>" : "") + '<label>\u5B58\u50A8\u7C7B\u578B<select name="storageType" id="fcStorageType">' + (e ? '<option value="env" selected>\u4F7F\u7528\u73AF\u5883\u53D8\u91CF\u4E2D\u7684\u5B58\u50A8\uFF08' + esc(n) + "\uFF09</option>" : "") + '<option value="sqlite">\u672C\u5730 SQLite \u6570\u636E\u5E93' + (e ? "" : "\uFF08\u9ED8\u8BA4\uFF09") + '</option><option value="upstash">Upstash Redis (REST)</option><option value="redis">Redis (TCP)</option><option value="mysql">MySQL / MariaDB</option><option value="postgres">PostgreSQL</option><option value="supabase">Supabase (REST)</option></select></label><div data-storage="upstash"><label>Upstash REST \u5730\u5740<input type="text" name="stUrl" placeholder="https://xxx.upstash.io"></label><label>REST Token<input type="password" name="stToken"></label><label>\u6570\u636E Key<input type="text" name="stKey" placeholder="\u9ED8\u8BA4 friendcircle:data"></label></div><div data-storage="redis"><div class="row"><label>\u4E3B\u673A<input type="text" name="stHost" placeholder="127.0.0.1"></label><label>\u7AEF\u53E3<input type="text" name="stPort" placeholder="\u9ED8\u8BA4 6379"></label></div><div class="row"><label>\u7528\u6237\u540D\uFF08\u53EF\u9009\uFF09<input type="text" name="stUsername" placeholder="Redis 6+ ACL \u7528\u6237\u540D"></label><label>\u5BC6\u7801<input type="password" name="stPassword"></label></div><div class="row"><label>\u6570\u636E\u5E93\u7F16\u53F7<input type="text" name="stDb" placeholder="\u9ED8\u8BA4 0"></label><label>\u6570\u636E Key<input type="text" name="stKey" placeholder="\u9ED8\u8BA4 friendcircle:data"></label></div><label><span><input type="checkbox" name="stTls" value="1"> \u4F7F\u7528 TLS\uFF08rediss://\uFF09</span></label></div><div data-storage="mysql postgres"><div class="row"><label>\u4E3B\u673A<input type="text" name="stHost" placeholder="127.0.0.1"></label><label>\u7AEF\u53E3<input type="text" name="stPort" placeholder="MySQL 3306 / PostgreSQL 5432"></label></div><div class="row"><label>\u7528\u6237\u540D<input type="text" name="stUser"></label><label>\u5BC6\u7801<input type="password" name="stPassword"></label></div><div class="row"><label>\u6570\u636E\u5E93\u540D<input type="text" name="stDatabase"></label><label>\u6570\u636E\u8868<input type="text" name="stTable" placeholder="\u9ED8\u8BA4 fc_data\uFF08\u81EA\u52A8\u5EFA\u8868\uFF09"></label></div><label>\u6570\u636E Key<input type="text" name="stKey" placeholder="\u9ED8\u8BA4 friendcircle:data"></label></div><div data-storage="supabase"><label>\u9879\u76EE URL<input type="text" name="stUrl" placeholder="https://xxxx.supabase.co"></label><label>service_role Key<input type="password" name="stToken" placeholder="eyJhbGciOiJIUzI1NiIs..."></label><div class="row"><label>\u6570\u636E\u8868<input type="text" name="stTable" placeholder="\u9ED8\u8BA4 friendcircle"></label><label>\u6570\u636E Key<input type="text" name="stKey" placeholder="\u9ED8\u8BA4 friendcircle:data"></label></div><p class="muted" style="margin:12px 0 6px">\u9996\u6B21\u4F7F\u7528\u8BF7\u5148\u5728 Supabase \u2192 SQL Editor \u6267\u884C\u5EFA\u8868\u8BED\u53E5\uFF08\u8868\u540D\u9700\u4E0E\u4E0A\u65B9\u4E00\u81F4\uFF09\uFF1A</p><pre style="white-space:pre-wrap;word-break:break-word;background:rgba(127,127,127,.08);border-radius:8px;padding:10px 12px;font-size:12px;line-height:1.6;margin:0">create table if not exists friendcircle (\n  key text primary key,\n  value text not null,\n  updated_at timestamptz default now()\n);</pre></div><button class="btn" type="submit">\u5F00\u59CB\u5B89\u88C5</button><p class="muted" style="margin-top:14px">FriendCircle 1.3.24 \xB7 \u5B89\u88C5\u540E\u7AD9\u70B9\u4ECE\u7A7A\u767D\u5F00\u59CB\uFF0C\u4E0D\u5305\u542B\u4EFB\u4F55\u793A\u4F8B\u52A8\u6001\u4E0E\u8BC4\u8BBA\u3002</p></form></div><script>(function(){var s=document.getElementById("fcStorageType");function sync(){var v=s.value;var els=document.querySelectorAll("[data-storage]");for(var i=0;i<els.length;i++){var on=els[i].getAttribute("data-storage").split(" ").indexOf(v)!==-1;els[i].style.display=on?"":"none";var f=els[i].querySelectorAll("input,select,textarea");for(var j=0;j<f.length;j++){f[j].disabled=!on;}}}s.addEventListener("change",sync);sync();})();</script>');
}
function readStorageForm(t) {
  const e = String(t.get("storageType") || "sqlite").toLowerCase();
  if ("env" === e) {
    const t2 = storageFromEnv();
    return t2 ? { cfg: t2 } : { error: "\u672A\u68C0\u6D4B\u5230\u53EF\u7528\u7684\u73AF\u5883\u53D8\u91CF\u5B58\u50A8\u914D\u7F6E" };
  }
  if (-1 === STORAGE_TYPES.indexOf(e)) return { error: "\u672A\u77E5\u7684\u5B58\u50A8\u7C7B\u578B" };
  if ("sqlite" === e || "file" === e) return { cfg: { type: "sqlite" } };
  const n = { type: e, url: t.get("stUrl"), token: t.get("stToken"), key: t.get("stKey"), host: t.get("stHost"), port: t.get("stPort"), username: t.get("stUsername"), password: t.get("stPassword") || "", db: t.get("stDb"), tls: "1" === t.get("stTls"), user: t.get("stUser"), database: t.get("stDatabase"), table: t.get("stTable") };
  if ("upstash" === e) {
    if (!String(n.url || "").trim()) return { error: "\u8BF7\u586B\u5199 Upstash REST \u5730\u5740" };
    if (!String(n.token || "").trim()) return { error: "\u8BF7\u586B\u5199 Upstash REST Token" };
    if (!/^https?:\/\//i.test(String(n.url).trim())) return { error: "Upstash \u5730\u5740\u9700\u4EE5 http:// \u6216 https:// \u5F00\u5934" };
  }
  if ("supabase" === e) {
    if (!String(n.url || "").trim()) return { error: "\u8BF7\u586B\u5199 Supabase \u9879\u76EE URL" };
    if (!String(n.token || "").trim()) return { error: "\u8BF7\u586B\u5199 Supabase service_role Key" };
    if (!/^https?:\/\//i.test(String(n.url).trim())) return { error: "Supabase \u9879\u76EE URL \u9700\u4EE5 https:// \u5F00\u5934" };
    if (String(n.table || "").trim() && !/^[A-Za-z0-9_]+$/.test(String(n.table).trim())) return { error: "\u6570\u636E\u8868\u540D\u53EA\u80FD\u5305\u542B\u5B57\u6BCD\u3001\u6570\u5B57\u548C\u4E0B\u5212\u7EBF" };
  }
  if (("redis" === e || "mysql" === e || "postgres" === e) && !String(n.host || "").trim()) return { error: "\u8BF7\u586B\u5199\u6570\u636E\u5E93\u4E3B\u673A\u5730\u5740" };
  if (("mysql" === e || "postgres" === e) && !String(n.database || "").trim()) return { error: "\u8BF7\u586B\u5199\u6570\u636E\u5E93\u540D" };
  const r = cleanStorage(n);
  return r ? { cfg: r } : { error: "\u5B58\u50A8\u914D\u7F6E\u4E0D\u5B8C\u6574" };
}
function handleInstall(t, e) {
  readBody(t).then(async function(t2) {
    if (!safeEqual(t2.get("csrf") || "", csrf())) return void htmlSend(e, installPage("\u9875\u9762\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5"));
    const n = (t2.get("title") || "").trim(), r = (t2.get("username") || "").trim(), a = (t2.get("nickname") || "").trim(), i = (t2.get("mail") || "").trim(), o = t2.get("password") || "", s = t2.get("password2") || "";
    if (!n) return void htmlSend(e, installPage("\u8BF7\u586B\u5199\u7AD9\u70B9\u540D\u79F0"));
    if (!validUsername(r)) return void htmlSend(e, installPage("\u8D26\u53F7\u9700\u4E3A 2-20 \u4F4D\u5B57\u6BCD\u3001\u6570\u5B57\u3001\u4E0B\u5212\u7EBF\u6216\u4E2D\u6587"));
    if (!a) return void htmlSend(e, installPage("\u8BF7\u586B\u5199\u535A\u4E3B\u6635\u79F0"));
    if (!i) return void htmlSend(e, installPage("\u8BF7\u586B\u5199\u535A\u4E3B\u90AE\u7BB1"));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(i)) return void htmlSend(e, installPage("\u90AE\u7BB1\u683C\u5F0F\u4E0D\u6B63\u786E"));
    if (o.length < 8) return void htmlSend(e, installPage("\u7BA1\u7406\u5BC6\u7801\u81F3\u5C11 8 \u4F4D"));
    if (o !== s) return void htmlSend(e, installPage("\u4E24\u6B21\u8F93\u5165\u7684\u5BC6\u7801\u4E0D\u4E00\u81F4"));
    const l = readStorageForm(t2);
    if (l.error) return void htmlSend(e, installPage(l.error));
    const c = l.cfg;
    if ("sqlite" !== c.type) {
      const n2 = await storageTest(c);
      if (!n2.ok) return void htmlSend(e, installPage("\u5B58\u50A8\u8FDE\u63A5\u5931\u8D25\uFF1A" + n2.message));
      try {
        const t3 = await storagePull(c);
        if (t3 && t3.installed) return void htmlSend(e, installPage("\u8BE5\u5B58\u50A8\u4E2D\u5DF2\u6709\u7AD9\u70B9\u6570\u636E\uFF0C\u8BF7\u66F4\u6362\u5B58\u50A8\u6216\u6570\u636E Key"));
      } catch (t3) {
        return void htmlSend(e, installPage("\u5B58\u50A8\u8BFB\u53D6\u5931\u8D25\uFF1A" + t3.message));
      }
    }
    state.site.title = n, state.site.nickname = a, state.site.mail = i, state.site.avatar = "", state.site.signature = (t2.get("signature") || "").trim(), state.site.description = state.site.signature;
    const d = { uid: 1, username: r, nickname: a, mail: i, role: "admin", created: Math.floor(Date.now() / 1e3) }, u = makeAdmin(o);
    d.salt = u.salt, d.hash = u.hash, state.users = [d], state.nextUid = 2, state.adminEnvHash = crypto.createHash("sha256").update(ENV_PASSWORD).digest("hex"), state.storage = c, storageCfg = c;
    const p = Math.floor(Date.now() / 1e3);
    state.posts = [{ cid: 1, uid: 1, title: "\u6B22\u8FCE\u6765\u5230" + n, slug: "post-1", location: "", created: p - 60, author: a, mail: i, commentsOpen: true, text: "\u5982\u679C\u4F60\u770B\u5230\u8FD9\u6761\u52A8\u6001\uFF0C\u5373\u8868\u793A\u4F60\u7684\u670B\u53CB\u5708\u5DF2\u6210\u529F\u5B89\u88C5\u3002{:jodicmhjclep:}" }], state.comments = [{ coid: 1, cid: 1, author: a, mail: i, url: "", text: "\u606D\u559C\u4F60\u5DF2\u6210\u529F\u5B89\u88C5\u4E86\u670B\u53CB\u5708\uFF0C\u5C3D\u60C5\u4EAB\u53D7\u4F60\u5B64\u72EC\u7684\u670B\u53CB\u5708\u5427{:fadkmoefikdo:}", created: p, parent: 0, status: "approved" }], state.likes = {}, state.installed = true, saveState(), "sqlite" === c.type || await kvPushNow() ? redirect(e, "/admin/login") : htmlSend(e, installPage("\u5B58\u50A8\u8FDE\u63A5\u6210\u529F\u4F46\u5199\u5165\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u8D26\u53F7\u6743\u9650\u540E\u91CD\u8BD5"));
  });
}
function adminTop(t) {
  const e = isSuper(t), n = t ? t.nickname || t.username : "";
  return '<div class="top"><h1><img class="top-logo" src="data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2064%2064%22%3E%3Crect%20width%3D%2264%22%20height%3D%2264%22%20rx%3D%2216%22%20fill%3D%22%234f6ef7%22%2F%3E%3Ctext%20x%3D%2232%22%20y%3D%2241%22%20font-family%3D%22Arial%2CHelvetica%2Csans-serif%22%20font-size%3D%2226%22%20font-weight%3D%22700%22%20fill%3D%22%23ffffff%22%20text-anchor%3D%22middle%22%3EFC%3C%2Ftext%3E%3C%2Fsvg%3E" alt="Logo">' + esc(opt("title", "FriendCircle")) + ' \xB7 \u540E\u53F0</h1><nav><a href="/admin">' + (e ? "\u52A8\u6001\u5217\u8868" : "\u6211\u7684\u52A8\u6001") + '</a><a href="/admin/comments">\u8BC4\u8BBA\u7BA1\u7406</a>' + (e ? '<a href="/admin/users">\u7528\u6237\u7BA1\u7406</a>' : "") + '<a href="/admin/new">\u5199\u52A8\u6001</a><a href="/tools" target="_blank" rel="noopener">\u89E3\u6790\u5DE5\u5177</a>' + (e ? '<a href="/admin/settings">\u7AD9\u70B9\u8BBE\u7F6E</a>' : "") + '<a href="/admin/account">\u8D26\u53F7\u8BBE\u7F6E</a><a href="/" target="_blank" rel="noopener">\u67E5\u770B\u7AD9\u70B9</a><span class="who">' + esc(n) + (e ? "<em>\u7BA1\u7406\u5458</em>" : "") + '</span><button class="theme-toggle" id="fcThemeBtn" type="button" title="\u5207\u6362\u660E\u6697\u4E3B\u9898" aria-label="\u5207\u6362\u660E\u6697\u4E3B\u9898"><svg class="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg><svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg></button><a href="/admin/logout">\u9000\u51FA</a></nav></div>';
}
function adminCommentsPage(t, e, n) {
  const r = isSuper(e), a = /* @__PURE__ */ new Map();
  state.posts.forEach(function(t2) {
    a.set(t2.cid, t2);
  });
  const i = state.comments.filter(function(t2) {
    return r || canManagePost(e, a.get(t2.cid));
  }), o = n ? String(n.get("status") || "") : "", s = "approved" === o || "pending" === o ? o : "all", l = "all" === s ? i.slice() : i.filter(function(t2) {
    return t2.status === s;
  });
  l.sort(function(t2, e2) {
    return e2.created - t2.created;
  });
  const c = Math.max(1, Math.ceil(l.length / 20));
  let d = Math.max(1, parseInt(n && n.get("page"), 10) || 1);
  d > c && (d = c);
  const u = l.slice(20 * (d - 1), 20 * d), p = { all: i.length, approved: 0, pending: 0 };
  i.forEach(function(t2) {
    "approved" === t2.status ? p.approved++ : p.pending++;
  });
  const m = function(t2) {
    const e2 = [];
    return "all" !== s && e2.push("status=" + s), t2 > 1 && e2.push("page=" + t2), "/admin/comments" + (e2.length ? "?" + e2.join("&") : "");
  }, f = m(d);
  let h = "";
  u.forEach(function(t2) {
    const e2 = a.get(t2.cid), n2 = e2 ? state.users.find(function(t3) {
      return Number(t3.uid) === Number(e2.uid);
    }) : null, i2 = e2 ? '<a href="/post/' + t2.cid + '/" target="_blank">' + esc(e2.title) + "</a>" + (r ? '<div class="muted">\u4F5C\u8005\uFF1A' + esc(n2 ? n2.nickname || n2.username : "\u2014") + "</div>" : "") : '<span class="muted">\u52A8\u6001\u5DF2\u5220\u9664</span>', o2 = t2.text.length > 140 ? t2.text.slice(0, 140) + "\u2026" : t2.text, s2 = "approved" === t2.status;
    h += "<tr><td><strong>" + esc(t2.author) + '</strong><div class="muted">' + esc(t2.mail || "") + "</div></td><td>" + esc(o2) + (t2.parent ? '<div class="muted">\u56DE\u590D #' + t2.parent + "</div>" : "") + '</td><td class="muted">' + i2 + '</td><td class="muted">' + fmtDate(t2.created) + '</td><td class="muted">' + (s2 ? "\u5DF2\u663E\u793A" : "\u5DF2\u9690\u85CF") + '</td><td style="text-align:right;white-space:nowrap"><a class="btn gray" href="/admin/comment-edit/' + t2.coid + "?back=" + encodeURIComponent(f) + '">\u7F16\u8F91</a> <form method="post" action="/admin/comment-status" style="display:inline">' + csrfInput() + '<input type="hidden" name="coid" value="' + t2.coid + '"><input type="hidden" name="back" value="' + esc(f) + '"><input type="hidden" name="status" value="' + (s2 ? "pending" : "approved") + '"><button class="btn gray" type="submit">' + (s2 ? "\u9690\u85CF" : "\u663E\u793A") + `</button></form> <form method="post" action="/admin/comment-delete" style="display:inline" onsubmit="return confirm('\u786E\u5B9A\u5220\u9664\u8FD9\u6761\u8BC4\u8BBA\uFF1F')">` + csrfInput() + '<input type="hidden" name="coid" value="' + t2.coid + '"><input type="hidden" name="back" value="' + esc(f) + '"><button class="btn danger" type="submit">\u5220\u9664</button></form></td></tr>';
  }), h || (h = '<tr><td colspan="6" class="muted">' + ("all" === s ? "\u8FD8\u6CA1\u6709\u8BC4\u8BBA" : "\u8BE5\u7B5B\u9009\u4E0B\u8FD8\u6CA1\u6709\u8BC4\u8BBA") + "</td></tr>");
  let g = "";
  c > 1 && (g = '<div style="display:flex;gap:10px;align-items:center;justify-content:flex-end;margin-top:14px">' + (d > 1 ? '<a class="btn gray" href="' + m(d - 1) + '">\u4E0A\u4E00\u9875</a>' : '<span class="muted">\u4E0A\u4E00\u9875</span>') + '<span class="muted">\u7B2C ' + d + " / " + c + " \u9875</span>" + (d < c ? '<a class="btn gray" href="' + m(d + 1) + '">\u4E0B\u4E00\u9875</a>' : '<span class="muted">\u4E0B\u4E00\u9875</span>') + "</div>");
  let b = adminTop(e);
  return t && (b += '<div class="msg ok">' + esc(t) + "</div>"), b += '<div class="card"><div class="card-head"><h2>\u8BC4\u8BBA\u7BA1\u7406\uFF08\u5171 ' + p.all + " \u6761\uFF09</h2></div>" + (r ? "" : '<p class="muted">\u8FD9\u91CC\u53EA\u663E\u793A\u4F60\u7684\u52A8\u6001\u4E0B\u6536\u5230\u7684\u8BC4\u8BBA\u3002</p>') + '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px"><a class="btn' + ("all" === s ? "" : " gray") + '" href="/admin/comments">\u5168\u90E8 ' + p.all + '</a><a class="btn' + ("approved" === s ? "" : " gray") + '" href="/admin/comments?status=approved">\u5DF2\u663E\u793A ' + p.approved + '</a><a class="btn' + ("pending" === s ? "" : " gray") + '" href="/admin/comments?status=pending">\u5DF2\u9690\u85CF ' + p.pending + '</a></div><div class="table-wrap"><table><thead><tr><th>\u8BC4\u8BBA\u8005</th><th>\u5185\u5BB9</th><th>\u6240\u5C5E\u52A8\u6001</th><th>\u65F6\u95F4</th><th>\u72B6\u6001</th><th></th></tr></thead><tbody>' + h + "</tbody></table></div>" + g + "</div>", adminShell("\u8BC4\u8BBA\u7BA1\u7406", b);
}
function adminCommentEditPage(t, e, n, r, a) {
  const i = commentBack(a);
  let o = adminTop(r);
  return n && (o += '<div class="msg err">' + esc(n) + "</div>"), o += '<div class="card"><h2>\u7F16\u8F91\u8BC4\u8BBA</h2><div class="kv"><span>\u8BC4\u8BBA\u8005</span><strong>' + esc(t.author || "\u533F\u540D") + '</strong></div><div class="kv"><span>\u90AE\u7BB1</span><strong>' + esc(t.mail || "\u2014") + '</strong></div><div class="kv"><span>\u6240\u5C5E\u52A8\u6001</span><strong>' + (e ? '<a href="/post/' + e.cid + '/" target="_blank">' + esc(e.title) + "</a>" : "\u52A8\u6001\u5DF2\u5220\u9664") + '</strong></div><div class="kv"><span>\u65F6\u95F4</span><strong>' + fmtDate(t.created) + '</strong></div><form method="post" action="/admin/comment-update" style="margin-top:16px">' + csrfInput() + '<input type="hidden" name="coid" value="' + t.coid + '"><input type="hidden" name="back" value="' + esc(i) + '"><label>\u8BC4\u8BBA\u5185\u5BB9\uFF08\u652F\u6301 Markdown \u4E0E\u8868\u60C5\u77ED\u4EE3\u7801\uFF09<textarea name="text" style="min-height:160px" required>' + esc(t.text) + '</textarea></label><button class="btn" type="submit">\u4FDD\u5B58\u4FEE\u6539</button> <a class="btn gray" href="' + esc(i) + '">\u8FD4\u56DE</a></form></div>', adminShell("\u7F16\u8F91\u8BC4\u8BBA", o);
}
function adminUsersPage(t, e, n) {
  const r = state.users.slice().sort(function(t2, e2) {
    return t2.uid - e2.uid;
  });
  let a = "";
  r.forEach(function(t2) {
    const e2 = state.posts.filter(function(e3) {
      return Number(e3.uid) === Number(t2.uid);
    }).length, r2 = Number(t2.uid) === Number(n.uid);
    a += "<tr><td><strong>" + esc(t2.nickname || t2.username) + '</strong><div class="muted">' + esc(t2.username) + '</div></td><td class="muted">' + esc(t2.mail || "\u2014") + '</td><td><span class="badge' + ("admin" === t2.role ? " badge-admin" : "") + '">' + ("admin" === t2.role ? "\u7BA1\u7406\u5458" : "\u666E\u901A\u8D26\u53F7") + '</span></td><td class="muted">' + e2 + '</td><td class="muted">' + fmtDate(t2.created) + '</td><td style="text-align:right;white-space:nowrap"><a class="btn gray" href="/admin/user-edit/' + t2.uid + '">\u7F16\u8F91</a> ' + (r2 ? '<span class="muted">\u5F53\u524D\u8D26\u53F7</span>' : `<form method="post" action="/admin/user-delete" style="display:inline" onsubmit="return confirm('\u786E\u5B9A\u5220\u9664\u8BE5\u8D26\u53F7\u53CA\u5176\u5168\u90E8\u52A8\u6001\u4E0E\u8BC4\u8BBA\uFF1F\u6B64\u64CD\u4F5C\u4E0D\u53EF\u6062\u590D')">` + csrfInput() + '<input type="hidden" name="uid" value="' + t2.uid + '"><button class="btn danger" type="submit">\u5220\u9664</button></form>') + "</td></tr>";
  }), a || (a = '<tr><td colspan="6" class="muted">\u8FD8\u6CA1\u6709\u8D26\u53F7</td></tr>');
  let i = adminTop(n);
  return t && (i += '<div class="msg err">' + esc(t) + "</div>"), e && (i += '<div class="msg ok">' + esc(e) + "</div>"), i += '<div class="card"><h2>\u7528\u6237\u7BA1\u7406\uFF08' + r.length + '\uFF09</h2><p class="muted">\u7BA1\u7406\u5458\u53EF\u7BA1\u7406\u5168\u90E8\u5185\u5BB9\uFF1B\u666E\u901A\u8D26\u53F7\u53EA\u80FD\u7BA1\u7406\u81EA\u5DF1\u7684\u52A8\u6001\u548C\u5176\u4E0B\u8BC4\u8BBA\u3002\u5220\u9664\u8D26\u53F7\u4F1A\u4E00\u5E76\u5220\u9664\u5176\u52A8\u6001\u4E0E\u76F8\u5173\u8BC4\u8BBA\u3002</p><div class="table-wrap"><table><thead><tr><th>\u8D26\u53F7</th><th>\u90AE\u7BB1</th><th>\u89D2\u8272</th><th>\u52A8\u6001</th><th>\u6CE8\u518C\u65F6\u95F4</th><th></th></tr></thead><tbody>' + a + "</tbody></table></div></div>", adminShell("\u7528\u6237\u7BA1\u7406", i);
}
function adminUserEditPage(t, e, n) {
  const r = Number(t.uid) === Number(n.uid), a = state.posts.filter(function(e2) {
    return Number(e2.uid) === Number(t.uid);
  }).length;
  let i = adminTop(n);
  return e && (i += '<div class="msg err">' + esc(e) + "</div>"), i += '<div class="card"><h2>\u7F16\u8F91\u8D26\u53F7</h2><div class="kv"><span>\u8D26\u53F7</span><strong>' + esc(t.username) + '</strong></div><div class="kv"><span>\u52A8\u6001\u6570</span><strong>' + a + ' \u6761</strong></div><div class="kv"><span>\u6CE8\u518C\u65F6\u95F4</span><strong>' + fmtDate(t.created) + '</strong></div><form method="post" action="/admin/user-update" style="margin-top:16px">' + csrfInput() + '<input type="hidden" name="uid" value="' + t.uid + '"><div class="row"><label>\u6635\u79F0<input type="text" name="nickname" value="' + esc(t.nickname || "") + '" required></label><label>\u90AE\u7BB1<input type="email" name="mail" value="' + esc(t.mail || "") + '" placeholder="\u7528\u4E8E Gravatar \u5934\u50CF"></label></div><label>\u89D2\u8272' + (r ? '<input type="text" value="\u7BA1\u7406\u5458\uFF08\u5F53\u524D\u8D26\u53F7\u4E0D\u53EF\u4FEE\u6539\uFF09" disabled>' : '<select name="role"><option value="user"' + ("admin" === t.role ? "" : " selected") + '>\u666E\u901A\u8D26\u53F7</option><option value="admin"' + ("admin" === t.role ? " selected" : "") + ">\u7BA1\u7406\u5458</option></select>") + '</label><label>\u91CD\u7F6E\u5BC6\u7801\uFF08\u7559\u7A7A\u5219\u4E0D\u4FEE\u6539\uFF09<input type="password" name="password" placeholder="\u81F3\u5C11 8 \u4F4D" autocomplete="new-password"></label><button class="btn" type="submit">\u4FDD\u5B58</button> <a class="btn gray" href="/admin/users">\u8FD4\u56DE</a></form></div>', adminShell("\u7F16\u8F91\u8D26\u53F7", i);
}
function adminPostsPage(t) {
  const e = isSuper(t), n = state.posts.filter(function(n2) {
    return e || Number(n2.uid) === Number(t.uid);
  }).sort(function(t2, e2) {
    return e2.created - t2.created;
  }), r = {};
  state.comments.forEach(function(t2) {
    "approved" === t2.status && (r[t2.cid] = (r[t2.cid] || 0) + 1);
  });
  let a = "";
  n.forEach(function(t2) {
    a += '<tr><td><a href="/post/' + t2.cid + '/" target="_blank">' + esc(t2.title) + '</a><div class="muted">' + fmtDate(t2.created) + "</div></td>" + (e ? '<td class="muted">' + esc(t2.author || "") + "</td>" : "") + '<td class="muted">' + (r[t2.cid] || 0) + " \u6761\u8BC4\u8BBA \xB7 " + Number(state.likes[String(t2.cid)] || 0) + ' \u8D5E</td><td style="text-align:right;white-space:nowrap"><a class="btn gray" href="/admin/edit/' + t2.cid + `">\u7F16\u8F91</a> <form method="post" action="/admin/delete" style="display:inline" onsubmit="return confirm('\u786E\u5B9A\u5220\u9664\u8FD9\u6761\u52A8\u6001\uFF1F')">` + csrfInput() + '<input type="hidden" name="cid" value="' + t2.cid + '"><button class="btn danger" type="submit">\u5220\u9664</button></form></td></tr>';
  }), a || (a = '<tr><td colspan="' + (e ? 4 : 3) + '" class="muted">\u8FD8\u6CA1\u6709\u52A8\u6001</td></tr>');
  let i = adminTop(t);
  return i += '<div class="card"><div class="card-head"><h2>' + (e ? "\u52A8\u6001\u5217\u8868" : "\u6211\u7684\u52A8\u6001") + '</h2><a class="btn" href="/admin/new">\u5199\u52A8\u6001</a></div><div class="table-wrap"><table><thead><tr><th>\u6807\u9898</th>' + (e ? "<th>\u4F5C\u8005</th>" : "") + "<th>\u6570\u636E</th><th></th></tr></thead><tbody>" + a + "</tbody></table></div></div>", adminShell("\u52A8\u6001\u5217\u8868", i);
}
function storageInfoCard() {
  const t = storageCfg && storageCfg.type ? storageCfg : { type: "sqlite" }, e = storageFromEnv(), n = function(t2) {
    return [t2.type, t2.host || t2.url || "", t2.port || "", t2.database || "", t2.table || "", t2.key || ""].join("|");
  };
  let r = "\u9ED8\u8BA4";
  "sqlite" !== t.type && (r = e && n(e) === n(t) ? "\u73AF\u5883\u53D8\u91CF" : "\u7AD9\u70B9\u8BBE\u7F6E");
  const a = [];
  if (a.push(["\u5B58\u50A8\u7C7B\u578B", { sqlite: "\u672C\u5730 SQLite", upstash: "Upstash Redis", redis: "Redis (TCP)", mysql: "MySQL / MariaDB", postgres: "PostgreSQL", supabase: "Supabase" }[t.type] || t.type]), a.push(["\u914D\u7F6E\u6765\u6E90", r]), "sqlite" === t.type) a.push(["\u4F4D\u7F6E", "data/data.db\uFF08\u670D\u52A1\u5668\u672C\u5730\u6587\u4EF6\uFF09"]), a.push(["\u72B6\u6001", kvNote || (dbUnavailable ? "\u672C\u5730 SQLite \u4E0D\u53EF\u7528\uFF08Node \u7248\u672C\u8FC7\u4F4E\uFF09\uFF0C\u4EC5\u5185\u5B58\u7F13\u5B58" : "\u6B63\u5E38")]);
  else {
    if ("upstash" === t.type || "supabase" === t.type) {
      let e2 = String(t.url || "");
      try {
        e2 = new URL(t.url).host;
      } catch (t2) {
      }
      e2 && a.push(["\u4E3B\u673A", e2]), t.table && a.push(["\u6570\u636E\u8868", t.table]), a.push(["\u6570\u636E Key", t.key || "friendcircle:data"]);
    } else "redis" === t.type ? (a.push(["\u4E3B\u673A", (t.host || "") + ":" + (t.port || 6379)]), t.db && a.push(["\u6570\u636E\u5E93\u7F16\u53F7", String(t.db)]), t.tls && a.push(["TLS", "\u5DF2\u542F\u7528"]), a.push(["\u6570\u636E Key", t.key || "friendcircle:data"])) : (a.push(["\u4E3B\u673A", (t.host || "") + ":" + (t.port || ("mysql" === t.type ? 3306 : 5432))]), a.push(["\u6570\u636E\u5E93", t.database || ""]), a.push(["\u6570\u636E\u8868", t.table || "fc_data"]), a.push(["\u6570\u636E Key", t.key || "friendcircle:data"]));
    a.push(["\u72B6\u6001", kvNote || (kvReady ? "\u6B63\u5E38" : "\u521D\u59CB\u5316\u4E2D")]);
  }
  let i = '<div class="card"><h2>\u6570\u636E\u5B58\u50A8</h2><p class="muted" style="margin:0 0 10px">\u5F53\u524D\u4F7F\u7528\u7684\u6301\u4E45\u5316\u65B9\u6848\uFF0C\u5BC6\u7801\u4E0E Token \u4E0D\u5728\u6B64\u663E\u793A\u3002</p>';
  return a.forEach(function(t2) {
    i += '<p style="margin:6px 0"><span class="muted">' + esc(t2[0]) + "\uFF1A</span>" + esc(t2[1]) + "</p>";
  }), i + "</div>";
}
function adminSettingsPage(t, e, n) {
  const r = function(t2, e2) {
    const n2 = opt(t2, e2);
    return '<option value="1"' + ("1" === n2 ? " selected" : "") + '>\u5F00\u542F</option><option value="0"' + ("0" === n2 ? " selected" : "") + ">\u5173\u95ED</option>";
  }, a = !!String(opt("smtpPass", "") || "");
  let i = adminTop(n);
  return t && (i += '<div class="msg err">' + esc(t) + "</div>"), e && (i += '<div class="msg ok">\u8BBE\u7F6E\u5DF2\u4FDD\u5B58\u3002</div>'), i += '<div class="card"><h2>\u7AD9\u70B9\u8BBE\u7F6E</h2><form method="post" action="/admin/settings">' + csrfInput() + '<div class="row"><label>\u7AD9\u70B9\u6807\u9898<input type="text" name="title" value="' + esc(opt("title", "")) + '"></label><label>\u6635\u79F0<input type="text" name="nickname" value="' + esc(opt("nickname", "")) + '"></label></div><label>\u4E2A\u6027\u7B7E\u540D<input type="text" name="signature" value="' + esc(opt("signature", "")) + '"></label><div class="row"><label>\u5C01\u9762\u5730\u5740\uFF08\u56FE\u7247\u6216\u89C6\u9891\uFF09<input type="text" name="cover" value="' + esc(opt("cover", "")) + '"></label><label>\u5C01\u9762\u7C7B\u578B<select name="coverType">' + ["auto", "image", "video"].map(function(t2) {
    return '<option value="' + t2 + '"' + (opt("coverType", "auto") === t2 ? " selected" : "") + ">" + { auto: "\u81EA\u52A8\u8BC6\u522B", image: "\u56FE\u7247", video: "\u89C6\u9891" }[t2] + "</option>";
  }).join("") + '</select></label></div><div class="row"><label>\u9876\u90E8\u5934\u50CF\u5730\u5740<input type="text" name="avatar" value="' + esc(opt("avatar", "")) + '" placeholder="\u7559\u7A7A\u5219\u6309\u8D26\u53F7\u90AE\u7BB1\u663E\u793A Gravatar"></label><label>Gravatar \u955C\u50CF<select name="avatarSource">' + [["gravatar", "Gravatar \u5B98\u65B9"], ["cravatar", "Cravatar\uFF08\u56FD\u5185\uFF09"], ["weavatar", "WeAvatar"], ["loli", "gravatar.loli.net \u955C\u50CF"], ["lty", "LoliAPI"]].map(function(t2) {
    return '<option value="' + t2[0] + '"' + (opt("avatarSource", "gravatar") === t2[0] ? " selected" : "") + ">" + t2[1] + "</option>";
  }).join("") + '</select></label></div><div class="row"><label>\u6697\u8272\u6A21\u5F0F<select name="darkMode">' + ["auto", "light", "dark"].map(function(t2) {
    return '<option value="' + t2 + '"' + (opt("darkMode", "auto") === t2 ? " selected" : "") + ">" + { auto: "\u8DDF\u968F\u7CFB\u7EDF", light: "\u4EC5\u4EAE\u8272", dark: "\u4EC5\u6697\u8272" }[t2] + "</option>";
  }).join("") + '</select></label><label>\u9996\u9875\u8BC4\u8BBA\u663E\u793A\u6761\u6570<input type="text" name="inlineComments" value="' + esc(opt("inlineComments", 5)) + '"></label><label>\u5F00\u653E\u6CE8\u518C<select name="registerEnabled"><option value="1"' + ("1" === opt("registerEnabled", "0") ? " selected" : "") + '>\u5F00\u542F</option><option value="0"' + ("0" === opt("registerEnabled", "0") ? " selected" : "") + '>\u5173\u95ED</option></select></label></div><label>\u80CC\u666F\u97F3\u4E50\uFF08\u6BCF\u884C\uFF1A\u5730\u5740|\u6B4C\u540D\uFF09<textarea name="bgm">' + esc(opt("bgm", "")) + '</textarea></label><label>\u767B\u5F55\u9875\u80CC\u666F\u56FE\u7247\uFF08URL\uFF0C\u7559\u7A7A\u5219\u4E0D\u52A0\u8F7D\uFF09<input type="text" name="loginBg" value="' + esc(opt("loginBg", "")) + '" placeholder="https://..."></label><label>B \u7AD9\u89E3\u6790 Cookie\uFF08\u4EC5\u7528\u4E8E\u535A\u5BA2\u6B63\u6587\u7684 1080P \u97F3\u89C6\u9891 MPD\uFF0C`SESSDATA` \u5FC5\u987B\u662F \u5DF2 URL \u7F16\u7801 \u7684\u539F\u59CB\u503C \u542B`%2C` \u90A3\u79CD\uFF09<textarea name="biliCookie" placeholder="SESSDATA=...; bili_jct=...; DedeUserID=...; buvid3=...">' + esc(opt("biliCookie", "")) + '</textarea></label><label>\u53CB\u60C5\u94FE\u63A5\uFF08\u6BCF\u884C\uFF1A\u540D\u79F0|\u5730\u5740|\u5934\u50CF\uFF09<textarea name="friends">' + esc(opt("friends", "")) + '</textarea></label><div class="row"><label>\u8BBF\u95EE\u7EDF\u8BA1<select name="counterEnabled"><option value="1"' + ("1" === opt("counterEnabled", "0") ? " selected" : "") + '>\u5F00\u542F</option><option value="0"' + ("0" === opt("counterEnabled", "0") ? " selected" : "") + '>\u5173\u95ED</option></select></label><label>\u7EDF\u8BA1\u4F4D\u7F6E<select name="counterPosition">' + ["bottom-right", "bottom-left", "top-right", "top-left"].map(function(t2) {
    return '<option value="' + t2 + '"' + (opt("counterPosition", "bottom-right") === t2 ? " selected" : "") + ">" + t2 + "</option>";
  }).join("") + '</select></label><label>\u81EA\u52A8\u5237\u65B0\uFF08\u79D2\uFF0C0 \u5173\u95ED\uFF09<input type="text" name="counterRefresh" value="' + esc(opt("counterRefresh", 0)) + '"></label></div><h3 style="margin:24px 0 8px">\u90AE\u4EF6\u63D0\u9192\uFF08SMTP\uFF09</h3><p class="muted" style="margin:0 0 12px">\u5F00\u542F\u540E\uFF1A\u52A8\u6001\u6536\u5230\u8BC4\u8BBA\u65F6\u901A\u77E5\u52A8\u6001\u4F5C\u8005\uFF0C\u8BC4\u8BBA\u88AB\u56DE\u590D\u65F6\u901A\u77E5\u88AB\u56DE\u590D\u8005\uFF1B\u6CE8\u518C\u4E0E\u627E\u56DE\u5BC6\u7801\u4F7F\u7528\u90AE\u7BB1\u9A8C\u8BC1\u7801\u3002\u793A\u4F8B\uFF1AQQ \u90AE\u7BB1 smtp.qq.com:465\uFF08SSL\uFF09\uFF0C163 \u90AE\u7BB1 smtp.163.com:465\uFF08SSL\uFF09\uFF0CGmail smtp.gmail.com:587\uFF08STARTTLS\uFF09\u3002</p><div class="row"><label>\u90AE\u4EF6\u529F\u80FD<select name="mailEnabled">' + r("mailEnabled", "0") + '</select></label><label>\u8BC4\u8BBA\u63D0\u9192<select name="notifyComment">' + r("notifyComment", "1") + '</select></label><label>\u56DE\u590D\u63D0\u9192<select name="notifyReply">' + r("notifyReply", "1") + '</select></label><label>\u4EBA\u673A\u9A8C\u8BC1<select name="captchaEnabled">' + r("captchaEnabled", "0") + '</select></label></div><p class="muted" style="margin:-4px 0 12px">\u4EBA\u673A\u9A8C\u8BC1\u9ED8\u8BA4\u5173\u95ED\uFF1B\u5F00\u542F\u540E\u83B7\u53D6\u90AE\u7BB1\u9A8C\u8BC1\u7801\uFF08\u6CE8\u518C\u3001\u627E\u56DE\u5BC6\u7801\uFF09\u9700\u5148\u8F93\u5165\u56FE\u5F62\u9A8C\u8BC1\u7801\uFF0C\u53EF\u964D\u4F4E SMTP \u8D26\u53F7\u88AB\u98CE\u63A7\u7684\u98CE\u9669\u3002</p><div class="row"><label>SMTP \u670D\u52A1\u5668<input type="text" name="smtpHost" value="' + esc(opt("smtpHost", "")) + '" placeholder="smtp.qq.com"></label><label>\u7AEF\u53E3<input type="text" name="smtpPort" value="' + esc(opt("smtpPort", 465)) + '" placeholder="465 / 587 / 25"></label><label>\u52A0\u5BC6\u65B9\u5F0F<select name="smtpSecure">' + [["ssl", "SSL\uFF08\u901A\u5E38 465\uFF09"], ["starttls", "STARTTLS\uFF08\u901A\u5E38 587\uFF09"], ["none", "\u4E0D\u52A0\u5BC6\uFF08\u901A\u5E38 25\uFF09"]].map(function(t2) {
    return '<option value="' + t2[0] + '"' + (opt("smtpSecure", "ssl") === t2[0] ? " selected" : "") + ">" + t2[1] + "</option>";
  }).join("") + '</select></label></div><div class="row"><label>SMTP \u8D26\u53F7<input type="text" name="smtpUser" value="' + esc(opt("smtpUser", "")) + '" placeholder="\u901A\u5E38\u662F\u5B8C\u6574\u90AE\u7BB1\u5730\u5740"></label><label>SMTP \u5BC6\u7801/\u6388\u6743\u7801<input type="password" name="smtpPass" placeholder="' + (a ? "\u7559\u7A7A\u5219\u4E0D\u4FEE\u6539\uFF08\u5DF2\u8BBE\u7F6E\uFF09" : "\u90AE\u7BB1 SMTP \u6388\u6743\u7801\u6216\u5BC6\u7801") + '" autocomplete="new-password"></label></div><div class="row"><label>\u53D1\u4EF6\u4EBA\u90AE\u7BB1<input type="email" name="smtpFrom" value="' + esc(opt("smtpFrom", "")) + '" placeholder="\u7559\u7A7A\u5219\u4F7F\u7528 SMTP \u8D26\u53F7"></label><label>\u53D1\u4EF6\u4EBA\u540D\u79F0<input type="text" name="smtpFromName" value="' + esc(opt("smtpFromName", "")) + '" placeholder="\u7559\u7A7A\u5219\u4F7F\u7528\u7AD9\u70B9\u6807\u9898"></label></div><button class="btn" type="submit">\u4FDD\u5B58\u8BBE\u7F6E</button></form></div>', i += '<div class="card"><h2>\u53D1\u9001\u6D4B\u8BD5\u90AE\u4EF6</h2><p class="muted" style="margin:0 0 12px">\u4FDD\u5B58\u4E0A\u65B9 SMTP \u8BBE\u7F6E\u540E\uFF0C\u53EF\u53D1\u9001\u4E00\u5C01\u6D4B\u8BD5\u90AE\u4EF6\u9A8C\u8BC1\u914D\u7F6E\u662F\u5426\u53EF\u7528\u3002</p><form method="post" action="/admin/mail-test">' + csrfInput() + '<div class="row"><label>\u6536\u4EF6\u90AE\u7BB1<input type="email" name="to" placeholder="\u63A5\u6536\u6D4B\u8BD5\u90AE\u4EF6\u7684\u90AE\u7BB1" required></label></div><button class="btn gray" type="submit">\u53D1\u9001\u6D4B\u8BD5\u90AE\u4EF6</button></form></div>', adminShell("\u7AD9\u70B9\u8BBE\u7F6E", i + storageInfoCard());
}
function adminAccountPage(t, e, n) {
  let r = adminTop(n);
  t && (r += '<div class="msg err">' + esc(t) + "</div>"), e && (r += '<div class="msg ok">' + esc(e) + "</div>");
  const a = state.posts.filter(function(t2) {
    return Number(t2.uid) === Number(n.uid);
  }).length;
  return r += '<div class="card"><div class="card-head"><h2>\u8D26\u53F7\u8D44\u6599</h2><span class="badge' + (isSuper(n) ? " badge-admin" : "") + '">' + (isSuper(n) ? "\u7BA1\u7406\u5458" : "\u666E\u901A\u8D26\u53F7") + '</span></div><div class="kv"><span>\u8D26\u53F7</span><strong>' + esc(n.username) + '</strong></div><div class="kv"><span>\u6211\u7684\u52A8\u6001</span><strong>' + a + ' \u6761</strong></div><form method="post" action="/admin/profile">' + csrfInput() + '<div class="row"><label>\u6635\u79F0<input type="text" name="nickname" value="' + esc(n.nickname || "") + '" required></label><label>\u90AE\u7BB1<input type="email" name="mail" value="' + esc(n.mail || "") + '" placeholder="\u7528\u4E8E Gravatar \u5934\u50CF"></label></div><button class="btn" type="submit">\u4FDD\u5B58\u8D44\u6599</button></form></div>', r += '<div class="card"><h2>\u4FEE\u6539\u5BC6\u7801</h2><form method="post" action="/admin/password">' + csrfInput() + '<label>\u5F53\u524D\u5BC6\u7801<input type="password" name="current" autocomplete="current-password" required></label><label>\u65B0\u5BC6\u7801\uFF08\u81F3\u5C11 8 \u4F4D\uFF0C\u5EFA\u8BAE\u5927\u5C0F\u5199\u5B57\u6BCD + \u6570\u5B57\uFF09<input type="password" name="next" autocomplete="new-password" required></label><label>\u786E\u8BA4\u65B0\u5BC6\u7801<input type="password" name="confirm" autocomplete="new-password" required></label><button class="btn" type="submit">\u66F4\u65B0\u5BC6\u7801</button></form></div>', adminShell("\u8D26\u53F7\u8BBE\u7F6E", r);
}
function adminEditor(t, e, n) {
  const r = !t, a = t || { cid: "", title: "", slug: "", location: "", text: "", commentsOpen: true };
  let i = adminTop(n);
  return e && (i += '<div class="msg err">' + esc(e) + "</div>"), i += '<div class="card"><h2>' + (r ? "\u5199\u52A8\u6001" : "\u7F16\u8F91\u52A8\u6001") + '</h2><form method="post" action="/admin/save">' + csrfInput() + (r ? "" : '<input type="hidden" name="cid" value="' + a.cid + '">') + '<label>\u6807\u9898<input type="text" name="title" value="' + esc(a.title) + '" required></label><div class="row"><label>\u4F4D\u7F6E<input type="text" name="location" value="' + esc(a.location || "") + '"></label></div><label>\u6B63\u6587\uFF08\u652F\u6301 Markdown\u3001HTML \u4E0E [Music]/[Video]/[play] \u77ED\u4EE3\u7801\uFF09</label><div class="md-editor"><div class="md-bar"><button type="button" data-md="bold" title="\u7C97\u4F53"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h6a4 4 0 0 1 0 8H7zM7 12h7a4 4 0 0 1 0 8H7z"/></svg></button><button type="button" data-md="italic" title="\u659C\u4F53"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="4" x2="10" y2="4"/><line x1="14" y1="20" x2="5" y2="20"/><line x1="15" y1="4" x2="9" y2="20"/></svg></button><button type="button" data-md="underline" title="\u4E0B\u5212\u7EBF"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4v6a6 6 0 0 0 12 0V4"/><line x1="4" y1="20" x2="20" y2="20"/></svg></button><button type="button" data-md="strike" title="\u5220\u9664\u7EBF"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><line x1="4" y1="12" x2="20" y2="12"/></svg></button><span class="md-drop"><button type="button" data-md="h" title="\u6807\u9898\uFF08\u70B9\u51FB\u9009\u62E9\u7EA7\u522B\uFF09" aria-haspopup="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4v16M18 4v16M6 12h12"/></svg><svg class="md-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></button><div class="md-menu" id="fcMdHeadingMenu"><button type="button" data-h="1">\u4E00\u7EA7\u6807\u9898 H1</button><button type="button" data-h="2">\u4E8C\u7EA7\u6807\u9898 H2</button><button type="button" data-h="3">\u4E09\u7EA7\u6807\u9898 H3</button><button type="button" data-h="4">\u56DB\u7EA7\u6807\u9898 H4</button><button type="button" data-h="5">\u4E94\u7EA7\u6807\u9898 H5</button><button type="button" data-h="6">\u516D\u7EA7\u6807\u9898 H6</button></div></span><span class="md-sep"></span><button type="button" data-md="quote" title="\u5F15\u7528"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21c3 0 7-1 7-8V5H3v7h4"/><path d="M14 21c3 0 7-1 7-8V5h-7v7h4"/></svg></button><button type="button" data-md="ul" title="\u65E0\u5E8F\u5217\u8868"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="9" y1="6" x2="20" y2="6"/><line x1="9" y1="12" x2="20" y2="12"/><line x1="9" y1="18" x2="20" y2="18"/><circle cx="5" cy="6" r="1"/><circle cx="5" cy="12" r="1"/><circle cx="5" cy="18" r="1"/></svg></button><button type="button" data-md="ol" title="\u6709\u5E8F\u5217\u8868"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="10" y1="6" x2="20" y2="6"/><line x1="10" y1="12" x2="20" y2="12"/><line x1="10" y1="18" x2="20" y2="18"/><path d="M4 5h1v4M3.5 18c.5-1 2.5-1 2.5 0s-2.5 1.5-2.5 3h2.5"/></svg></button><button type="button" data-md="task" title="\u4EFB\u52A1\u5217\u8868"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6l2 2 3-3"/><line x1="12" y1="6" x2="21" y2="6"/><path d="M4 16l2 2 3-3"/><line x1="12" y1="16" x2="21" y2="16"/></svg></button><span class="md-sep"></span><button type="button" data-md="code" title="\u884C\u5185\u4EE3\u7801"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg></button><button type="button" data-md="codeblock" title="\u4EE3\u7801\u5757"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 10l-2 2 2 2M15 10l2 2-2 2"/></svg></button><button type="button" data-md="link" title="\u94FE\u63A5"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg></button><button type="button" data-md="image" title="\u56FE\u7247"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg></button><button type="button" data-md="table" title="\u8868\u683C"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="9" y1="10" x2="9" y2="20"/></svg></button><button type="button" data-md="hr" title="\u5206\u5272\u7EBF"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="12" x2="20" y2="12"/></svg></button><span class="md-sep"></span><button type="button" data-md="music" title="\u63D2\u5165\u97F3\u4E50"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></button><button type="button" data-md="video" title="\u63D2\u5165\u89C6\u9891"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M10 9l5 3-5 3z"/></svg></button><span class="md-sep"></span><span class="md-drop"><button type="button" data-md="emoji" title="\u63D2\u5165\u8868\u60C5" aria-haspopup="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg></button><div class="md-emoji" id="fcMdEmojiMenu"></div></span><span class="md-sep"></span><button type="button" data-md="undo" title="\u64A4\u56DE"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg></button><button type="button" data-md="redo" title="\u6062\u590D"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13"/></svg></button></div><textarea id="fcMdText" name="text">' + esc(a.text) + '</textarea></div><label><span><input type="checkbox" name="commentsOpen" value="1"' + (a.commentsOpen ? " checked" : "") + '> \u5141\u8BB8\u8BC4\u8BBA</span></label><button class="btn" type="submit">\u4FDD\u5B58</button> <a class="btn gray" href="/admin">\u8FD4\u56DE</a></form></div><script>(function(){var ta=document.getElementById("fcMdText"),bar=document.querySelector(".md-bar"),menu=document.getElementById("fcMdHeadingMenu"),emoji=document.getElementById("fcMdEmojiMenu");if(!ta||!bar)return;function surround(a,b,ph){var s=ta.selectionStart,e=ta.selectionEnd,v=ta.value,sel=v.slice(s,e)||ph;ta.value=v.slice(0,s)+a+sel+b+v.slice(e);ta.focus();ta.selectionStart=s+a.length;ta.selectionEnd=s+a.length+sel.length;rec();}function each(pre){var s=ta.selectionStart,e=ta.selectionEnd,v=ta.value;var ls=v.lastIndexOf("\\n",s-1)+1,le=v.indexOf("\\n",e);if(le<0)le=v.length;var block=v.slice(ls,le).split("\\n").map(function(l){return pre+l;}).join("\\n");ta.value=v.slice(0,ls)+block+v.slice(le);ta.focus();ta.selectionStart=ls+pre.length;ta.selectionEnd=ls+block.length;rec();}function link(img){var s=ta.selectionStart,e=ta.selectionEnd,v=ta.value,sel=v.slice(s,e)||(img?"\u56FE\u7247\u63CF\u8FF0":"\u94FE\u63A5\u6587\u5B57");var t=(img?"![":"[")+sel+"]()";ta.value=v.slice(0,s)+t+v.slice(e);ta.focus();var p=s+t.length-1;ta.selectionStart=p;ta.selectionEnd=p;rec();}function insert(txt,pos){var s=ta.selectionStart,e=ta.selectionEnd,v=ta.value;ta.value=v.slice(0,s)+txt+v.slice(e);ta.focus();var p=s+(pos==null?txt.length:pos);ta.selectionStart=p;ta.selectionEnd=p;rec();}var hist=[ta.value],hi=0;function rec(){var v=ta.value;if(hist[hi]===v)return;hist=hist.slice(0,hi+1);hist.push(v);if(hist.length>120)hist.shift();hi=hist.length-1;}function applyHistory(v){ta.value=v;ta.focus();ta.selectionStart=ta.selectionEnd=v.length;}function undo(){rec();if(hi>0){hi-=1;applyHistory(hist[hi]);}}function redo(){if(hi<hist.length-1){hi+=1;applyHistory(hist[hi]);}}ta.addEventListener("input",rec);function closeMenu(){if(menu)menu.classList.remove("open");if(emoji)emoji.classList.remove("open");}var owoLoaded=false,owoLoading=false;function owoRender(d){var gs=Object.keys(d).filter(function(n){var g=d[n];return g&&Array.isArray(g.container)&&g.container.length;});if(!gs.length){emoji.innerHTML="<div class=\\"md-owo-msg\\">\u6682\u65E0\u8868\u60C5</div>";return;}var tabs="",pages="";gs.forEach(function(n,i){tabs+="<button type=\\"button\\" class=\\"md-owo-tab"+(i?"":" active")+"\\" data-idx=\\""+i+"\\">"+n.replace(/[<>&"]/g,"")+"</button>";pages+="<div class=\\"md-owo-page"+(i?"":" active")+"\\" data-idx=\\""+i+"\\">"+d[n].container.map(function(it){if(!it||!it.text||!it.icon)return "";return "<button type=\\"button\\" class=\\"md-owo-item\\" data-text=\\""+String(it.text).replace(/"/g,"&quot;")+"\\" data-raw=\\""+(d[n].type!=="image"?"1":"0")+"\\">"+it.icon+"</button>";}).join("")+"</div>";});emoji.innerHTML=(gs.length>1?"<div class=\\"md-owo-tabs\\">"+tabs+"</div>":"")+"<div class=\\"md-owo-pages\\">"+pages+"</div>";}function owoLoad(){if(owoLoaded||owoLoading)return;owoLoading=true;emoji.innerHTML="<div class=\\"md-owo-msg\\">\u52A0\u8F7D\u4E2D\u2026</div>";fetch("/OwO.json",{credentials:"same-origin"}).then(function(r){if(!r.ok)throw 0;return r.json();}).then(function(d){owoLoaded=true;owoLoading=false;owoRender(d);}).catch(function(){owoLoading=false;emoji.innerHTML="<div class=\\"md-owo-msg\\">\u8868\u60C5\u52A0\u8F7D\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5</div>";});}bar.addEventListener("click",function(ev){var ob=ev.target.closest(".md-owo-item");if(ob){ev.preventDefault();var raw=ob.getAttribute("data-raw")==="1",t=ob.getAttribute("data-text")||"";insert(raw?t:"{:"+t+":}");return;}var tb=ev.target.closest(".md-owo-tab");if(tb){ev.preventDefault();var ix=tb.getAttribute("data-idx");emoji.querySelectorAll(".md-owo-tab").forEach(function(x){x.classList.toggle("active",x.getAttribute("data-idx")===ix);});emoji.querySelectorAll(".md-owo-page").forEach(function(x){x.classList.toggle("active",x.getAttribute("data-idx")===ix);});return;}var hb=ev.target.closest("button[data-h]");if(hb){ev.preventDefault();each("######".slice(0,Number(hb.getAttribute("data-h")))+" ");closeMenu();return;}var b=ev.target.closest("button[data-md]");if(!b)return;ev.preventDefault();var k=b.getAttribute("data-md");if(k==="h"){var o1=menu&&menu.classList.contains("open");closeMenu();if(menu&&!o1)menu.classList.add("open");return;}if(k==="emoji"){var o2=emoji&&emoji.classList.contains("open");closeMenu();if(emoji&&!o2){emoji.classList.add("open");owoLoad();}return;}closeMenu();switch(k){case "undo":undo();break;case "redo":redo();break;case "bold":surround("**","**","\u7C97\u4F53");break;case "italic":surround("*","*","\u659C\u4F53");break;case "underline":surround("<u>","</u>","\u4E0B\u5212\u7EBF");break;case "strike":surround("~~","~~","\u5220\u9664\u7EBF");break;case "code":surround("`","`","\u4EE3\u7801");break;case "quote":each("> ");break;case "ul":each("- ");break;case "ol":each("1. ");break;case "task":each("- [ ] ");break;case "codeblock":insert("```\\n\\n```",4);break;case "table":insert("\\n| \u52171 | \u52172 |\\n| --- | --- |\\n| \u5185\u5BB9 | \u5185\u5BB9 |\\n");break;case "hr":insert("\\n---\\n");break;case "link":link(false);break;case "image":link(true);break;case "music":insert("[Music url=\\"\\" title=\\"\\" author=\\"\\" pic=\\"\\"]",12);break;case "video":insert("[play]\\n\\n[/play]",7);break;}});document.addEventListener("click",function(ev){if(menu&&!bar.contains(ev.target))closeMenu();});})();</script>', adminShell(r ? "\u5199\u52A8\u6001" : "\u7F16\u8F91\u52A8\u6001", i);
}
function biliCookie() {
  return String(state.site && state.site.biliCookie || "").trim();
}
function biliGet(t, e, n) {
  return new Promise(function(r, a) {
    const i = Object.assign({ "User-Agent": BILI_UA, Accept: "application/json, text/plain, */*", "Accept-Language": "zh-CN,zh;q=0.9", Referer: "https://www.bilibili.com/" }, biliCookie() ? { Cookie: biliCookie() } : {}, n || {}), o = https.get(t, { headers: i, timeout: 12e3 }, function(i2) {
      const o2 = i2.statusCode || 0;
      if (-1 !== [301, 302, 303, 307, 308].indexOf(o2) && i2.headers.location && e < 5) {
        let o3;
        i2.resume();
        try {
          o3 = new URL(i2.headers.location, t).toString();
        } catch (t2) {
          return void a(t2);
        }
        return void r(biliGet(o3, e + 1, n));
      }
      const s = [];
      i2.on("data", function(t2) {
        s.push(t2);
      }), i2.on("end", function() {
        let e2 = Buffer.concat(s);
        try {
          const t2 = String(i2.headers["content-encoding"] || "");
          -1 !== t2.indexOf("gzip") ? e2 = zlib.gunzipSync(e2) : -1 !== t2.indexOf("deflate") ? e2 = zlib.inflateSync(e2) : -1 !== t2.indexOf("br") && (e2 = zlib.brotliDecompressSync(e2));
        } catch (t2) {
        }
        r({ status: o2, headers: i2.headers, body: e2.toString("utf8"), url: t });
      });
    });
    o.on("timeout", function() {
      o.destroy(new Error("\u8BF7\u6C42 B \u7AD9\u8D85\u65F6"));
    }), o.on("error", a);
  });
}
async function biliBvid(t) {
  let e;
  try {
    e = new URL(t);
  } catch (t2) {
    return { error: "\u65E0\u6548\u94FE\u63A5" };
  }
  if ("http:" !== e.protocol && "https:" !== e.protocol) return { error: "\u65E0\u6548\u94FE\u63A5" };
  if ("b23.tv" === e.hostname || "www.b23.tv" === e.hostname) {
    const n2 = await biliGet(e.toString(), 0);
    try {
      e = new URL(n2.url);
    } catch (t2) {
      return { error: "\u65E0\u6548\u94FE\u63A5" };
    }
  }
  if (-1 === ["www.bilibili.com", "m.bilibili.com", "bilibili.com"].indexOf(e.hostname)) return { error: "\u65E0\u6548\u94FE\u63A5" };
  const n = e.pathname.match(/\/video\/(BV[0-9A-Za-z]+)/);
  return n ? { bvid: n[1] } : { error: "\u65E0\u6548\u94FE\u63A5" };
}
function biliBvidFromUrl(t) {
  const e = String(t || "").match(/bilibili\.com\/video\/(BV[0-9A-Za-z]+)/i);
  return e ? e[1] : "";
}
async function biliJson(t) {
  const e = await biliGet(t, 0);
  try {
    return JSON.parse(e.body);
  } catch (t2) {
    return null;
  }
}
async function biliVideoUrl(t, e) {
  const n = await biliBvid(t);
  if (n.error) return n.error;
  const r = await biliJson("https://api.bilibili.com/x/player/pagelist?bvid=" + n.bvid);
  if (!r || 0 !== r.code || !Array.isArray(r.data) || !r.data.length) return "\u83B7\u53D6\u89C6\u9891\u5217\u8868\u5931\u8D25";
  if (e > r.data.length) return "\u9009\u96C6\u8D85\u51FA\u8303\u56F4";
  const a = r.data[e - 1].cid, i = await biliJson("https://api.bilibili.com/x/player/playurl?otype=json&fnver=0&fnval=3&player=3&qn=64&bvid=" + n.bvid + "&cid=" + a + "&platform=html5&high_quality=1"), o = i && i.data && i.data.durl && i.data.durl[0];
  return o && o.url ? o.url.replace("upos-hz-mirrorakam.akamaized.net", "upos-sz-estgoss.bilivideo.com") : "\u83B7\u53D6\u89C6\u9891\u5730\u5740\u5931\u8D25";
}
function biliDashTrackOk(t) {
  return !!(t && t.baseUrl && t.SegmentBase && t.SegmentBase.Initialization && t.SegmentBase.indexRange);
}
function biliPickVideo(t) {
  const e = (t || []).filter(biliDashTrackOk);
  if (!e.length) return null;
  const n = e.filter(function(t2) {
    return 80 === Number(t2.id);
  });
  if (n.length) return (r = n).find(function(t2) {
    return 7 === Number(t2.codecid);
  }) || r[0];
  var r;
  const a = e.filter(function(t2) {
    return 7 === Number(t2.codecid);
  });
  return a.length ? a.sort(function(t2, e2) {
    return Number(e2.id) - Number(t2.id);
  })[0] : e.sort(function(t2, e2) {
    return Number(e2.id) - Number(t2.id);
  })[0];
}
function biliPickAudio(t) {
  const e = (t || []).filter(biliDashTrackOk);
  if (!e.length) return null;
  const n = e.filter(function(t2) {
    return /mp4a/i.test(String(t2.codecs || "")) || /audio\/mp4/i.test(String(t2.mimeType || ""));
  });
  return (n.length ? n : e).sort(function(t2, e2) {
    return Number(e2.bandwidth) - Number(t2.bandwidth);
  })[0];
}
function biliDirectCandidates(t) {
  const e = [];
  t && t.baseUrl && e.push(String(t.baseUrl)), t && Array.isArray(t.backupUrl) && t.backupUrl.forEach(function(t2) {
    t2 && e.push(String(t2));
  });
  const n = [];
  return e.forEach(function(t2) {
    -1 === n.indexOf(t2) && n.push(t2);
  }), n;
}
function biliProbeDirect(t) {
  return new Promise(function(e) {
    let n;
    try {
      n = new URL(t);
    } catch (t2) {
      return void e(false);
    }
    let r = false, a = null;
    const i = function() {
      if (!r) {
        r = true, clearTimeout(a);
        try {
          o.destroy();
        } catch (t2) {
        }
        e(false);
      }
    }, o = https.request({ hostname: n.hostname, port: n.port || 443, path: n.pathname + n.search, method: "GET", servername: n.hostname, rejectUnauthorized: false, headers: { "User-Agent": BILI_UA, Accept: "*/*", Range: "bytes=0-1" } }, function(t2) {
      const n2 = t2.statusCode || 0, s = Number(t2.headers["content-length"] || 0), l = 206 === n2 || 200 === n2 && s > 0 && s <= 4096, c = function() {
        if (!r) {
          r = true, clearTimeout(a);
          try {
            o.destroy();
          } catch (t3) {
          }
          e(l);
        }
      };
      t2.on("data", c), t2.on("end", c), t2.on("error", function() {
        r || i();
      });
    });
    a = setTimeout(i, 5e3), o.on("error", function() {
      r || i();
    }), o.end();
  });
}
async function biliProbeMany(t) {
  const e = /* @__PURE__ */ new Map(), n = [];
  return t.forEach(function(t2) {
    const r = biliProbeCache.get(t2), a = r && r.ok ? BILI_STREAM_TTL : 6e4;
    r && Date.now() - r.at < a ? e.set(t2, !!r.ok) : n.push(t2);
  }), await Promise.all(n.map(async function(t2) {
    const n2 = await biliProbeDirect(t2);
    if (e.set(t2, n2), biliProbeCache.set(t2, { at: Date.now(), ok: n2 }), biliProbeCache.size > 256) {
      const t3 = biliProbeCache.keys().next();
      t3.done || biliProbeCache.delete(t3.value);
    }
  })), e;
}
function biliDirectUrls(t, e) {
  const n = biliDirectCandidates(t), r = n.filter(function(t2) {
    return -1 !== t2.indexOf("mcdn.bilivideo.cn");
  });
  if (r.length) return r;
  for (let t2 = 0; t2 < n.length; t2++) if (e.get(n[t2])) return [n[t2]];
  return [];
}
function biliBaseUrlsXml(t) {
  let e = "";
  for (let n = 0; n < t.length; n++) e += "<BaseURL>" + esc(t[n]) + "</BaseURL>";
  return e;
}
function biliSegmentBaseXml(t) {
  const e = t && t.SegmentBase || {};
  return '<SegmentBase indexRange="' + esc(e.indexRange || "") + '" indexRangeExact="true"><Initialization range="' + esc(e.Initialization || "") + '"/></SegmentBase>';
}
function biliMpdXml(t, e, n, r, a) {
  const i = "PT" + Math.max(1e-3, Number(n) || 0).toFixed(3) + "S", o = t.frameRate ? ' frameRate="' + esc(t.frameRate) + '"' : "";
  return '<?xml version="1.0" encoding="utf-8"?><MPD xmlns="urn:mpeg:dash:schema:mpd:2011" profiles="urn:mpeg:dash:profile:isoff-live:2011" type="static" mediaPresentationDuration="' + i + '" minBufferTime="PT1.5S"><Period id="0" start="PT0S" duration="' + i + '"><AdaptationSet id="1" contentType="video" mimeType="' + esc(t.mimeType || "video/mp4") + '" segmentAlignment="true" startWithSAP="1"><Representation id="video" bandwidth="' + (Number(t.bandwidth) || 0) + '" codecs="' + esc(t.codecs || "") + '" width="' + (Number(t.width) || 0) + '" height="' + (Number(t.height) || 0) + '"' + o + ">" + biliBaseUrlsXml(r) + biliSegmentBaseXml(t) + '</Representation></AdaptationSet><AdaptationSet id="2" contentType="audio" mimeType="' + esc(e.mimeType || "audio/mp4") + '" segmentAlignment="true" startWithSAP="1"><Representation id="audio" bandwidth="' + (Number(e.bandwidth) || 0) + '" codecs="' + esc(e.codecs || "mp4a.40.2") + '">' + biliBaseUrlsXml(a) + biliSegmentBaseXml(e) + "</Representation></AdaptationSet></Period></MPD>";
}
async function biliDashStream(t, e) {
  const n = await biliJson("https://api.bilibili.com/x/player/playurl?bvid=" + t + "&cid=" + e + "&qn=80&fnver=0&fnval=4048&fourk=1&platform=pc");
  if (!n || 0 !== n.code) throw new Error(n && n.message || "\u83B7\u53D6\u64AD\u653E\u4FE1\u606F\u5931\u8D25");
  const r = n.data && n.data.dash;
  if (!r) throw new Error("\u672A\u83B7\u53D6\u5230 DASH \u6D41\uFF0C1080P \u9700\u8981\u5728\u7AD9\u70B9\u8BBE\u7F6E\u4E2D\u914D\u7F6E B \u7AD9\u89E3\u6790 Cookie");
  const a = (r.video || []).filter(biliDashTrackOk), i = (r.audio || []).filter(biliDashTrackOk);
  if (!a.length || !i.length) throw new Error("DASH \u6D41\u7F3A\u5C11\u89C6\u9891\u6216\u97F3\u9891\u8F68\u9053");
  return { videos: a, audios: i, duration: Number(r.duration) || Number(n.data.timelength) / 1e3 || 0 };
}
async function biliStreamCached(t, e) {
  const n = t + ":" + e, r = biliStreamCache.get(n);
  if (r && Date.now() - r.at < BILI_STREAM_TTL) return r.stream;
  const a = await biliDashStream(t, e);
  if (biliStreamCache.set(n, { at: Date.now(), stream: a }), biliStreamCache.size > 64) {
    const t2 = biliStreamCache.keys().next();
    t2.done || biliStreamCache.delete(t2.value);
  }
  return a;
}
async function biliMpd(t) {
  const e = new URL(t.url, "http://localhost").searchParams, n = String(e.get("bvid") || "").trim();
  if (!/^BV[0-9A-Za-z]+$/.test(n)) throw new Error("\u65E0\u6548\u7684 BV \u53F7");
  let r = String(e.get("cid") || "").trim();
  if (!/^\d+$/.test(r)) {
    const t2 = await biliJson("https://api.bilibili.com/x/player/pagelist?bvid=" + n);
    if (!t2 || 0 !== t2.code || !Array.isArray(t2.data) || !t2.data.length) throw new Error("\u83B7\u53D6\u89C6\u9891\u5217\u8868\u5931\u8D25");
    r = String(t2.data[0].cid);
  }
  const a = await biliStreamCached(n, r), i = [];
  a.videos.concat(a.audios).forEach(function(t2) {
    const e2 = biliDirectCandidates(t2);
    e2.some(function(t3) {
      return -1 !== t3.indexOf("mcdn.bilivideo.cn");
    }) || e2.forEach(function(t3) {
      -1 === i.indexOf(t3) && i.push(t3);
    });
  });
  const o = i.length ? await biliProbeMany(i) : /* @__PURE__ */ new Map(), s = a.videos.filter(function(t2) {
    return biliDirectUrls(t2, o).length > 0;
  }), l = a.audios.filter(function(t2) {
    return biliDirectUrls(t2, o).length > 0;
  }), c = biliPickVideo(s) || biliPickVideo(a.videos), d = biliPickAudio(l) || biliPickAudio(a.audios);
  if (!c || !d) throw new Error("DASH \u6D41\u7F3A\u5C11\u89C6\u9891\u6216\u97F3\u9891\u8F68\u9053");
  let u = biliDirectUrls(c, o), p = biliDirectUrls(d, o);
  return u.length || (u = biliDirectCandidates(c)), p.length || (p = biliDirectCandidates(d)), biliMpdXml(c, d, a.duration, u, p);
}
async function biliCoverUrl(t) {
  const e = await biliBvid(t);
  if (e.error) return e.error;
  const n = await biliJson("https://api.bilibili.com/x/web-interface/view?bvid=" + e.bvid);
  if (n && n.data && n.data.pic) return n.data.pic;
  let r = "";
  try {
    const t2 = await biliJson("https://api.bilibili.com/x/frontend/finger/spi");
    r = t2 && t2.data && (t2.data.b_3 || t2.data.buvid3) || "";
  } catch (t2) {
  }
  if (r) try {
    const t2 = await biliGet("https://api.bilibili.com/x/web-interface/view?bvid=" + e.bvid, 0, { Cookie: "buvid3=" + r, Referer: "https://www.bilibili.com/video/" + e.bvid }), n2 = JSON.parse(t2.body);
    if (n2 && n2.data && n2.data.pic) return n2.data.pic;
  } catch (t2) {
  }
  const a = ["https://www.bilibili.com/video/" + e.bvid, "https://m.bilibili.com/video/" + e.bvid];
  for (let e2 = 0; e2 < a.length; e2++) try {
    const t2 = await biliGet(a[e2], 0, { Accept: "text/html,application/xhtml+xml", Cookie: r ? "buvid3=" + r : "", Referer: "https://www.bilibili.com/" }), n2 = t2.body.match(/<meta[^>]+(?:property|name)="og:image"[^>]+content="([^"]+)"/i) || t2.body.match(/<meta[^>]+content="([^"]+)"[^>]+(?:property|name)="og:image"/i);
    if (n2) return 0 === n2[1].indexOf("//") ? "https:" + n2[1] : n2[1];
  } catch (t2) {
  }
  return "\u83B7\u53D6\u5C01\u9762\u5931\u8D25";
}
function biliText(t, e, n) {
  t.statusCode = e, t.setHeader("Content-Type", "text/plain; charset=utf-8"), t.setHeader("Cache-Control", "no-store"), t.end(n);
}
async function handleBili(t, e) {
  e.setHeader("Referrer-Policy", "no-referrer");
  const n = new URL(t.url, "http://localhost").searchParams, r = (n.get("url") || "").trim(), a = Math.max(1, Math.floor(Number(n.get("p") || 1)) || 1), i = "p" === n.get("t");
  if (r) try {
    const t2 = i ? await biliCoverUrl(r) : await biliVideoUrl(r, a);
    if (/失败|无效|超出范围/.test(t2) && -1 === t2.indexOf("://")) return void biliText(e, 200, t2);
    e.statusCode = 302, e.setHeader("Location", t2), e.setHeader("Cache-Control", "no-store"), e.end();
  } catch (t2) {
    biliText(e, 502, "\u83B7\u53D6\u5931\u8D25\uFF1A" + (t2 && t2.message ? t2.message : "\u7F51\u7EDC\u9519\u8BEF"));
  }
  else biliText(e, 400, "\u89C6\u9891\u94FE\u63A5\u4E0D\u80FD\u4E3A\u7A7A");
}
async function handleBiliShort(t, e, n) {
  try {
    const t2 = await biliVideoUrl("https://www.bilibili.com/video/" + n, 1);
    if (/失败|无效|超出范围/.test(t2) && -1 === t2.indexOf("://")) return void biliText(e, 502, t2);
    e.statusCode = 302, e.setHeader("Location", t2), e.setHeader("Cache-Control", "no-store"), e.end();
  } catch (t2) {
    biliText(e, 502, "\u83B7\u53D6\u5931\u8D25\uFF1A" + (t2 && t2.message ? t2.message : "\u7F51\u7EDC\u9519\u8BEF"));
  }
}
function publicOrigin(t) {
  const e = t.headers.host || "localhost";
  return (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(e) ? String(t.headers["x-forwarded-proto"] || "").split(",")[0].trim() || "http" : "https") + "://" + e;
}
function extractFirstUrl(t) {
  const e = /https?:\/\/[A-Za-z0-9\-._~:\/?#\[\]@!$&'()*+,;=%]+/i.exec(String(t || ""));
  return e ? e[0] : "";
}
function detectLinkType(t) {
  let e;
  try {
    e = new URL(t);
  } catch (t2) {
    return "";
  }
  const n = e.hostname.toLowerCase();
  return "bilibili.com" === n || /\.bilibili\.com$/.test(n) || "b23.tv" === n || /\.b23\.tv$/.test(n) ? "bilibili" : "douyin.com" === n || /\.douyin\.com$/.test(n) || "iesdouyin.com" === n || /\.iesdouyin\.com$/.test(n) ? "douyin" : /\.m3u8(?:$|\?)/i.test(t) ? "m3u8" : "";
}
function m3u8Resolve(t, e) {
  try {
    return new URL(e, t).href;
  } catch (t2) {
    return e;
  }
}
function m3u8Mode(t) {
  let e = "";
  try {
    e = new URL(t).hostname.toLowerCase();
  } catch (t2) {
  }
  return /ffzy|dytt|phimgood|feifei/.test(e) ? "discontinuity" : /xgplay/.test(e) ? "segments" : "none";
}
async function fetchPlaylist(t) {
  const e = await fetch(t, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36", Accept: "*/*" }, signal: AbortSignal.timeout(6e4) });
  if (!e.ok) throw new Error("HTTP " + e.status);
  const n = await e.text();
  if (-1 === n.indexOf("#EXTM3U")) throw new Error("\u8FD4\u56DE\u5185\u5BB9\u4E0D\u662F\u6709\u6548\u7684 m3u8");
  return { content: n, url: e.url || t };
}
function firstStreamUri(t) {
  const e = t.split(/\r?\n/);
  for (let t2 = 0; t2 < e.length; t2++) if (0 === e[t2].trim().indexOf("#EXT-X-STREAM-INF")) for (let n = t2 + 1; n < e.length; n++) {
    const t3 = e[n].trim();
    if (t3 && "#" !== t3.charAt(0)) return t3;
  }
  return null;
}
function processM3u8(t, e, n) {
  const r = t.split(/\r?\n/), a = /* @__PURE__ */ new Set();
  if ("segments" === n) {
    let t2 = 0, e2 = 0;
    r.forEach(function(n2, i2) {
      const o = n2.trim();
      if (o && "#" !== o.charAt(0)) {
        if (t2++, t2 >= 150 && t2 <= 154) for (let t3 = e2; t3 <= i2; t3++) 0 !== r[t3].trim().indexOf("#EXT-X-DISCONTINUITY") && a.add(t3);
        e2 = i2 + 1;
      }
    });
  } else if ("discontinuity" === n) {
    const t2 = [];
    let e2 = -1;
    r.forEach(function(n2, r2) {
      const a2 = n2.trim();
      "#EXT-X-DISCONTINUITY" === a2 ? t2.push(r2) : "#EXT-X-ENDLIST" === a2 && (e2 = r2);
    });
    for (let n2 = 1; n2 < t2.length; n2 += 2) {
      const r2 = t2[n2], i2 = n2 + 1 < t2.length ? t2[n2 + 1] : e2;
      if (i2 > r2) for (let t3 = r2; t3 <= i2; t3++) t3 !== e2 && a.add(t3);
    }
  }
  const i = [];
  return r.forEach(function(t2, n2) {
    if (a.has(n2)) return;
    const r2 = t2.trim();
    r2 && "#" !== r2.charAt(0) ? i.push(m3u8Resolve(e, r2)) : i.push(t2);
  }), i.join("\n");
}
async function buildM3u8(t) {
  let e = await fetchPlaylist(t), n = e.url, r = e.content;
  if (-1 !== r.indexOf("#EXT-X-STREAM-INF")) {
    const t2 = firstStreamUri(r);
    if (!t2) throw new Error("\u4E3B m3u8 \u4E2D\u672A\u627E\u5230\u5B50 m3u8 \u5730\u5740");
    const e2 = await fetchPlaylist(m3u8Resolve(n, t2));
    n = e2.url, r = e2.content;
  }
  return processM3u8(r, n, m3u8Mode(t));
}
async function handleM3u8(t, e) {
  const n = new URL(t.url, "http://localhost").searchParams, r = (n.get("url") || "").trim();
  if (n.has("raw")) await serveM3u8Raw(e, r);
  else if (e.setHeader("Access-Control-Allow-Origin", "*"), e.setHeader("Cache-Control", "no-store"), r) try {
    await buildM3u8(r), jsonSend(e, 200, { code: 200, url: publicOrigin(t) + "/hls/" + m3u8PathEncode(r) });
  } catch (t2) {
    jsonSend(e, 502, { code: 502, msg: "\u65E0\u6CD5\u83B7\u53D6 m3u8\uFF1A" + (t2 && t2.message ? t2.message : "\u7F51\u7EDC\u9519\u8BEF") });
  }
  else jsonSend(e, 400, { code: 400, msg: "\u8BF7\u63D0\u4F9B m3u8 \u5730\u5740" });
}
function m3u8PathEncode(t) {
  return encodeURIComponent(t).replace(/%2F/gi, "/").replace(/%3A/gi, ":");
}
async function serveM3u8Raw(t, e) {
  if (t.setHeader("Access-Control-Allow-Origin", "*"), t.setHeader("Cache-Control", "no-store"), !e) return t.statusCode = 400, t.setHeader("Content-Type", "text/plain; charset=utf-8"), void t.end("\u8BF7\u63D0\u4F9B m3u8 \u5730\u5740");
  try {
    const n = await buildM3u8(e);
    t.statusCode = 200, t.setHeader("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8"), t.end(n);
  } catch (e2) {
    t.statusCode = 502, t.setHeader("Content-Type", "text/plain; charset=utf-8"), t.end("\u65E0\u6CD5\u83B7\u53D6 m3u8\uFF1A" + (e2 && e2.message ? e2.message : "\u7F51\u7EDC\u9519\u8BEF"));
  }
}
async function douyinExpand(t) {
  let e = t;
  for (let n = 0; n < 5; n++) {
    const n2 = await fetch(e, { redirect: "manual", headers: { "User-Agent": DOUYIN_UA, Cookie: DOUYIN_COOKIE }, signal: AbortSignal.timeout(15e3) });
    if (n2.status >= 300 && n2.status < 400) {
      const r = n2.headers.get("location");
      if (!r) return e;
      try {
        e = new URL(r, e).href;
      } catch (t2) {
        return e;
      }
      continue;
    }
    return n2.status >= 400 ? e : n2.url || e;
  }
  return e;
}
function findDouyinVideoId(t) {
  const e = [["loaderData", "video_(id)/page", "videoInfoRes", "item_list", 0, "video"], ["videoInfoRes", "item_list", 0, "video"], ["item_list", 0, "video"]];
  for (const n of e) {
    let e2 = t;
    for (const t2 of n) {
      if (!e2 || "object" != typeof e2 || !(t2 in e2)) {
        e2 = null;
        break;
      }
      e2 = e2[t2];
    }
    if (e2 && "object" == typeof e2) for (const t2 of ["play_addr", "download_addr", "play_addr_lowbr"]) {
      const n2 = e2[t2];
      if (!n2 || "object" != typeof n2) continue;
      if ("string" == typeof n2.uri && /^v\d{1,2}[0-9a-z]{14,}$/i.test(n2.uri)) return n2.uri;
      const r = n2.url_list && n2.url_list[0];
      if ("string" == typeof r) {
        const t3 = /[?&]video_id=(v\d{1,2}[0-9a-z]{14,})/i.exec(r);
        if (t3) return t3[1];
      }
    }
  }
  return findDouyinVideoIdDeep(t);
}
function findDouyinVideoIdDeep(t) {
  if (Array.isArray(t)) {
    for (const e of t) {
      const t2 = findDouyinVideoIdDeep(e);
      if (t2) return t2;
    }
    return null;
  }
  if (t && "object" == typeof t) for (const e of Object.keys(t)) {
    const n = t[e];
    if ("string" == typeof n && /^v\d{1,2}[0-9a-z]{14,}$/i.test(n)) return n;
    const r = findDouyinVideoIdDeep(n);
    if (r) return r;
  }
  return null;
}
async function douyinFetchSharePage(t, e) {
  const n = await fetch("https://www.iesdouyin.com/share/video/" + t, { redirect: "follow", headers: { "User-Agent": DOUYIN_MOBILE_UA, Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "Accept-Language": "zh-CN,zh;q=0.9", Referer: "https://www.douyin.com/", Cookie: e || "" }, signal: AbortSignal.timeout(15e3) });
  if (!n.ok) return null;
  const r = await n.text();
  let a = "";
  try {
    (n.headers.getSetCookie ? n.headers.getSetCookie() : []).forEach(function(t2) {
      const e2 = /^ttwid=([^;]+)/i.exec(t2);
      e2 && (a = e2[1]);
    });
  } catch (t2) {
  }
  const i = /window\._ROUTER_DATA\s*=\s*(.*?)<\/script>/s.exec(r) || /window\.__INITIAL_STATE__\s*=\s*(.*?)<\/script>/s.exec(r);
  if (!i) return { data: null, ttwid: a };
  let o;
  try {
    o = JSON.parse(i[1].trim().replace(/;$/, ""));
  } catch (t2) {
    o = null;
  }
  return { data: o, ttwid: a };
}
async function douyinVideoId(t) {
  const e = await douyinExpand(t), n = /(?:video|note)\/(\d+)/.exec(e);
  if (!n) throw new Error("\u65E0\u6CD5\u4ECE\u94FE\u63A5\u4E2D\u63D0\u53D6\u89C6\u9891 ID\uFF0C\u8BF7\u786E\u8BA4\u5206\u4EAB\u94FE\u63A5\u5B8C\u6574");
  let r = DOUYIN_COOKIE;
  for (let t2 = 0; t2 < 2; t2++) {
    const e2 = await douyinFetchSharePage(n[1], r);
    if (!e2 || !e2.data) return "";
    const a = findDouyinVideoId(e2.data);
    if (a) return a;
    0 === t2 && e2.ttwid && (r = /ttwid=/.test(r) ? r.replace(/ttwid=[^;]+/, "ttwid=" + e2.ttwid) : "ttwid=" + e2.ttwid + "; " + r);
  }
  return "";
}
function adminToolsPage() {
  let t = "";
  return t += '<div class="card"><h2>\u89E3\u6790\u5DE5\u5177</h2><p class="muted">\u652F\u6301 B \u7AD9\u89C6\u9891\u3001\u6296\u97F3\u5206\u4EAB\u94FE\u63A5\u3001m3u8 \u64AD\u653E\u5730\u5740\uFF1BB \u7AD9\u89E3\u6790\u8FD4\u56DE\u672C\u7AD9\u77ED\u94FE /b/BVxxxx\uFF0C\u6253\u5F00\u5373 302 \u8DF3\u8F6C 720P \u89C6\u9891\u76F4\u94FE\u3002</p><input type="hidden" id="fc-tool-csrf" value="' + csrf() + '"><label>\u94FE\u63A5<input id="fc-tool-input" type="text" placeholder="https://www.bilibili.com/video/BV... \u6216\u6296\u97F3\u5206\u4EAB\u94FE\u63A5" style="width:100%;box-sizing:border-box"></label><button class="btn" id="fc-tool-run" type="button">\u89E3\u6790</button><div id="fc-tool-result" style="margin-top:14px"></div></div>', t += `<script>
(function () {
  var input = document.getElementById("fc-tool-input");
  var run = document.getElementById("fc-tool-run");
  var box = document.getElementById("fc-tool-result");
  var LINK = /https?:\\/\\/[A-Za-z0-9\\-._~:\\/?#\\[\\]@!$&'()*+,;=%]+/i;
  var SUPPORTED = /(bilibili\\.com|b23\\.tv|douyin\\.com|iesdouyin\\.com)/i;
  function clean() {
    var v = input.value;
    var m = v.match(LINK);
    if (m && SUPPORTED.test(m[0]) && v.trim() !== m[0]) input.value = m[0];
  }
  input.addEventListener("input", clean);
  input.addEventListener("paste", function () { setTimeout(clean, 0); });
  function clearBox() { while (box.firstChild) box.removeChild(box.firstChild); }
  function showError(msg) {
    clearBox();
    var d = document.createElement("div");
    d.className = "msg err";
    d.textContent = msg;
    box.appendChild(d);
  }
  function showResult(data) {
    clearBox();
    var ok = document.createElement("div");
    ok.className = "msg ok";
    ok.textContent = "\u89E3\u6790\u6210\u529F" + (data.kind ? "\uFF08" + data.kind + "\uFF09" : "");
    box.appendChild(ok);
    var rows = [];
    if (data.video) rows.push(["\u89C6\u9891\uFF081080P m4s\uFF09", data.video]);
    if (data.audio) rows.push(["\u97F3\u9891\uFF08m4s\uFF09", data.audio]);
    if (data.mpd) rows.push(["MPD\uFF08dash.js\uFF09", data.mpd]);
    if (!rows.length && data.url) rows.push([data.kind || "\u94FE\u63A5", data.url]);
    rows.forEach(function (item) {
      var row = document.createElement("div");
      row.style.marginTop = "10px";
      row.style.wordBreak = "break-all";
      var lab = document.createElement("div");
      lab.style.fontSize = "12px";
      lab.style.opacity = "0.7";
      lab.textContent = item[0];
      var a = document.createElement("a");
      a.href = item[1]; a.target = "_blank"; a.rel = "noopener";
      a.textContent = item[1];
      var btn = document.createElement("button");
      btn.className = "btn gray";
      btn.style.marginLeft = "8px";
      btn.textContent = "\u590D\u5236";
      btn.onclick = function () {
        if (!navigator.clipboard) return;
        navigator.clipboard.writeText(item[1]).then(function () { btn.textContent = "\u5DF2\u590D\u5236"; }, function () { btn.textContent = "\u590D\u5236\u5931\u8D25"; });
      };
      row.appendChild(lab);
      row.appendChild(a);
      row.appendChild(btn);
      box.appendChild(row);
    });
  }
  run.addEventListener("click", function () {
    var text = input.value.trim();
    if (!text) { showError("\u8BF7\u5148\u7C98\u8D34\u94FE\u63A5"); return; }
    run.disabled = true;
    run.textContent = "\u89E3\u6790\u4E2D\u2026";
    fetch("/tools/parse", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "csrf=" + encodeURIComponent(document.getElementById("fc-tool-csrf").value)
        + "&text=" + encodeURIComponent(text)
    }).then(function (r) { return r.json(); }).then(function (data) {
      if (data && (data.video || data.url)) showResult(data);
      else showError((data && data.error) || "\u89E3\u6790\u5931\u8D25");
    }).catch(function () { showError("\u7F51\u7EDC\u9519\u8BEF\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5"); }).then(function () {
      run.disabled = false;
      run.textContent = "\u89E3\u6790";
    });
  });
})();
</script>`, adminShell("\u89E3\u6790\u5DE5\u5177", t, true);
}
async function handleToolParse(t, e) {
  let n;
  try {
    n = await readBody(t);
  } catch (t2) {
    return void jsonSend(e, 400, { error: "\u8BF7\u6C42\u65E0\u6548" });
  }
  if (!safeEqual(n.get("csrf") || "", csrf())) return void jsonSend(e, 403, { error: "\u9875\u9762\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5" });
  const r = extractFirstUrl(n.get("text") || "");
  if (!r) return void jsonSend(e, 400, { error: "\u6CA1\u6709\u8BC6\u522B\u5230\u94FE\u63A5" });
  const a = detectLinkType(r);
  if (a) try {
    if ("bilibili" === a) {
      const n2 = await biliBvid(r);
      return n2.error ? void jsonSend(e, 400, { error: n2.error }) : void jsonSend(e, 200, { kind: "B\u7AD9", url: publicOrigin(t) + "/b/" + encodeURIComponent(n2.bvid) });
    }
    if ("douyin" === a) {
      const t2 = await douyinVideoId(r);
      return t2 ? void jsonSend(e, 200, { kind: "\u6296\u97F3", url: "https://aweme.snssdk.com/aweme/v1/play/?video_id=" + t2 + "&ratio=1080p&line=0" }) : void jsonSend(e, 502, { error: "\u89E3\u6790\u5931\u8D25\uFF1A\u672A\u53D6\u5230\u89C6\u9891\u4FE1\u606F\uFF0C\u53EF\u80FD\u88AB\u98CE\u63A7\u6216 Cookie \u5931\u6548" });
    }
    if (!await buildM3u8(r)) return void jsonSend(e, 502, { error: "m3u8 \u5904\u7406\u5931\u8D25" });
    jsonSend(e, 200, { kind: "m3u8", url: publicOrigin(t) + "/hls/" + m3u8PathEncode(r) });
  } catch (t2) {
    jsonSend(e, 502, { error: "\u89E3\u6790\u5931\u8D25\uFF1A" + (t2 && t2.message ? t2.message : "\u7F51\u7EDC\u9519\u8BEF") });
  }
  else jsonSend(e, 400, { error: "\u6682\u4E0D\u652F\u6301\u8BE5\u94FE\u63A5\uFF08\u4EC5\u652F\u6301 B \u7AD9\u3001\u6296\u97F3\u3001m3u8\uFF09" });
}
function notFound(t, e) {
  htmlSend(e, shell({ archiveTitle: "404", body: '<div class="fc-detail-bar"><a class="fc-detail-back" href="/">\u8FD4\u56DE</a><span class="fc-detail-title">404</span></div><div class="fc-empty">\u9875\u9762\u4E0D\u5B58\u5728</div>', admin: isAdmin(t) }), 404);
}
function handleLike(t, e) {
  readBody(t).then(function(t2) {
    const n = Number(t2.get("cid") || 0), r = "1" === t2.get("cancel"), a = String(n);
    if (!n || !state.posts.some(function(t3) {
      return t3.cid === n;
    })) return void jsonSend(e, { error: "\u52A8\u6001\u4E0D\u5B58\u5728" });
    let i = Number(state.likes[a] || 0);
    r ? i = Math.max(0, i - 1) : i += 1, state.likes[a] = i, saveState(), jsonSend(e, { count: i });
  });
}
function handleComment(t, e) {
  readBody(t).then(function(n) {
    const r = Number(n.get("cid") || 0), a = state.posts.find(function(t2) {
      return t2.cid === r;
    });
    if (!a) return void jsonSend(e, { error: "\u52A8\u6001\u4E0D\u5B58\u5728" });
    if (!a.commentsOpen) return void jsonSend(e, { error: "\u8BC4\u8BBA\u5DF2\u5173\u95ED" });
    if (!safeEqual(n.get("_") || "", hmac("c:" + r))) return void jsonSend(e, { error: "\u9875\u9762\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5" });
    const i = (n.get("text") || "").trim(), o = currentUser(t), s = !!o;
    let l = (n.get("author") || "").trim(), c = (n.get("mail") || "").trim(), d = (n.get("url") || "").trim();
    const u = Number(n.get("parent") || 0) || 0;
    if (!i) return void jsonSend(e, { error: "\u8BF7\u8F93\u5165\u8BC4\u8BBA\u5185\u5BB9" });
    if (i.length > 2e3) return void jsonSend(e, { error: "\u8BC4\u8BBA\u5185\u5BB9\u8FC7\u957F" });
    if (o) l = o.nickname || o.username, c = o.mail || "", d = "";
    else {
      if (!l) return void jsonSend(e, { error: "\u8BF7\u586B\u5199\u6635\u79F0" });
      if (!c) return void jsonSend(e, { error: "\u8BF7\u586B\u5199\u90AE\u7BB1" });
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c)) return void jsonSend(e, { error: "\u90AE\u7BB1\u683C\u5F0F\u4E0D\u6B63\u786E" });
      if (d && !/^https?:\/\//i.test(d)) return void jsonSend(e, { error: "\u7F51\u7AD9\u5730\u5740\u9700\u4EE5 http(s):// \u5F00\u5934" });
    }
    const p = state.comments.reduce(function(t2, e2) {
      return Math.max(t2, e2.coid);
    }, 0) + 1;
    state.comments.push({ coid: p, cid: r, author: l.slice(0, 40), mail: c.slice(0, 120), url: d.slice(0, 200), text: i, created: Math.floor(Date.now() / 1e3), parent: u, status: "approved" }), saveState(), notifyCommentMail(a, state.comments[state.comments.length - 1], u, publicOrigin(t));
    const m = "1" === n.get("listall"), f = approvedComments(r).length, h = m ? null : Math.max(1, Number(opt("inlineComments", 5)) || 5), g = commentsHtml(r, "/post/" + r + "/", f, h), b = s ? [] : ["__typecho_remember_author=" + encodeURIComponent(l) + "; Path=/; Max-Age=2592000; SameSite=Lax", "__typecho_remember_mail=" + encodeURIComponent(c) + "; Path=/; Max-Age=2592000; SameSite=Lax", "__typecho_remember_url=" + encodeURIComponent(d) + "; Path=/; Max-Age=2592000; SameSite=Lax"], v = o ? o.mail ? mailAvatar(o.mail) : ownerAvatar() : mailAvatar(c);
    jsonSend(e, { list: g, avatar: v, total: f }, b.length ? { "Set-Cookie": b } : void 0);
  });
}
var http, fs, path, os, crypto, https, net, tls, zlib, PUBLIC, DATA_DIR, DATA_FILE, DATA_DB, DB_KEY, PORT, ENV_PASSWORD, APP_VER, db, dbUnavailable, STORAGE_TYPES, storageCfg, kvReady, kvNote, kvDirty, kvPushing, kvPushTimer, state, mailCodes, captchas, owoMap, mdFnCtx, MIME, ROOT_FILES, BILI_UA, biliProbeCache, biliStreamCache, BILI_STREAM_TTL, DOUYIN_COOKIE, DOUYIN_UA, DOUYIN_MOBILE_UA, server;
var init_server = __esm({
  "server.js"() {
    "use strict";
    http = __require("http");
    fs = __require("fs");
    path = __require("path");
    os = __require("os");
    crypto = __require("crypto");
    https = __require("https");
    net = __require("net");
    tls = __require("tls");
    zlib = __require("zlib");
    PUBLIC = path.join("/tmp/fc-app", "public");
    DATA_DIR = path.join("/tmp/fc-app", "data");
    DATA_FILE = path.join(DATA_DIR, "data.json");
    DATA_DB = path.join(DATA_DIR, "data.db");
    DB_KEY = "state";
    PORT = Number(process.env.PORT || 8e3);
    ENV_PASSWORD = process.env.ADMIN_PASSWORD || "FC-9Qm2Vx7Kp4Rt6Wz";
    APP_VER = () => {
      try {
        return String(Math.floor(fs.statSync(path.join(PUBLIC, "app.min.js")).mtimeMs));
      } catch (t) {
        return "1";
      }
    };
    db = null;
    dbUnavailable = false;
    STORAGE_TYPES = ["sqlite", "upstash", "redis", "mysql", "postgres", "supabase"];
    storageCfg = { type: "sqlite" };
    kvReady = false;
    kvNote = "";
    kvDirty = false;
    kvPushing = false;
    kvPushTimer = null;
    state = loadState();
    if (applyStorageConfig(), state.adminEnvHash !== crypto.createHash("sha256").update(ENV_PASSWORD).digest("hex")) {
      const t = state.users.find(function(t2) {
        return "admin" === t2.role;
      });
      if (t) {
        const e = makeAdmin(ENV_PASSWORD);
        t.salt = e.salt, t.hash = e.hash;
      }
      state.adminEnvHash = crypto.createHash("sha256").update(ENV_PASSWORD).digest("hex"), saveState();
    }
    mailCodes = /* @__PURE__ */ new Map();
    SmtpConn.prototype.attach = function(t) {
      const e = this;
      this.sock && (this.sock.removeAllListeners("data"), this.sock.removeAllListeners("error"), this.sock.removeAllListeners("close"), this.sock.removeAllListeners("timeout")), this.sock = t, t.setEncoding("utf8"), t.setTimeout(2e4), t.on("data", function(t2) {
        e.onData(t2);
      }), t.on("error", function(t2) {
        e.fail(t2);
      }), t.on("close", function() {
        e.fail(new Error("SMTP \u8FDE\u63A5\u5DF2\u5173\u95ED"));
      }), t.on("timeout", function() {
        e.fail(new Error("SMTP \u8FDE\u63A5\u8D85\u65F6"));
      });
    }, SmtpConn.prototype.onData = function(t) {
      let e;
      for (this.buf += t; (e = this.buf.indexOf("\n")) >= 0; ) {
        const t2 = this.buf.slice(0, e).replace(/\r$/, "");
        if (this.buf = this.buf.slice(e + 1), this.acc.push(t2), /^\d{3}(?:\s|$)/.test(t2)) {
          const t3 = this.acc.join("\n");
          this.acc = [];
          const e2 = this.waiters.shift();
          e2 ? e2.resolve(t3) : this.ready.push(t3);
        }
      }
    }, SmtpConn.prototype.fail = function(t) {
      if (!this.error) for (this.error = t; this.waiters.length; ) this.waiters.shift().reject(t);
    }, SmtpConn.prototype.read = function() {
      if (this.ready.length) return Promise.resolve(this.ready.shift());
      if (this.error) return Promise.reject(this.error);
      const t = this;
      return new Promise(function(e, n) {
        t.waiters.push({ resolve: e, reject: n });
      });
    }, SmtpConn.prototype.write = function(t) {
      const e = this;
      return new Promise(function(n, r) {
        e.error ? r(e.error) : e.sock.write(t, function(t2) {
          t2 ? r(t2) : n();
        });
      });
    }, SmtpConn.prototype.cmd = function(t) {
      return this.write(t + "\r\n").then(this.read.bind(this));
    }, SmtpConn.prototype.close = function() {
      try {
        this.sock.destroy();
      } catch (t) {
      }
    };
    captchas = /* @__PURE__ */ new Map();
    owoMap = null;
    mdFnCtx = null;
    MIME = { ".css": "text/css; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".map": "application/json; charset=utf-8" };
    ROOT_FILES = ["/style.min.css", "/app.min.js", "/OwO.json", "/screenshot.webp"];
    BILI_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_14_6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
    biliProbeCache = /* @__PURE__ */ new Map();
    biliStreamCache = /* @__PURE__ */ new Map();
    BILI_STREAM_TTL = 3e5;
    DOUYIN_COOKIE = process.env.DOUYIN_COOKIE || "ttwid=1%7CRejU7p-9wM-Qu_kG3IwTGTUCLrZHqB14nkyV-aaViJI%7C1790666684%7Cc31a024ddfe52459acaff945bb806643c229e0682cbced738176c70945f676a2";
    DOUYIN_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    DOUYIN_MOBILE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
    server = http.createServer(async function(t, e) {
      let n, r;
      try {
        n = new URL(t.url, "http://localhost");
      } catch (t2) {
        return void send(e, 400, "Bad Request");
      }
      try {
        r = decodeURIComponent(n.pathname);
      } catch (t2) {
        r = n.pathname;
      }
      if (r.length > 1 && "/" === r.charAt(r.length - 1) && (r = r.slice(0, -1)), serveStatic(t, e, r)) return;
      if (!state.installed) return "/install" === r && "GET" === t.method ? void htmlSend(e, installPage("")) : "/install" === r && "POST" === t.method ? void handleInstall(t, e) : void redirect(e, "/install");
      if ("/install" === r) return void redirect(e, "/");
      if ("GET" === t.method && ("/b" === r || "/bili" === r)) return void handleBili(t, e);
      if ("GET" === t.method && "/m3u8" === r) return void handleM3u8(t, e);
      const a = r.match(/^\/hls\/(.+)$/);
      if ("GET" === t.method && a) {
        let n2 = a[1];
        try {
          n2 = decodeURIComponent(n2);
        } catch (t2) {
        }
        return n2 = n2.replace(/^(https?):\/+/i, "$1://"), void await serveM3u8Raw(e, n2.trim());
      }
      const i = r.match(/^\/b\/(BV[0-9A-Za-z]+)$/);
      if ("GET" === t.method && i) return void await handleBiliShort(t, e, i[1]);
      if ("POST" === t.method && -1 !== ["/like.php", "/comments-ajax.php", "/admin/save", "/admin/delete", "/admin/settings", "/admin/password", "/admin/profile", "/admin/register", "/admin/reset", "/admin/comment-update", "/admin/comment-status", "/admin/comment-delete", "/admin/user-update", "/admin/user-delete"].indexOf(r) && await pullBeforeWrite(), "POST" === t.method && "/like.php" === r) return void handleLike(t, e);
      if ("POST" === t.method && "/comments-ajax.php" === r) return void handleComment(t, e);
      if (("POST" === t.method || "GET" === t.method) && "/forget.php" === r) return void redirect(e, "/", ["__typecho_remember_author=; Path=/; Max-Age=0; SameSite=Lax", "__typecho_remember_mail=; Path=/; Max-Age=0; SameSite=Lax", "__typecho_remember_url=; Path=/; Max-Age=0; SameSite=Lax"]);
      if ("GET" === t.method && "/admin/captcha" === r) return void jsonSend(e, issueCaptcha());
      if ("POST" === t.method && "/admin/mail-code" === r) return void readBody(t).then(function(t2) {
        if (!safeEqual(t2.get("csrf") || "", csrf())) return void jsonSend(e, { error: "\u9875\u9762\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5" });
        if ("1" === opt("captchaEnabled", "0")) {
          const n3 = checkCaptcha(t2.get("captchaId"), t2.get("captcha"));
          if (n3) return void jsonSend(e, { error: n3 });
        }
        const n2 = "reset" === t2.get("scene") ? "reset" : "register", r2 = String(t2.get("mail") || "").trim();
        if (!mailConfigured()) return void jsonSend(e, { error: "\u7AD9\u70B9\u5C1A\u672A\u5F00\u542F\u90AE\u4EF6\u529F\u80FD" });
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r2)) return void jsonSend(e, { error: "\u8BF7\u586B\u5199\u6B63\u786E\u7684\u90AE\u7BB1\u5730\u5740" });
        if ("register" === n2) {
          if ("1" !== opt("registerEnabled", "0")) return void jsonSend(e, { error: "\u7AD9\u70B9\u672A\u5F00\u653E\u6CE8\u518C" });
          if (mailTaken(r2)) return void jsonSend(e, { error: "\u8BE5\u90AE\u7BB1\u5DF2\u88AB\u5176\u4ED6\u8D26\u53F7\u4F7F\u7528" });
        } else if (!findUserByMail(r2)) return void jsonSend(e, { error: "\u8BE5\u90AE\u7BB1\u672A\u6CE8\u518C" });
        const a2 = issueMailCode(n2, r2);
        a2.error ? jsonSend(e, { error: a2.error }) : sendMail(r2, "\u3010" + opt("title", "FriendCircle") + "\u3011\u90AE\u7BB1\u9A8C\u8BC1\u7801", codeMailHtml(a2.code, n2)).then(function() {
          jsonSend(e, { ok: 1, message: "\u9A8C\u8BC1\u7801\u5DF2\u53D1\u9001\uFF0C\u8BF7\u67E5\u6536\u90AE\u4EF6\uFF08\u542B\u5783\u573E\u7BB1\uFF09" });
        }).catch(function(t3) {
          dropMailCode(n2, r2), console.error("\u9A8C\u8BC1\u7801\u90AE\u4EF6\u53D1\u9001\u5931\u8D25\uFF1A" + (t3 && t3.message ? t3.message : t3)), jsonSend(e, { error: "\u90AE\u4EF6\u53D1\u9001\u5931\u8D25\uFF1A" + (t3 && t3.message ? t3.message : "\u8BF7\u68C0\u67E5 SMTP \u914D\u7F6E") });
        });
      });
      if ("/admin/forgot" === r && "GET" === t.method) return isAdmin(t) ? void redirect(e, "/admin") : void htmlSend(e, forgotPage(""));
      if ("POST" === t.method && "/admin/reset" === r) return void readBody(t).then(function(t2) {
        if (!safeEqual(t2.get("csrf") || "", csrf())) return void htmlSend(e, forgotPage("\u9875\u9762\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u8BD5"), 400);
        const n2 = String(t2.get("mail") || "").trim(), r2 = String(t2.get("code") || "").trim(), a2 = t2.get("password") || "", i2 = t2.get("password2") || "";
        if (!mailConfigured()) return void htmlSend(e, forgotPage("\u7AD9\u70B9\u672A\u5F00\u542F\u90AE\u4EF6\u529F\u80FD\uFF0C\u8BF7\u8054\u7CFB\u7BA1\u7406\u5458\u91CD\u7F6E\u5BC6\u7801"), 400);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(n2)) return void htmlSend(e, forgotPage("\u90AE\u7BB1\u683C\u5F0F\u4E0D\u6B63\u786E"), 400);
        const o2 = findUserByMail(n2);
        if (!o2) return void htmlSend(e, forgotPage("\u8BE5\u90AE\u7BB1\u672A\u6CE8\u518C"), 400);
        if (!r2) return void htmlSend(e, forgotPage("\u8BF7\u586B\u5199\u90AE\u7BB1\u9A8C\u8BC1\u7801"), 400);
        if (a2.length < 8) return void htmlSend(e, forgotPage("\u65B0\u5BC6\u7801\u81F3\u5C11 8 \u4F4D"), 400);
        if (a2 !== i2) return void htmlSend(e, forgotPage("\u4E24\u6B21\u8F93\u5165\u7684\u5BC6\u7801\u4E0D\u4E00\u81F4"), 400);
        const s2 = checkMailCode("reset", n2, r2);
        if (s2) return void htmlSend(e, forgotPage(s2), 400);
        const l2 = makeAdmin(a2);
        o2.salt = l2.salt, o2.hash = l2.hash, saveState(), redirect(e, "/admin/login?reset=1");
      });
      if ("/admin/login" === r) {
        if ("GET" === t.method) return isAdmin(t) ? void redirect(e, "/admin") : void htmlSend(e, loginPage(""));
        if ("POST" === t.method) return void readBody(t).then(function(t2) {
          if (!safeEqual(t2.get("csrf") || "", csrf())) return void htmlSend(e, loginPage("\u9875\u9762\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u8BD5"), 400);
          const n2 = findUserByLogin(t2.get("username") || "");
          n2 && verifyAdmin(t2.get("password") || "", n2) ? redirect(e, "/admin", [sessionCookie(n2, 604800)]) : htmlSend(e, loginPage("\u8D26\u53F7\u6216\u5BC6\u7801\u4E0D\u6B63\u786E"), 401);
        });
      }
      if ("/admin/register" === r) {
        if ("1" !== opt("registerEnabled", "0")) return void redirect(e, "/admin/login");
        if ("GET" === t.method) return void redirect(e, "/admin/login");
        if ("POST" === t.method) return void readBody(t).then(function(t2) {
          if (!safeEqual(t2.get("csrf") || "", csrf())) return void htmlSend(e, loginPage("\u9875\u9762\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u8BD5", "register"), 400);
          const n2 = (t2.get("username") || "").trim(), r2 = (t2.get("nickname") || "").trim() || n2, a2 = (t2.get("mail") || "").trim(), i2 = t2.get("password") || "", o2 = t2.get("password2") || "", s2 = mailConfigured();
          if (!validUsername(n2)) return void htmlSend(e, loginPage("\u8D26\u53F7\u9700\u4E3A 2-20 \u4F4D\u5B57\u6BCD\u3001\u6570\u5B57\u3001\u4E0B\u5212\u7EBF\u6216\u4E2D\u6587", "register"), 400);
          if (nameTaken(n2)) return void htmlSend(e, loginPage("\u8BE5\u8D26\u53F7\u5DF2\u88AB\u6CE8\u518C", "register"), 400);
          if (r2 !== n2 && nameTaken(r2)) return void htmlSend(e, loginPage("\u8BE5\u6635\u79F0\u5DF2\u88AB\u5176\u4ED6\u8D26\u53F7\u4F7F\u7528", "register"), 400);
          if (s2 && !a2) return void htmlSend(e, loginPage("\u8BF7\u586B\u5199\u90AE\u7BB1\u4EE5\u63A5\u6536\u9A8C\u8BC1\u7801", "register"), 400);
          if (a2 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a2)) return void htmlSend(e, loginPage("\u90AE\u7BB1\u683C\u5F0F\u4E0D\u6B63\u786E", "register"), 400);
          if (mailTaken(a2)) return void htmlSend(e, loginPage("\u8BE5\u90AE\u7BB1\u5DF2\u88AB\u5176\u4ED6\u8D26\u53F7\u4F7F\u7528", "register"), 400);
          if (i2.length < 8) return void htmlSend(e, loginPage("\u5BC6\u7801\u81F3\u5C11 8 \u4F4D", "register"), 400);
          if (i2 !== o2) return void htmlSend(e, loginPage("\u4E24\u6B21\u8F93\u5165\u7684\u5BC6\u7801\u4E0D\u4E00\u81F4", "register"), 400);
          if (s2) {
            const n3 = checkMailCode("register", a2, t2.get("code") || "");
            if (n3) return void htmlSend(e, loginPage(n3, "register"), 400);
          }
          const l2 = makeAdmin(i2), c2 = { uid: state.nextUid++, username: n2, nickname: r2, mail: a2, salt: l2.salt, hash: l2.hash, role: "user", created: Math.floor(Date.now() / 1e3) };
          state.users.push(c2), saveState(), redirect(e, "/admin", [sessionCookie(c2, 604800)]);
        });
      }
      if ("GET" === t.method && "/tools" === r) return void htmlSend(e, adminToolsPage());
      if ("GET" === t.method && "/tools/mpd" === r) {
        try {
          const n2 = await biliMpd(t);
          e.statusCode = 200, e.setHeader("Content-Type", "application/dash+xml; charset=utf-8"), e.setHeader("Access-Control-Allow-Origin", "*"), e.setHeader("Cache-Control", "no-store"), e.end(n2);
        } catch (t2) {
          e.statusCode = 502, e.setHeader("Content-Type", "text/plain; charset=utf-8"), e.setHeader("Access-Control-Allow-Origin", "*"), e.setHeader("Cache-Control", "no-store"), e.end("MPD \u751F\u6210\u5931\u8D25\uFF1A" + (t2 && t2.message ? t2.message : "\u7F51\u7EDC\u9519\u8BEF"));
        }
        return;
      }
      if ("POST" === t.method && "/tools/parse" === r) return void handleToolParse(t, e);
      if ("/admin/logout" === r) return void redirect(e, "/admin", [adminCookie("", 0)]);
      if (0 === r.indexOf("/admin")) {
        const a2 = currentUser(t);
        if (!a2) return void redirect(e, "/admin/login");
        if ("/admin/comments" === r && "GET" === t.method) return void htmlSend(e, adminCommentsPage("", a2, n.searchParams));
        const i2 = r.match(/^\/admin\/comment-edit\/(\d+)$/);
        if (i2 && "GET" === t.method) {
          const t2 = state.comments.find(function(t3) {
            return t3.coid === Number(i2[1]);
          }), r2 = t2 ? state.posts.find(function(e2) {
            return e2.cid === t2.cid;
          }) : null;
          return t2 ? canManagePost(a2, r2) ? void htmlSend(e, adminCommentEditPage(t2, r2, "", a2, n.searchParams.get("back"))) : void htmlSend(e, adminShell("\u65E0\u6743\u8BBF\u95EE", adminTop(a2) + '<div class="card">\u4F60\u53EA\u80FD\u7F16\u8F91\u81EA\u5DF1\u52A8\u6001\u4E0B\u7684\u8BC4\u8BBA</div>'), 403) : void htmlSend(e, adminShell("\u672A\u627E\u5230", adminTop(a2) + '<div class="card">\u8BC4\u8BBA\u4E0D\u5B58\u5728</div>'), 404);
        }
        if ("/admin/users" === r && "GET" === t.method) return isSuper(a2) ? void htmlSend(e, adminUsersPage("last" === n.searchParams.get("err") ? "\u81F3\u5C11\u9700\u8981\u4FDD\u7559\u4E00\u4E2A\u7BA1\u7406\u5458\u8D26\u53F7" : "", "1" === n.searchParams.get("ok") ? "\u5DF2\u4FDD\u5B58" : "", a2)) : void redirect(e, "/admin");
        const o2 = r.match(/^\/admin\/user-edit\/(\d+)$/);
        if (o2 && "GET" === t.method) {
          if (!isSuper(a2)) return void redirect(e, "/admin");
          const t2 = findUser(o2[1]);
          return t2 ? void htmlSend(e, adminUserEditPage(t2, "", a2)) : void htmlSend(e, adminShell("\u672A\u627E\u5230", adminTop(a2) + '<div class="card">\u8D26\u53F7\u4E0D\u5B58\u5728</div>'), 404);
        }
        if ("/admin" === r && "GET" === t.method) return void htmlSend(e, adminPostsPage(a2));
        if ("/admin/settings" === r && "GET" === t.method) return isSuper(a2) ? void htmlSend(e, adminSettingsPage("", "1" === n.searchParams.get("ok"), a2)) : void redirect(e, "/admin/account");
        if ("/admin/account" === r && "GET" === t.method) return void htmlSend(e, adminAccountPage("", "1" === n.searchParams.get("ok") ? "\u8D44\u6599\u5DF2\u66F4\u65B0" : "", a2));
        if ("/admin/new" === r && "GET" === t.method) return void htmlSend(e, adminEditor(null, "", a2));
        if ("/admin/password" === r && "GET" === t.method) return void redirect(e, "/admin/account");
        if ("/admin/password" === r && "POST" === t.method) return void readBody(t).then(function(n2) {
          const r2 = currentUser(t);
          if (!r2) return void redirect(e, "/admin/login");
          if (!safeEqual(n2.get("csrf") || "", csrf())) return void htmlSend(e, adminAccountPage("\u9875\u9762\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u8BD5", "", r2));
          if (!verifyAdmin(n2.get("current") || "", r2)) return void htmlSend(e, adminAccountPage("\u5F53\u524D\u5BC6\u7801\u4E0D\u6B63\u786E", "", r2));
          const a3 = n2.get("next") || "";
          if (a3.length < 8) return void htmlSend(e, adminAccountPage("\u65B0\u5BC6\u7801\u81F3\u5C11 8 \u4F4D", "", r2));
          if (a3 !== (n2.get("confirm") || "")) return void htmlSend(e, adminAccountPage("\u4E24\u6B21\u8F93\u5165\u7684\u65B0\u5BC6\u7801\u4E0D\u4E00\u81F4", "", r2));
          const i3 = makeAdmin(a3);
          r2.salt = i3.salt, r2.hash = i3.hash, saveState(), redirect(e, "/admin/account?ok=1");
        });
        if ("/admin/profile" === r && "POST" === t.method) return void readBody(t).then(function(n2) {
          const r2 = currentUser(t);
          if (!r2) return void redirect(e, "/admin/login");
          if (!safeEqual(n2.get("csrf") || "", csrf())) return void htmlSend(e, adminAccountPage("\u9875\u9762\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u8BD5", "", r2));
          const a3 = (n2.get("nickname") || "").trim(), i3 = (n2.get("mail") || "").trim();
          a3 ? nameTaken(a3, r2.uid) ? htmlSend(e, adminAccountPage("\u8BE5\u6635\u79F0\u5DF2\u88AB\u5176\u4ED6\u8D26\u53F7\u4F7F\u7528", "", r2)) : !i3 || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(i3) ? mailTaken(i3, r2.uid) ? htmlSend(e, adminAccountPage("\u8BE5\u90AE\u7BB1\u5DF2\u88AB\u5176\u4ED6\u8D26\u53F7\u4F7F\u7528", "", r2)) : (r2.nickname = a3, r2.mail = i3, state.posts.forEach(function(t2) {
            Number(t2.uid) === Number(r2.uid) && (t2.author = a3, t2.mail = i3);
          }), saveState(), redirect(e, "/admin/account?ok=1")) : htmlSend(e, adminAccountPage("\u90AE\u7BB1\u683C\u5F0F\u4E0D\u6B63\u786E", "", r2)) : htmlSend(e, adminAccountPage("\u6635\u79F0\u4E0D\u80FD\u4E3A\u7A7A", "", r2));
        });
        const s2 = r.match(/^\/admin\/edit\/(\d+)$/);
        if (s2 && "GET" === t.method) {
          const n2 = currentUser(t), r2 = state.posts.find(function(t2) {
            return t2.cid === Number(s2[1]);
          });
          return r2 ? canManagePost(n2, r2) ? void htmlSend(e, adminEditor(r2, "", n2)) : void htmlSend(e, adminShell("\u65E0\u6743\u8BBF\u95EE", adminTop(n2) + '<div class="card">\u4F60\u53EA\u80FD\u7F16\u8F91\u81EA\u5DF1\u7684\u52A8\u6001</div>'), 403) : void htmlSend(e, adminShell("\u672A\u627E\u5230", adminTop(n2) + '<div class="card">\u52A8\u6001\u4E0D\u5B58\u5728</div>'), 404);
        }
        return "/admin/save" === r && "POST" === t.method ? void readBody(t).then(function(n2) {
          const r2 = currentUser(t);
          if (!r2) return void redirect(e, "/admin/login");
          if (!safeEqual(n2.get("csrf") || "", csrf())) return void htmlSend(e, adminEditor(null, "\u9875\u9762\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u8BD5", r2));
          const a3 = (n2.get("title") || "").trim(), i3 = n2.get("text") || "";
          if (!a3) return void htmlSend(e, adminEditor(null, "\u6807\u9898\u4E0D\u80FD\u4E3A\u7A7A", r2));
          const o3 = Number(n2.get("cid") || 0);
          if (o3) {
            const t2 = state.posts.find(function(t3) {
              return t3.cid === o3;
            });
            if (!t2) return void htmlSend(e, adminEditor(null, "\u52A8\u6001\u4E0D\u5B58\u5728", r2));
            if (!canManagePost(r2, t2)) return void htmlSend(e, adminEditor(null, "\u4F60\u53EA\u80FD\u7F16\u8F91\u81EA\u5DF1\u7684\u52A8\u6001", r2), 403);
            t2.title = a3, t2.text = i3, t2.location = (n2.get("location") || "").trim(), t2.commentsOpen = "1" === n2.get("commentsOpen");
          } else {
            const t2 = state.posts.reduce(function(t3, e2) {
              return Math.max(t3, e2.cid);
            }, 0) + 1;
            state.posts.push({ cid: t2, uid: r2.uid, title: a3, slug: "post-" + t2, location: (n2.get("location") || "").trim(), created: Math.floor(Date.now() / 1e3), author: r2.nickname || r2.username, mail: r2.mail || "", commentsOpen: "1" === n2.get("commentsOpen"), text: i3 });
          }
          saveState(), redirect(e, "/admin");
        }) : "/admin/delete" === r && "POST" === t.method ? void readBody(t).then(function(n2) {
          const r2 = currentUser(t);
          if (!safeEqual(n2.get("csrf") || "", csrf())) return void redirect(e, "/admin");
          if (!r2) return void redirect(e, "/admin/login");
          const a3 = Number(n2.get("cid") || 0);
          canManagePost(r2, state.posts.find(function(t2) {
            return t2.cid === a3;
          })) ? (state.posts = state.posts.filter(function(t2) {
            return t2.cid !== a3;
          }), state.comments = state.comments.filter(function(t2) {
            return t2.cid !== a3;
          }), delete state.likes[String(a3)], saveState(), redirect(e, "/admin")) : redirect(e, "/admin");
        }) : "/admin/comment-update" === r && "POST" === t.method ? void readBody(t).then(function(n2) {
          const r2 = currentUser(t), a3 = commentBack(n2.get("back"));
          if (!r2) return void redirect(e, "/admin/login");
          if (!safeEqual(n2.get("csrf") || "", csrf())) return void redirect(e, a3);
          const i3 = Number(n2.get("coid") || 0), o3 = state.comments.find(function(t2) {
            return t2.coid === i3;
          }), s3 = o3 ? state.posts.find(function(t2) {
            return t2.cid === o3.cid;
          }) : null;
          if (!o3 || !canManagePost(r2, s3)) return void redirect(e, a3);
          const l2 = (n2.get("text") || "").trim();
          l2 ? l2.length > 2e3 ? htmlSend(e, adminCommentEditPage(o3, s3, "\u8BC4\u8BBA\u5185\u5BB9\u4E0D\u80FD\u8D85\u8FC7 2000 \u5B57", r2, a3)) : (o3.text = l2, saveState(), redirect(e, a3)) : htmlSend(e, adminCommentEditPage(o3, s3, "\u8BC4\u8BBA\u5185\u5BB9\u4E0D\u80FD\u4E3A\u7A7A", r2, a3));
        }) : "/admin/user-update" === r && "POST" === t.method ? void readBody(t).then(function(n2) {
          const r2 = currentUser(t);
          if (!r2 || !isSuper(r2)) return void redirect(e, "/admin");
          if (!safeEqual(n2.get("csrf") || "", csrf())) return void redirect(e, "/admin/users");
          const a3 = findUser(Number(n2.get("uid") || 0));
          if (!a3) return void redirect(e, "/admin/users");
          const i3 = (n2.get("nickname") || "").trim(), o3 = (n2.get("mail") || "").trim(), s3 = n2.get("password") || "";
          if (!i3) return void htmlSend(e, adminUserEditPage(a3, "\u6635\u79F0\u4E0D\u80FD\u4E3A\u7A7A", r2));
          if (nameTaken(i3, a3.uid)) return void htmlSend(e, adminUserEditPage(a3, "\u8BE5\u6635\u79F0\u5DF2\u88AB\u5176\u4ED6\u8D26\u53F7\u4F7F\u7528", r2));
          if (o3 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o3)) return void htmlSend(e, adminUserEditPage(a3, "\u90AE\u7BB1\u683C\u5F0F\u4E0D\u6B63\u786E", r2));
          if (mailTaken(o3, a3.uid)) return void htmlSend(e, adminUserEditPage(a3, "\u8BE5\u90AE\u7BB1\u5DF2\u88AB\u5176\u4ED6\u8D26\u53F7\u4F7F\u7528", r2));
          if (s3 && s3.length < 8) return void htmlSend(e, adminUserEditPage(a3, "\u5BC6\u7801\u81F3\u5C11 8 \u4F4D", r2));
          let l2 = a3.role;
          if (Number(a3.uid) !== Number(r2.uid) && (l2 = "admin" === n2.get("role") ? "admin" : "user", "admin" === a3.role && "admin" !== l2 && state.users.filter(function(t2) {
            return "admin" === t2.role;
          }).length <= 1)) htmlSend(e, adminUserEditPage(a3, "\u81F3\u5C11\u9700\u8981\u4FDD\u7559\u4E00\u4E2A\u7BA1\u7406\u5458\u8D26\u53F7", r2));
          else {
            if (a3.nickname = i3, a3.mail = o3, a3.role = l2, s3) {
              const t2 = makeAdmin(s3);
              a3.salt = t2.salt, a3.hash = t2.hash;
            }
            state.posts.forEach(function(t2) {
              Number(t2.uid) === Number(a3.uid) && (t2.author = i3, t2.mail = o3);
            }), saveState(), redirect(e, "/admin/users?ok=1");
          }
        }) : "/admin/user-delete" === r && "POST" === t.method ? void readBody(t).then(function(n2) {
          const r2 = currentUser(t);
          if (!r2 || !isSuper(r2)) return void redirect(e, "/admin");
          if (!safeEqual(n2.get("csrf") || "", csrf())) return void redirect(e, "/admin/users");
          const a3 = findUser(Number(n2.get("uid") || 0));
          if (!a3 || Number(a3.uid) === Number(r2.uid)) return void redirect(e, "/admin/users");
          if ("admin" === a3.role && state.users.filter(function(t2) {
            return "admin" === t2.role;
          }).length <= 1) return void redirect(e, "/admin/users?err=last");
          const i3 = state.posts.filter(function(t2) {
            return Number(t2.uid) === Number(a3.uid);
          }).map(function(t2) {
            return t2.cid;
          });
          state.users = state.users.filter(function(t2) {
            return Number(t2.uid) !== Number(a3.uid);
          }), state.posts = state.posts.filter(function(t2) {
            return Number(t2.uid) !== Number(a3.uid);
          }), state.comments = state.comments.filter(function(t2) {
            return -1 === i3.indexOf(t2.cid);
          }), i3.forEach(function(t2) {
            delete state.likes[String(t2)];
          }), saveState(), redirect(e, "/admin/users?ok=1");
        }) : "/admin/comment-status" === r && "POST" === t.method ? void readBody(t).then(function(n2) {
          const r2 = commentBack(n2.get("back"));
          if (!safeEqual(n2.get("csrf") || "", csrf())) return void redirect(e, r2);
          const a3 = currentUser(t), i3 = Number(n2.get("coid") || 0), o3 = "pending" === n2.get("status") ? "pending" : "approved", s3 = state.comments.find(function(t2) {
            return t2.coid === i3;
          }), l2 = s3 ? state.posts.find(function(t2) {
            return t2.cid === s3.cid;
          }) : null;
          s3 && canManagePost(a3, l2) && (s3.status = o3, saveState()), redirect(e, r2);
        }) : "/admin/comment-delete" === r && "POST" === t.method ? void readBody(t).then(function(n2) {
          const r2 = commentBack(n2.get("back"));
          if (!safeEqual(n2.get("csrf") || "", csrf())) return void redirect(e, r2);
          const a3 = currentUser(t), i3 = Number(n2.get("coid") || 0), o3 = state.comments.find(function(t2) {
            return t2.coid === i3;
          }), s3 = o3 ? state.posts.find(function(t2) {
            return t2.cid === o3.cid;
          }) : null;
          o3 && canManagePost(a3, s3) && (state.comments = state.comments.filter(function(t2) {
            return t2.coid !== i3;
          }), saveState()), redirect(e, r2);
        }) : "/admin/settings" === r && "POST" === t.method ? void readBody(t).then(function(n2) {
          const r2 = currentUser(t);
          if (!r2 || !isSuper(r2)) return void redirect(e, "/admin");
          if (!safeEqual(n2.get("csrf") || "", csrf())) return void redirect(e, "/admin/settings");
          const a3 = opt("nickname", "");
          ["title", "nickname", "signature", "cover", "avatar", "avatarSource", "bgm", "friends"].forEach(function(t2) {
            state.site[t2] = (n2.get(t2) || "").trim();
          }), -1 === ["gravatar", "cravatar", "weavatar", "loli", "lty"].indexOf(state.site.avatarSource) && (state.site.avatarSource = "gravatar");
          const i3 = state.users.find(function(t2) {
            return "admin" === t2.role;
          });
          i3 && i3.nickname === a3 && state.site.nickname && state.site.nickname !== a3 && (i3.nickname = state.site.nickname, state.posts.forEach(function(t2) {
            Number(t2.uid) === Number(i3.uid) && (t2.author = i3.nickname);
          })), state.site.coverType = -1 !== ["auto", "image", "video"].indexOf(n2.get("coverType")) ? n2.get("coverType") : "auto", state.site.darkMode = -1 !== ["auto", "light", "dark"].indexOf(n2.get("darkMode")) ? n2.get("darkMode") : "auto", state.site.inlineComments = Math.max(1, Number(n2.get("inlineComments")) || 5), state.site.counterEnabled = "0" === n2.get("counterEnabled") ? "0" : "1", state.site.registerEnabled = "1" === n2.get("registerEnabled") ? "1" : "0", state.site.loginBg = String(n2.get("loginBg") || "").trim(), state.site.biliCookie = String(n2.get("biliCookie") || "").trim();
          const o3 = n2.get("counterPosition");
          state.site.counterPosition = -1 !== ["bottom-right", "bottom-left", "top-right", "top-left"].indexOf(o3) ? o3 : "bottom-right", state.site.counterRefresh = Math.max(0, Number(n2.get("counterRefresh")) || 0), state.site.mailEnabled = "1" === n2.get("mailEnabled") ? "1" : "0", state.site.captchaEnabled = "1" === n2.get("captchaEnabled") ? "1" : "0", state.site.notifyComment = "0" === n2.get("notifyComment") ? "0" : "1", state.site.notifyReply = "0" === n2.get("notifyReply") ? "0" : "1", state.site.smtpHost = String(n2.get("smtpHost") || "").trim(), state.site.smtpPort = Math.max(1, Number(n2.get("smtpPort")) || 465), state.site.smtpSecure = -1 !== ["ssl", "starttls", "none"].indexOf(n2.get("smtpSecure")) ? n2.get("smtpSecure") : "ssl", state.site.smtpUser = String(n2.get("smtpUser") || "").trim(), state.site.smtpFrom = String(n2.get("smtpFrom") || "").trim(), state.site.smtpFromName = String(n2.get("smtpFromName") || "").trim();
          const s3 = String(n2.get("smtpPass") || "");
          if (s3 && (state.site.smtpPass = s3), "1" === state.site.mailEnabled) {
            if (!state.site.smtpHost) return void htmlSend(e, adminSettingsPage("\u5DF2\u5F00\u542F\u90AE\u4EF6\u529F\u80FD\uFF0C\u8BF7\u586B\u5199 SMTP \u670D\u52A1\u5668", "", r2));
            if (!state.site.smtpFrom && !state.site.smtpUser) return void htmlSend(e, adminSettingsPage("\u5DF2\u5F00\u542F\u90AE\u4EF6\u529F\u80FD\uFF0C\u8BF7\u586B\u5199\u53D1\u4EF6\u4EBA\u90AE\u7BB1\u6216 SMTP \u8D26\u53F7", "", r2));
          }
          saveState(), redirect(e, "/admin/settings");
        }) : "/admin/mail-test" === r && "POST" === t.method ? void readBody(t).then(function(n2) {
          const r2 = currentUser(t);
          if (!r2 || !isSuper(r2)) return void redirect(e, "/admin");
          if (!safeEqual(n2.get("csrf") || "", csrf())) return void redirect(e, "/admin/settings");
          const a3 = String(n2.get("to") || "").trim();
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a3) ? mailConfigured() ? sendMail(a3, "\u3010\u6D4B\u8BD5\u3011" + opt("title", "FriendCircle") + " \u90AE\u4EF6\u914D\u7F6E\u6B63\u5E38", mailHtmlWrap('<h2 style="margin:0 0 12px;font-size:18px">\u90AE\u4EF6\u914D\u7F6E\u6B63\u5E38</h2><p style="margin:0">\u8FD9\u662F\u4E00\u5C01\u6765\u81EA ' + esc(opt("title", "FriendCircle")) + " \u7684\u6D4B\u8BD5\u90AE\u4EF6\uFF0C\u8BF4\u660E SMTP \u914D\u7F6E\u53EF\u7528\u3002</p>")).then(function() {
            htmlSend(e, adminSettingsPage("", "\u6D4B\u8BD5\u90AE\u4EF6\u5DF2\u53D1\u9001\u81F3 " + a3, r2));
          }).catch(function(t2) {
            htmlSend(e, adminSettingsPage("\u90AE\u4EF6\u53D1\u9001\u5931\u8D25\uFF1A" + (t2 && t2.message ? t2.message : t2), "", r2));
          }) : htmlSend(e, adminSettingsPage("\u8BF7\u5148\u5F00\u542F\u90AE\u4EF6\u529F\u80FD\u5E76\u586B\u5199 SMTP \u670D\u52A1\u5668\u3001\u53D1\u4EF6\u4EBA\u90AE\u7BB1", "", r2)) : htmlSend(e, adminSettingsPage("\u6D4B\u8BD5\u6536\u4EF6\u90AE\u7BB1\u683C\u5F0F\u4E0D\u6B63\u786E", "", r2));
        }) : void htmlSend(e, adminShell("404", adminTop(a2) + '<div class="card">\u9875\u9762\u4E0D\u5B58\u5728</div>'), 404);
      }
      if ("json" === n.searchParams.get("counter_stats")) return void jsonSend(e, counterStats(), { "Cache-Control": "no-store" });
      if ("/feed.xml" === r) {
        const n2 = "https://" + (t.headers.host || "localhost");
        let r2 = "";
        state.posts.slice().sort(function(t2, e2) {
          return e2.created - t2.created;
        }).slice(0, 20).forEach(function(t2) {
          const e2 = n2 + "/post/" + t2.cid + "/";
          r2 += "<item><title>" + esc(t2.title) + "</title><link>" + esc(e2) + "</link><guid>" + esc(e2) + "</guid><pubDate>" + new Date(1e3 * t2.created).toUTCString() + "</pubDate><description>" + esc(momentText(markdownToHtml(mediaParse(t2.text)), false).replace(/<[^>]*>/g, "")) + "</description></item>";
        });
        const a2 = '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>' + esc(opt("title", "FriendCircle")) + "</title><link>" + esc(n2 + "/") + "</link><description>" + esc(opt("description", "")) + "</description>" + r2 + "</channel></rss>";
        return void send(e, 200, a2, { "Content-Type": "application/rss+xml; charset=utf-8" });
      }
      const o = r.match(/^\/post\/(\d+)$/);
      if (o) {
        const n2 = state.posts.find(function(t2) {
          return t2.cid === Number(o[1]);
        });
        if (!n2) return void notFound(t, e);
        recordVisit(t);
        const r2 = '<div class="fc-detail-bar"><a class="fc-detail-back" href="/"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg>\u8FD4\u56DE</a><span class="fc-detail-title">\u8BE6\u60C5</span></div>' + cardHtml(n2, true, requestCtx(t)) + '<div class="footer"><span class="footer-text">\u6CA1\u6709\u66F4\u591A\u4E86</span></div>';
        return void htmlSend(e, shell({ archiveTitle: n2.title, body: r2, admin: isAdmin(t) }));
      }
      const s = r.match(/^\/page\/([^/]+)$/);
      if (s) {
        const n2 = s[1], r2 = state.pages.find(function(t2) {
          return t2.slug === n2;
        });
        if (!r2) return void notFound(t, e);
        recordVisit(t);
        const a2 = owoReplace(linkBlank(markdownToHtml(mediaParse(r2.text)))), i2 = '<div class="fc-detail-bar"><a class="fc-detail-back" href="/"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg>\u8FD4\u56DE</a><span class="fc-detail-title">' + esc(r2.title) + '</span></div><article class="fc-card fc-page-card"><div class="fc-card-body"><div class="fc-card-head"><div class="fc-card-name"><p>' + esc(r2.title) + '</p></div><span class="fc-text fc-page-text">' + a2 + '</span></div></div></article><div class="footer"><span class="footer-text">\u6CA1\u6709\u66F4\u591A\u4E86</span></div>';
        return void htmlSend(e, shell({ archiveTitle: r2.title, body: i2, admin: isAdmin(t) }));
      }
      let l = state.posts.slice(), c = "", d = true;
      const u = n.searchParams.get("s") || "";
      let p = "";
      if (u) {
        d = false, c = "\u641C\u7D22\uFF1A" + u;
        const t2 = u.toLowerCase();
        l = l.filter(function(e2) {
          return -1 !== (e2.title + " " + momentText(mediaParse(e2.text), false)).toLowerCase().indexOf(t2);
        }), p = "s=" + encodeURIComponent(u);
      } else if (0 === r.indexOf("/date/")) {
        d = false;
        const t2 = r.slice(6).split("/"), e2 = t2[0] + (t2[1] ? "-" + t2[1] : "");
        c = e2, l = l.filter(function(t3) {
          return 0 === fmtDate(t3.created).indexOf(e2);
        });
      } else if (0 === r.indexOf("/author/")) {
        d = false;
        const t2 = r.slice(8);
        c = t2 + " \u7684\u52A8\u6001", l = l.filter(function(e2) {
          return (e2.author || "") === t2;
        });
      } else if ("/" !== r && "" !== r) return void notFound(t, e);
      if (!r.match(/^\/date\//) && !r.match(/^\/author\//) && "/" !== r && "" !== r) return void notFound(t, e);
      recordVisit(t), l.sort(function(t2, e2) {
        return e2.created - t2.created;
      });
      const m = Math.max(1, Math.ceil(l.length / 4));
      let f = Math.max(1, parseInt(n.searchParams.get("page"), 10) || 1);
      f > m && (f = m);
      const h = listBody(l.slice(4 * (f - 1), 4 * f), f, m, c, d, p, requestCtx(t), d ? "/" : r);
      htmlSend(e, shell({ archiveTitle: c, body: h, admin: isAdmin(t) }));
    });
    bootKv().catch(function(t) {
      console.error("\u6301\u4E45\u5316\u521D\u59CB\u5316\u5931\u8D25:", t.message), kvReady = true;
    }).then(function() {
      server.listen(PORT, "0.0.0.0", function() {
        console.log("FriendCircle node app listening on " + PORT), console.log("data db: " + DATA_DB);
      });
    });
  }
});

// edge-entry.mjs
import fs2 from "fs";

// owo-embed.mjs
var OWO_B64 = "eyLlk5Tlk6nlk5Tlk6kiOnsidHlwZSI6ImltYWdlIiwibmFtZSI6ImJpbGliaWxpIiwiY29udGFpbmVyIjpbeyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2VlZXBhbXBiYmRncC53ZWJwXCI+IiwidGV4dCI6ImVlZXBhbXBiYmRncCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9mYWRrbW9lZmlrZG8ud2VicFwiPiIsInRleHQiOiJmYWRrbW9lZmlrZG8ifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvbGlob29nbWNkZXBiLndlYnBcIj4iLCJ0ZXh0IjoibGlob29nbWNkZXBiIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2ptZGtibmxmbG5sZi53ZWJwXCI+IiwidGV4dCI6ImptZGtibmxmbG5sZiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9pam1pb2hpZ2plZ2wud2VicFwiPiIsInRleHQiOiJpam1pb2hpZ2plZ2wifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvampua2FlcGxrbG5lLndlYnBcIj4iLCJ0ZXh0Ijoiampua2FlcGxrbG5lIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2NtZm1hbm5tYmNpYi53ZWJwXCI+IiwidGV4dCI6ImNtZm1hbm5tYmNpYiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9vaWFiZ2lpZGdiamcud2VicFwiPiIsInRleHQiOiJvaWFiZ2lpZGdiamcifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvcGVwbmdjYWZubmxlLndlYnBcIj4iLCJ0ZXh0IjoicGVwbmdjYWZubmxlIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2pvZGljbWhqY2xlcC53ZWJwXCI+IiwidGV4dCI6ImpvZGljbWhqY2xlcCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9mYWNnamJlY2JsY2kud2VicFwiPiIsInRleHQiOiJmYWNnamJlY2JsY2kifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvaGZpa29hbWRpcG9mLndlYnBcIj4iLCJ0ZXh0IjoiaGZpa29hbWRpcG9mIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2JvY25vY2VocGJvaC53ZWJwXCI+IiwidGV4dCI6ImJvY25vY2VocGJvaCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9wbGRnbm5paWNvYW8ud2VicFwiPiIsInRleHQiOiJwbGRnbm5paWNvYW8ifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvcGtnbGxjYm9iZGZqLndlYnBcIj4iLCJ0ZXh0IjoicGtnbGxjYm9iZGZqIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2pqam1jZW5tZWptay53ZWJwXCI+IiwidGV4dCI6Impqam1jZW5tZWptayJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9wZWVkcG5tZWdmZW0ud2VicFwiPiIsInRleHQiOiJwZWVkcG5tZWdmZW0ifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvbWNlbW5ua2xjbW1vLndlYnBcIj4iLCJ0ZXh0IjoibWNlbW5ua2xjbW1vIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL3BvYWtpbmNmb25hay53ZWJwXCI+IiwidGV4dCI6InBvYWtpbmNmb25hayJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9vam1nbm9uamVobmIud2VicFwiPiIsInRleHQiOiJvam1nbm9uamVobmIifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvYWJpbmtrZGlva2hwLndlYnBcIj4iLCJ0ZXh0IjoiYWJpbmtrZGlva2hwIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2dtYmZsa29wYWllay53ZWJwXCI+IiwidGV4dCI6ImdtYmZsa29wYWllayJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9wZXBtbmlrbGtrY2Qud2VicFwiPiIsInRleHQiOiJwZXBtbmlrbGtrY2QifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvbGxsY2xwZmxncGxwLndlYnBcIj4iLCJ0ZXh0IjoibGxsY2xwZmxncGxwIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL21ka2RwZGZhZW9maC53ZWJwXCI+IiwidGV4dCI6Im1ka2RwZGZhZW9maCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9mYmdkZmluZm5ka2Qud2VicFwiPiIsInRleHQiOiJmYmdkZmluZm5ka2QifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZ2FrZ2RnYW9uaGdrLndlYnBcIj4iLCJ0ZXh0IjoiZ2FrZ2RnYW9uaGdrIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2FvcGxtZWtuYWZmbC53ZWJwXCI+IiwidGV4dCI6ImFvcGxtZWtuYWZmbCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9wcGlkYmRmcGlkZmcud2VicFwiPiIsInRleHQiOiJwcGlkYmRmcGlkZmcifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvaWJwaGVobWJqbWFrLndlYnBcIj4iLCJ0ZXh0IjoiaWJwaGVobWJqbWFrIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL3BkZGhqYWRwZmtrai53ZWJwXCI+IiwidGV4dCI6InBkZGhqYWRwZmtraiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9ka25haGlpYWxhYmIud2VicFwiPiIsInRleHQiOiJka25haGlpYWxhYmIifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvY2FnaGZjZGZsYWRiLndlYnBcIj4iLCJ0ZXh0IjoiY2FnaGZjZGZsYWRiIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2hvYmRjYWxhY29lYS53ZWJwXCI+IiwidGV4dCI6ImhvYmRjYWxhY29lYSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9oaWtkZm1naGpqaWIud2VicFwiPiIsInRleHQiOiJoaWtkZm1naGpqaWIifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvamZsZWFjYWlqYmxwLndlYnBcIj4iLCJ0ZXh0IjoiamZsZWFjYWlqYmxwIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL3BhY2plZGZpZm1haS53ZWJwXCI+IiwidGV4dCI6InBhY2plZGZpZm1haSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9rb2JmYmhmYW9vZW4ud2VicFwiPiIsInRleHQiOiJrb2JmYmhmYW9vZW4ifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvbGhqa2hkbWpua2ZhLndlYnBcIj4iLCJ0ZXh0IjoibGhqa2hkbWpua2ZhIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL29iaWNlYm5tbmdjZy53ZWJwXCI+IiwidGV4dCI6Im9iaWNlYm5tbmdjZyJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9lZ2xsb3BlaXBlZWQud2VicFwiPiIsInRleHQiOiJlZ2xsb3BlaXBlZWQifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvamFwbm9qZmtibWFiLndlYnBcIj4iLCJ0ZXh0IjoiamFwbm9qZmtibWFiIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2FpbmVka3BlYmJwby53ZWJwXCI+IiwidGV4dCI6ImFpbmVka3BlYmJwbyJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9namxjZmlhY2dpbm8ud2VicFwiPiIsInRleHQiOiJnamxjZmlhY2dpbm8ifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZG9kYmdtZ2xjYW9pLndlYnBcIj4iLCJ0ZXh0IjoiZG9kYmdtZ2xjYW9pIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2xoZmVkb2Vmbm9kbS53ZWJwXCI+IiwidGV4dCI6ImxoZmVkb2Vmbm9kbSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9pbG9laWptbHBmb2kud2VicFwiPiIsInRleHQiOiJpbG9laWptbHBmb2kifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZmNkZ3BwZWlqbmNkLndlYnBcIj4iLCJ0ZXh0IjoiZmNkZ3BwZWlqbmNkIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2dpa2FmYWVsZWlvZC53ZWJwXCI+IiwidGV4dCI6Imdpa2FmYWVsZWlvZCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9oaWhoZGFjbGxqZWsud2VicFwiPiIsInRleHQiOiJoaWhoZGFjbGxqZWsifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZGtoZGdhY2FvbmduLndlYnBcIj4iLCJ0ZXh0IjoiZGtoZGdhY2FvbmduIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2Zha2ZuaGpnaG5vcC53ZWJwXCI+IiwidGV4dCI6ImZha2ZuaGpnaG5vcCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9tZGVmbmVtZ2hlbGgud2VicFwiPiIsInRleHQiOiJtZGVmbmVtZ2hlbGgifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZGdob2RtZGFtYmVuLndlYnBcIj4iLCJ0ZXh0IjoiZGdob2RtZGFtYmVuIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL25kbmVta2lnZmdkbS53ZWJwXCI+IiwidGV4dCI6Im5kbmVta2lnZmdkbSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9naWxuZmVwZWthZWwud2VicFwiPiIsInRleHQiOiJnaWxuZmVwZWthZWwifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvbGdvYWhicGNuanBtLndlYnBcIj4iLCJ0ZXh0IjoibGdvYWhicGNuanBtIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2Zmbm5tb2NvYW1vYy53ZWJwXCI+IiwidGV4dCI6ImZmbm5tb2NvYW1vYyJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9pY21vYWFmaW5hZmcud2VicFwiPiIsInRleHQiOiJpY21vYWFmaW5hZmcifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvcGdvbWVpaGJjZG9oLndlYnBcIj4iLCJ0ZXh0IjoicGdvbWVpaGJjZG9oIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL3BpcGlubW5jb2Vnai53ZWJwXCI+IiwidGV4dCI6InBpcGlubW5jb2VnaiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9rZm5hZG9iZmhramgud2VicFwiPiIsInRleHQiOiJrZm5hZG9iZmhramgifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZ29jcGduYmRuZmhiLndlYnBcIj4iLCJ0ZXh0IjoiZ29jcGduYmRuZmhiIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2tsaWRkbGljYmhmcC53ZWJwXCI+IiwidGV4dCI6ImtsaWRkbGljYmhmcCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9laGZpZWRpcGlhcGcud2VicFwiPiIsInRleHQiOiJlaGZpZWRpcGlhcGcifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZGpwYmRlaWZma2dtLndlYnBcIj4iLCJ0ZXh0IjoiZGpwYmRlaWZma2dtIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL29sbmNqaGFqZGFmbS53ZWJwXCI+IiwidGV4dCI6Im9sbmNqaGFqZGFmbSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9jZnBhaGxpYm5ra2oud2VicFwiPiIsInRleHQiOiJjZnBhaGxpYm5ra2oifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvbGdnamxmYmxiaGZwLndlYnBcIj4iLCJ0ZXh0IjoibGdnamxmYmxiaGZwIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2ducGRpaGFvYm5qcC53ZWJwXCI+IiwidGV4dCI6ImducGRpaGFvYm5qcCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9hZGhqbXBkamFiY2cud2VicFwiPiIsInRleHQiOiJhZGhqbXBkamFiY2cifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZmRicGVmYmdia2tlLndlYnBcIj4iLCJ0ZXh0IjoiZmRicGVmYmdia2tlIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2VsYmtsaGptYW9kZi53ZWJwXCI+IiwidGV4dCI6ImVsYmtsaGptYW9kZiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9kcG1pZGFjZ29pamcud2VicFwiPiIsInRleHQiOiJkcG1pZGFjZ29pamcifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvcGFoZ2lvbmthaG1rLndlYnBcIj4iLCJ0ZXh0IjoicGFoZ2lvbmthaG1rIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2xna2tpamRma2NrZS53ZWJwXCI+IiwidGV4dCI6Imxna2tpamRma2NrZSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9wZm1nb29kampqY2Iud2VicFwiPiIsInRleHQiOiJwZm1nb29kampqY2IifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZm9taGVhZnBicGpsLndlYnBcIj4iLCJ0ZXh0IjoiZm9taGVhZnBicGpsIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2pnaWNob2hjamlsby53ZWJwXCI+IiwidGV4dCI6ImpnaWNob2hjamlsbyJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9saWNlZGRpY2xhYm4ud2VicFwiPiIsInRleHQiOiJsaWNlZGRpY2xhYm4ifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvYmZiZmtobmVpb2VpLndlYnBcIj4iLCJ0ZXh0IjoiYmZiZmtobmVpb2VpIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2VsYm1rb2Vlbm5lYi53ZWJwXCI+IiwidGV4dCI6ImVsYm1rb2Vlbm5lYiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9kbGZpZW1ibGNsZ2kud2VicFwiPiIsInRleHQiOiJkbGZpZW1ibGNsZ2kifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZ2Rja2JuZWVmaHBoLndlYnBcIj4iLCJ0ZXh0IjoiZ2Rja2JuZWVmaHBoIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2tobGxtbG9kZ2traS53ZWJwXCI+IiwidGV4dCI6ImtobGxtbG9kZ2traSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9jbmdmZmhkbmNuZWMud2VicFwiPiIsInRleHQiOiJjbmdmZmhkbmNuZWMifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvY25hYWFvYWZpa2lpLndlYnBcIj4iLCJ0ZXh0IjoiY25hYWFvYWZpa2lpIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2FoaWlsZ2docHBlZS53ZWJwXCI+IiwidGV4dCI6ImFoaWlsZ2docHBlZSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9wZ2lmaWtwamRrbWoud2VicFwiPiIsInRleHQiOiJwZ2lmaWtwamRrbWoifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvbWhja25nZW5icGptLndlYnBcIj4iLCJ0ZXh0IjoibWhja25nZW5icGptIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2FlZGtkY2ZiZGNicC53ZWJwXCI+IiwidGV4dCI6ImFlZGtkY2ZiZGNicCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9ra2FsY2dtYWJnZ2gud2VicFwiPiIsInRleHQiOiJra2FsY2dtYWJnZ2gifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZWZpY2poY25hYWRwLndlYnBcIj4iLCJ0ZXh0IjoiZWZpY2poY25hYWRwIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2xvZGJhYmNoaWhvZS53ZWJwXCI+IiwidGV4dCI6ImxvZGJhYmNoaWhvZSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9taGVsamthbWZha24ud2VicFwiPiIsInRleHQiOiJtaGVsamthbWZha24ifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvYmtjZ2plZmFhb29mLndlYnBcIj4iLCJ0ZXh0IjoiYmtjZ2plZmFhb29mIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2FvbGxmZWhmaWVwZi53ZWJwXCI+IiwidGV4dCI6ImFvbGxmZWhmaWVwZiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9qY2dwZ2lpbGRnb2oud2VicFwiPiIsInRleHQiOiJqY2dwZ2lpbGRnb2oifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZ29kYW1nbGdnZGZrLndlYnBcIj4iLCJ0ZXh0IjoiZ29kYW1nbGdnZGZrIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2VtbHBkcGtqZW9lZC53ZWJwXCI+IiwidGV4dCI6ImVtbHBkcGtqZW9lZCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9qcG9pYm1paGxpa2Qud2VicFwiPiIsInRleHQiOiJqcG9pYm1paGxpa2QifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvbmZpbXBtZ2JnbGxuLndlYnBcIj4iLCJ0ZXh0IjoibmZpbXBtZ2JnbGxuIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL3Bla2FjY2NtaGxsay53ZWJwXCI+IiwidGV4dCI6InBla2FjY2NtaGxsayJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9oZmdia2VqYWdtaGIud2VicFwiPiIsInRleHQiOiJoZmdia2VqYWdtaGIifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZGlibGFwZ2Nhb2hrLndlYnBcIj4iLCJ0ZXh0IjoiZGlibGFwZ2Nhb2hrIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2dha2hsbWNiY21iYS53ZWJwXCI+IiwidGV4dCI6Imdha2hsbWNiY21iYSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9pZ2dmaGprZ2hiZWEud2VicFwiPiIsInRleHQiOiJpZ2dmaGprZ2hiZWEifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZWFqbGtkampnZWpjLndlYnBcIj4iLCJ0ZXh0IjoiZWFqbGtkampnZWpjIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2lqY2pmY21lZmlmby53ZWJwXCI+IiwidGV4dCI6ImlqY2pmY21lZmlmbyJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9qbmdwa2hiaG1mbGMud2VicFwiPiIsInRleHQiOiJqbmdwa2hiaG1mbGMifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvbmZub21lZ2htaGViLndlYnBcIj4iLCJ0ZXh0IjoibmZub21lZ2htaGViIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL21tZGNrbmxibWpkYS53ZWJwXCI+IiwidGV4dCI6Im1tZGNrbmxibWpkYSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9lY25mbHBhY2dqcGcud2VicFwiPiIsInRleHQiOiJlY25mbHBhY2dqcGcifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZmlwY2dnZGFvZWllLndlYnBcIj4iLCJ0ZXh0IjoiZmlwY2dnZGFvZWllIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2hubGVpYW5jZGhpYi53ZWJwXCI+IiwidGV4dCI6ImhubGVpYW5jZGhpYiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9uY2ticGNjZWlhYmUud2VicFwiPiIsInRleHQiOiJuY2ticGNjZWlhYmUifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkva21obmFkaGZsY2JuLndlYnBcIj4iLCJ0ZXh0Ijoia21obmFkaGZsY2JuIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2VlZWNjam5rZWdtZC53ZWJwXCI+IiwidGV4dCI6ImVlZWNjam5rZWdtZCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9oam5qaWVmYWZnb28ud2VicFwiPiIsInRleHQiOiJoam5qaWVmYWZnb28ifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZnBmYmNkb2FmZ2RpLndlYnBcIj4iLCJ0ZXh0IjoiZnBmYmNkb2FmZ2RpIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2JuZmppY2xtZ2ttaS53ZWJwXCI+IiwidGV4dCI6ImJuZmppY2xtZ2ttaSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9tYWpvZWhiZGFwcGcud2VicFwiPiIsInRleHQiOiJtYWpvZWhiZGFwcGcifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvYnBuaG5hbmFkb2tvLndlYnBcIj4iLCJ0ZXh0IjoiYnBuaG5hbmFkb2tvIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2pnY2dlcGliaGNsZC53ZWJwXCI+IiwidGV4dCI6ImpnY2dlcGliaGNsZCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9sYWFvaWllbGNsY2sud2VicFwiPiIsInRleHQiOiJsYWFvaWllbGNsY2sifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZmxnb2dnaWZoZm5qLndlYnBcIj4iLCJ0ZXh0IjoiZmxnb2dnaWZoZm5qIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL3BtYmpjZGljcGJkYy53ZWJwXCI+IiwidGV4dCI6InBtYmpjZGljcGJkYyJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9vamdtbHBiZWNmbGMud2VicFwiPiIsInRleHQiOiJvamdtbHBiZWNmbGMifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvbmhuZmVrZm5tZ25vLndlYnBcIj4iLCJ0ZXh0IjoibmhuZmVrZm5tZ25vIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2hjZ21vamRmb25mYi53ZWJwXCI+IiwidGV4dCI6ImhjZ21vamRmb25mYiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9raGllZGFqaW9uZ2Eud2VicFwiPiIsInRleHQiOiJraGllZGFqaW9uZ2EifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvbGZobHBma2JhYWllLndlYnBcIj4iLCJ0ZXh0IjoibGZobHBma2JhYWllIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2VuZXBqbWhhbHBlaS53ZWJwXCI+IiwidGV4dCI6ImVuZXBqbWhhbHBlaSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9iY25ibGtubWJmbG8ud2VicFwiPiIsInRleHQiOiJiY25ibGtubWJmbG8ifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZGtwZ29ha2FkZmpwLndlYnBcIj4iLCJ0ZXh0IjoiZGtwZ29ha2FkZmpwIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL25lZGNrbmZubGhrZS53ZWJwXCI+IiwidGV4dCI6Im5lZGNrbmZubGhrZSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9ra2tuYWdraWdpbW0ud2VicFwiPiIsInRleHQiOiJra2tuYWdraWdpbW0ifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZmNuY2hlbWdwb2ZtLndlYnBcIj4iLCJ0ZXh0IjoiZmNuY2hlbWdwb2ZtIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL21wZ29hZ2tvbGtuaS53ZWJwXCI+IiwidGV4dCI6Im1wZ29hZ2tvbGtuaSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9ib2ZmaWxobGNsbnAud2VicFwiPiIsInRleHQiOiJib2ZmaWxobGNsbnAifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvY2djY2xmYmhja2huLndlYnBcIj4iLCJ0ZXh0IjoiY2djY2xmYmhja2huIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2FsY29jZGdlY2tjby53ZWJwXCI+IiwidGV4dCI6ImFsY29jZGdlY2tjbyJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9haW9tYWNwaHBpamQud2VicFwiPiIsInRleHQiOiJhaW9tYWNwaHBpamQifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZGllYWFpa2RoZW5lLndlYnBcIj4iLCJ0ZXh0IjoiZGllYWFpa2RoZW5lIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2dhaGxib2hkZ21iaS53ZWJwXCI+IiwidGV4dCI6ImdhaGxib2hkZ21iaSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9lZWVoYm5icGNsYWIud2VicFwiPiIsInRleHQiOiJlZWVoYm5icGNsYWIifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvb2xlamlkY2RuZ2diLndlYnBcIj4iLCJ0ZXh0Ijoib2xlamlkY2RuZ2diIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2RlbW9tcG5pb25jYi53ZWJwXCI+IiwidGV4dCI6ImRlbW9tcG5pb25jYiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9rbG1wbGFhYm1pbHAud2VicFwiPiIsInRleHQiOiJrbG1wbGFhYm1pbHAifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvaWhsa2tsaWxmZmJnLndlYnBcIj4iLCJ0ZXh0IjoiaWhsa2tsaWxmZmJnIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL21oY2ZmZ2JqYm5laC53ZWJwXCI+IiwidGV4dCI6Im1oY2ZmZ2JqYm5laCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9nbWxsY2ZtYmdmaWcud2VicFwiPiIsInRleHQiOiJnbWxsY2ZtYmdmaWcifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvaGxtbWdpamhpb2ZqLndlYnBcIj4iLCJ0ZXh0IjoiaGxtbWdpamhpb2ZqIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2thaGNiaGVmZ2ZrbS53ZWJwXCI+IiwidGV4dCI6ImthaGNiaGVmZ2ZrbSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9mb2Zlbm5lbGRmZ20ud2VicFwiPiIsInRleHQiOiJmb2Zlbm5lbGRmZ20ifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkva2xsaWNhY2xkamdjLndlYnBcIj4iLCJ0ZXh0Ijoia2xsaWNhY2xkamdjIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2Voam1sZ2hvYWRkbi53ZWJwXCI+IiwidGV4dCI6ImVoam1sZ2hvYWRkbiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9raG1lcGJuYWlpZnAud2VicFwiPiIsInRleHQiOiJraG1lcGJuYWlpZnAifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZmJwZmNmZG1qYmdhLndlYnBcIj4iLCJ0ZXh0IjoiZmJwZmNmZG1qYmdhIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2poZWhsb25naWxvby53ZWJwXCI+IiwidGV4dCI6ImpoZWhsb25naWxvbyJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9tcGFmZGxuamVkaWsud2VicFwiPiIsInRleHQiOiJtcGFmZGxuamVkaWsifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZWJhZ3BuaG9wY2FhLndlYnBcIj4iLCJ0ZXh0IjoiZWJhZ3BuaG9wY2FhIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL3Bqb2FlZ2xscG1lYS53ZWJwXCI+IiwidGV4dCI6InBqb2FlZ2xscG1lYSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9pcGZuamJlYWJob2gud2VicFwiPiIsInRleHQiOiJpcGZuamJlYWJob2gifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvbGljZ2phcGtvcGxoLndlYnBcIj4iLCJ0ZXh0IjoibGljZ2phcGtvcGxoIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL25ma21ja2VrZ2drbi53ZWJwXCI+IiwidGV4dCI6Im5ma21ja2VrZ2drbiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9qY2psbGJnZ25ib2Uud2VicFwiPiIsInRleHQiOiJqY2psbGJnZ25ib2UifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvcGJqZWluZG1pZnBvLndlYnBcIj4iLCJ0ZXh0IjoicGJqZWluZG1pZnBvIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2VjYWJtamJuaGljai53ZWJwXCI+IiwidGV4dCI6ImVjYWJtamJuaGljaiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9sY21mZWdpY2NmZmsud2VicFwiPiIsInRleHQiOiJsY21mZWdpY2NmZmsifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvYW1oaGlvamdhY2lwLndlYnBcIj4iLCJ0ZXh0IjoiYW1oaGlvamdhY2lwIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2NiaGNqZGtvZmxscC53ZWJwXCI+IiwidGV4dCI6ImNiaGNqZGtvZmxscCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9pamptbGFmaGtma20ud2VicFwiPiIsInRleHQiOiJpamptbGFmaGtma20ifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvanBtbmZlZmdlbGJlLndlYnBcIj4iLCJ0ZXh0IjoianBtbmZlZmdlbGJlIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2Rnam5hY2JjY2NuZi53ZWJwXCI+IiwidGV4dCI6ImRnam5hY2JjY2NuZiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9qZmNlYW5haW1maGIud2VicFwiPiIsInRleHQiOiJqZmNlYW5haW1maGIifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZGFsY3BubW9raWdwLndlYnBcIj4iLCJ0ZXh0IjoiZGFsY3BubW9raWdwIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2hsYmloZW5tcGdray53ZWJwXCI+IiwidGV4dCI6ImhsYmloZW5tcGdrayJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9tcGNsb25kYWVsZW4ud2VicFwiPiIsInRleHQiOiJtcGNsb25kYWVsZW4ifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZmxhbHBiaGZiYWRhLndlYnBcIj4iLCJ0ZXh0IjoiZmxhbHBiaGZiYWRhIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL29wYmtrZWRjYmhibS53ZWJwXCI+IiwidGV4dCI6Im9wYmtrZWRjYmhibSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9wYW9uYmZnZmNtZ3Aud2VicFwiPiIsInRleHQiOiJwYW9uYmZnZmNtZ3AifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvaG5kZmxwcGpwcGhuLndlYnBcIj4iLCJ0ZXh0IjoiaG5kZmxwcGpwcGhuIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2hwbWFibG5kY25tai53ZWJwXCI+IiwidGV4dCI6ImhwbWFibG5kY25taiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9hYmlmZmxkZmNjcGMud2VicFwiPiIsInRleHQiOiJhYmlmZmxkZmNjcGMifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvY2hua2tmb2ltbGFwLndlYnBcIj4iLCJ0ZXh0IjoiY2hua2tmb2ltbGFwIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2FqaWticG5nbmJlby53ZWJwXCI+IiwidGV4dCI6ImFqaWticG5nbmJlbyJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9vZWVrbXBqZmpiZ2Eud2VicFwiPiIsInRleHQiOiJvZWVrbXBqZmpiZ2EifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvYm1ha2Jqam5lbGxvLndlYnBcIj4iLCJ0ZXh0IjoiYm1ha2Jqam5lbGxvIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2ZmZW5ma2ZlZWZhaC53ZWJwXCI+IiwidGV4dCI6ImZmZW5ma2ZlZWZhaCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9hZHBpZGRnaW1hbGEud2VicFwiPiIsInRleHQiOiJhZHBpZGRnaW1hbGEifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvYWdjb2dlcGJwZmVuLndlYnBcIj4iLCJ0ZXh0IjoiYWdjb2dlcGJwZmVuIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2VpZ2pibGtvYnBuYy53ZWJwXCI+IiwidGV4dCI6ImVpZ2pibGtvYnBuYyJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9sb2NkaHBra2puYm4ud2VicFwiPiIsInRleHQiOiJsb2NkaHBra2puYm4ifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZGFqbW1rb2ZsZmljLndlYnBcIj4iLCJ0ZXh0IjoiZGFqbW1rb2ZsZmljIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2xwbW1kbHBlbmpjYS53ZWJwXCI+IiwidGV4dCI6ImxwbW1kbHBlbmpjYSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9nY2dvbWZhb2FqbG4ud2VicFwiPiIsInRleHQiOiJnY2dvbWZhb2FqbG4ifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZG9lY2ZibmRsaG5pLndlYnBcIj4iLCJ0ZXh0IjoiZG9lY2ZibmRsaG5pIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL25jbWdqb2puYXBjZC53ZWJwXCI+IiwidGV4dCI6Im5jbWdqb2puYXBjZCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9ub2JvbmpkYmdhZGkud2VicFwiPiIsInRleHQiOiJub2JvbmpkYmdhZGkifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvY2thbWpnaGdtYWpjLndlYnBcIj4iLCJ0ZXh0IjoiY2thbWpnaGdtYWpjIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2lpY25ua2htaGNnaC53ZWJwXCI+IiwidGV4dCI6ImlpY25ua2htaGNnaCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9vaWNiaGpwaGpob2Yud2VicFwiPiIsInRleHQiOiJvaWNiaGpwaGpob2YifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZm1mY2RtaGplYXBkLndlYnBcIj4iLCJ0ZXh0IjoiZm1mY2RtaGplYXBkIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL29ta2lva2FpaWxkby53ZWJwXCI+IiwidGV4dCI6Im9ta2lva2FpaWxkbyJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9jY2NrYmFtY2trcGEud2VicFwiPiIsInRleHQiOiJjY2NrYmFtY2trcGEifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZG1haGhqZmVocG9iLndlYnBcIj4iLCJ0ZXh0IjoiZG1haGhqZmVocG9iIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL29tb2dhZG1sa29jZi53ZWJwXCI+IiwidGV4dCI6Im9tb2dhZG1sa29jZiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9qY2huYWZiZ2xjZGgud2VicFwiPiIsInRleHQiOiJqY2huYWZiZ2xjZGgifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvY2VwZ29vaWFtaGpjLndlYnBcIj4iLCJ0ZXh0IjoiY2VwZ29vaWFtaGpjIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2JvZGxuaWtiaWZpbi53ZWJwXCI+IiwidGV4dCI6ImJvZGxuaWtiaWZpbiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9jbmdqaHBmcGVnbm0ud2VicFwiPiIsInRleHQiOiJjbmdqaHBmcGVnbm0ifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZGpqYWxmb25nZ2VsLndlYnBcIj4iLCJ0ZXh0IjoiZGpqYWxmb25nZ2VsIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2JiamliZmttYWdkcC53ZWJwXCI+IiwidGV4dCI6ImJiamliZmttYWdkcCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9nZ29ha2Jjb2NiYmgud2VicFwiPiIsInRleHQiOiJnZ29ha2Jjb2NiYmgifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZmpkYmliY2xja2ViLndlYnBcIj4iLCJ0ZXh0IjoiZmpkYmliY2xja2ViIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2VtYmttZWxja2dhYS53ZWJwXCI+IiwidGV4dCI6ImVtYmttZWxja2dhYSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9kbGhkZ2xncGVmb2Uud2VicFwiPiIsInRleHQiOiJkbGhkZ2xncGVmb2UifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvcGZrZG5laWFvZmRrLndlYnBcIj4iLCJ0ZXh0IjoicGZrZG5laWFvZmRrIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL29oYWVwbmluY2JkaS53ZWJwXCI+IiwidGV4dCI6Im9oYWVwbmluY2JkaSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9pbm5wZmtwYm5sbGEud2VicFwiPiIsInRleHQiOiJpbm5wZmtwYm5sbGEifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZGRqYmxtZGxib21nLndlYnBcIj4iLCJ0ZXh0IjoiZGRqYmxtZGxib21nIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL3BpYmNpcG1pcGRkaC53ZWJwXCI+IiwidGV4dCI6InBpYmNpcG1pcGRkaCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9lZWJmaWJna2tvbGQud2VicFwiPiIsInRleHQiOiJlZWJmaWJna2tvbGQifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZ2NuZ2hibWNnYWdkLndlYnBcIj4iLCJ0ZXh0IjoiZ2NuZ2hibWNnYWdkIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2lvaW5iZ2lrYWNqZi53ZWJwXCI+IiwidGV4dCI6ImlvaW5iZ2lrYWNqZiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9rYmRvaW9hY2FwcGIud2VicFwiPiIsInRleHQiOiJrYmRvaW9hY2FwcGIifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvb29tY2xvaGNjbWlkLndlYnBcIj4iLCJ0ZXh0Ijoib29tY2xvaGNjbWlkIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2ppZGpwaGtvZGZsbi53ZWJwXCI+IiwidGV4dCI6ImppZGpwaGtvZGZsbiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9lamxwbWlsa2ZnbHAud2VicFwiPiIsInRleHQiOiJlamxwbWlsa2ZnbHAifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkva21mY2FjaGZwYWFwLndlYnBcIj4iLCJ0ZXh0Ijoia21mY2FjaGZwYWFwIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2dvY3BkbWdmZ2ttbi53ZWJwXCI+IiwidGV4dCI6ImdvY3BkbWdmZ2ttbiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9ibGVlZW9raWNvYmMud2VicFwiPiIsInRleHQiOiJibGVlZW9raWNvYmMifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvam5waHBlZmtvZWlsLndlYnBcIj4iLCJ0ZXh0Ijoiam5waHBlZmtvZWlsIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2VqbWJucGtpYWxpcC53ZWJwXCI+IiwidGV4dCI6ImVqbWJucGtpYWxpcCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9kY2NiYWtvZGtkYmEud2VicFwiPiIsInRleHQiOiJkY2NiYWtvZGtkYmEifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkva2FnaWxiYWhsZWltLndlYnBcIj4iLCJ0ZXh0Ijoia2FnaWxiYWhsZWltIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2lra2hrYmlnbWJhcC53ZWJwXCI+IiwidGV4dCI6Imlra2hrYmlnbWJhcCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9wZ2VhZGpiaGhuaGUud2VicFwiPiIsInRleHQiOiJwZ2VhZGpiaGhuaGUifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvcGFobGxlbWVjb2JrLndlYnBcIj4iLCJ0ZXh0IjoicGFobGxlbWVjb2JrIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2Nva2trZGFibWtrYi53ZWJwXCI+IiwidGV4dCI6ImNva2trZGFibWtrYiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9mbmZibGVrbGNtcGcud2VicFwiPiIsInRleHQiOiJmbmZibGVrbGNtcGcifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvY2NmaWpmZ2xnbmdqLndlYnBcIj4iLCJ0ZXh0IjoiY2NmaWpmZ2xnbmdqIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2RlYm1ubGFpbmVicC53ZWJwXCI+IiwidGV4dCI6ImRlYm1ubGFpbmVicCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9hZGhiamlhb2FpcGcud2VicFwiPiIsInRleHQiOiJhZGhiamlhb2FpcGcifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvb2xnZmtpZmZlaGRhLndlYnBcIj4iLCJ0ZXh0Ijoib2xnZmtpZmZlaGRhIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2hjamJhZnBkaWZqcC53ZWJwXCI+IiwidGV4dCI6ImhjamJhZnBkaWZqcCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9wZmxlY2RmbmJvY28ud2VicFwiPiIsInRleHQiOiJwZmxlY2RmbmJvY28ifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvaWloZmtrY2liYWVoLndlYnBcIj4iLCJ0ZXh0IjoiaWloZmtrY2liYWVoIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL3BrbWZhanBobHBkaS53ZWJwXCI+IiwidGV4dCI6InBrbWZhanBobHBkaSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9naGRrbWlham5tZ2Mud2VicFwiPiIsInRleHQiOiJnaGRrbWlham5tZ2MifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZWVmYm9obGRoYmpuLndlYnBcIj4iLCJ0ZXh0IjoiZWVmYm9obGRoYmpuIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2lhZ2ZvbW5naWVjZy53ZWJwXCI+IiwidGV4dCI6ImlhZ2ZvbW5naWVjZyJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9qamxkaWpmYm5iaWcud2VicFwiPiIsInRleHQiOiJqamxkaWpmYm5iaWcifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvaG9nYm1jb2tiZ3BhLndlYnBcIj4iLCJ0ZXh0IjoiaG9nYm1jb2tiZ3BhIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2loZWdvcGZtbXBiai53ZWJwXCI+IiwidGV4dCI6ImloZWdvcGZtbXBiaiJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9ram5qY2xnaW1obWoud2VicFwiPiIsInRleHQiOiJram5qY2xnaW1obWoifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvYm9ia2liZW9sZGFnLndlYnBcIj4iLCJ0ZXh0IjoiYm9ia2liZW9sZGFnIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2htZGFjZWtkb2ZiYS53ZWJwXCI+IiwidGV4dCI6ImhtZGFjZWtkb2ZiYSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9sZ2FrZmpkamFoaG4ud2VicFwiPiIsInRleHQiOiJsZ2FrZmpkamFoaG4ifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZ2RpbG9taGxtbm9iLndlYnBcIj4iLCJ0ZXh0IjoiZ2RpbG9taGxtbm9iIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2RiZ21qYm1oZmhiaC53ZWJwXCI+IiwidGV4dCI6ImRiZ21qYm1oZmhiaCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9naWZiaWdmZW9sa2kud2VicFwiPiIsInRleHQiOiJnaWZiaWdmZW9sa2kifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvbmFwZ29uYmJsZ2tiLndlYnBcIj4iLCJ0ZXh0IjoibmFwZ29uYmJsZ2tiIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL25hYnBjZmpiYmdqYy53ZWJwXCI+IiwidGV4dCI6Im5hYnBjZmpiYmdqYyJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9ka2pkamRrb2djaGUud2VicFwiPiIsInRleHQiOiJka2pkamRrb2djaGUifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvZ2Npa2NqaGVsZGlrLndlYnBcIj4iLCJ0ZXh0IjoiZ2Npa2NqaGVsZGlrIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2hlYmNoam5uaW9vYS53ZWJwXCI+IiwidGV4dCI6ImhlYmNoam5uaW9vYSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9qa21rYW5kcGdnZm0ud2VicFwiPiIsInRleHQiOiJqa21rYW5kcGdnZm0ifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvbmlpZWthZmNlbGNoLndlYnBcIj4iLCJ0ZXh0IjoibmlpZWthZmNlbGNoIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2Fjb2lrbWxtaWVobC53ZWJwXCI+IiwidGV4dCI6ImFjb2lrbWxtaWVobCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9lcGJqamZvbGNuZ2Qud2VicFwiPiIsInRleHQiOiJlcGJqamZvbGNuZ2QifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvbWhmaGhjYWdkZWFnLndlYnBcIj4iLCJ0ZXh0IjoibWhmaGhjYWdkZWFnIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2hjaGRpZm5kb29saS53ZWJwXCI+IiwidGV4dCI6ImhjaGRpZm5kb29saSJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9vaWxibWtnYmJsZ2Qud2VicFwiPiIsInRleHQiOiJvaWxibWtnYmJsZ2QifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvbmRvY2NjZGJnamFpLndlYnBcIj4iLCJ0ZXh0IjoibmRvY2NjZGJnamFpIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2ZnamZnZWtuZ2lkay53ZWJwXCI+IiwidGV4dCI6ImZnamZnZWtuZ2lkayJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9mbWpha2ljYWhpZGwud2VicFwiPiIsInRleHQiOiJmbWpha2ljYWhpZGwifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvbGVsamZmcGJna2FuLndlYnBcIj4iLCJ0ZXh0IjoibGVsamZmcGJna2FuIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2drYmJma21oa2dwcC53ZWJwXCI+IiwidGV4dCI6ImdrYmJma21oa2dwcCJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9wbGphZ2lnYmdmbGkud2VicFwiPiIsInRleHQiOiJwbGphZ2lnYmdmbGkifSx7Imljb24iOiI8aW1nIHNyYz1cImh0dHBzOi8vczMtY2RuLnpzaC5tb2Uvc21vamkvYmlsaWJpbGkvbm5tamNwamRlaGJwLndlYnBcIj4iLCJ0ZXh0Ijoibm5tamNwamRlaGJwIn0seyJpY29uIjoiPGltZyBzcmM9XCJodHRwczovL3MzLWNkbi56c2gubW9lL3Ntb2ppL2JpbGliaWxpL2dlZGFua2poa2dvay53ZWJwXCI+IiwidGV4dCI6ImdlZGFua2poa2dvayJ9LHsiaWNvbiI6IjxpbWcgc3JjPVwiaHR0cHM6Ly9zMy1jZG4uenNoLm1vZS9zbW9qaS9iaWxpYmlsaS9jZ2lvbGVtb2xlZXAud2VicFwiPiIsInRleHQiOiJjZ2lvbGVtb2xlZXAifV19fQ==";

// edge-entry.mjs
process.env.PORT = process.env.PORT || "8123";
var INTERNAL_PORT = Number(process.env.PORT);
var INTERNAL_BASE = `http://127.0.0.1:${INTERNAL_PORT}`;
var ready = null;
var APP_DIR = "/tmp/fc-app";
function prepareAppDir() {
  try {
    const publicDir = `${APP_DIR}/public`;
    fs2.mkdirSync(publicDir, { recursive: true });
    const owo = `${publicDir}/OwO.json`;
    if (!fs2.existsSync(owo)) fs2.writeFileSync(owo, Buffer.from(OWO_B64, "base64"));
    fs2.mkdirSync(`${APP_DIR}/data`, { recursive: true });
  } catch (error) {
    console.error("app dir preparation failed:", error && error.message);
  }
}
function ensureServer() {
  if (!ready) {
    ready = (async () => {
      prepareAppDir();
      await Promise.resolve().then(() => (init_server(), server_exports));
      const deadline = Date.now() + 25e3;
      while (Date.now() < deadline) {
        try {
          await fetch(`${INTERNAL_BASE}/__fc_warmup__`, { method: "GET" });
          return;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      }
      throw new Error("FriendCircle did not start listening in time");
    })();
  }
  return ready;
}
var CLIENT_IP_HEADERS = ["eo-connecting-ip", "x-real-ip", "x-forwarded-for", "true-client-ip"];
var DROP_HEADERS = /* @__PURE__ */ new Set(["content-encoding", "content-length", "transfer-encoding", "set-cookie"]);
async function onRequest(context) {
  var _a, _b;
  const request = context.request;
  try {
    await ensureServer();
    const url = new URL(request.url);
    const headers = new Headers(request.headers);
    let clientIp = null;
    for (const name of CLIENT_IP_HEADERS) {
      const value = headers.get(name);
      if (value) {
        clientIp = value.split(",")[0].trim();
        break;
      }
    }
    if (clientIp) headers.set("x-forwarded-for", clientIp);
    headers.set("x-forwarded-proto", url.protocol.replace(":", ""));
    if (!headers.get("host")) headers.set("host", url.host);
    const withBody = request.method !== "GET" && request.method !== "HEAD";
    const upstream = await fetch(`${INTERNAL_BASE}${url.pathname}${url.search}`, {
      method: request.method,
      headers,
      body: withBody ? Buffer.from(await request.arrayBuffer()) : void 0,
      redirect: "manual"
    });
    const outHeaders = new Headers();
    upstream.headers.forEach((value, key) => {
      if (!DROP_HEADERS.has(key)) outHeaders.set(key, value);
    });
    for (const cookie of ((_b = (_a = upstream.headers).getSetCookie) == null ? void 0 : _b.call(_a)) ?? []) {
      outHeaders.append("set-cookie", cookie);
    }
    return new Response(Buffer.from(await upstream.arrayBuffer()), {
      status: upstream.status,
      headers: outHeaders
    });
  } catch (error) {
    return new Response(JSON.stringify({
      error: "Edge function failure",
      detail: String(error && error.message || error)
    }), { status: 500, headers: { "content-type": "application/json; charset=utf-8" } });
  }
}
var edge_entry_default = onRequest;
export {
  edge_entry_default as default,
  onRequest
};
