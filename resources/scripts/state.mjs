#!/usr/bin/env node
// Small CLI over the setup state (no secrets in here).
//   node state.mjs get [dot.path]          print JSON (whole state or one value)
//   node state.mjs set dot.path <value>    value parsed as JSON if possible, else string
//   node state.mjs services                chosen services, space-separated
//   node state.mjs verify '<json>'         record check results (used by check_setup.sh --record)
//   node state.mjs secrets                 names of secrets that are set (never values)
//   node state.mjs render                  print the build-stack profile
//   node state.mjs dns-snapshot <domain>   save current DNS records (read-only)
//   node state.mjs dns-compare <domain> <cloudflare-ns>
//   node state.mjs sync                    write build-stack.md and the AI tools' memory files
import { HOME, PROFILE, readState, patchState, recordVerified, getPath, services, secretPresence, renderProfile, writeMemoryFiles, dnsSnapshot, dnsCompare } from "./lib.mjs";

const [cmd, a, b] = process.argv.slice(2);

function setPath(path, value) {
  const keys = path.split(".");
  const patch = {};
  let o = patch;
  keys.forEach((k, i) => { if (i === keys.length - 1) o[k] = value; else o = o[k] = {}; });
  return patchState(patch);
}

try {
  switch (cmd) {
    case "get": {
      const s = readState();
      const v = a ? getPath(s, a) : s;
      if (v === undefined || v === null) break;
      console.log(typeof v === "string" ? v : JSON.stringify(v, null, 2));
      break;
    }
    case "set": {
      if (!a) throw new Error("usage: set dot.path value");
      let v = b;
      try { v = JSON.parse(b); } catch { /* keep as string */ }
      setPath(a, v);
      console.log(`set ${a}`);
      break;
    }
    case "services": console.log(services(readState()).join(" ")); break;
    case "verify": // {"github":true,...} from check_setup.sh --record
      recordVerified(JSON.parse(a || "{}"));
      break;
    case "secrets": console.log(Object.keys(secretPresence()).join(" ")); break;
    case "render": process.stdout.write(renderProfile(readState())); break;
    case "dns-snapshot": {
      const snap = await dnsSnapshot(a || "");
      for (const r of snap.records) console.log(`${r.label.padEnd(32)} ${r.name} ${r.type}: ${r.values.join(" | ") || "(none)"}`);
      console.log(`Saved to ~/.config/ai-builder/dns-snapshot-${snap.domain}.json`);
      break;
    }
    case "dns-compare": {
      const res = await dnsCompare(a || "", b || "");
      for (const r of res.rows) console.log(`${r.result.padEnd(10)} ${r.label}: before=[${r.before.join(" | ")}] cloudflare=[${r.cloudflare.join(" | ")}]`);
      console.log(res.problems ? `${res.problems} record(s) missing or different — fix in Cloudflare before switching nameservers.` : "All email/site records match (A/www differences are expected if Cloudflare proxies them).");
      process.exitCode = res.problems ? 1 : 0;
      break;
    }
    case "sync":
      for (const p of writeMemoryFiles(readState())) if (p !== PROFILE) console.log(`Saved to ${p.startsWith(HOME + "/") ? "~" + p.slice(HOME.length) : p}`);
      break;
    default:
      console.error("usage: node state.mjs get|set|services|verify|secrets|render|sync|dns-snapshot|dns-compare");
      process.exitCode = 2;
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
