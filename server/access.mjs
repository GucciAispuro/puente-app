// Who may talk to this Puente.
//
// The console runs commands on the machine, so it answers only when it is
// addressed by a name that is its own, and it takes orders only from a page
// it served itself.
//
// - Host: loopback, this machine's own name, the exact name and addresses
//   Tailscale gives this machine, and what PUENTE_ALLOWED_HOSTS lists. Not
//   "anything that ends in .ts.net": that is every tailnet there is, and a
//   page on someone else's could then reach a browser's way into this one.
// - Origin: the same host and port the request was addressed to. A page
//   served from anywhere else, another local app on another port included,
//   is not this console.
//
// What Tailscale says about this machine is asked of it, kept for a while and
// asked again when a name that could be ours is not recognised, so Puente
// started before Tailscale learns its name without a restart. Until it is
// known, such a name is refused.

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1']);
const DEFAULT_PORT = { 'http:': '80', 'https:': '443', 'ws:': '80', 'wss:': '443' };

/** "Name:port" or "[::1]:port" as a Host header carries it → { host, port }, lower case, port '' when absent. Null when it is not one. */
export function splitHost(header) {
  if (typeof header !== 'string') return null;
  const text = header.trim().toLowerCase();
  if (!text || /[\s/@?#\\]/.test(text)) return null;
  if (text.startsWith('[')) {
    const end = text.indexOf(']');
    if (end < 0) return null;
    const rest = text.slice(end + 1);
    if (rest && !/^:\d{1,5}$/.test(rest)) return null;
    return { host: text.slice(1, end), port: rest.slice(1) };
  }
  const m = /^([^:]+)(?::(\d{1,5}))?$/.exec(text);
  return m ? { host: m[1], port: m[2] || '' } : null;
}

/** An Origin header → { host, port, scheme } with the scheme's own port filled in. Null for "null", a path, or anything that is not an origin. */
export function splitOrigin(header) {
  if (typeof header !== 'string' || !/^[a-z][a-z0-9+.-]*:\/\/[^/?#]+$/i.test(header.trim())) return null;
  let url;
  try {
    url = new URL(header.trim());
  } catch {
    return null;
  }
  const fallback = DEFAULT_PORT[url.protocol];
  if (!fallback || url.username || url.password) return null;
  return { host: url.hostname.replace(/^\[|\]$/g, '').toLowerCase(), port: url.port || fallback, scheme: url.protocol };
}

/** Could this name be one Tailscale gave this machine? Those are the ones worth asking Tailscale about again. */
const tailnetShaped = (host) => host.endsWith('.ts.net') || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/.test(host) || /^fd7a:115c:a1e0:/.test(host);

/**
 * `identity` answers with what Tailscale says of this machine:
 * { dnsName, ips } or null when Tailscale is off or missing.
 */
export function createAccess({ hostname = '', bindHost = '127.0.0.1', extraHosts = [], devOrigin = '', identity = async () => null, now = Date.now, keepMs = 60_000, retryMs = 3000 } = {}) {
  const fixed = new Set(LOOPBACK);
  const name = String(hostname).toLowerCase();
  if (name) {
    fixed.add(name);
    fixed.add(name.split('.')[0]);
  }
  // The address Puente was told to listen on is one of its own, unless it is "every address".
  const bound = String(bindHost).toLowerCase().replace(/^\[|\]$/g, '');
  if (bound && bound !== '0.0.0.0' && bound !== '::') fixed.add(bound);
  for (const extra of extraHosts) {
    const clean = String(extra).trim().toLowerCase();
    if (clean) fixed.add(clean);
  }
  const dev = splitOrigin(devOrigin);

  let tailnet = new Set();
  let askedAt = -Infinity;
  let asking = null;

  function refresh() {
    asking ??= Promise.resolve()
      .then(identity)
      .then(
        (who) => {
          const next = new Set();
          const dns = String(who?.dnsName || '').replace(/\.$/, '').toLowerCase();
          if (dns) next.add(dns);
          for (const ip of who?.ips || []) if (ip) next.add(String(ip).toLowerCase());
          tailnet = next;
        },
        () => {
          // Tailscale did not answer: nothing of it is known, so nothing of it is allowed.
          tailnet = new Set();
        },
      )
      .finally(() => {
        askedAt = now();
        asking = null;
      });
    return asking;
  }

  const known = (host) => fixed.has(host) || tailnet.has(host);

  /**
   * Is this Host header one of this machine's names? Asks Tailscale again when
   * what it said is old, or when the name could be ours and is not recognised.
   */
  async function hostAllowed(header) {
    const parsed = splitHost(header);
    if (!parsed) return false;
    if (fixed.has(parsed.host)) return true;
    const age = now() - askedAt;
    if (age > keepMs || (!tailnet.has(parsed.host) && tailnetShaped(parsed.host) && age > retryMs)) await refresh();
    return known(parsed.host);
  }

  /**
   * Did this request come from a page this Puente served? The Origin has to
   * name the same host and port as the Host header. The one exception is the
   * development server's exact origin, when Puente was started by it.
   */
  function sameOrigin(originHeader, hostHeader) {
    const origin = splitOrigin(originHeader);
    const host = splitHost(hostHeader);
    if (!origin || !host) return false;
    if (dev && origin.host === dev.host && origin.port === dev.port && origin.scheme === dev.scheme) return true;
    if (origin.host !== host.host) return false;
    // A Host header without a port is on the scheme's own port, which is what the Origin then carries.
    return host.port ? host.port === origin.port : origin.port === DEFAULT_PORT[origin.scheme];
  }

  return { hostAllowed, sameOrigin, refresh };
}

/** Why Puente must not start listening this way, or '' when it may. */
export function startupRefusal({ bindHost, token }) {
  const host = String(bindHost || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (LOOPBACK.has(host) || /^127\./.test(host)) return '';
  if (token) return '';
  return `Puente was told to listen on ${bindHost} (PUENTE_HOST), which other machines can reach, without PUENTE_TOKEN. Anyone on that network could then run commands here. Set PUENTE_TOKEN to a long random value, or leave PUENTE_HOST unset and use Tailscale Serve.`;
}
