const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

const cache = new Map();

export async function searchApps(term) {
  const clean = String(term || '').trim();
  if (clean.length < 2) return [];
  if (cache.has(clean)) return cache.get(clean);

  const url = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(
    clean,
  )}&l=spanish&cc=ES`;

  const res = await fetch(url, {
    headers: { 'user-agent': UA, accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Steam respondió ${res.status}`);

  const data = await res.json();
  const items = (data.items || []).map((item) => ({
    appid: item.id,
    name: item.name,
    image: item.tiny_image || '',
    price: item.price ? `${(item.price.final / 100).toFixed(2).replace('.', ',')} €` : '',
  }));

  cache.set(clean, items);
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return items;
}

export async function resolveAppName(appid) {
  try {
    const res = await fetch(
      `https://store.steampowered.com/api/appdetails?appids=${appid}&filters=basic&l=spanish`,
      { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(6000) },
    );
    const data = await res.json();
    const entry = data?.[String(appid)];
    if (entry?.success && entry.data?.name) return entry.data.name;
  } catch {}
  return `App ${appid}`;
}
