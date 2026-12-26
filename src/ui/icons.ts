const SVG_NS = 'http://www.w3.org/2000/svg';

function makeSvg(size: number, viewBox = '0 0 24 24', strokeWidth = 2): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', String(strokeWidth));
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  return svg;
}

function addPath(svg: SVGSVGElement, d: string): void {
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  svg.appendChild(path);
}

function addRect(
  svg: SVGSVGElement,
  x: number,
  y: number,
  w: number,
  h: number,
  rx = 0,
  fill?: string,
): void {
  const rect = document.createElementNS(SVG_NS, 'rect');
  rect.setAttribute('x', String(x));
  rect.setAttribute('y', String(y));
  rect.setAttribute('width', String(w));
  rect.setAttribute('height', String(h));
  if (rx > 0) rect.setAttribute('rx', String(rx));
  if (fill) {
    rect.setAttribute('fill', fill);
    rect.setAttribute('stroke', 'none');
  }
  svg.appendChild(rect);
}

export function iconBrandMark(size = 18): SVGSVGElement {
  const svg = makeSvg(size, '0 0 24 24', 2.2);
  addPath(svg, 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3');
  addRect(svg, 7, 9.5, 10, 5, 1.5, 'currentColor');
  return svg;
}

export function iconMedicalCross(size = 18): SVGSVGElement {
  const svg = makeSvg(size, '0 0 24 24', 2.2);
  addPath(svg, 'M12 5v14M5 12h14');
  const circle = document.createElementNS(SVG_NS, 'circle');
  circle.setAttribute('cx', '12');
  circle.setAttribute('cy', '12');
  circle.setAttribute('r', '9.5');
  svg.appendChild(circle);
  return svg;
}

export function iconBack(size = 20): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M15 18l-6-6 6-6');
  return svg;
}

export function iconChevronRight(size = 20): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M9 6l6 6-6 6');
  return svg;
}

export function iconBodyPhoto(size = 26): SVGSVGElement {
  const svg = makeSvg(size);
  const circle = document.createElementNS(SVG_NS, 'circle');
  circle.setAttribute('cx', '12');
  circle.setAttribute('cy', '7');
  circle.setAttribute('r', '3.5');
  svg.appendChild(circle);
  addPath(svg, 'M5 20v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2');
  return svg;
}

export function iconDocument(size = 26): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z');
  addPath(svg, 'M14 3v5h5');
  addPath(svg, 'M9 13h6M9 17h4');
  return svg;
}

export function iconCamera(size = 22): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a1 1 0 0 1 1-1z');
  const lens = document.createElementNS(SVG_NS, 'circle');
  lens.setAttribute('cx', '12');
  lens.setAttribute('cy', '13.5');
  lens.setAttribute('r', '3.5');
  svg.appendChild(lens);
  return svg;
}

export function iconGallery(size = 22): SVGSVGElement {
  const svg = makeSvg(size);
  addRect(svg, 3, 4, 18, 16, 2);
  addPath(svg, 'M3 16l5-5 4 4 3-3 6 6');
  const sun = document.createElementNS(SVG_NS, 'circle');
  sun.setAttribute('cx', '8.5');
  sun.setAttribute('cy', '9');
  sun.setAttribute('r', '1.5');
  svg.appendChild(sun);
  return svg;
}

export function iconLock(size = 18): SVGSVGElement {
  const svg = makeSvg(size);
  addRect(svg, 5, 11, 14, 10, 2);
  addPath(svg, 'M8 11V8a4 4 0 0 1 8 0v3');
  return svg;
}

export function iconCheckCircle(size = 20): SVGSVGElement {
  const svg = makeSvg(size);
  const circle = document.createElementNS(SVG_NS, 'circle');
  circle.setAttribute('cx', '12');
  circle.setAttribute('cy', '12');
  circle.setAttribute('r', '9.5');
  svg.appendChild(circle);
  addPath(svg, 'M8 12.5l2.7 2.7L16.2 9.7');
  return svg;
}

export function iconAlertTriangle(size = 20): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M10.3 3.9L2.5 17.5A2 2 0 0 0 4.2 20.5h15.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z');
  addPath(svg, 'M12 9v4.5M12 17h.01');
  return svg;
}

export function iconShare(size = 20): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M12 3v12');
  addPath(svg, 'M7.5 7.5L12 3l4.5 4.5');
  addPath(svg, 'M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5');
  return svg;
}

export function iconDownload(size = 20): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M12 3v12');
  addPath(svg, 'M7.5 10.5L12 15l4.5-4.5');
  addPath(svg, 'M5 19h14');
  return svg;
}

export function iconInfo(size = 20): SVGSVGElement {
  const svg = makeSvg(size);
  const circle = document.createElementNS(SVG_NS, 'circle');
  circle.setAttribute('cx', '12');
  circle.setAttribute('cy', '12');
  circle.setAttribute('r', '9.5');
  svg.appendChild(circle);
  addPath(svg, 'M12 11v5M12 8h.01');
  return svg;
}

export function iconUndo(size = 18): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M4 9h10a5 5 0 0 1 0 10h-2');
  addPath(svg, 'M8 5L4 9l4 4');
  return svg;
}

export function iconTrash(size = 18): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M4 7h16');
  addPath(svg, 'M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2');
  addPath(svg, 'M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12');
  addPath(svg, 'M10 11v6M14 11v6');
  return svg;
}

export function iconXCircle(size = 18): SVGSVGElement {
  const svg = makeSvg(size);
  const circle = document.createElementNS(SVG_NS, 'circle');
  circle.setAttribute('cx', '12');
  circle.setAttribute('cy', '12');
  circle.setAttribute('r', '9.5');
  svg.appendChild(circle);
  addPath(svg, 'M9 9l6 6M15 9l-6 6');
  return svg;
}

export function iconCoverBox(size = 18): SVGSVGElement {
  const svg = makeSvg(size);
  addRect(svg, 3, 5, 18, 14, 2);
  addRect(svg, 6, 9, 12, 6, 1, 'currentColor');
  return svg;
}

export function iconArrowRight(size = 20): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M5 12h14');
  addPath(svg, 'M13 6l6 6-6 6');
  return svg;
}

export function iconMoon(size = 18): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M20 14.5A8.5 8.5 0 0 1 9.5 4a7 7 0 1 0 10.5 10.5z');
  return svg;
}

export function iconSun(size = 18): SVGSVGElement {
  const svg = makeSvg(size);
  const c = document.createElementNS(SVG_NS, 'circle');
  c.setAttribute('cx', '12');
  c.setAttribute('cy', '12');
  c.setAttribute('r', '4');
  svg.appendChild(c);
  addPath(
    svg,
    'M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4',
  );
  return svg;
}

export function iconBlur(size = 18): SVGSVGElement {
  const svg = makeSvg(size);
  const outer = document.createElementNS(SVG_NS, 'circle');
  outer.setAttribute('cx', '12');
  outer.setAttribute('cy', '12');
  outer.setAttribute('r', '8.5');
  outer.setAttribute('stroke-dasharray', '3 3');
  svg.appendChild(outer);
  const inner = document.createElementNS(SVG_NS, 'circle');
  inner.setAttribute('cx', '12');
  inner.setAttribute('cy', '12');
  inner.setAttribute('r', '3.5');
  svg.appendChild(inner);
  return svg;
}

export function iconRefresh(size = 20): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M4 12a8 8 0 1 0 2.3-5.7L4 8.5');
  addPath(svg, 'M4 3.5v5h5');
  return svg;
}

export function iconEye(size = 18): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z');
  const pupil = document.createElementNS(SVG_NS, 'circle');
  pupil.setAttribute('cx', '12');
  pupil.setAttribute('cy', '12');
  pupil.setAttribute('r', '2.8');
  svg.appendChild(pupil);
  return svg;
}

export function iconEyeOff(size = 18): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M9.9 5.2A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.1 4.1');
  addPath(svg, 'M6.6 6.6A17.8 17.8 0 0 0 2 12s3.5 7 10 7a10.4 10.4 0 0 0 5.4-1.5');
  addPath(svg, 'M3 3l18 18');
  return svg;
}

export function iconScanText(size = 18): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3');
  addPath(svg, 'M8 10h8M8 14h5');
  return svg;
}

export function iconFace(size = 18): SVGSVGElement {
  const svg = makeSvg(size);
  const head = document.createElementNS(SVG_NS, 'circle');
  head.setAttribute('cx', '12');
  head.setAttribute('cy', '12');
  head.setAttribute('r', '8.5');
  svg.appendChild(head);
  const leftEye = document.createElementNS(SVG_NS, 'circle');
  leftEye.setAttribute('cx', '9.2');
  leftEye.setAttribute('cy', '10.2');
  leftEye.setAttribute('r', '0.9');
  leftEye.setAttribute('fill', 'currentColor');
  leftEye.setAttribute('stroke', 'none');
  svg.appendChild(leftEye);
  const rightEye = document.createElementNS(SVG_NS, 'circle');
  rightEye.setAttribute('cx', '14.8');
  rightEye.setAttribute('cy', '10.2');
  rightEye.setAttribute('r', '0.9');
  rightEye.setAttribute('fill', 'currentColor');
  rightEye.setAttribute('stroke', 'none');
  svg.appendChild(rightEye);
  addPath(svg, 'M8.8 14.6a4 4 0 0 0 6.4 0');
  return svg;
}

export function iconGlobe(size = 18): SVGSVGElement {
  const svg = makeSvg(size);
  const outer = document.createElementNS(SVG_NS, 'circle');
  outer.setAttribute('cx', '12');
  outer.setAttribute('cy', '12');
  outer.setAttribute('r', '9');
  svg.appendChild(outer);
  addPath(svg, 'M3.2 12h17.6');
  addPath(svg, 'M12 3a14 14 0 0 1 0 18');
  addPath(svg, 'M12 3a14 14 0 0 0 0 18');
  return svg;
}

export function iconSettings(size = 18): SVGSVGElement {
  const svg = makeSvg(size);
  const center = document.createElementNS(SVG_NS, 'circle');
  center.setAttribute('cx', '12');
  center.setAttribute('cy', '12');
  center.setAttribute('r', '3');
  svg.appendChild(center);
  addPath(
    svg,
    'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
  );
  return svg;
}

export function iconSliders(size = 18): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3');
  addPath(svg, 'M1 14h6M9 8h6M17 16h6');
  return svg;
}
