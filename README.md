# BeeMol

### Molecular modeling, orbital visualization, and quantum chemistry workflows in your browser

BeeMol brings molecular structure editing, molecular orbital visualization, PySCF input preparation, water-box construction, and autocorrelation analysis into a single browser interface. It is designed to help researchers inspect structures and electronic-structure data, prepare calculations, and create figures without switching between several separate tools.

[Open BeeMol](https://nishshanka-lakshan.github.io/BeeMol/) · [Report an issue](https://github.com/nishshanka-lakshan/BeeMol/issues)

## Features

| Workspace | Capabilities |
| --- | --- |
| Molecular modeling | Import XYZ coordinates, inspect and edit molecular structures, adjust selected bond lengths, and control molecular orientation. |
| Molecular orbitals | Load Molden and Gaussian CUBE files, display positive and negative isosurfaces, adjust appearance and isovalue, export PNG figures and CUBE data, and record orbital sequences where supported by the browser. |
| PySCF input builder | Prepare downloadable Python inputs for HF and DFT calculations, with options for MP2, CCSD, CASSCF, CASCI, NEVPT2, and ADC workflows. |
| Water box | Build water environments and work with solute and water coordinates. |
| Autocorrelation analysis | Import numerical time series, overlay datasets, customize plots, and export PNG and SVG figures. See the current analysis limitation below. |
| AI assistant | Request explanations based on selected datasets and molecular or orbital metadata through a separately configured Python backend. |

BeeMol generates calculation inputs. Running electronic-structure calculations requires a separate Python environment with PySCF and any additional dependencies required by the generated script.

## Quick start

### Use the website

Open [BeeMol](https://nishshanka-lakshan.github.io/BeeMol/) in a modern browser with WebGL support. Visitors do not need to install Python to use the browser interface.

An internet connection is required for external visualization dependencies. The AI assistant additionally requires a running, configured backend.

### Run locally

Install Python 3, then clone and serve the repository:

```bash
git clone https://github.com/nishshanka-lakshan/BeeMol.git
cd BeeMol
python3 -m http.server 8000
```

Open [http://localhost:8000](http://localhost:8000). If you download a ZIP instead, extract it and run the server from the folder containing `index.html`.

Use a local HTTP server rather than opening `index.html` directly. No frontend build step is required.

## Working with BeeMol

### Molecular structures and calculation inputs

1. Import an XYZ structure or prepare a molecule in the modeling workspace.
2. Inspect the geometry and make the required edits.
3. Set the calculation options, including method, basis set, charge, spin, and active-space settings where applicable.
4. Review the generated PySCF input and download the Python script.
5. Run the script in your computational environment.

Check the geometry, units, electron count, spin, and method settings before submitting a calculation.

### Molecular orbital visualization

Import a Molden file to evaluate orbitals on a numerical grid, or load a Gaussian CUBE file containing an existing scalar field. Select the orbital or frame, adjust the surface settings, and export the desired figure or sequence.

**Isovalue controls**

- **Manual mode:** an orbital amplitude threshold `c` defines surfaces at `+c` and `-c`. The colors distinguish orbital sign, not positive and negative electric charge.
- **Automatic mode:** for orbital-amplitude data, BeeMol selects a threshold intended to enclose approximately 85% of the sampled orbital weight, based on `|ψ|²`. This is an approximate grid-based criterion, not a fixed isovalue of `0.85`.

Different thresholds change the visible extent of an orbital. When comparing figures, use consistent isovalue settings and grid resolution. Interpret density or other scalar CUBE data according to the quantity stored in the file.

### Autocorrelation data

The analysis workspace accepts `.csv`, `.tsv`, and `.txt` numerical data with a header row. Put time in the first column and real numerical series in the remaining columns. Multiple files can be overlaid.

Example CSV:

```csv
Time (a.u.),Autocorrelation
0.0,1.000
0.1,0.998
0.2,0.992
```

Input times are treated as atomic units and displayed in femtoseconds:

```text
1 atomic unit of time = 0.024188843265857 fs
```

Use the plot controls to adjust labels, ranges, and appearance, then export PNG or SVG output. The square transform squares a real input value; it does not reconstruct a complex autocorrelation function from its components.

**Current limitation:** the repository references `assets/js/analysis-tools/autocorrelation-phase.js`, but that file is absent from the reviewed source. This can prevent the analysis workspace from initializing. Restore the module before relying on autocorrelation or phase-analysis controls. Other listed plot types should not be assumed to be implemented.

## Optional AI assistant

The AI assistant uses a separate Python gateway at `/api/analyze`. The local origin list is configured in `assets/js/beemol-config.js`.

### BeeMolAI on a remote workstation

The launcher serves BeeMol at [127.0.0.1:8787](http://127.0.0.1:8787). This loopback address always means the current computer. SSH chat requires a local installation. Opening BeeMol starts no SSH connection.

**First setup**

1. Use Python 3.10 or newer and OpenSSH on the local computer. The launcher uses the standard library. RDKit is optional for geometry. The remote host needs Bash, curl, flock, the existing module system, Conda environment and installed Ollama model. No model downloads occur.
2. Connect to the university VPN if required. Use an existing OpenSSH host entry or add one to `~/.ssh/config` with the reachable hostname and your username. Include `ProxyJump` only if required by your university.

   ```sshconfig
   Host beemol-server
       HostName workstation.example.edu
       User USERNAME
       # ProxyJump USERNAME@gateway.example.edu
   ```

3. Copy the example outside the checkout and web server directory. On macOS or Linux, run these commands once from the repository root.

   ```sh
   mkdir -p ~/.config/beemol
   cp -n ai/local.example.json ~/.config/beemol/local.json
   chmod 600 ~/.config/beemol/local.json
   ```

   Edit `~/.config/beemol/local.json`. Set `host` to your SSH alias or configured hostname and `project` to your remote directory containing `env`. Set `module` to the environment module your workstation requires before using Conda, or leave it empty. Use your own installed model name. Do not put passwords, keys or MFA codes in this file. If upgrading from an earlier version, move your previous `ai/local.json` outside the repository and add the new fields from the template.

4. On macOS double-click **BeeMolAI.app**. The helper runs in the background. Alternatively run `python3 ai/start_beemol.py` for the integrated launcher.

**Optional Live Server setup**

To use a separate local frontend, set `live_origin` in the private file to the exact scheme, loopback hostname and port from your own address bar, without a path. For example, a page at `http://localhost:6317/index.html` uses `http://localhost:6317`. The hostname and port must match exactly. Only enable a local origin you control. Start **BeeMolAI.app** or use `python3 ai/start_beemol.py --live-server`. The `BEEMOL_LIVE_ORIGIN` environment variable overrides the private setting in this mode. Restart the helper after changes. Leave the setting empty to use the integrated launcher.

Before first login, upload the trusted standalone `beemol_worker.py` to `<project>/training/` on the workstation. Run `<project>/env/bin/python <project>/training/beemol_worker.py --check` there to verify the location. The SSH connection starts this worker automatically for chat storage and training controls.

**Daily use**

Choose **Chat → Log in via SSH**. Check the SSH username and host in the sidebar. When OpenSSH asks, enter your password or MFA response there and press Continue within two minutes. The response passes through the local page and helper to OpenSSH and is cleared from the field on submission. Only use a trusted local page. Decline any browser password-saving prompts. Host keys must already be verified and trusted in OpenSSH. The workstation worker checks Ollama, starts it when unavailable, lists installed models and preloads the configured model. If several models are installed, selecting one loads it automatically. Model names come from Ollama. Logging in does not start training.

**Stop** interrupts the active generation by closing its upstream socket. Ollama manages idle model eviction using keep_alive. **Disconnect** closes the launcher's SSH process and leaves Ollama running. Closing a tab leaves the SSH session open. Ctrl+C in the launcher shuts down the local server and SSH session.

Chats and reviewed examples persist on the SSH workstation in `<project>/training/private/beemol.sqlite3`. The launcher starts the storage worker from `<project>/env/bin/python` on the existing SSH stream. Keep the remote project outside any source checkout. Each SSH account should use its own private project. The browser displays records in memory and requires the updated helper and an active connection for saving.

Opening Chat with an authenticated SSH connection automatically transfers older BeeMolAI chats and examples from the current browser origin to the connected workstation. BeeMol reads back the saved records before removing matching browser entries. Conflicting records stay in the browser. Existing downloads remain under your control. **Clear chats** deletes workstation chats for that project across devices, leaving examples intact.

**Research papers and training examples**

1. For PDF import, run `~/beemolai/env/bin/python -m pip install 'pypdf>=7.4.1,<8'` on the workstation if needed. Adjust the project path for your installation.
2. Open **Correct response → Upload PDFs**. Select a paper from the list. The chat selector also offers **All papers** and **General chat**. Reopen Correct response after a refresh to access your library.
3. Ask a specific question with terms from the paper. Paper mode searches the extracted text for up to two matching passages, bypassing saved replies, prior turns and datasets. It sends those passages and the question to the SSH model. Expand **PDF excerpts** to compare the draft with the file and PDF page numbers. Page numbers start at the first PDF page, including cover pages. A retrieved passage may be unrelated to a claim. Verify equations and tables in the original.
4. Choose **Review for training**, correct the draft and click **Save example**. Make the question self-contained and identify the paper if the answer depends on it. Saving adds a workstation example. **Export JSONL on server** produces a training snapshot. This does not change the model weights.

PDFs must include selectable text. Scans require OCR. Limits are 24 MiB, 500 pages and 2.5 million extracted characters per document. BeeMol transfers each selected PDF over SSH. The worker retains extracted text and filenames under `<project>/training/private/papers/`, grouped by browser origin. It discards the raw PDF bytes. Removing a paper leaves excerpts saved in chats and examples. Re-upload papers indexed by earlier desktop versions to use them on the workstation.

**Train BeeMolAI**

Open **Train BeeMolAI** to list available input and output files automatically. Select files from at least two independent calculations. **Start training** starts the job immediately, and **Stop training** requests cancellation. The latest progress and completion messages appear in this panel. Place calculation files in the workstation’s `training/project_data/` directory. **Set up training** installs the separate 1.5B checkpoint and environment on the workstation. A trained adapter does not change the active Ollama chat model.

Select **Correct response** on a reply to edit it and save a reviewed example. Select a saved question to revise it. Repeating the same question (ignoring case and whitespace) returns the saved answer directly, without running inference or analyzing new data. For different questions the browser matches keywords and includes at most one relevant example, subject to the model context limit. This does not update model weights.

**Export JSONL on server** writes the current reviewed examples to `<project>/training/private/beemol-examples.jsonl` on the workstation. Export again to replace the snapshot after edits or deletions. Only save material you can share with that workstation.

**Data and performance**

The gateway computes evidence from selected datasets locally and streams newline-delimited responses from Ollama. In general chat, only visible dataset summaries, recent chat, matching examples and questions go to the model. Geometry and orbital metadata are excluded by default. The prompt uses a conservative byte budget and may omit large fields or old turns. Inspect computed evidence and verify interpretations independently.

Edit `~/.config/beemol/local.json` and restart the launcher to tune the defaults in `ai/local.example.json`. Model requests stream over the authenticated SSH session. Defaults are qwen2.5-coder:7b, 4096 context tokens, 512 output tokens, temperature 0.2 and 15m keep-alive. Load and generation timeouts are in seconds (240 and 600). Parallelism applies when starting Ollama. The gateway accepts one operation at a time. Streaming displays output sooner. Reported tokens/s uses Ollama evaluation time and excludes loading.

**Troubleshooting**

- Test the configured host with `ssh beemol-server` (substitute your alias). Check VPN, DNS, jump host, username, SSH agent and terminal prompts. After a dropped connection choose Log in via SSH again.
- For startup errors check the remote project's `beemol-ollama.log`. The login shell loads the configured module if needed, activates ./env and uses env/models/ollama. Startup uses a lock and records the PID in beemol-ollama.pid. Existing services retain their environment. Verify a reused instance is loopback-only and serves the expected local weights.
- If the model is missing choose an installed model. For slow generation lower num_predict or increase generation_timeout. GPU information uses nvidia-smi when available and loaded model VRAM from /api/ps. Check the remote GPU and competing jobs if inference stays on CPU.

Run `python3 -m unittest discover -s ai/backend` with the geometry dependencies installed.

### Standalone gateway

Set the backend environment variables and run:

```bash
python3 ai/backend/server.py
```

The standalone gateway supports numerical analysis and geometry only.

| Variable | Purpose |
| --- | --- |
| `BEEMOL_ALLOWED_ORIGIN` | Allowed frontend origin, including scheme and hostname, without a path or trailing slash. |
| `BEEMOL_HOST` | Backend bind address. Defaults to `127.0.0.1`; hosted deployments use `0.0.0.0`. |
| `PORT` | Backend port. Defaults to `8787`. |

Analysis uses the Python standard library. Molecular geometry generation additionally requires RDKit. Run `python3 -m pip install certifi rdkit==2025.9.6` to match Render.

### Data and interpretation

AI responses require scientific review. Autocorrelation peaks alone do not establish spatial charge migration or identify its mechanism; those conclusions require supporting electronic-structure and real-space information.

## Deployment

The frontend can be hosted on GitHub Pages. The optional numerical backend is deployed separately using the included Render Blueprint.

### GitHub Pages

1. Push the repository to GitHub.
2. Open **Settings → Pages** and choose **GitHub Actions** as the source.
3. Allow the included Pages workflow to complete.
4. Open the published site URL.

### Render backend

1. Create a [Render Blueprint](https://dashboard.render.com/) connected to the repository. Render reads `render.yaml`.
2. Set `BEEMOL_ALLOWED_ORIGIN` to the trusted frontend origin. Check the service at `/health`. This deployment has no SSH access or chat model. Configure authentication and rate limiting before sharing the API.

## Project structure

```text
BeeMol/
├── index.html                         # Application interface
├── assets/
│   ├── css/                           # Interface styles
│   └── js/
│       ├── app-core.js                # Shared application logic
│       ├── molecule-and-ui.js         # Molecular editing and PySCF input generation
│       ├── three-molecule.js          # Molecular rendering
│       ├── waterbox.js                # Water-box tools
│       ├── analysis.js                # Analysis workspace
│       ├── analysis-tools/            # Plotting modules
│       ├── beemol-ai.js               # AI assistant interface
│       └── beemol-config.js           # Local frontend origins
├── orbital-visualization/
│   ├── orbital-grid.js                # Molden parsing and orbital grids
│   ├── orbital-renderer.js            # Orbital controls, exports, and animation
│   └── three-orbitals.js              # Three.js isosurface rendering
├── ai/
│   └── backend/server.py              # Python analysis gateway
├── Start BeeMol.command               # macOS backend launcher
└── render.yaml                        # Render deployment configuration
```

Orbital surfaces are extracted with marching tetrahedra and rendered using Three.js. Surface normals are derived from interpolated scalar-field gradients in physical coordinates. The application also uses 3Dmol.js and JSmol for molecular functionality.

## Scientific and technical considerations

- Validate orbital shapes against trusted reference software, especially for unfamiliar basis conventions or Molden files.
- Gaussian CUBE scalar fields are supported; multi-component CUBE files are not comprehensively supported.
- Grid resolution and isovalue affect the appearance of surfaces. Large grids can stall the browser because extraction runs on the main thread.
- Movie recording depends on browser support. BeeMol attempts MP4 when available and falls back to WebM.
- Review generated PySCF scripts before execution. Available input options do not guarantee suitability for every molecule or computational method.
- The tools and exported figures require validation for the intended scientific application.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| Blank or outdated viewer | Run through an HTTP server, verify WebGL support, and hard-refresh the page to clear cached scripts. |
| Orbital looks too small or too large | Check manual versus automatic isovalue settings, grid resolution, and the quantity represented by the file. |
| Analysis workspace does not load | Check whether `autocorrelation-phase.js` is present and inspect the browser console for script errors. |
| AI assistant cannot connect | Check BeeMolAI.app, VPN, SSH login and model availability. |
| Model request fails | Confirm that the configured model ID and API endpoint are available to your account. |
| Browser becomes unresponsive | Reduce orbital grid size or work with smaller datasets. |

## Contributing

Bug reports and focused improvements are welcome through [GitHub Issues](https://github.com/nishshanka-lakshan/BeeMol/issues) and pull requests. Include the relevant workspace, reproduction steps, browser version, and a small non-sensitive example file when possible. For visualization issues, include the grid and isovalue settings and a reference image if available.


### Draw a molecule and prepare a PySCF starting geometry

In Molecule → Coordinates, click **Draw molecule** to open the interactive 3D
editor. Select an element and click to place an atom. Drag from an existing atom
to empty space to add a bonded atom. For water, place O, select H, then drag twice
from O. Repeat a drag between the same atoms to increase single → double → triple.
Use the element selector and compact drawing, selection, movement, rotation,
element-change, and erase icons. Repeat drags to increase bond order. Change atom
applies the selected element; Erase, Undo, Clear, and a benzene template are also available.

Right-drag, or click the rotation icon, to rotate; scroll to zoom. Click the
move icon and drag to reposition an atom in the current view plane.
Rotate and continue drawing/moving to construct spatial structures, by changing the viewing angle. The sketcher has no
wedge/dash stereochemistry tool.

Click **Optimize (UFF)** to relax the structure. The editor animates atoms and
bonds moving through UFF minimization steps to the optimized 3D model, including
explicit hydrogens. Rotate it to inspect the result. The drawn coordinates are used as the starting geometry. The status shows whether minimization converged. **Use molecule** updates the main molecule
viewer, XYZ input, charge, spin, and generated PySCF code. Formal atom charges
determine total charge; set PySCF spin as 2S in the main molecule settings, consistent with electron-count parity.

Drawing and UFF optimization run entirely in the browser using JSmol's JavaScript
engine. This works on GitHub Pages without Python, RDKit, a model API key, a local
server, or any visitor-installed software. Internet access is needed to download
JSmol on first use. The molecule is processed in the browser; optimization does
not call the Python geometry endpoint. The first optimization may take longer
while the engine loads. Subsequent optimizations reuse the loaded engine.

Push the updated frontend files to the repository and deploy GitHub Pages normally.
The optional Python geometry API and its requirements remain available for API
clients, but are no longer used by the drawing workflow. The AI assistant still
uses its separately configured backend.

The browser engine adds hydrogens and minimizes with UFF. The 3D editor animates
reported minimization coordinates, then passes the resulting XYZ, formal charge,
and selected PySCF spin into the existing input generator. Electron-count/spin
parity is checked before use. Bond connectivity and bond orders are retained.

This is one force-field starting conformer, not an exact geometry or guaranteed
global minimum. Force fields do not model spin-state energetics. Inspect unusual
bonding and metal coordination and use quantum geometry refinement as appropriate.
The existing PySCF geometry-optimization option can refine the imported structure.

Run the geometry and gateway checks after installing requirements:

```sh
python -m unittest discover -s ai/backend -p 'test_*.py'
```
