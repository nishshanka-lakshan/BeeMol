/* Read the GSD 2.x file index and the HOOMD chunks needed for visualization. */
window.readGsdTrajectory = function readGsdTrajectory(buffer) {
  const view = new DataView(buffer);
  const invalid = () => new Error('The GSD file is invalid or incomplete.');
  if (view.byteLength < 256 || view.getBigUint64(0, true) !== 0x65df65df65df65dfn) throw invalid();
  const label = (offset, length) => new TextDecoder().decode(new Uint8Array(buffer, offset, length));
  if (view.getUint16(46, true) !== 2 || label(112, 64).split('\0')[0] !== 'hoomd') {
    throw new Error('This viewer supports GSD 2.x files with the HOOMD schema.');
  }
  function region(offset, length) {
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) ||
        offset < 256 || length < 0 || offset + length > view.byteLength) throw invalid();
  }
  const uint64 = offset => Number(view.getBigUint64(offset, true));
  const index = uint64(8);
  const indexSize = uint64(16) * 32;
  const namesOffset = uint64(24);
  const namesSize = uint64(32) * 64;
  region(index, indexSize);
  region(namesOffset, namesSize);
  const names = label(namesOffset, namesSize).split('\0');
  const frames = [];
  for (let offset = index; offset < index + indexSize; offset += 32) {
    const location = uint64(offset + 16);
    if (!location) break;
    const frame = uint64(offset);
    const name = names[view.getUint16(offset + 28, true)];
    if (frame > frames.length || !name || location >= view.byteLength) throw invalid();
    if (frame === frames.length) frames.push(new Map());
    frames[frame].set(name, {
      location, rows: uint64(offset + 8), columns: view.getUint32(offset + 24, true),
      type: view.getUint8(offset + 30)
    });
  }
  if (!frames.length) throw new Error('The GSD file contains no frames.');

  const chunk = (frame, name, inherit = true) =>
    frames[frame].get(name) ?? (inherit ? frames[0].get(name) : undefined);

  function scalar(entry, type, fallback) {
    if (!entry) return fallback;
    if (entry.type !== type || entry.rows !== 1 || entry.columns !== 1) throw invalid();
    region(entry.location, type === 1 ? 1 : 4);
    return type === 1 ? view.getUint8(entry.location) : view.getUint32(entry.location, true);
  }

  function floats(entry, rows, columns) {
    if (!entry || entry.rows !== rows || entry.columns !== columns ||
        (entry.type !== 9 && entry.type !== 10)) throw invalid();
    const bytes = entry.type === 9 ? 4 : 8;
    region(entry.location, rows * columns * bytes);
    return index => bytes === 4
      ? view.getFloat32(entry.location + index * bytes, true)
      : view.getFloat64(entry.location + index * bytes, true);
  }

  const initialCount = scalar(chunk(0, 'particles/N'), 3, 0);
  const snapshots = frames.map((_, index) => {
    const dimensions = scalar(chunk(index, 'configuration/dimensions'), 1, 3);
    if (dimensions !== 2 && dimensions !== 3) throw invalid();
    const count = scalar(chunk(index, 'particles/N'), 3, initialCount);
    const boxEntry = chunk(index, 'configuration/box');
    const box = boxEntry ? floats(boxEntry, 6, 1) : null;
    const bounds = box ? Array.from({ length: 6 }, (_, axis) => box(axis)) : [1, 1, 1, 0, 0, 0];
    if (!bounds.every(Number.isFinite) || bounds.slice(0, dimensions).some(length => length <= 0)) {
      throw invalid();
    }
    const inherit = count === initialCount;
    const positions = chunk(index, 'particles/position', inherit);
    const orientations = chunk(index, 'particles/orientation', inherit);
    return {
      count, dimensions, bounds,
      position: positions ? floats(positions, count, 3) : null,
      orientation: orientations ? floats(orientations, count, 4) : null
    };
  });
  return snapshots;
};
