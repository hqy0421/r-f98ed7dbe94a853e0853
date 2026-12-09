export class ProofSourceError extends Error {
  constructor(message, key = '') {
    super(message);
    this.name = 'ProofSourceError';
    this.key = key;
  }
}

function samePrint(receipt, selected) {
  return selected && receipt.key === selected.key
    && receipt.path === selected.path
    && receipt.digest === selected.digest
    && receipt.currentSrc === selected.currentSrc
    && receipt.at === selected.at;
}

function resolveCut(board, edition, entries, cut) {
  const plane = board.plane(cut.key);
  const receipt = plane?.receipt;
  const selected = entries.get(cut.key)?.selected;
  if (!receipt || receipt.run !== edition.run || !samePrint(receipt, selected)) {
    throw new ProofSourceError('画布回执已失效', cut.key);
  }
  const width = plane.canvas.width;
  const height = plane.canvas.height;
  if (width !== receipt.rasterWidth || height !== receipt.rasterHeight) {
    throw new ProofSourceError('画布尺寸与落图回执不一致', cut.key);
  }
  return {
    ...cut,
    canvas: plane.canvas,
    source: {
      key: cut.key,
      path: receipt.path,
      sourceWidth: receipt.width,
      crop: { ...receipt.crop }
    }
  };
}

export function proofSources(board, edition, cuts) {
  if (!edition.canProof || edition.run !== board.plan.run) {
    throw new ProofSourceError('首屏必需位尚未落图');
  }
  const entries = new Map(edition.snapshot().slots.map(slot => [slot.key, slot]));
  return cuts.map(cut => resolveCut(board, edition, entries, cut));
}

export function paperPixels(geometry, sources) {
  const sheet = geometry.width * geometry.height;
  const touched = sources.reduce((sum, tile) => sum + tile.width * tile.height, 0);
  const raster = sources.reduce((sum, tile) => sum + tile.canvas.width * tile.canvas.height, 0);
  return {
    sheet,
    touched,
    raster,
    blank: sheet - touched
  };
}
