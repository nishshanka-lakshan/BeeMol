/* Run the geometry calculation off the main thread. */
const runtimeUrl = 'https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
const molsymWheel = 'https://files.pythonhosted.org/packages/f4/ff/12c8fcd661b880df2b6c9562fde591ff7dac39bd3e9724823eda4cc1a795/molsym-1.3.1-py3-none-any.whl';
let runtime;

async function initialize() {
  importScripts(runtimeUrl + 'pyodide.js');
  const pyodide = await loadPyodide({indexURL: runtimeUrl});
  const source = await fetch('symmetrize.py?v=2');
  if (!source.ok) throw new Error('Could not load the symmetrization routine.');
  await pyodide.loadPackage('numpy');
  await pyodide.loadPackage(molsymWheel);
  pyodide.runPython(await source.text());
  return pyodide;
}

self.onmessage = async ({data}) => {
  let pyodide;
  try {
    runtime ??= initialize();
    pyodide = await runtime;
  } catch (error) {
    console.error(error);
    self.postMessage({loadFailed: true, error: 'Could not load molecular symmetry tools. Check your connection and retry.'});
    return;
  }
  const solve = pyodide.globals.get('symmetrize_geometry');
  try {
    self.postMessage(JSON.parse(solve(JSON.stringify(data))));
  } catch (error) {
    console.error(error);
    const message = error.message.trim().split('\n').at(-1);
    self.postMessage({error: message.startsWith('ValueError: ')
      ? message.slice('ValueError: '.length)
      : 'Could not resolve the molecular symmetry. Try a smaller tolerance.'});
  } finally {
    solve.destroy();
  }
};
