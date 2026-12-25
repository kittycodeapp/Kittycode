/** Extensions bring no pictures, so each gets a tile with its initial, always in the same color. */
export function ExtensionIcon({
  id,
  name,
  size = 40,
}: {
  id: string;
  name: string;
  size?: number;
}) {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.codePointAt(0)!) % 360;
  return (
    <span
      className="extension-icon"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.5,
        background: `hsl(${hash} 52% 46%)`,
      }}
      aria-hidden="true"
    >
      {[...name][0]?.toUpperCase()}
    </span>
  );
}
