/* BeeMol autocorrelation module.
 * Handles autocorrelation-specific UI, plotting and PNG/SVG export.
 * Loaded before assets/js/analysis-tools/analysis.js.
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  window.BeeMolAutocorrelation = {
    create({ series, AU_TO_FS, esc, status, exportName = () => 'autocorrelation', redrawPhase }) {
  // ------------------------------------------------------------

  // Create and arrange controls

  // ------------------------------------------------------------



  function addControls() {

    const titleLabel = $('plotTitle')?.closest('label');

    const widthLabel = $('plotWidth')?.closest('label');

    const uploadLabel = $('analysisFiles')?.closest('label');



    if (!titleLabel || !widthLabel || !uploadLabel) {

      throw Error(

        'Required title, line-width or CSV upload controls are missing.'

      );

    }



    // Plot type belongs on the LEFT, above CSV upload.

    if (!$('analysisPlotType')) {

      const label = document.createElement('label');



      label.innerHTML = `

        Plot type

        <select id="analysisPlotType">

          <option value="autocorrelation">Autocorrelation</option>
          <option value="autocorrelation-phase">Autocorrelation phase analysis</option>





        </select>

      `;



      uploadLabel.before(label);

    } else {

      const label = $('analysisPlotType').closest('label');



      if (label) {

        uploadLabel.before(label);

      }

    }



    // Autocorrelation X-axis label.

    if (!$('plotXLabel')) {

      const label = document.createElement('label');



      label.innerHTML = `

        X-axis label

        <input id="plotXLabel" value="Time (fs)">

      `;



      titleLabel.after(label);

    }



    // Autocorrelation dimensions and border settings.

    if (!$('plotBoxWidth')) {

      const box = document.createElement('div');



      box.innerHTML = `

        <label>

          Plot box width

          <input id="plotBoxWidth" type="number"

                 min="300" max="2000" step="50" value="1200">

        </label>



        <label>

          Plot box height

          <input id="plotBoxHeight" type="number"

                 min="150" max="1200" step="25" value="200">

        </label>



        <label>

          Border thickness

          <input id="plotBorderWidth" type="number"

                 min="0.2" max="4" step="0.1" value="4">

        </label>

        <label>

          Legend line thickness

          <input id="plotLegendLineWidth" type="number"

                 min="0.2" max="10" step="0.2" value="3">

        </label>

      `;



      widthLabel.after(box);

    }



    // Legend placement settings.
    if (!$('plotLegendPosition')) {
      const panel = document.createElement('div');
      panel.id = 'plotLegendPositionPanel';
      panel.innerHTML = `
        <label>Legend position
          <select id="plotLegendPosition">
            <option value="top">Top center</option>
            <option value="top-left">Top left</option>
            <option value="top-right">Top right</option>
            <option value="inside-top-left">Inside top left</option>
            <option value="inside-top-right">Inside top right</option>
            <option value="bottom">Bottom center</option>
          </select>
        </label>
        <label>Legend entry gap (px)
          <input id="plotLegendGap" type="number" min="0" max="100" step="1" value="8">
        </label>
        <label>Legend horizontal offset (px)
          <input id="plotLegendX" type="number" step="5" value="0">
        </label>
        <label>Legend vertical offset (px)
          <input id="plotLegendY" type="number" step="5" value="0">
        </label>
      `;
      widthLabel.after(panel);
      panel.querySelectorAll('input, select').forEach(control => {
        // draw accepts render options; an InputEvent's target is the control,
        // not the plot container.
        control.addEventListener('input', () => draw());
      });
    }

    // Font size and bold controls for individual text elements.
    if (!$('plotFontTarget')) {
      const panel = document.createElement('div');
      panel.id = 'plotFontPanel';
      panel.innerHTML = `
        <label for="plotFontTarget">Select font
          <select id="plotFontTarget">
            <option value="plotTitleFontSize">Plot title</option>
            <option value="plotLegendFontSize">Legend</option>
            <option value="plotXLabelFontSize">X-axis label</option>
            <option value="plotYLabelFontSize">Y-axis label</option>
            <option value="plotXTickFontSize">X-axis tick numbers</option>
            <option value="plotYTickFontSize">Y-axis tick numbers</option>
          </select>
        </label>
        <div>
          <label for="plotFontSizeValue">Font size (px)</label>
          <div class="plot-font-size-row">
            <button type="button" id="plotFontMinus" aria-label="Decrease selected font size">−</button>
            <input id="plotFontSizeValue" type="number" min="8" max="48" step="1" value="23">
            <button type="button" id="plotFontPlus" aria-label="Increase selected font size">+</button>
          </div>
        </div>
        <label class="plot-font-bold-label" for="plotFontBold">
          <input id="plotFontBold" type="checkbox"> Bold selected text
        </label>
      `;
      for (const [id, value] of [
        ['plotTitleFontSize', 23],
        ['plotLegendFontSize', 23],
        ['plotXLabelFontSize', 23],
        ['plotYLabelFontSize', 23],
        ['plotXTickFontSize', 23],
        ['plotYTickFontSize', 23]
      ]) {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.id = id;
        input.value = String(value);
        panel.append(input);
      }
      // Preserve the existing bold legend as the default.
      for (const id of [
        'plotTitleFontSize', 'plotLegendFontSize',
        'plotXLabelFontSize', 'plotYLabelFontSize',
        'plotXTickFontSize', 'plotYTickFontSize'
      ]) {
        const bold = document.createElement('input');
        bold.type = 'hidden';
        bold.id = id.replace('FontSize', 'FontBold');
        bold.value = id === 'plotLegendFontSize' ? 'true' : 'false';
        panel.append(bold);
      }
      widthLabel.after(panel);

      const target = $('plotFontTarget');
      const value = $('plotFontSizeValue');
      const boldCheckbox = $('plotFontBold');
      const selectedInput = () => $(target.value);
      const clamp = n => Math.max(8, Math.min(48, n));
      const selectedBoldInput = () => $(target.value.replace('FontSize', 'FontBold'));
      const sync = () => {
        value.value = selectedInput().value;
        boldCheckbox.checked = selectedBoldInput().value === 'true';
      };
      const update = n => {
        if (!Number.isFinite(n)) return;
        const v = clamp(n);
        selectedInput().value = String(v);
        value.value = String(v);
        draw();
      };
      target.onchange = sync;
      boldCheckbox.onchange = () => {
        selectedBoldInput().value = String(boldCheckbox.checked);
        draw();
      };
      value.oninput = () => {
        if (value.value !== '') update(Number(value.value));
      };
      value.onchange = sync;
      $('plotFontMinus').onclick = () => update(Number(selectedInput().value) - 1);
      $('plotFontPlus').onclick = () => update(Number(selectedInput().value) + 1);
      sync();
    }

  // Compact two-column layout for the right-side Plot settings panel.
  if (!document.getElementById('beemolPlotSettingsStyle')) {
    const css = document.createElement('style');
    css.id = 'beemolPlotSettingsStyle';
    css.textContent = `
      #analysisWorkspace > aside:last-child .analysis-pad {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        align-items: end;
        gap: 10px;
      }
      #analysisWorkspace > aside:last-child .analysis-pad > label,
      #analysisWorkspace > aside:last-child .analysis-pad > div:not(.analysis-actions) {
        min-width: 0;
        margin: 0;
      }
      #analysisWorkspace > aside:last-child .analysis-pad > div:has(#plotBoxWidth) {
        display: contents;
      }
      #analysisWorkspace > aside:last-child .analysis-pad input:not([type="checkbox"]),
      #analysisWorkspace > aside:last-child .analysis-pad select {
        width: 100%;
        min-width: 0;
      }
      #analysisWorkspace > aside:last-child #plotFontPanel {
        display: contents;
      }
      #analysisWorkspace > aside:last-child .plot-font-bold-label {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      #analysisWorkspace > aside:last-child .plot-font-bold-label input {
        width: auto;
        min-width: auto;
      }
      #analysisWorkspace > aside:last-child #plotLegendPositionPanel {
        display: contents;
      }
      #analysisWorkspace > aside:last-child .plot-font-size-row {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      #analysisWorkspace > aside:last-child #plotFontSizeValue {
        width: 60px;
        flex: 1;
        text-align: center;
      }
      #analysisWorkspace > aside:last-child #plotFontMinus,
      #analysisWorkspace > aside:last-child #plotFontPlus {
        padding: 6px 10px;
        flex: none;
      }
      #analysisWorkspace > aside:last-child .analysis-actions {
        grid-column: 1 / -1;
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
      }
      #analysisWorkspace > aside:last-child .analysis-actions button {
        min-width: 0;
        width: 100%;
        justify-content: center;
      }
      @media (max-width: 480px) {
        #analysisWorkspace > aside:last-child .analysis-pad {
          grid-template-columns: minmax(0, 1fr);
        }
        #analysisWorkspace > aside:last-child .analysis-actions { grid-column: 1; }
      }
    `;
    document.head.appendChild(css);
  }

  // Hide obsolete unit and multi-figure options.

    for (const id of [

      'plotInputUnit',

      'plotOutputUnit',

      'plotLayout',

      'plotColumns',

      'plotExportFigure'

    ]) {

      const control = $(id);

      if (!control) continue;



      const label = control.closest('label');

      (label || control).style.display = 'none';

    }

  }






  // ------------------------------------------------------------

  // Autocorrelation plot

  // ------------------------------------------------------------



  function draw(options = {}) {
    const $ = id => options.settings?.[id] || document.getElementById(id);
  function setting(id, fallback, min, max) {

    const input = $(id);



    if (!input || input.value === '') {

      return fallback;

    }



    const value = Number(input.value);



    if (!Number.isFinite(value)) {

      throw Error(`Invalid value for ${id}.`);

    }



    return Math.max(min, Math.min(max, value));

  }

    if (!options.datasets && $('analysisPlotType')?.value === 'spectrum') { window.BeeMolSpectrumRedraw?.(); return; }
    if (!options.datasets && $('analysisPlotType')?.value === 'autocorrelation-phase' && redrawPhase) { redrawPhase(); return; }

    try {

      const transform = $('plotTransform').value;



      const shown = (options.datasets || series)

        .filter(dataset => dataset.visible)

        .map(dataset => ({

          ...dataset,

          points: dataset.points.map(([timeAU, value]) => [

            timeAU * AU_TO_FS,

            dataset.allowGaps && value === null ? null : transform === 'abs'

              ? Math.abs(value)

              : transform === 'square'

                ? value * value

                : value

          ])

        }));



      if (!shown.length) {

        (options.target || $('analysisPlot')).innerHTML = `

          <p style="color:#333;padding:30px">

            Upload CSV files and select autocorrelation curves.

          </p>

        `;



        status('CSV time: atomic units. Plot time: fs.');

        return;

      }



      let xmin = Infinity;

      let xmax = -Infinity;

      let ymin = Infinity;

      let ymax = -Infinity;



      for (const dataset of shown) {

        for (const [x, y] of dataset.points) {
          if (dataset.allowGaps && y === null) continue;

          if (!Number.isFinite(x) || !Number.isFinite(y)) {

            throw Error('A transformed value is not finite.');

          }



          xmin = Math.min(xmin, x);

          xmax = Math.max(xmax, x);

          ymin = Math.min(ymin, y);

          ymax = Math.max(ymax, y);

        }

      }



      if (xmin === xmax) {

        xmin -= 0.5;

        xmax += 0.5;

      }



      const pad = (ymax - ymin || 1) * 0.06;

      ymin -= pad;

      ymax += pad;



      for (const [id, assign] of [

        ['plotXMin', value => { xmin = value; }],

        ['plotXMax', value => { xmax = value; }],

        ['plotYMin', value => { ymin = value; }],

        ['plotYMax', value => { ymax = value; }]

      ]) {

        if ($(id).value !== '') {

          assign(Number($(id).value));

        }

      }



      if (

        ![xmin, xmax, ymin, ymax].every(Number.isFinite) ||

        xmin >= xmax ||

        ymin >= ymax

      ) {

        throw Error(

          'Axis minimum must be smaller than maximum.'

        );

      }



      const PW = setting('plotBoxWidth', 1200, 300, 2000);

      const PH = setting('plotBoxHeight', 200, 150, 1200);
      const titleFontSize = setting('plotTitleFontSize', 23, 8, 48);
      const title = options.title ?? $('plotTitle').value;
      const legendFontSize = setting('plotLegendFontSize', 23, 8, 48);
      const xLabelFontSize = setting('plotXLabelFontSize', 23, 8, 48);
      const yLabelFontSize = setting('plotYLabelFontSize', 23, 8, 48);
      const xTickFontSize = setting('plotXTickFontSize', 23, 8, 48);
      const yTickFontSize = setting('plotYTickFontSize', 23, 8, 48);

      const fontWeight = name =>
        $(name)?.value === 'true' ? 'bold' : 'normal';

      const border = setting('plotBorderWidth', 4, 0.2, 4);

      const line = setting('plotWidth', 5, 0.5, 8);

      const legendLineWidth = setting('plotLegendLineWidth', 3.0, 0.2, 10);
      // Keep visible gaps even when users increase the curve or legend thickness.
      const dashPattern = (dash, width) => {
        if (!dash) return '';
        const unit = Math.max(2, width);
        if (dash === '2 4' || dash === '1 6') return `0 ${unit * 3.5}`;
        if (dash === '8 4' || dash === '10 6') return `${unit * 3} ${unit * 3}`;
        return dash;
      };



      const legend = $('plotLegend').checked;

      const twoTone = $('plotTwoTone')?.checked ?? false;



      const L = 100;

      const W = L + PW + 50;



      // Measure text to center each legend row.

      const measure = document.createElement('canvas')

        .getContext('2d');



      if (!measure) {

        throw Error('Could not measure legend text.');

      }



      measure.font = `${fontWeight('plotLegendFontBold')} ${legendFontSize}px Arial`;



      const legendGap = setting('plotLegendGap', 8, 0, 100);
      // Show several repeats so dashed and dotted samples stay recognizable.
      const legendDatasets = shown.filter(dataset => !dataset.hideFromLegend);
      const legendSampleLength = legendDatasets.some(dataset => dataset.dash)
        ? Math.max(24, Math.max(2, legendLineWidth) * 15) : 24;
      const legendTextOffset = Math.max(
        setting('plotLegendTextOffset', 32, 28, 100), legendSampleLength + 8
      );
      const legendMaxColumns = Math.round(setting('plotLegendMaxColumns', 100, 1, 100));
      const entryFontSize = dataset => Number.isFinite(dataset.legendFontSize)
        ? Math.max(8, Math.min(48, dataset.legendFontSize)) : legendFontSize;
      const maxLegendFontSize = Math.max(legendFontSize, ...legendDatasets.map(entryFontSize));
      const legendRows = [];

      let entries = [];

      let rowWidth = 0;



      if (legend) {

        for (const dataset of legendDatasets) {

          measure.font = `${fontWeight('plotLegendFontBold')} ${entryFontSize(dataset)}px Arial`;
          const entryWidth = legendTextOffset +

            measure.measureText(dataset.label).width;



          if (

            entries.length &&

            (entries.length >= legendMaxColumns || rowWidth + legendGap + entryWidth > PW)

          ) {

            legendRows.push({ entries, width: rowWidth });

            entries = [];

            rowWidth = 0;

          }



          rowWidth +=

            (entries.length ? legendGap : 0) + entryWidth;



          entries.push({

            dataset,

            width: entryWidth

          });

        }



        if (entries.length) {

          legendRows.push({ entries, width: rowWidth });

        }

      }



      // Reserve room for legends outside the axes.
      const legendPosition = $('plotLegendPosition')?.value || 'top';
      const legendOffsetX = Number($('plotLegendX')?.value || 0);
      const legendOffsetY = Number($('plotLegendY')?.value || 0);
      if (!Number.isFinite(legendOffsetX) || !Number.isFinite(legendOffsetY)) {
        throw Error('Legend offsets must be numbers.');
      }
      const legendRowHeight = Math.max(28, maxLegendFontSize + 10);
      const hasTitle = Boolean(title.trim());
      const legendStartY = hasTitle ? Math.max(65, maxLegendFontSize + 45) : 13 + maxLegendFontSize;
      const legendHeight = legendRows.length
        ? maxLegendFontSize + (legendRows.length - 1) * legendRowHeight
        : 0;
      const isTopLegend = ['top', 'top-left', 'top-right'].includes(legendPosition);
      const legendBaselineToAxis = hasTitle ? maxLegendFontSize + 10 : 13;
      const T = isTopLegend && legendRows.length
        ? legendStartY + (legendRows.length - 1) * legendRowHeight + legendBaselineToAxis
        : 65;
      const xLabelY = T + PH + 65;
      const bottomLegendHeight = legendPosition === 'bottom' && legendRows.length
        ? legendHeight + 40
        : 0;
      const H = xLabelY + 30 + bottomLegendHeight;


      const X = value =>

        L + (value - xmin) / (xmax - xmin) * PW;



      const Y = value =>

        T + PH - (value - ymin) / (ymax - ymin) * PH;



      const integerSetting = (id, fallback, min, max) => {
        const raw = $(id)?.value;
        const number = raw === '' || raw == null ? fallback : Number(raw);
        return Number.isFinite(number) ? Math.max(min, Math.min(max, Math.round(number))) : fallback;
      };
      const xTickCount = integerSetting('plotXTickCount', 6, 2, 30);
      const yTickCount = integerSetting('plotYTickCount', 3, 2, 30);
      const xTickStep = (xmax - xmin) / (xTickCount - 1);
      const requestedXDecimals = integerSetting('plotXDecimals', 2, 0, 10);
      const xDecimals = options.distinctXTickLabels && xTickStep > 0
        ? Math.max(requestedXDecimals, Math.min(20, Math.ceil(-Math.log10(xTickStep))))
        : requestedXDecimals;
      const yDecimals = integerSetting('plotYDecimals', 2, 0, 10);
      const tick = (value, decimals) => {
        const text = value.toFixed(decimals);
        return Number(text) === 0 ? (0).toFixed(decimals) : text;
      };

      let svg = `

        <svg xmlns="http://www.w3.org/2000/svg"

             width="${W}" height="${H}"

             viewBox="0 0 ${W} ${H}"

             role="img"

             aria-label="${esc(title)}">



          <rect width="100%" height="100%" fill="white"/>



          <defs>

            <clipPath id="plotClip">

              <rect x="${L}" y="${T}"

                    width="${PW}" height="${PH}"/>

            </clipPath>

          </defs>



          <g font-family="Arial, sans-serif"

             fill="#222" font-size="18">



            <text x="${L + PW / 2}" y="32"

                  text-anchor="middle" font-size="${titleFontSize}"
                   font-weight="${fontWeight('plotTitleFontBold')}">

              ${esc(title)}

            </text>

      `;



      // Six X-axis ticks.

      for (let i = 0; i < xTickCount; i++) {

        const value = xmin + i * (xmax - xmin) / (xTickCount - 1);

        const x = X(value);



        svg += `

          <path d="M${x} ${T + PH}v6"

                stroke="#222"

                stroke-width="${border}"

                fill="none"/>



          <text x="${x}" y="${T + PH + 28}"

                text-anchor="middle" font-size="${xTickFontSize}"
                 font-weight="${fontWeight('plotXTickFontBold')}">${tick(value, xDecimals)}</text>

        `;

      }



      // Three Y-axis ticks.

      for (let i = 0; i < yTickCount; i++) {

        const value = ymin + i * (ymax - ymin) / (yTickCount - 1);

        const y = Y(value);



        svg += `

          <path d="M${L - 6} ${y}h6"

                stroke="#222"

                stroke-width="${border}"

                fill="none"/>



          <text x="${L - 14}" y="${y + 6}"

                text-anchor="end" font-size="${yTickFontSize}"
                 font-weight="${fontWeight('plotYTickFontBold')}">${tick(value, yDecimals)}</text>

        `;

      }



      svg += `

        <rect x="${L}" y="${T}"

              width="${PW}" height="${PH}"

              fill="none"

              stroke="#222"

              stroke-width="${border}" ${options.target ? 'vector-effect="non-scaling-stroke"' : ''}/>



        <text x="${L + PW / 2}" y="${xLabelY}"

              text-anchor="middle" font-size="${xLabelFontSize}"
               font-weight="${fontWeight('plotXLabelFontBold')}">

          ${esc(options.xLabel ?? $('plotXLabel').value)}

        </text>



        <text transform="translate(25 ${T + PH / 2}) rotate(-90)"

              text-anchor="middle" font-size="${yLabelFontSize}"
               font-weight="${fontWeight('plotYLabelFontBold')}">

          ${esc(options.yLabel ?? $('plotYLabel').value)}

        </text>



        <g clip-path="url(#plotClip)" stroke-linecap="${options.samplesOnly ? 'round' : 'butt'}">

      `;



      const overlayAttribute = dataset => Number.isInteger(dataset.analyticalOverlayId)
        ? ` data-analytical-overlay="${dataset.analyticalOverlayId}"`
        : '';
      for (const dataset of shown) {

        const overlay = overlayAttribute(dataset);
        let startSegment = true;
        const path = dataset.points.map(([x, y]) => {
          if (dataset.verticalSticks) {
            const pixelX = X(x).toFixed(3);
            return `M${pixelX} ${Y(0).toFixed(3)}V${Y(y).toFixed(3)}`;
          }
          if (dataset.allowGaps && y === null) { startSegment = true; return ''; }
          const command = startSegment ? 'M' : 'L';
          startSegment = false;
          return (dataset.samplesOnly ?? options.samplesOnly)
            ? `M${X(x).toFixed(3)} ${Y(y).toFixed(3)}h0`
            : `${command}${X(x).toFixed(3)} ${Y(y).toFixed(3)}`;
        }).join(' ');



        if (twoTone) {

          svg += `

            <path d="${path}"${overlay}

                  fill="none"

                  stroke="${dataset.color}"

                  stroke-opacity="0.25"

                  stroke-width="${line * 2.5}"
                  ${options.target ? 'vector-effect="non-scaling-stroke"' : ''}

                  stroke-dasharray="${dashPattern(dataset.dash, line)}"

                  stroke-linecap="round"

                  stroke-linejoin="round"/>

          `;

        }



        svg += `

          <path d="${path}"${overlay}

                fill="none"

                stroke="${dataset.color}"

                stroke-width="${line}"
                ${options.target ? 'vector-effect="non-scaling-stroke"' : ''}

                stroke-dasharray="${dashPattern(dataset.dash, line)}"

                stroke-linecap="round"

                stroke-linejoin="round"/>

        `;

      }



      svg += '</g>'; // End clipped plot curves.

      legendRows.forEach((row, index) => {

        let x;
        let y;
        switch (legendPosition) {
          case 'top-left':
            x = L;
            y = legendStartY + index * legendRowHeight;
            break;
          case 'top-right':
            x = L + PW - row.width;
            y = legendStartY + index * legendRowHeight;
            break;
          case 'inside-top-left':
            x = L + 15;
            y = T + 30 + index * legendRowHeight;
            break;
          case 'inside-top-right':
            x = L + PW - row.width - 15;
            y = T + 30 + index * legendRowHeight;
            break;
          case 'bottom':
            x = L + (PW - row.width) / 2;
            y = xLabelY + 45 + index * legendRowHeight;
            break;
          default:
            x = L + (PW - row.width) / 2;
            y = legendStartY + index * legendRowHeight;
        }
        x += legendOffsetX;
        y += legendOffsetY;



        for (const entry of row.entries) {

          const dataset = entry.dataset;



          svg += `

            <path d="M${x} ${y - 5}h${legendSampleLength}"${overlayAttribute(dataset)}

                  stroke="${dataset.color}"

                  stroke-width="${legendLineWidth}"

                  stroke-linecap="round"

                  stroke-dasharray="${dashPattern(dataset.dash, legendLineWidth)}"

                  fill="none"/>



            <text x="${x + legendTextOffset}" y="${y}" font-size="${entryFontSize(dataset)}" font-weight="${fontWeight('plotLegendFontBold')}">

              ${esc(dataset.label)}

            </text>

          `;



          x += entry.width + legendGap;

        }

      });



      svg += '</g></svg>';



      (options.target || $('analysisPlot')).innerHTML = svg;
      if (options.target) {
        const figure = options.target.querySelector('svg');
        figure.dataset.axesLeft = L;
        figure.dataset.axesWidth = PW;
      }
      if (options.onCoordinates) options.onCoordinates({ X, Y, xmin, xmax, ymin, ymax });



      status(

        `${shown.length} autocorrelation curves. ` +

        `Plot box: ${PW} × ${PH}. Time in fs.`

      );



    } catch (error) {

      status(error.message);

      (options.target || $('analysisPlot')).replaceChildren();

    }

  }



  // ------------------------------------------------------------

  // Export

  // ------------------------------------------------------------



  const autocorrelationPrintWidth = 17;

  function isAutocorrelationExport(plotTarget) {
    return Boolean(plotTarget) || $('analysisPlotType')?.value === 'autocorrelation';
  }

  function exportFigure({ plotTarget, raster = false } = {}) {

    const target = plotTarget || $('analysisPlot');

    const svg = target.querySelector('svg');



    if (!svg) {

      throw Error('Display a plot before exporting.');

    }



    const copy = svg.cloneNode(true);
    {
      // Export every plot independently of the display layout and figure zoom.
      const viewBox = svg.dataset.fullViewBox || svg.getAttribute('viewBox');
      const [, , width, height] = viewBox.split(/\s+/).map(Number);
      const plotType = $('analysisPlotType')?.value;
      let scale = raster ? 6 : 1;
      const isAutocorrelation = isAutocorrelationExport(plotTarget);
      if (isAutocorrelation && raster) {
        scale = 8;
      } else if (plotType === 'autocorrelation-phase' && raster) {
        scale = Number($('phaseExportScale')?.value || 6);
      }
      copy.setAttribute('viewBox', viewBox);
      if (!raster && isAutocorrelation) {
        // Give Office an explicit physical size, matching the PNG density metadata.
        copy.setAttribute('width', `${autocorrelationPrintWidth}in`);
        copy.setAttribute('height', `${autocorrelationPrintWidth * height / width}in`);
      } else {
        copy.setAttribute('width', Math.round(width * scale));
        copy.setAttribute('height', Math.round(height * scale));
      }
      copy.removeAttribute('style');
      copy.querySelectorAll('[data-figure-zoom]').forEach(group => group.removeAttribute('transform'));
      // Fixed screen strokes must scale with the high-resolution export.
      copy.querySelectorAll('[vector-effect]').forEach(element => {
        element.removeAttribute('vector-effect');
      });
      copy.querySelectorAll('text[data-original-font-size]').forEach(text => {
        text.setAttribute('font-size', text.dataset.originalFontSize);
      });
    }
    return copy;

  }



  function download(blob, name) {

    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');



    link.href = url;

    link.download = name;



    document.body.appendChild(link);

    link.click();

    link.remove();



    setTimeout(() => URL.revokeObjectURL(url), 1000);

  }



  function exportSVG(options = {}) {

    try {

      download(

        new Blob([new XMLSerializer().serializeToString(exportFigure(options))], {

          type: 'image/svg+xml;charset=utf-8'

        }),

        `${options.filename || exportName()}.svg`

      );



      status('SVG exported.');



    } catch (error) {

      status(error.message);

    }

  }



  async function setPNGPrintWidth(blob, pixelWidth, inches) {
    const data = new DataView(await blob.arrayBuffer());
    const pixelsPerMeter = Math.round(pixelWidth / (inches * 0.0254));
    const chunk = new DataView(new ArrayBuffer(21));
    chunk.setUint32(0, 9);
    chunk.setUint32(4, 0x70485973); // pHYs
    chunk.setUint32(8, pixelsPerMeter);
    chunk.setUint32(12, pixelsPerMeter);
    chunk.setUint8(16, 1); // Pixels per meter

    let crc = 0xffffffff;
    for (let index = 4; index < 17; index++) {
      crc ^= chunk.getUint8(index);
      for (let bit = 0; bit < 8; bit++) {
        crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
      }
    }
    chunk.setUint32(17, crc ^ 0xffffffff);

    for (let offset = 8; offset + 12 <= data.byteLength;) {
      const type = data.getUint32(offset + 4);
      const next = offset + 12 + data.getUint32(offset);
      if (type === 0x70485973 || type === 0x49444154) { // pHYs or IDAT
        const end = type === 0x70485973 ? next : offset;
        return new Blob([blob.slice(0, offset), chunk.buffer, blob.slice(end)], { type: 'image/png' });
      }
      offset = next;
    }
    throw Error('Could not set PNG print width.');
  }

  function exportPNG(options = {}) {

    const button = options.button || $('analysisPNG');

    let url;



    try {

      const svg = exportFigure({ ...options, raster: true });

      const text = new XMLSerializer().serializeToString(svg);



      const width = Number(svg.getAttribute('width'));
      const height = Number(svg.getAttribute('height'));
      const printWidth = isAutocorrelationExport(options.plotTarget) ? autocorrelationPrintWidth : null;



      if (

        !Number.isFinite(width) ||

        !Number.isFinite(height) ||

        width <= 0 ||

        height <= 0

      ) {

        throw Error('Invalid plot dimensions.');

      }



      button.disabled = true;

      status('Exporting PNG…');



      url = URL.createObjectURL(

        new Blob([text], {

          type: 'image/svg+xml;charset=utf-8'

        })

      );



      const image = new Image();



      image.onload = () => {

        try {

          const canvas = document.createElement('canvas');



          canvas.width = width;

          canvas.height = height;



          const context = canvas.getContext('2d');



          if (!context) {

            throw Error('Could not create PNG canvas.');

          }



          context.fillStyle = '#ffffff';

          context.fillRect(0, 0, width, height);

          context.drawImage(image, 0, 0, width, height);



          canvas.toBlob(async blob => {

            button.disabled = false;



            if (!blob) {

              status(

                'PNG export failed. Reduce exportScale ' +

                'or the plot dimensions.'

              );

              return;

            }



            try {
              const file = printWidth ? await setPNGPrintWidth(blob, width, printWidth) : blob;
              download(file, `${options.filename || exportName()}_high_resolution.png`);
              const printSize = printWidth ? ` · ${printWidth} in wide` : '';
              status(`PNG exported: ${width} × ${height} pixels${printSize}.`);
            } catch (error) {
              status(error.message);
            }

          }, 'image/png');



        } catch (error) {

          button.disabled = false;

          status(error.message);



        } finally {

          URL.revokeObjectURL(url);

        }

      };



      image.onerror = () => {

        URL.revokeObjectURL(url);

        button.disabled = false;

        status('Could not load the plot for PNG export.');

      };



      image.src = url;



    } catch (error) {

      if (url) URL.revokeObjectURL(url);

      button.disabled = false;

      status(error.message);

    }

  }




      return { addControls, draw, exportSVG, exportPNG };
    }
  };
})();
