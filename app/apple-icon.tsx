import { ImageResponse } from 'next/server';
import { readFileSync } from 'fs';
import { join } from 'path';

// iPhone/iPad home-screen icon and Safari fallback: the same "fi" mark as
// app/icon.svg, rendered to PNG at build time.
export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

export default function AppleIcon() {
  const svg = readFileSync(join(process.cwd(), 'app', 'icon.svg'), 'utf8').replace('rx="14"', 'rx="0"');
  const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  return new ImageResponse(
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    <img src={src} width={180} height={180} />,
    size,
  );
}
