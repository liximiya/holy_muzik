import original from 'react-native-web/dist/exports/StyleSheet/preprocess';

export * from 'react-native-web/dist/exports/StyleSheet/preprocess';

const UNITLESS = /(^|[\s,])(-?\d*\.?\d+)(?=\s|$)/g;

/** Android takes lengths without units in a shadow, and a browser does not. Colours in brackets are left alone. */
function withUnits(shadow) {
  return shadow
    .split(/(\([^)]*\))/)
    .map((part) => (part.startsWith('(') ? part : part.replace(UNITLESS, '$1$2px')))
    .join('');
}

const known = new Map();

export const preprocess = (style, options) => {
  const shadow = style?.boxShadow;
  if (typeof shadow !== 'string') return original(style, options);
  let better = known.get(shadow);
  if (!better) known.set(shadow, (better = withUnits(shadow)));
  return original({ ...style, boxShadow: better }, options);
};

export default preprocess;
