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
  const background = document.getElementById('pdbViewerBackground');
  const download = document.getElementById('pdbViewerDownload');
  const fullscreen = document.getElementById('pdbViewerFullscreen');
  const trajectoryCanvas = document.getElementById('gsdViewerCanvas');
  const trajectoryControls = document.getElementById('gsdViewerControls');
  const frameSlider = document.getElementById('gsdViewerFrame');
  const frameNumber = document.getElementById('gsdViewerFrameNumber');
  const play = document.getElementById('gsdViewerPlay');
  const previousFrame = document.getElementById('gsdViewerPrevious');
  const nextFrame = document.getElementById('gsdViewerNext');
  const playbackSpeed = document.getElementById('gsdViewerSpeed');
  const inspectPanel = document.getElementById('pdbViewerInspectPanel');
  const pickMode = document.getElementById('pdbViewerPickMode');
  const pickResult = document.getElementById('pdbViewerPickResult');
  const residueStyle = document.getElementById('pdbViewerResidueStyle');
  const clearPick = document.getElementById('pdbViewerClearPick');
  const showSurface = document.getElementById('pdbViewerShowSurface');
  const surfaceOpacity = document.getElementById('pdbViewerSurfaceOpacity');
  const surfaceStatus = document.getElementById('pdbViewerSurfaceStatus');
  const noComponents = document.getElementById('pdbViewerNoComponents');
  const componentFieldset = document.getElementById('pdbViewerComponents');
  const deleteComponents = document.getElementById('pdbViewerDeleteComponents');
  const removeSolvent = document.getElementById('pdbViewerRemoveSolvent');
  const restoreComponents = document.getElementById('pdbViewerRestoreComponents');
  const downloadStructure = document.getElementById('pdbViewerDownloadStructure');
  const componentList = document.getElementById('pdbViewerComponentList');
  const selectAllComponents = document.getElementById('pdbViewerSelectAllComponents');
  const waterNames = new Set(['HOH', 'WAT', 'DOD']);
  const solventNames = new Set([...waterNames, 'DMS', 'EDO', 'GOL', 'PEG', 'PG4', 'MPD']);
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
  let loadedFilename;
  const components = new Map();
  const deletedComponents = new Set();
  const solventComponents = new Set();
  let originalPdb;
  const residueStyles = new Map();
  let selectedAtom;
  let distanceAtoms = [];
  let surfaceTask;
  const chainId = atom => atom.chain?.trim() ?? '';
  const chainName = atom => chainId(atom) || '(unassigned)';
  const isVisibleAtom = atom => !isDeletedAtom(atom);

  const componentKey = atom => JSON.stringify([
    atom.chain?.trim() ?? '', Number(atom.resi), atom.icode?.trim() ?? '', atom.resn?.trim() ?? ''
  ]);

  function collectComponents(atoms) {
    components.clear();
    deletedComponents.clear();
    solventComponents.clear();
    const residues = new Map();
    for (const atom of atoms) {
      const key = componentKey(atom);
      if (!residues.has(key)) residues.set(key, { atom, names: new Set(), hetero: true });
      const residue = residues.get(key);
      residue.names.add(atom.atom);
      residue.hetero &&= Boolean(atom.hetflag);
    }
    for (const [key, residue] of residues) {
      if (!residue.hetero || ['N', 'CA', 'C'].every(name => residue.names.has(name))) continue;
      const { chain, resi, icode, resn } = residue.atom;
      if (solventNames.has(resn)) solventComponents.add(key);
      const position = `${resi ?? ''}${icode?.trim() ?? ''}`;
      components.set(key, {
        label: [resn, chain?.trim() ? `chain ${chain.trim()}` : '', position].filter(Boolean).join(' · '),
        water: waterNames.has(resn)
      });
    }
    renderComponentList();
  }

  function renderComponentList() {
    componentList.replaceChildren();
    for (const [key, component] of components) {
      if (deletedComponents.has(key)) continue;
      const label = document.createElement('label');
      label.className = 'pdb-cleanup-toggle';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = key;
      label.append(checkbox, component.label);
      componentList.append(label);
    }
    syncCleanupControls();
  }

  function syncCleanupControls() {
    const canEdit = Boolean(model && !trajectory);
    componentFieldset.hidden = !canEdit || components.size === 0;
    noComponents.hidden = !componentFieldset.hidden;
    noComponents.textContent = canEdit
      ? 'No removable components in this structure.'
      : 'Upload a PDB structure to use cleanup.';
    const total = componentList.querySelectorAll('input').length;
    const selected = componentList.querySelectorAll('input:checked').length;
    selectAllComponents.disabled = !canEdit || total === 0;
    selectAllComponents.checked = total > 0 && selected === total;
    selectAllComponents.indeterminate = selected > 0 && selected < total;
    deleteComponents.disabled = !canEdit || selected === 0;
    removeSolvent.disabled = !canEdit || ![...solventComponents].some(key => !deletedComponents.has(key));
    restoreComponents.disabled = downloadStructure.disabled = !canEdit || deletedComponents.size === 0;
  }

  function isDeletedAtom(atom) {
    return deletedComponents.has(componentKey(atom));
  }

  function exportPdb() {
    const lines = originalPdb.split(/\r\n|\n|\r/);
    const record = line => line.slice(0, 6).trim();
    const residueAt = (line, offset, chainOffset = offset + 4) => componentKey({
      resn: line.slice(offset, offset + 3),
      chain: line.slice(chainOffset, chainOffset + 1),
      resi: line.slice(chainOffset + 1, chainOffset + 5),
      icode: line.slice(chainOffset + 5, chainOffset + 6)
    });
    const keptSerials = new Set();
    const removedSerials = new Set();
    const kept = lines.filter(line => {
      switch (record(line)) {
        case 'ATOM':
        case 'HETATM': {
          const removed = record(line) === 'HETATM' && deletedComponents.has(residueAt(line, 17));
          (removed ? removedSerials : keptSerials).add(line.slice(6, 11));
          return !removed;
        }
        case 'ANISOU':
        case 'SIGATM':
        case 'SIGUIJ':
          return !deletedComponents.has(residueAt(line, 17));
        case 'HET':
          return !deletedComponents.has(residueAt(line, 7, 12));
        case 'LINK':
          return !deletedComponents.has(residueAt(line, 17)) && !deletedComponents.has(residueAt(line, 47));
        case 'MASTER':
          return false;
        default:
          return true;
      }
    });
    const removedSerial = serial => removedSerials.has(serial) && !keptSerials.has(serial);
    return kept.flatMap(line => {
      if (record(line) !== 'CONECT') return [line];
      if (removedSerial(line.slice(6, 11))) return [];
      const neighbors = line.slice(11).match(/.{1,5}/g)?.filter(serial => serial.trim() && !removedSerial(serial)) ?? [];
      return neighbors.length ? [line.slice(0, 11) + neighbors.join('')] : [];
    }).join('\n');
  }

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
      model.setStyle({ hetflag: true, predicate: atom => components.get(componentKey(atom))?.water === false },
        { stick: {} }, true);
      model.setStyle({ hetflag: true, predicate: atom => components.get(componentKey(atom))?.water === true },
        { sphere: { scale: 0.25 } }, true);
    } else {
      model.setStyle({}, { [representation.value]: style });
    }
    const groups = new Map();
    for (const [key, name] of residueStyles) {
      if (!groups.has(name)) groups.set(name, new Set());
      groups.get(name).add(key);
    }
    for (const [name, keys] of groups) {
      model.setStyle({ predicate: atom => keys.has(componentKey(atom)) }, { [name]: {} }, true);
    }
    if (pickMode.value === 'distance' && representation.value === 'cartoon') {
      model.setStyle({ hetflag: false }, { stick: { radius: 0.12 } }, true);
    }
    if (selectedAtom && isVisibleAtom(selectedAtom)) {
      const key = componentKey(selectedAtom);
      if (!residueStyles.has(key)) {
        model.setStyle({ predicate: atom => componentKey(atom) === key },
          { stick: { color: '#e3ac45', radius: 0.19 }, sphere: { color: '#e3ac45', scale: 0.22 } }, true);
      }
    }
    model.setStyle({ predicate: atom => !isVisibleAtom(atom) }, {});
    renderPickMarkers();
    legend.hidden = coloring.value !== 'structure';
    viewer.render();
  }

  function atomName(atom) {
    return `${atom.resn} ${atom.resi}${atom.icode?.trim() ?? ''} · Chain ${chainName(atom)} · ${atom.atom}`;
  }

  function pickedAtom(atom) {
    if (!isVisibleAtom(atom)) return;
    if (pickMode.value === 'distance') {
      if (distanceAtoms.length === 2) distanceAtoms = [];
      if (distanceAtoms[0] !== atom) distanceAtoms.push(atom);
    } else {
      selectedAtom = atom;
      const key = componentKey(atom);
      const checkbox = Array.from(componentList.querySelectorAll('input')).find(input => input.value === key);
      if (checkbox) {
        checkbox.checked = true;
        componentList.closest('details').open = true;
        syncCleanupControls();
      }
    }
    inspectPanel.open = true;
    applyStyle();
  }

  function renderPickMarkers() {
    viewer.removeAllLabels();
    viewer.removeAllShapes();
    if (selectedAtom && !isVisibleAtom(selectedAtom)) selectedAtom = undefined;
    distanceAtoms = distanceAtoms.filter(isVisibleAtom);
    residueStyle.disabled = !selectedAtom;
    residueStyle.value = selectedAtom ? residueStyles.get(componentKey(selectedAtom)) ?? '' : '';
    clearPick.disabled = !selectedAtom && distanceAtoms.length === 0;
    if (pickMode.value === 'distance') {
      const [start, end] = distanceAtoms;
      for (const atom of distanceAtoms) {
        viewer.addSphere({ center: atom, radius: 0.32, color: '#e3ac45' });
      }
      if (end) {
        const distance = Math.hypot(start.x - end.x, start.y - end.y, start.z - end.z);
        viewer.addCylinder({ start, end, radius: 0.07, color: '#e3ac45' });
        viewer.addLabel(`${distance.toFixed(2)} Å`, { position: {
          x: (start.x + end.x) / 2, y: (start.y + end.y) / 2, z: (start.z + end.z) / 2
        }, inFront: true, fontSize: 13 });
        pickResult.textContent = `${distance.toFixed(2)} Å · ${atomName(start)} ↔ ${atomName(end)}`;
      } else {
        pickResult.textContent = start ? `First atom: ${atomName(start)}. Click a second atom.` : 'Click two atoms to measure the distance.';
      }
    } else {
      pickResult.textContent = selectedAtom ? atomName(selectedAtom) : 'Click a residue to inspect it.';
      if (selectedAtom) {
        viewer.addLabel(`${selectedAtom.resn} ${selectedAtom.resi}${selectedAtom.icode?.trim() ?? ''}`,
          { position: selectedAtom, inFront: true, fontSize: 13 });
      }
    }
  }

  function clearSelection() {
    selectedAtom = undefined;
    distanceAtoms = [];
  }

  function refreshVisibility() {
    fit.disabled = model.selectedAtoms({ predicate: isVisibleAtom }).length === 0;
    applyStyle();
    refreshSurface();
  }

  function clearSurface() {
    if (surfaceTask) {
      viewer.removeSurface(surfaceTask.surfid);
      surfaceTask = undefined;
    }
    surfaceStatus.textContent = '';
  }

  const surfaceStyle = () => ({ color: '#91b5d4', opacity: Number(surfaceOpacity.value) });

  function refreshSurface() {
    clearSurface();
    surfaceOpacity.disabled = !showSurface.checked;
    if (!showSurface.checked || trajectory) {
      viewer.render();
      return;
    }
    const selection = { predicate: atom => isVisibleAtom(atom) && !components.has(componentKey(atom)) };
    if (!model.selectedAtoms(selection).length) {
      surfaceStatus.textContent = 'No visible polymer atoms for the surface.';
      viewer.render();
      return;
    }
    surfaceStatus.textContent = 'Building surface…';
    try {
      const task = viewer.addSurface(window.$3Dmol.SurfaceType.SES, surfaceStyle(), selection);
      surfaceTask = task;
      task.then(() => {
        if (surfaceTask !== task) return;
        surfaceStatus.textContent = '';
        viewer.render();
      }).catch(() => {
        if (surfaceTask !== task) return;
        clearSurface();
        surfaceStatus.textContent = 'Could not build the molecular surface.';
      });
    } catch {
      surfaceStatus.textContent = 'Could not build the molecular surface.';
    }
  }

  pickMode.addEventListener('change', () => {
    clearSelection();
    applyStyle();
  });
  clearPick.addEventListener('click', () => {
    clearSelection();
    applyStyle();
  });
  residueStyle.addEventListener('change', () => {
    if (!selectedAtom) return;
    const key = componentKey(selectedAtom);
    if (residueStyle.value) residueStyles.set(key, residueStyle.value);
    else residueStyles.delete(key);
    applyStyle();
  });
  showSurface.addEventListener('change', refreshSurface);
  surfaceOpacity.addEventListener('input', () => {
    if (!surfaceTask) return;
    viewer.setSurfaceMaterialStyle(surfaceTask.surfid, surfaceStyle());
    viewer.render();
  });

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
    previousFrame.disabled = index === 0;
    nextFrame.disabled = index === trajectory.length - 1;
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
    ctx.fillStyle = background.value;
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

  function stepFrame(direction) {
    pauseTrajectory();
    frameSlider.value = Math.max(1, Math.min(trajectory.length, Number(frameSlider.value) + direction));
    drawTrajectory();
  }

  frameSlider.addEventListener('input', () => stepFrame(0));
  previousFrame.addEventListener('click', () => stepFrame(-1));
  nextFrame.addEventListener('click', () => stepFrame(1));
  playbackSpeed.addEventListener('change', () => {
    if (playback === undefined) return;
    pauseTrajectory();
    playTrajectory();
  });
  play.addEventListener('click', () => {
    if (playback === undefined) playTrajectory();
    else pauseTrajectory();
  });

  function playTrajectory() {
    play.textContent = 'Pause';
    playback = setInterval(() => {
      if (workspace.classList.contains('hidden')) {
        pauseTrajectory();
        return;
      }
      frameSlider.value = Number(frameSlider.value) % trajectory.length + 1;
      drawTrajectory();
    }, 50 / Number(playbackSpeed.value));
  }

  function setTrajectory(snapshots) {
    pauseTrajectory();
    trajectory = snapshots;
    pickMode.disabled = showSurface.disabled = Boolean(snapshots);
    if (snapshots) {
      clearSurface();
      showSurface.checked = false;
      surfaceOpacity.disabled = residueStyle.disabled = clearPick.disabled = true;
      pickResult.textContent = 'Upload a PDB structure to inspect or measure it.';
      surfaceStatus.textContent = 'Upload a PDB structure to display its surface.';
    }
    syncCleanupControls();
    canvas.classList.toggle('hidden', Boolean(snapshots));
    trajectoryCanvas.classList.toggle('hidden', !snapshots);
    trajectoryControls.classList.toggle('hidden', !snapshots);
    fit.title = snapshots ? 'Reset view' : 'Fit structure';
    fit.setAttribute('aria-label', fit.title);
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
        loadedFilename = file.name;
        download.disabled = false;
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
          viewer = mol.createViewer(canvas, { backgroundColor: background.value });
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
      clearSurface();
      showSurface.checked = false;
      surfaceOpacity.disabled = true;
      residueStyles.clear();
      clearSelection();
      pickMode.value = 'residue';
      if (model) viewer.removeModel(model);
      model = candidate;
      originalPdb = data;
      collectComponents(atoms);
      model.setClickable({}, true, pickedAtom);
      setTrajectory(undefined);
      viewer.setBackgroundColor(background.value);
      viewer.resize();
      if (representation.value === 'cartoon' && !atoms.some(atom => atom.atom === 'CA' && atom.elem === 'C')) {
        representation.value = 'stick';
      }
      representation.disabled = coloring.disabled = fit.disabled = false;
      applyStyle();
      viewer.zoomTo({ predicate: isVisibleAtom });
      viewer.render();
      if (document.activeElement === browse) fit.focus();
      frame.classList.add('pdb-loaded');
      loadedFilename = file.name;
      download.disabled = false;
      status.textContent = `${file.name} · ${atoms.length.toLocaleString()} atoms`;
    } catch (error) {
      if (currentLoad !== loadId) return;
      if (candidate && candidate !== model) viewer.removeModel(candidate);
      status.textContent = `Could not open ${file.name}. ${error.message}`;
    }
  }

  representation.addEventListener('change', applyStyle);
  coloring.addEventListener('change', applyStyle);
  componentList.addEventListener('change', syncCleanupControls);
  selectAllComponents.addEventListener('change', () => {
    for (const checkbox of componentList.querySelectorAll('input')) {
      checkbox.checked = selectAllComponents.checked;
    }
    syncCleanupControls();
  });
  deleteComponents.addEventListener('click', () => {
    deleteComponentKeys(Array.from(componentList.querySelectorAll('input:checked'), checkbox => checkbox.value));
  });
  removeSolvent.addEventListener('click', () => deleteComponentKeys(solventComponents));

  function deleteComponentKeys(keys) {
    for (const key of keys) deletedComponents.add(key);
    renderComponentList();
    restoreComponents.focus();
    refreshVisibility();
    updateDeletionStatus();
  }
  restoreComponents.addEventListener('click', () => {
    deletedComponents.clear();
    renderComponentList();
    componentList.querySelector('input')?.focus();
    refreshVisibility();
    updateDeletionStatus();
  });

  function updateDeletionStatus() {
    const visible = model.selectedAtoms({ predicate: atom => !isDeletedAtom(atom) }).length;
    status.textContent = `${loadedFilename} · ${visible.toLocaleString()} atoms · ${deletedComponents.size.toLocaleString()} components deleted`;
  }

  downloadStructure.addEventListener('click', () => {
    try {
      const blob = new Blob([exportPdb()], { type: 'chemical/x-pdb' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${loadedFilename.replace(/\.(pdb|ent)$/i, '')}-modified.pdb`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      status.textContent = 'Could not download the modified PDB.';
    }
  });
  download.addEventListener('click', () => {
    try {
      const basename = loadedFilename.replace(/\.(pdb|ent|gsd)$/i, '');
      const suffix = trajectory ? `-frame-${frameSlider.value}` : '';
      // Capture a WebGL frame immediately after rendering so its pixels are available.
      if (!trajectory) viewer.render();
      const url = trajectory ? trajectoryCanvas.toDataURL('image/png') : viewer.pngURI();
      if (!url.startsWith('data:image/png;base64,')) throw new Error('PNG capture failed.');
      const link = document.createElement('a');
      link.href = url;
      link.download = `${basename}${suffix}.png`;
      link.click();
    } catch {
      status.textContent = 'Could not download the figure as PNG.';
    }
  });
  background.addEventListener('input', () => {
    frame.style.backgroundColor = background.value;
    if (trajectory) {
      drawTrajectory();
    } else if (viewer) {
      viewer.setBackgroundColor(background.value);
      viewer.render();
    }
  });
  fit.addEventListener('click', () => {
    if (trajectory) {
      resetTrajectoryView();
      return;
    }
    viewer.zoomTo({ predicate: isVisibleAtom });
    viewer.render();
  });
})();
