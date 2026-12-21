// Match the width descriptors to the original and mobile WebPs in img/shots.
export function screenDimensions(path) {
  const match = /(?:^|\/)shapemania-([123])\.webp$/.exec(path);
  if (!match) return { width: 624, height: 1362, mobile: 360 };
  return match[1] === "1" ? { width: 600, height: 1299, mobile: 480 } : { width: 750, height: 1624, mobile: 480 };
}
