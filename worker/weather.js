/* Bantayog Watch · worker/weather.js
   Current weather over Daet from Open-Meteo (free, no key), read every 15 minutes by the cron trigger.
   It only decides the LOOK of the map and the app (cloudy, rain, thunderstorm). It is never shown as a number
   or as an official condition: the heat index always comes from PAGASA, entered by staff. */

export const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast?latitude=14.11&longitude=122.95&current=weather_code,cloud_cover,precipitation&timezone=Asia%2FManila';

/* Open-Meteo's answer → { kind, cloud, at }, or null if it doesn't make sense */
export function weatherFrom(json, now){
  const c = json && json.current;
  if (!c || typeof c.weather_code !== 'number' || !isFinite(c.weather_code)) return null;
  const code = c.weather_code, cloud = typeof c.cloud_cover === 'number' ? Math.max(0, Math.min(100, c.cloud_cover)) : 0, rain = typeof c.precipitation === 'number' ? c.precipitation : 0;
  let kind = 'clear';
  if (code >= 95 && code <= 99) kind = 'thunderstorm';
  else if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || rain > 0.2) kind = 'rain';
  else if (cloud >= 70 || code === 2 || code === 3 || code === 45 || code === 48) kind = 'cloudy';
  return { kind: kind, cloud: Math.round(cloud), at: now };
}

/* fetches it; returns null on any trouble (the scene then falls back to time of day and heat level) */
export async function fetchWeather(now){
  try {
    const r = await fetch(WEATHER_URL, { headers: { 'User-Agent': 'bantayog-watch (provincial information office)' } });
    if (!r.ok) return null;
    return weatherFrom(await r.json(), now);
  } catch (e) { return null; }
}
