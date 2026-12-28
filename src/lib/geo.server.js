const PRIVATE = /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1|fc|fd|unknown)/i;

const providers = [
  {
    name: "ip-api.com",
    flag: "geo_a_enabled",
    mock: { country: "Mockland A", city: "Alphaville" },
    url: (ip) => `http://ip-api.com/json/${ip}?fields=status,country,city`,
    parse: (j) => (j.status === "success" ? { country: j.country, city: j.city } : null),
  },
  {
    name: "ipapi.co",
    flag: "geo_b_enabled",
    mock: { country: "Mockland B", city: "Betatown" },
    url: (ip) => `https://ipapi.co/${ip}/json/`,
    parse: (j) => (j.error ? null : { country: j.country_name, city: j.city }),
  },
];

// Provider A, then provider B. Returns null if every provider fails: the caller stores anyway.
export async function enrich(ip, settings) {
  for (const p of providers) {
    try {
      if (settings[p.flag] === false) throw new Error("provider disabled");
      if (settings.geo_mock) return { ...p.mock, provider: `${p.name} (mock)` };
      if (PRIVATE.test(ip)) return null;
      const res = await fetch(p.url(ip), { signal: AbortSignal.timeout(2500) });
      if (!res.ok) throw new Error(`status ${res.status}`);
      const geo = p.parse(await res.json());
      if (geo) return { ...geo, provider: p.name };
    } catch {
      // fall through to the next provider
    }
  }
  return null;
}