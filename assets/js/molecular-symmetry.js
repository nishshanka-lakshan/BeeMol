/* Shared browser symmetrization for loaded coordinates and drawn molecules. */
(() => {
  'use strict';
  const workerUrl = new URL('symmetry-worker.js?v=2', document.currentScript.src);
  const coordinatePrecision = 1e-11;
  const tolerance = 0.05; // Å
  let worker, pending;

  function stopWorker() {
    worker?.terminate();
    worker = null;
  }

  function symmetrize(atoms, signal) {
    if (!atoms.length) throw new Error('Add at least one atom first.');
    const numbers = atoms.map(({element}) => {
      const symbol = element[0].toUpperCase() + element.slice(1).toLowerCase();
      const number = window.BeeMolAtomColors.elements.indexOf(symbol) + 1;
      if (!number) throw new Error(`Unknown element: ${element}`);
      return number;
    });
    if (pending) throw new Error('A symmetrization is already running.');
    signal?.throwIfAborted();
    worker ??= new Worker(workerUrl);

    return new Promise((resolve, reject) => {
      const finish = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        pending = false;
      };
      const fail = error => {
        stopWorker();
        finish();
        reject(error);
      };
      const abort = () => fail(signal.reason);
      const timer = setTimeout(() => fail(new Error('Symmetrization timed out. Try again.')), 90000);
      pending = true;
      signal?.addEventListener('abort', abort, {once: true});
      worker.onerror = () => fail(new Error('Could not start molecular symmetry tools.'));
      worker.onmessage = ({data}) => {
        if (data.loadFailed) {
          fail(new Error(data.error));
          return;
        }
        finish();
        if (data.error) reject(new Error(data.error));
        else resolve(data);
      };
      worker.postMessage({numbers, coordinates: atoms.map(({x, y, z}) => [x, y, z]), tolerance});
    });
  }

  function status({pointGroup, maxShift, zeroed}) {
    const label = pointGroup.replace('0', '∞');
    if (pointGroup === 'C1') return hasAdjustment({maxShift, zeroed})
      ? 'C1 detected. Near-zero coordinates were set to zero.'
      : 'C1 detected.';
    if (!hasAdjustment({maxShift, zeroed})) return `Already symmetric (${label}).`;
    return `Symmetrized to ${label}. The largest atom movement was ${maxShift.toPrecision(3)} Å.`;
  }

  function xyz(atoms, coordinates, pointGroup) {
    const rows = atoms.map(({element}, i) => {
      const values = coordinates[i].map(value => value.toFixed(5).replace(/^-0\.00000$/, '0.00000'));
      return `${element} ${values.join(' ')}`;
    });
    return [atoms.length, `BeeMol symmetrization (${pointGroup.replace('0', '∞')}); angstrom`, ...rows, ''].join('\n');
  }

  function hasAdjustment({maxShift, zeroed}) {
    return zeroed || maxShift >= coordinatePrecision;
  }

  window.BeeMolSymmetry = {symmetrize, status, xyz, hasAdjustment};

  const button = document.getElementById('symmetrizeViewer');
  const input = document.getElementById('xyzInput');
  const feedback = document.getElementById('viewerSymmetryStatus');

  button.onclick = async () => {
    if (button.disabled) return;
    const original = input.value;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    button.disabled = true;
    input.addEventListener('input', cancel);
    input.addEventListener('change', cancel);
    try {
      const atoms = getXYZAtoms();
      feedback.textContent = 'Detecting molecular symmetry…';
      const result = await symmetrize(atoms, controller.signal);
      if (input.value !== original) {
        feedback.textContent = 'Coordinates changed. Symmetrization cancelled.';
        return;
      }
      input.removeEventListener('change', cancel);
      const formatted = xyz(atoms, result.coordinates, result.pointGroup);
      if (formatted !== original) {
        input.value = formatted;
        input.dispatchEvent(new Event('change', {bubbles: true}));
      }
      feedback.textContent = status(result);
    } catch (error) {
      feedback.textContent = error.name === 'AbortError' ? 'Coordinates changed. Symmetrization cancelled.' : error.message;
    } finally {
      button.disabled = false;
      input.removeEventListener('input', cancel);
      input.removeEventListener('change', cancel);
    }
  };
})();
