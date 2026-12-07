export const PRESETS = {
  '16:9': {
    name: '16:9',
    width: 1280,
    height: 720,
    viewBox: '0 0 1280 720',
    usage: 'Slides (Slidev / 16:9), website hero banners',
  },
  ogp: {
    name: 'ogp',
    width: 1200,
    height: 630,
    viewBox: '0 0 1200 630',
    usage: 'Open Graph / social share cards and article headers',
  },
  banner: {
    name: 'banner',
    width: 1280,
    height: 400,
    viewBox: '0 0 1280 400',
    usage: 'README headers and wide section dividers',
  },
  square: {
    name: 'square',
    width: 800,
    height: 800,
    viewBox: '0 0 800 800',
    usage: 'App empty states, feature cards, and square thumbnails',
  },
};

export function getPreset(name) {
  if (typeof name !== 'string' || !Object.hasOwn(PRESETS, name)) {
    throw new Error(`Unknown preset "${name}". Available: ${Object.keys(PRESETS).join(', ')}`);
  }
  return PRESETS[name];
}
