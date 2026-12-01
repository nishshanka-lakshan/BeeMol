(() => {
  const workspace = document.getElementById('pdbWorkspace');
  const open = document.getElementById('pdbViewerOpen');
  const canvas = document.getElementById('pdbViewerCanvas');
  const frame = document.getElementById('pdbViewerFrame');
  const browse = document.getElementById('pdbViewerBrowse');
  const fileInput = document.getElementById('pdbViewerFile');
  const representation = document.getElementById('pdbViewerStyle');
  const coloring = document.getElementById('pdbViewerColor');
  const status = document.getElementById('pdbViewerStatus');
  const legend = document.getElementById('pdbViewerLegend');
  const fit = document.getElementById('pdbViewerFit');
  const fullscreen = document.getElementById('pdbViewerFullscreen');
  const trajectoryCanvas = document.getElementById('gsdViewerCanvas');
  const trajectoryControls = document.getElementById('gsdViewerControls');
  const frameSlider = document.getElementById('gsdViewerFrame');
  const frameNumber = document.getElementById('gsdViewerFrameNumber');
  const play = document.getElementById('gsdViewerPlay');
  const chains = ['#53a9dc', '#df6071', '#e3ac45', '#5cb897', '#ad86da', '#d9804a'];
  const structureColors = { h: '#df6071', s: '#e3ac45', c: '#53a9dc' };
  let library;
  let viewer;
  let model;
  let trajectory;
  let playback;
  let yaw = 0;
  let pitch = 0;
  let zoom = 1;
  let drag;
  let loadId = 0;

  function loadLibrary() {
    if (window.$3Dmol?.createViewer) return Promise.resolve(window.$3Dmol);
    if (!library) {
      library = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/3dmol@2.5.5/build/3Dmol-min.js';
        const fail = () => {
          script.remove();
          reject(new Error('The PDB renderer could not load. Check your connection and try again.'));
        };
        script.onload = () => window.$3Dmol?.createViewer ? resolve(window.$3Dmol) : fail();
        script.onerror = fail;
        document.head.append(script);
      }).catch(error => {
        library = undefined;
        throw error;
      });
    }
    return library;
  }

  function applyStyle() {
    const atoms = model.selectedAtoms({});
    const chainIds = [...new Set(atoms.map(atom => atom.chain))];
    const colorByChain = new Map(chainIds.map((chain, index) => [chain, chains[index % chains.length]]));
    const residueIds = new Map();
    const residueKey = atom => JSON.stringify([atom.chain, atom.resi, atom.icode]);
    for (const atom of atoms) {
      const key = residueKey(atom);
      if (!residueIds.has(key)) residueIds.set(key, residueIds.size);
    }

    const style = {};
    switch (coloring.value) {
      case 'structure':
        style.colorfunc = atom => structureColors[atom.ss] || structureColors.c;
        break;
      case 'chain':
        style.colorfunc = atom => colorByChain.get(atom.chain);
        break;
      case 'spectrum': {
        const gradient = new window.$3Dmol.Gradient.ROYGB(0, Math.max(1, residueIds.size - 1));
        style.colorfunc = atom => gradient.valueToHex(residueIds.get(residueKey(atom)));
        break;
      }
    }
    if (representation.value === 'cartoon') {
      style.arrows = true;
      model.setStyle({}, { cartoon: style });
      // Cartoon geometry represents the polymer. Keep non-water hetero atoms visible.
      model.setStyle({
        hetflag: true,
        predicate: atom => !['HOH', 'WAT', 'DOD'].includes(atom.resn)
      }, { stick: {} }, true);
    } else {
      model.setStyle({}, { [representation.value]: style });
    }
    legend.hidden = coloring.value !== 'structure';
    viewer.render();
  }

  function setFullscreen(expanded) {
    workspace.classList.toggle('pdb-viewer-fullscreen', expanded);
    fullscreen.setAttribute('aria-pressed', String(expanded));
    fullscreen.setAttribute('aria-label', expanded ? 'Restore viewer workspace' : 'Expand viewer');
    fullscreen.title = expanded ? 'Restore viewer workspace (Escape)' : 'Expand viewer to fill the window';
    fullscreen.querySelector('span').textContent = expanded ? '▣' : '⛶';
  }

  open.addEventListener('click', () => {
    if (!workspace.classList.contains('hidden')) return;
    switchViewerMode('molecule');
    document.querySelector('main.container').classList.add('hidden');
    workspace.classList.remove('hidden');
  });

  open.parentElement.addEventListener('click', event => {
    const tab = event.target.closest('.mode-tab, button');
    if (tab && tab !== open) {
      workspace.classList.add('hidden');
      pauseTrajectory();
      setFullscreen(false);
    }
  }, true);

  fullscreen.addEventListener('click', () => {
    setFullscreen(!workspace.classList.contains('pdb-viewer-fullscreen'));
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && workspace.classList.contains('pdb-viewer-fullscreen')) {
      setFullscreen(false);
      fullscreen.focus();
    }
  });

  new ResizeObserver(() => {
    if (workspace.classList.contains('hidden')) return;
    if (trajectory) {
      drawTrajectory();
    } else if (viewer) {
      viewer.resize();
      viewer.render();
    }
  }).observe(frame);

  function pauseTrajectory() {
    clearInterval(playback);
    playback = undefined;
    play.textContent = 'Play';
  }

  function drawTrajectory() {
    const index = Number(frameSlider.value) - 1;
    const snapshot = trajectory[index];
    frameNumber.value = `${index + 1} / ${trajectory.length}`;
    const width = trajectoryCanvas.clientWidth;
    const height = trajectoryCanvas.clientHeight;
    if (!width || !height) return;
    const ratio = window.devicePixelRatio || 1;
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (trajectoryCanvas.width !== pixelWidth || trajectoryCanvas.height !== pixelHeight) {
      trajectoryCanvas.width = pixelWidth;
      trajectoryCanvas.height = pixelHeight;
    }
    const ctx = trajectoryCanvas.getContext('2d');
    const [lx, ly, lz, xy, xz, yz] = snapshot.bounds;
    const planar = snapshot.dimensions === 2;
    const depth = planar ? 0 : lz;
    const scale = zoom * 0.9 * Math.min(width, height) /
      Math.hypot(lx + Math.abs(xy * ly) + Math.abs(xz * depth), ly + Math.abs(yz * depth), depth);
    const cosYaw = Math.cos(yaw);
    const sinYaw = Math.sin(yaw);
    const cosPitch = Math.cos(pitch);
    const sinPitch = Math.sin(pitch);
    function project(x, y, z) {
      const rotatedX = x * cosYaw + z * sinYaw;
      const rotatedZ = z * cosYaw - x * sinYaw;
      return {
        x: width / 2 + rotatedX * scale,
        y: height / 2 - (y * cosPitch - rotatedZ * sinPitch) * scale,
        depth: y * sinPitch + rotatedZ * cosPitch
      };
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#101827';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = '#657792';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const corners = [];
    for (const z of planar ? [0] : [-0.5, 0.5]) {
      for (const y of [-0.5, 0.5]) {
        for (const x of [-0.5, 0.5]) {
          corners.push(project(x * lx + y * xy * ly + z * xz * depth,
            y * ly + z * yz * depth, z * depth));
        }
      }
    }
    for (const [index, corner] of corners.entries()) {
      for (const axis of planar ? [1, 2] : [1, 2, 4]) {
        if (index & axis) continue;
        const end = corners[index | axis];
        ctx.moveTo(corner.x, corner.y);
        ctx.lineTo(end.x, end.y);
      }
    }
    ctx.stroke();

    const markerLength = Math.max(2, Math.min(6, Math.sqrt(width * height / Math.max(1, snapshot.count)) / 3));
    const count = snapshot.position ? snapshot.count : Math.min(1, snapshot.count);
    const particles = [];
    for (let i = 0; i < count; i++) {
      const x = snapshot.position?.(i * 3) ?? 0;
      const y = snapshot.position?.(i * 3 + 1) ?? 0;
      const z = planar ? 0 : snapshot.position?.(i * 3 + 2) ?? 0;
      if (![x, y, z].every(Number.isFinite)) continue;
      const center = project(x, y, z);
      let end;
      if (snapshot.orientation) {
        const offset = i * 4;
        const [w, qx, qy, qz] = Array.from({ length: 4 }, (_, axis) => snapshot.orientation(offset + axis));
        const length = markerLength / scale;
        end = project(x + length * (1 - 2 * (qy * qy + qz * qz)),
          y + length * 2 * (qx * qy + w * qz), z + length * 2 * (qx * qz - w * qy));
      }
      particles.push({ center, end });
    }
    particles.sort((a, b) => a.center.depth - b.center.depth);
    ctx.fillStyle = '#67c9df';
    ctx.strokeStyle = '#67c9df';
    ctx.lineCap = 'round';
    for (const { center, end } of particles) {
      ctx.beginPath();
      if (end && Number.isFinite(end.x) && Number.isFinite(end.y)) {
        ctx.moveTo(center.x, center.y);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(center.x, center.y, 1.5, 0, 2 * Math.PI);
      ctx.fill();
    }
  }

  function rotateTrajectory(dx, dy) {
    yaw += dx;
    pitch = Math.max(-Math.PI, Math.min(Math.PI, pitch + dy));
    drawTrajectory();
  }

  function zoomTrajectory(factor) {
    zoom = Math.max(0.25, Math.min(8, zoom * factor));
    drawTrajectory();
  }

  trajectoryCanvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    trajectoryCanvas.setPointerCapture(event.pointerId);
  });
  trajectoryCanvas.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    rotateTrajectory((event.clientX - drag.x) * 0.01, (event.clientY - drag.y) * 0.01);
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  trajectoryCanvas.addEventListener('lostpointercapture', () => { drag = undefined; });
  trajectoryCanvas.addEventListener('wheel', event => {
    event.preventDefault();
    zoomTrajectory(event.deltaY < 0 ? 1.1 : 1 / 1.1);
  }, { passive: false });
  trajectoryCanvas.addEventListener('keydown', event => {
    const directions = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] };
    if (directions[event.key]) rotateTrajectory(...directions[event.key]);
    else if (event.key === '+' || event.key === '=') zoomTrajectory(1.1);
    else if (event.key === '-') zoomTrajectory(1 / 1.1);
    else return;
    event.preventDefault();
  });

  function resetTrajectoryView() {
    const planar = trajectory[0].dimensions === 2;
    yaw = planar ? 0 : 0.45;
    pitch = planar ? 0 : -0.35;
    zoom = 1;
    drawTrajectory();
  }

  frameSlider.addEventListener('input', drawTrajectory);
  play.addEventListener('click', () => {
    if (playback !== undefined) {
      pauseTrajectory();
      return;
    }
    play.textContent = 'Pause';
    playback = setInterval(() => {
      if (workspace.classList.contains('hidden')) {
        pauseTrajectory();
        return;
      }
      frameSlider.value = Number(frameSlider.value) % trajectory.length + 1;
      drawTrajectory();
    }, 50);
  });

  function setTrajectory(snapshots) {
    pauseTrajectory();
    trajectory = snapshots;
    canvas.classList.toggle('hidden', Boolean(snapshots));
    trajectoryCanvas.classList.toggle('hidden', !snapshots);
    trajectoryControls.classList.toggle('hidden', !snapshots);
    fit.textContent = snapshots ? 'Reset view' : 'Fit structure';
    if (!snapshots) return;
    representation.disabled = coloring.disabled = true;
    fit.disabled = false;
    legend.hidden = true;
    frameSlider.max = snapshots.length;
    frameSlider.value = 1;
    play.disabled = frameSlider.disabled = snapshots.length === 1;
  }

  browse.addEventListener('click', () => fileInput.click());
  frame.addEventListener('dragover', event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    frame.classList.add('file-drag-active');
  });
  frame.addEventListener('dragleave', event => {
    if (!frame.contains(event.relatedTarget)) frame.classList.remove('file-drag-active');
  });
  frame.addEventListener('drop', event => {
    frame.classList.remove('file-drag-active');
    if (!event.dataTransfer.files.length) return;
    event.preventDefault();
    loadFile(event.dataTransfer.files[0]);
  });
  fileInput.addEventListener('change', () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (file) loadFile(file);
  });

  async function loadFile(file) {
    const currentLoad = ++loadId;
    status.textContent = `Loading ${file.name}…`;
    let candidate;
    try {
      if (/\.gsd$/i.test(file.name)) {
        const buffer = await file.arrayBuffer();
        if (currentLoad !== loadId) return;
        const snapshots = window.readGsdTrajectory(buffer);
        setTrajectory(snapshots);
        resetTrajectoryView();
        if (document.activeElement === browse) {
          (play.disabled ? fullscreen : play).focus();
        }
        frame.classList.add('pdb-loaded');
        status.textContent = `${file.name} · ${snapshots.length.toLocaleString()} frames · ${snapshots[0].count.toLocaleString()} particles in the first frame`;
        return;
      }
      const data = await file.text();
      if (!/^(?:ATOM  |HETATM)/m.test(data)) throw new Error('The file contains no PDB atom records.');
      if (currentLoad !== loadId) return;
      const mol = await loadLibrary();
      if (currentLoad !== loadId) return;
      if (!viewer) {
        canvas.classList.remove('hidden');
        try {
          viewer = mol.createViewer(canvas, { backgroundColor: '#101827' });
        } catch {
          throw new Error('The browser could not start the WebGL renderer.');
        } finally {
          canvas.classList.toggle('hidden', Boolean(trajectory));
        }
      }
      candidate = viewer.addModel(data, 'pdb');
      const atoms = candidate.selectedAtoms({});
      if (!atoms.length || atoms.some(atom => ![atom.x, atom.y, atom.z].every(Number.isFinite))) {
        throw new Error('The file does not contain valid PDB coordinates.');
      }
      if (model) viewer.removeModel(model);
      model = candidate;
      setTrajectory(undefined);
      viewer.resize();
      if (representation.value === 'cartoon' && !atoms.some(atom => atom.atom === 'CA' && atom.elem === 'C')) {
        representation.value = 'stick';
      }
      representation.disabled = coloring.disabled = fit.disabled = false;
      applyStyle();
      viewer.zoomTo();
      viewer.render();
      if (document.activeElement === browse) fit.focus();
      frame.classList.add('pdb-loaded');
      status.textContent = `${file.name} · ${atoms.length.toLocaleString()} atoms`;
    } catch (error) {
      if (currentLoad !== loadId) return;
      if (candidate && candidate !== model) viewer.removeModel(candidate);
      status.textContent = `Could not open ${file.name}. ${error.message}`;
    }
  }

  representation.addEventListener('change', applyStyle);
  coloring.addEventListener('change', applyStyle);
  fit.addEventListener('click', () => {
    if (trajectory) {
      resetTrajectoryView();
      return;
    }
    viewer.zoomTo();
    viewer.render();
  });
})();
