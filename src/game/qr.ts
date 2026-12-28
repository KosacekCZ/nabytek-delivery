import qrcode from 'qrcode-generator';

const NS = 'http://www.w3.org/2000/svg';

/** A QR code for `text`, black on white with the quiet edge that scanners need. */
export function qrCode(text: string) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount(), edge = 3, svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + edge} ${y + edge}h1v1h-1z`;
  svg.setAttribute('viewBox', `0 0 ${n + edge * 2} ${n + edge * 2}`);
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `QR code for ${text}`);
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}
