// Condition values and real-incident presets. Presets are simplified approximations.
export const CALM = { wind: 0, rain: 0, depth: 0, flow: 0, pga: 0, freq: 2, duration: 8 };
export const SLIDERS = [
  { key: 'wind', label: 'Wind speed', unit: 'km/h', min: 0, max: 320, step: 5 },
  { key: 'rain', label: 'Rain collected on deck', unit: 'mm', min: 0, max: 1000, step: 2 },
  { key: 'depth', label: 'Water depth above ground', unit: 'm', min: 0, max: 12, step: 0.5 },
  { key: 'flow', label: 'Water flow speed', unit: 'm/s', min: 0, max: 10, step: 0.5 },
  { key: 'pga', label: 'Shaking (peak ground acceleration)', unit: 'g', min: 0, max: 1, step: 0.01 },
  { key: 'freq', label: 'Shaking frequency', unit: 'Hz', min: 0.5, max: 8, step: 0.5 },
  { key: 'duration', label: 'Shaking duration', unit: 's', min: 2, max: 20, step: 1 },
];
export const PRESETS = [
  { name: 'Calm day', set: {}, note: 'Only the structure and its working load.' },
  { name: '2004 Indian Ocean tsunami (Tamil Nadu)', set: { depth: 5, flow: 5 },
    note: 'Surveys report surge heights of about 3.9 to 6 m above mean tide. 5 m depth is a representative value; the 5 m/s flow speed is an assumption.',
    source: 'https://iset.org.in/wp-content/uploads/2025/04/Paper-No.-458.pdf' },
  { name: '2013 Typhoon Haiyan (Philippines)', set: { wind: 315, depth: 5, flow: 3 },
    note: '315 km/h is the JTWC 1-minute wind estimate. Surge estimates vary widely; 5 m depth is representative and 3 m/s flow is an assumption.',
    source: 'https://www.climate.gov/news-features/understanding-climate/2013-state-climate-record-breaking-super-typhoon-haiyan' },
  { name: '2005 Mumbai deluge', set: { rain: 944 },
    note: '944 mm fell in 24 hours at Santacruz. This assumes the worst case where none drains off the deck.',
    source: 'https://www.ncei.noaa.gov/sotc/hazards/200507' },
  { name: '2001 Bhuj earthquake (estimate at Bhuj)', set: { pga: 0.38, freq: 2, duration: 12 },
    note: '0.38 g is a modelled estimate for Bhuj. Frequency and duration are simplified assumptions, and the motion is synthetic, not a recording.',
    source: 'https://asc-india.org/lib/20010126-kachchh.htm' },
  { name: '2001 Bhuj earthquake (recorded in Ahmedabad)', set: { pga: 0.11, freq: 1.5, duration: 12 },
    note: '0.11 g was recorded in Ahmedabad. Frequency and duration are simplified assumptions.',
    source: 'https://en.wikipedia.org/wiki/2001_Gujarat_earthquake' },
];

// Repeatable synthetic ground motion scaled to the requested peak.
export function groundMotion({ pga, freq, duration }, dt) {
  const N = Math.round(duration / dt) + 1, a = new Float64Array(N);
  const parts = [[0.7, 0.3], [1, 1.7], [1.35, 4.1], [1.9, 2.2]];
  let peak = 0;
  for (let i = 0; i < N; i++) {
    const t = i * dt, env = Math.min(1, t / (0.2 * duration), (duration - t) / (0.3 * duration));
    for (const [m, ph] of parts) a[i] += Math.sin(2 * Math.PI * freq * m * t + ph) / m;
    a[i] *= Math.max(0, env);
    peak = Math.max(peak, Math.abs(a[i]));
  }
  return a.map(x => x / (peak || 1) * pga * 9.81);
}
