import { paperPixels, proofSources } from './paper.mjs';

export function proofGeometry(plan) {
  const scale = plan.density;
  const width = Math.round(plan.width * scale);
  const height = Math.round(plan.height * scale);
  const cuts = plan.slots.filter(slot => slot.required).map(slot => {
    const left = Math.round(slot.x * scale);
    const top = Math.round(slot.y * scale);
    return {
      key: slot.key,
      left,
      top,
      width: Math.round((slot.x + slot.w) * scale) - left,
      height: Math.round((slot.y + slot.h) * scale) - top
    };
  });
  const bottom = Math.max(...cuts.map(cut => cut.top + cut.height));
  return { width, height: Math.min(height, bottom), cuts };
}

export function composeProof(board, edition) {
  const geometry = proofGeometry(board.plan);
  const sources = proofSources(board, edition, geometry.cuts);
  const sheet = document.createElement('canvas');
  sheet.width = geometry.width;
  sheet.height = geometry.height;
  const context = sheet.getContext('2d');
  context.fillStyle = '#f4f0e6';
  context.fillRect(0, 0, sheet.width, sheet.height);
  const tiles = [];
  for (const cut of sources) {
    context.drawImage(cut.canvas, cut.left, cut.top, cut.width, cut.height);
    tiles.push(cut.source);
  }
  return { sheet, tiles, pixels: paperPixels(geometry, sources) };
}

export function proofBlob(sheet) {
  return new Promise((resolve, reject) => {
    sheet.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error('PNG 留样失败'));
    }, 'image/png');
  });
}

export async function downloadProof(board, edition, isCurrent) {
  const { sheet, tiles, pixels } = composeProof(board, edition);
  const blob = await proofBlob(sheet);
  if (!edition.canProof || !isCurrent()) throw new Error('留样轮次已切换');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'image-proof-' + edition.run + '.png';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return { bytes: blob.size, width: sheet.width, height: sheet.height, tiles, pixels };
}
