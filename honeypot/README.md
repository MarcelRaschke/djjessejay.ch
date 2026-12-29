# Honeypot System — djjessejay.ch

Low-interaction decoy endpoints detect and log reconnaissance against the Express
backend. Through the public Cloudflare Worker only `/api` and `/api/*` reach the
backend; root-level decoys such as `/wp-admin` only fire on direct origin requests.
The configured list is in `honeypot-config.js`.

## Request handling and limits

The honeypot runs before body parsing and the normal API limiter. It now has its
own fixed one-minute budget **before query parsing, logging and alert delivery**:

| Resource | Limit per Node process |
| --- | --- |
| Decoy requests per resolved client IP | 60/minute |
| All decoy requests | 300/minute |
| Serialized JSONL record, including newline | 4 KiB |
| Pending log records, including the active write | 128 |
| Active log plus one rotated `.1` file | 10 MiB each, 20 MiB total |
| Monitor reads | 2 concurrently |
| Bytes read per monitor request, across both files | 1 MiB, newest tails first |
| Inspected records per monitor request | 5,000 |
| Concurrent alert deliveries, including retries/email | 4; no waiting queue |

Excess decoy requests receive `429` and `Retry-After` for the remainder of the
window. Other routes still pass through to their existing handlers and limiters.
Accepted decoys retain their fake 404/401/403 responses. The request body is never
read; payload-size detection uses the untrusted `Content-Length` header.

Logging is best effort. Full queues, oversized records or unavailable storage drop
telemetry rather than block the site; diagnostics are limited to once per minute.
The writer serializes appends/rotation. A rotation replaces the older `.1` file;
**this is bounded retention, not a permanent audit archive**. High-volume traffic
therefore shortens the available history. Logs below the size limit have no
automatic age-based expiry; apply the site's personal-data retention policy during
scheduled downtime or through a separate approved archival/deletion process.

Each log path must have **one writer process**. For PM2/cluster replicas, assign
separate `HONEYPOT_LOG_FILE` paths and allow for multiplied budgets. Do not run
external `copytruncate` or rename/rotation against a running writer: it keeps its
own byte count. Stop the process before manual maintenance. Rate limits are local
to a process; Cloudflare limits remain useful for protection across replicas.

## Log content

The default is `honeypot/.logs/honeypot.jsonl`, anchored to this directory. Records
contain timestamp, resolved IP, unverified forwarding header, user agent, path,
method, payload size, selected headers and bounded query data. Fields are clipped.
At most eight query parameter names (64 characters each) are retained; all
values are redacted, including unknown or nested fields. Referer query strings
and fragments are omitted. Do not put secrets in URL paths or parameter names. If JSON escaping exceeds 4 KiB, query data is omitted and other
fields are further clipped with `truncated: true` on the record.

IP addresses and user-supplied values can still contain personal or sensitive data.
Restrict log and backup access. New directories/files are created with modes
0700/0600. Existing file permissions are not changed. Keep custom paths outside
all public/static roots; never commit logs or backups. Current production static
serving is disabled by default and preview serving uses an allowlist, but log
placement must not rely on that remaining true forever.

## Configuration

`server.js` does not load `.env` itself. Use existing service configuration (for
example systemd `EnvironmentFile`, Plesk or `node --env-file=.env server.js`). See
`.env.example` for placeholders, not real credentials.

```bash
HONEYPOT_ALERTS=true
HONEYPOT_MONITOR_TOKEN=replace_with_a_random_secret
HONEYPOT_ALERT_EMAIL=security@example.invalid
# Optional:
# HONEYPOT_WEBHOOK_URL=https://your-alert-service.example/endpoint
# HONEYPOT_LOG_FILE=/var/log/djjessejay/honeypot.jsonl
# HONEYPOT_TRUSTED_PROXIES=127.0.0.1/32,::1/128
```

### Trusting a proxy safely

`HONEYPOT_TRUSTED_PROXIES` is empty by default: use the socket IP and ignore
forwarding headers for identity. This differs intentionally from the existing
`lib/client-key.js` API limiter's loopback convention: the honeypot trust decision
is explicit and does not modify Express `trust proxy` or other route limits.

Only configure immediate peer IPs/CIDRs after verifying that:

1. The origin can only be reached through the intended proxy/tunnel.
2. That proxy overwrites `CF-Connecting-IP` with the real visitor address.
3. A client cannot submit that header directly through another trusted ingress.

For the documented same-host cloudflared deployment, loopback `/32` and `/128`
entries are candidates **only after these checks**. Never trust all IPs or all
private ranges just to make the test pass. Invalid CIDRs and `/0` fail startup.

From an allowlisted socket peer, exactly one syntactically valid IP in
`CF-Connecting-IP` is used. Duplicates, lists, malformed values and absent headers
fall back to the peer address. IPv4-mapped IPv6 and alternate IPv6 spellings are
canonicalized. Arbitrary `X-Forwarded-For` and Express `req.ip` are not used for
this decision. Without verified proxy configuration, different visitors behind
one proxy still share a bucket: **the production IP finding is not closed merely
by deploying the code**.

## Monitoring API

Both GET endpoints require `HONEYPOT_MONITOR_TOKEN`. Use the `x-honeypot-token`
header; the existing `?token=` form remains compatible but can leak into access
logs/history. Missing or incorrect tokens return 401. Authentication behavior is
otherwise preserved. Responses include `Cache-Control: no-store`.

```bash
curl -H "x-honeypot-token: $HONEYPOT_MONITOR_TOKEN" \
  'http://localhost:3000/api/honeypot/hits?minutes=60'
curl -H "x-honeypot-token: $HONEYPOT_MONITOR_TOKEN" \
  'http://localhost:3000/api/honeypot/export?minutes=1440' -o hits.csv
```

- `/api/honeypot/hits`: JSON `stats`, `recentHits` (last 50) and `truncated`.
- `/api/honeypot/export`: seven existing CSV columns; `X-Honeypot-Truncated` is
  `true` when reading was capped. Every cell is quoted/escaped; potentially active
  spreadsheet formulas are prefixed with an apostrophe, including those behind
  leading whitespace/control characters.
- `minutes` must be a positive finite number. Defaults: 60/1440; maxima: 1440/2880
  respectively. Malformed values return 400; larger valid values are capped.
- Busy readers return 503 with `Retry-After: 1`; unexpected I/O failures use the
  generic 500 response without internal file paths.

**Statistics/export describe only the returned bounded sample.** When `truncated`
is true, they are not totals for the requested time window. A missing file gives
an empty result. Malformed, oversized and incomplete records are skipped. Reads
are asynchronous and periodically yield during parsing so normal requests can
progress. Rotation concurrent with reading may produce a partial snapshot; the
same file inode is not counted twice.

## Alerts

Accepted traffic triggers one alert per resolved IP per ten minutes for ten
unique full decoy paths within a minute, or `Content-Length` greater than 5,000.
Alerts require `HONEYPOT_ALERTS=true`. Email also needs `SMTP_HOST`, `SMTP_USER`,
`SMTP_PASS`, `SMTP_PORT`/`SMTP_SECURE` and `HONEYPOT_ALERT_EMAIL`.

Webhook delivery checks the HTTP status, cancels unused response bodies and
refuses redirects. Network/timeouts, HTTP 429 and 5xx get at most three attempts
with a fresh five-second timeout and 250/500 ms backoff. Other 4xx are not retried.
Failures are logged without the secret URL or response body. Delivery exhaustion
is visible; the per-IP cooldown still prevents incoming traffic from creating an
unbounded retry loop. The configured email channel is attempted independently
after webhook failure, with finite SMTP connection/greeting/socket timeouts.
Excess concurrent alerts are dropped with a throttled diagnostic.

## Migration and rollback

Before deployment, stop the writer and securely copy/move existing current,
rotated and legacy `honeypot/logs/` files to a restricted backup location outside
the webroot. Verify the backup and start with empty bounded log files. Choose
backup retention under the site's privacy policy. This is an operator migration;
the patch does not access or modify production logs.

If existing current/`.1` files exceed 10 MiB, the writer refuses further appends
and reports the migration requirement. It does not silently truncate evidence;
monitoring still reads only a bounded tail. Once those files are backed up and
moved, later writes recover. The regular rotation policy applies to newly adopted
logs and intentionally discards the oldest rotated file.

Deploy after PR review/CI, configure trusted peers only after ingress validation,
and check two controlled clients have distinct recorded IPs. Check rotation size,
429 counts, truncation flags, write failures and webhook delivery failures.
Rollback by reverting the change and restoring service configuration; preserve
new logs before rollback. The old code reintroduces the unbounded logging/read
risk, so retain external throttling/rotation protections during rollback.

## Verification

`npm run test:honeypot` exercises bounded storage, overload, CSV injection,
proxy spoofing, authentication and alert failure handling with local fixtures.
It sends no real alerts and makes no requests against the live site. The same
suite is included in `npm test`.
