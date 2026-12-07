#!/usr/bin/env node
// Verifies an App Store Connect API team key by signing a short-lived JWT
// (ES256) and calling GET /v1/apps. Uses only Node built-ins (Node 18+).
// Reads ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH from the environment.
// Prints a one-line result; never prints the key or the token.
import { readFileSync } from "node:fs";
import { sign } from "node:crypto";

const { ASC_KEY_ID, ASC_ISSUER_ID } = process.env;
let keyPath = process.env.ASC_KEY_PATH || "";
if (keyPath.startsWith("~/")) keyPath = (process.env.HOME || "") + keyPath.slice(1);

const missing = ["ASC_KEY_ID", "ASC_ISSUER_ID", "ASC_KEY_PATH"].filter((k) => !process.env[k]);
if (missing.length) {
  console.log(`MISSING ${missing.join(", ")} in secrets.env`);
  process.exit(2);
}

let key;
try {
  key = readFileSync(keyPath, "utf8");
} catch {
  console.log(`NOKEYFILE key file not found at ${keyPath}`);
  process.exit(2);
}

function makeJwt(keyPem, keyId, issuerId, now = Math.floor(Date.now() / 1000)) {
  const b64url = (buf) => Buffer.from(buf).toString("base64url");
  const header = b64url(JSON.stringify({ alg: "ES256", kid: keyId, typ: "JWT" }));
  const payload = b64url(JSON.stringify({ iss: issuerId, iat: now, exp: now + 600, aud: "appstoreconnect-v1" }));
  const data = `${header}.${payload}`;
  const sig = sign("sha256", Buffer.from(data), { key: keyPem, dsaEncoding: "ieee-p1363" });
  return `${data}.${b64url(sig)}`;
}

let jwt;
try {
  jwt = makeJwt(key, ASC_KEY_ID, ASC_ISSUER_ID);
} catch (e) {
  console.log(`BADKEY could not sign with the .p8 file (${e.code || e.message})`);
  process.exit(2);
}

if (process.argv.includes("--sign-only")) {
  console.log("SIGNED ok");
  process.exit(0);
}

try {
  const res = await fetch("https://api.appstoreconnect.apple.com/v1/apps?limit=1", {
    headers: { Authorization: `Bearer ${jwt}` },
    signal: AbortSignal.timeout(20000),
  });
  if (res.ok) {
    const body = await res.json();
    const total = body?.meta?.paging?.total ?? (body?.data?.length ?? 0);
    console.log(`OK ${total}`);
    process.exit(0);
  }
  console.log(`HTTP ${res.status}`);
  process.exit(1);
} catch (e) {
  console.log(`NETWORK ${e.cause?.code || e.message}`);
  process.exit(1);
}
