(function () {
  'use strict';

  const {calculate, sensitivity, stages, layers, directions} = globalThis.CycleCost;
  const {columns, readTable, suggestions, prepare} = globalThis.CycleCostImport;
  const demo = globalThis.CycleCostDemo;
  const storeKey = 'cyclecost-studio-v1';
  const repo = 'https://github.com/hassaniftikhar1/cyclecost-studio';
  const handbook = 'https://doi.org/10.6028/NIST.HB.135e2025';
  const colors = ['acquisition', 'operation', 'maintenance', 'end-of-life', 'residual'];
  const formats = {
    manual: {title:'Generic CSV', description:'Use one row per cost, benefit, or quantity to be priced. Provide event timing and a documented reference.'},
    openlca: {title:'openLCA', description:'Export the calculation results to Excel, find the relevant inventory, cost, or impact table, and save that table as CSV. Export an aggregate result or a contribution breakdown with no overlapping totals.', url:'https://greendelta.github.io/openLCA2-manual/res_analysis/save_export.html'},
    simapro: {title:'SimaPro', description:'Copy the relevant calculation results table into a spreadsheet and save the selected table as CSV.', url:'https://support.simapro.com/en/articles/504264-can-i-copy-results-to-excel-and-word'},
  };
  const sampleCsv = 'label,quantity,unit,unit_cost,stage,layer,direction,start_year,end_year,interval,real_escalation,currency,source\nIllustrative filter replacement,2,filter,60,Maintenance,financial,cost,2,10,2,0,EUR,Demo quote\nIllustrative material recovery,1,system,100,Residual value,financial,benefit,10,10,1,0,EUR,Demo recovery value\n';
  const blankDraft = (format = 'manual') => ({format, text:'', filename:'', delimiter:',', decimal:'.', header:1, skip:'', sign:'explicit', acknowledged:false, map:{}, defaults:{currency:'', quantity:'', unit:'', unit_cost:'', stage:'', layer:'', direction:'', start_year:'', end_year:'', interval:'1', real_escalation:'0', source:''}});
  let draft = blankDraft();
  let chartMode = 'yearly';
  let costFilter = 'all';
  let chartPoint = 0;
  let rateStep = 2;
  let costStep = 20;
  let state = load();
  let noticeTimer;
  const settings = document.getElementById('settings');
  const view = document.getElementById('view');
  const modal = document.getElementById('modal');

  function initialState() {
    return {selected:0, scenarios:[{name:'Pump system · Demo', sample:true, project:structuredClone(demo)}]};
  }

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(storeKey));
      if (saved && Array.isArray(saved.scenarios) && saved.scenarios[saved.selected]?.project &&
          saved.scenarios.every(scenario => typeof scenario.name === 'string' && Array.isArray(scenario.project?.items))) return saved;
    } catch { /* Continue without persisted data. */ }
    return initialState();
  }

  function save() {
    try { localStorage.setItem(storeKey, JSON.stringify(state)); }
    catch { /* Keep the active study in memory. */ }
  }

  const active = () => state.scenarios[state.selected];
  const project = () => active().project;
  const page = () => ['overview', 'costs', 'import', 'method'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
  const safe = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[character]));
  const picked = (value, wanted) => String(value) === String(wanted) ? ' selected' : '';
  const percentage = value => new Intl.NumberFormat('en', {style:'percent', maximumFractionDigits:2}).format(value);
  const number = (value, digits = 2) => new Intl.NumberFormat('en', {maximumFractionDigits:digits}).format(value);
  const rateEntry = value => Number.isFinite(value) ? Number((value * 100).toPrecision(13)) : '';
  const swatch = stage => `--swatch:var(--${colors[stages.indexOf(stage)] ?? 'external'})`;
  const layerLabel = layer => layer === 'financial' ? 'Financial' : 'Environmental';
  const schedule = item => item.start_year === item.end_year ? `Year ${item.start_year}` : `Years ${item.start_year}–${item.end_year}${item.interval === 1 ? ' · annual' : ` · every ${item.interval} y`}`;

  function money(value, digits = 0, compact = false) {
    const currency = /^[A-Z]{3}$/.test(project().currency) ? project().currency : 'XXX';
    const amount = Object.is(value, -0) ? 0 : value;
    try {
      return new Intl.NumberFormat('en', {style:'currency', currency, currencyDisplay:compact ? 'narrowSymbol' : 'symbol', minimumFractionDigits:digits, maximumFractionDigits:digits, notation:compact ? 'compact' : 'standard'}).format(amount);
    } catch { return `${currency} ${number(amount, digits)}`; }
  }

  const option = (value, label, selected) => `<option value="${safe(value)}"${picked(selected, value)}>${safe(label)}</option>`;
  const menu = (name, label, items, selected, suffix = '') => `<label class="form-group"><span>${safe(label)}</span><select name="${safe(name)}" ${suffix}>${items.map(value => Array.isArray(value) ? option(value[0],value[1],selected) : option(value,value,selected)).join('')}</select></label>`;
  const input = (name, label, value, type = 'text', attributes = '') => `<label class="form-group"><span>${safe(label)}</span><input name="${safe(name)}" type="${type}" value="${safe(value)}" ${attributes}></label>`;

  function showNotice(message) {
    const notice = document.getElementById('notice');
    notice.textContent = message;
    notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 3000);
  }

  function resultFor(study) {
    try { return {value:calculate(study)}; }
    catch (error) { return {error:error.message}; }
  }

  function renderSettings() {
    const study = project();
    settings.innerHTML = `${menu('selected','Active scenario',state.scenarios.map((scenario,index) => [index,scenario.name]), state.selected)}
      ${input('scenario_name','Scenario name',active().name,'text','maxlength="90" required')}
      ${input('project','Study name',study.project,'text','maxlength="100" required')}
      ${input('perspective','Perspective',study.perspective,'text','maxlength="100" required')}
      <div class="field-row">${input('currency','Currency',study.currency,'text','maxlength="3" required autocapitalize="characters"')}${input('base_year','Base year',study.base_year,'number','min="1900" max="9999" required')}</div>
      <div class="field-row">${input('horizon','Horizon (years)',study.horizon,'number','min="1" max="100" required')}${menu('rate_basis','Rate basis',[['real','Real'],['nominal','Nominal']],study.rate_basis)}</div>
      <div class="field-row">${input('discount_rate','Discount (%)',rateEntry(study.discount_rate),'number','step="any" required')}${input('inflation','Inflation (%)',rateEntry(study.inflation),'number','step="any" required')}</div>
      ${input('functional_unit','Functional unit',study.functional_unit,'text','maxlength="100" required')}
      ${input('functional_units','Lifetime units',study.functional_units,'number','min="0" step="any" required')}
      <label class="check-field"><input name="include_externalities" type="checkbox" ${study.include_externalities ? 'checked' : ''}><span>Include externalities in selected LCC</span></label>`;
  }

  function heading(title, description, actions = '') {
    return `<section class="page-head"><div><h1>${safe(title)}</h1><p>${safe(description)}</p></div>${actions ? `<div class="actions">${actions}</div>` : ''}</section>`;
  }

  function legend(result) {
    const gross = result.by_stage.reduce((sum, stage) => sum + Math.max(0,stage.selected_pv), 0);
    return `<section class="panel" aria-labelledby="breakdown-title"><h2 id="breakdown-title">Cost by life cycle stage</h2>
      <ol class="legend">${result.by_stage.map(stage => `<li><i class="dot" style="${swatch(stage.stage)}" aria-hidden="true"></i><span>${safe(stage.stage)}</span><b>${safe(money(stage.selected_pv))}</b></li>`).join('')}</ol>
      ${gross ? `<div class="share-bar" aria-hidden="true">${result.by_stage.filter(stage => stage.selected_pv > 0).map(stage => `<span style="${swatch(stage.stage)};--share:${100 * stage.selected_pv / gross}%"></span>`).join('')}</div><span class="share-caption">Share of positive stage totals</span>` : ''}
    </section>`;
  }

  function annual(result) {
    const valueKey = chartMode === 'cumulative' ? 'cumulative_pv' : chartMode === 'cash' ? 'selected_cash' : 'selected_pv';
    const years = result.years;
    const values = years.map(year => year[valueKey]);
    const min = Math.min(0,...values), max = Math.max(...values, min === 0 ? 1 : 0), span = max - min;
    const zero = 100 * max / span;
    const ticks = Array.from({length:5}, (_,i) => max - i * span / 4);
    const stride = Math.max(1, Math.ceil(years.length / 12));
    const labels = [['yearly','Annual present value'],['cash','Undiscounted cash flow'],['cumulative','Cumulative present value']];
    const shown = years[Math.min(chartPoint, years.length - 1)];
    return `<section class="panel" aria-labelledby="annual-title"><div class="heading-line"><h2 id="annual-title">Cash flow by year</h2><select id="chart-mode" aria-label="Cash flow view">${labels.map(([value,label]) => option(value,label,chartMode)).join('')}</select></div>
      <div class="chart-area" role="group" aria-label="Cash flow chart"><div class="chart-labels" aria-hidden="true">${ticks.map(value => `<span>${safe(money(value,0,true))}</span>`).join('')}</div>
        <div class="chart-columns${years.length > 36 ? ' dense' : ''}"><div class="chart-grid" aria-hidden="true" style="--zero:${zero}%"><i></i><i></i><i></i><i></i></div>
          ${years.map(({year},i) => {
            const value = values[i], top = value < 0 ? zero : 100 * (max - value) / span;
            const tick = year === years.length - 1 || (year % stride === 0 && year < years.length - Math.ceil(stride / 2));
            return `<button class="chart-col" type="button" data-chart-point="${year}" aria-label="Year ${year}, ${safe(money(value,2))}" title="Year ${year} · ${safe(money(value,2))}"><span class="chart-bar${value < 0 ? ' credit' : ''}" style="--top:${top}%;--height:${100 * Math.abs(value) / span}%" aria-hidden="true"></span>${tick ? `<small aria-hidden="true">${year}</small>` : ''}</button>`;
          }).join('')}
        </div></div><p class="chart-readout" aria-live="polite" id="chart-readout">Year ${shown.year} · ${safe(money(shown[valueKey],2))}</p>
      <details class="details-chart"><summary>View annual schedule</summary><div class="table-scroll"><table class="data-table"><thead><tr><th>Year</th><th class="amount">Financial PV</th><th class="amount">Environmental PV</th><th class="amount">Selected PV</th><th class="amount">Cumulative PV</th></tr></thead><tbody>${years.map(year => `<tr><td>${year.year}</td>${[year.financial_pv,year.environmental_pv,year.selected_pv,year.cumulative_pv].map(value => `<td class="amount">${safe(money(value,2))}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>
    </section>`;
  }

  function sensitivityPanel(study) {
    let rows = '', problem = '';
    try {
      const grid = sensitivity(study, rateStep / 100, costStep / 100);
      rows = Array.from({length:3}, (_,index) => grid.slice(index * 3,index * 3 + 3)).map((row, i) => `<tr><th scope="row">${safe(percentage(row[0].discount_rate))}</th>${row.map((cell,j) => `<td class="amount${i === 1 && j === 1 ? ' central' : ''}">${cell.selected_pv === null ? '—' : safe(money(cell.selected_pv))}</td>`).join('')}</tr>`).join('');
    } catch (error) { problem = error.message; }
    return `<section class="panel"><h2>Sensitivity</h2><p class="muted compact">Selected LCC at alternative discount rates and financial costs.</p>
      <div class="field-row sensitivity-inputs">${input('rate_step','Rate shift (pp)',rateStep,'number','min="0" step="any" data-sensitivity')}${input('cost_step','Cost shift (%)',costStep,'number','min="0" max="100" step="any" data-sensitivity')}</div>
      ${problem ? `<p class="inline-alert">${safe(problem)}</p>` : `<div class="table-scroll"><table class="data-table sensitivity-table"><thead><tr><th scope="col">Rate</th><th scope="col" class="amount">−${safe(number(costStep))}%</th><th scope="col" class="amount">Base</th><th scope="col" class="amount">+${safe(number(costStep))}%</th></tr></thead><tbody>${rows}</tbody></table></div>`}
    </section>`;
  }

  function comparison() {
    if (state.scenarios.length < 2) return '';
    const studies = state.scenarios.map(scenario => scenario.project);
    const scope = ['currency','base_year','horizon','functional_unit','functional_units','perspective','include_externalities'];
    const comparable = studies.every(study => scope.every(key => study[key] === studies[0][key]));
    return `<section class="panel comparison"><h2>Scenario comparison</h2>
      ${comparable ? '' : '<p class="inline-alert">Scenarios use different study assumptions. Align base year, currency, horizon, functional unit, lifetime units, perspective and externality selection before reading cost deltas.</p>'}
      <div class="table-scroll"><table class="data-table"><thead><tr><th>Scenario</th><th>Basis</th><th class="amount">Selected LCC</th><th class="amount">Annual equivalent</th><th class="amount">PV per functional unit</th></tr></thead><tbody>${state.scenarios.map((scenario,index) => {
        const study = scenario.project, {value,error} = resultFor(study);
        const amounts = value ? [value.selected_pv,value.equivalent_annual_cost,value.pv_per_functional_unit].map((amount,i) => `<td class="amount">${safe(study.currency)} ${safe(number(amount,i === 2 ? 4 : 2))}</td>`).join('') : `<td colspan="3">${safe(error)}</td>`;
        return `<tr><td><button class="text-btn" data-activate="${index}" type="button">${safe(scenario.name)}</button>${index === state.selected ? '<span class="meta">Active scenario</span>' : ''}</td><td>${safe(study.base_year)} · ${safe(study.horizon)} years · ${safe(study.rate_basis)}</td>${amounts}</tr>`;
      }).join('')}</tbody></table></div>
    </section>`;
  }

  function overview(study, result) {
    const buttons = `<a class="btn btn-outline" href="#costs">Edit cost items</a><button type="button" class="btn btn-primary" data-action="ledger" ${result.error ? 'disabled' : ''}>Download ledger</button>`;
    const top = heading('Life cycle costing', `${study.project || 'New study'} · ${study.perspective || 'Set perspective'} · ${study.horizon ?? '—'}-year study`, buttons);
    if (!result.value) return `${top}<div class="inline-alert" role="status">${safe(result.error)} <a href="#costs">Review cost items</a></div>${comparison()}`;
    const output = result.value;
    const title = study.include_externalities ? 'Combined life cycle cost' : 'Financial life cycle cost';
    return `${top}<div class="result-grid"><section class="panel hero"><h2>${title}</h2><strong class="hero-amount">${safe(money(output.selected_pv,2))}</strong>
      <p class="hero-note">Present value in ${safe(study.base_year)} ${safe(study.currency)} · ${study.include_externalities ? 'including monetized externalities' : 'asset and operating cash flows'}</p>
      <div class="hero-metrics"><div><span>Annual equivalent</span><strong>${safe(money(output.equivalent_annual_cost,2))}</strong></div><div><span>PV per functional unit</span><strong>${safe(money(output.pv_per_functional_unit,4))}</strong></div><div><span>${study.include_externalities ? 'Financial LCC' : 'Environmental PV'}</span><strong>${safe(money(study.include_externalities ? output.financial_pv : output.environmental_pv,2))}</strong></div></div>
      </section>${legend(output)}${annual(output)}${sensitivityPanel(study)}</div>${comparison()}`;
  }

  function costs(study, result) {
    const buttons = '<a class="btn btn-outline" href="#import">Import CSV</a><button type="button" class="btn btn-primary" data-action="add">Add cost item</button>';
    const financial = study.items.filter(item => item.layer === 'financial').length, environmental = study.items.length - financial;
    const items = study.items.filter(item => costFilter === 'all' || item.layer === costFilter);
    const pvById = new Map();
    for (const event of result.value?.ledger ?? []) pvById.set(event.id, (pvById.get(event.id) ?? 0) + event.present_value);
    return `${heading('Cost items','Review prices, timing and sources for every cost or benefit.',buttons)}
      ${result.error && study.items.length ? `<p class="inline-alert">${safe(result.error)}</p>` : ''}
      <section class="panel"><div class="heading-line table-heading"><h2>${study.items.length} cost ${study.items.length === 1 ? 'item' : 'items'}</h2><select id="cost-filter" aria-label="Filter cost items">${[['all',`All items (${study.items.length})`],['financial',`Financial (${financial})`],['environmental',`Environmental (${environmental})`]].map(([key,title]) => option(key,title,costFilter)).join('')}</select></div>
      ${items.length ? `<div class="table-scroll"><table class="data-table"><thead><tr><th>Item / source</th><th>Stage</th><th>Timing</th><th class="amount">Qty × unit price</th><th class="amount">Present value</th><th><span class="visually-hidden">Edit</span></th></tr></thead><tbody>${items.map(item => `<tr><td class="item-title"><strong>${safe(item.label)}</strong><span class="meta">${safe(item.id)} · ${safe(item.source)}</span></td><td><span class="stage-tag"><i class="dot" style="${swatch(item.stage)}" aria-hidden="true"></i>${safe(item.stage)}</span><span class="meta">${layerLabel(item.layer)} · ${safe(item.direction)}</span></td><td>${safe(schedule(item))}<span class="meta">${safe(percentage(item.real_escalation))} real escalation</span></td><td class="amount">${safe(number(item.quantity,6))} ${safe(item.unit)} × ${safe(money(item.unit_cost,4))}</td><td class="amount">${pvById.has(item.id) ? safe(money(pvById.get(item.id),2)) : '—'}</td><td class="right"><button type="button" class="btn btn-outline" data-edit="${safe(item.id)}" aria-label="Edit ${safe(item.label)}">Edit</button></td></tr>`).join('')}</tbody></table></div>` : `<p class="empty">${study.items.length ? 'There are no items in the selected layer.' : 'Add a cost item or import a CSV to start the calculation.'}</p>`}
      </section>`;
  }

  function importModel() {
    if (!draft.text) return {};
    try {
      const table = readTable(draft.text,draft);
      const chosen = Object.entries(draft.map).filter(([key,value]) => value && (key !== 'direction' || draft.sign === 'explicit')).map(([,value]) => value);
      if (new Set(chosen).size !== chosen.length) return {table,error:'Map each CSV column to a single field.'};
      const source = `${formats[draft.format].title} · ${draft.filename}`;
      const result = prepare(table,{...draft, source, horizon:project().horizon, currency:project().currency, ids:project().items.map(item => item.id)});
      if (!draft.map.unit_cost && new Set(result.items.map(item => item.unit)).size > 1) return {table,result,error:'A shared unit price requires a single quantity unit. Price each unit independently or import one unit at a time.'};
      return {table,result};
    } catch (error) { return {error:error.message}; }
  }

  function importDefaults() {
    const defaultFields = [
      ['quantity','Quantity','Use 1 when your price column is a total'],['unit','Quantity unit','e.g. kWh or line'],['unit_cost','Unit price / total',`In ${project().currency}`],
      ['stage','Life cycle stage',null,[['','Select stage'],...stages]],['layer','Cost layer',null,[['','Select layer'],['financial','Financial'],['environmental','Environmental']]],
      ['direction','Direction',null,[['','Select direction'],['cost','Cost'],['benefit','Benefit']]],['currency','Price currency',`e.g. ${project().currency}`],
      ['start_year','First year offset','Year 0 is the base year'],['end_year','Last year offset','Within horizon'],['interval','Repeat every (years)','1 means annual'],['real_escalation','Real escalation (%)','0 means no change'],
      ['source','Reference','e.g. method, factor and price year']
    ];
    return defaultFields.filter(([key]) => !draft.map[key] && (key !== 'direction' || draft.sign === 'explicit')).map(([key,label,placeholder,items]) => items
      ? menu(`default_${key}`,label,items,draft.defaults[key],'data-import')
      : input(`default_${key}`,label,draft.defaults[key],'text',`data-import placeholder="${safe(placeholder)}"`)).join('');
  }

  function importView(study) {
    const {table,result,error} = importModel();
    const format = formats[draft.format];
    return `${heading('Import data','Choose the source, preview rows and confirm the mapping before adding them to the scenario.')}
      <div class="import-grid"><div class="stack"><section class="panel"><h2>Source interface</h2><div class="source-picker" aria-label="Source interface">${Object.entries(formats).map(([key,item]) => `<button type="button" class="btn btn-outline" data-format="${key}" aria-pressed="${draft.format === key}">${safe(item.title)}</button>`).join('')}</div>
        <p class="muted compact">${safe(format.description)}${format.url ? ` <a href="${format.url}" target="_blank" rel="noopener noreferrer">Vendor guide</a>` : ''}</p>
        <label class="upload"><span class="field-label">Choose CSV file ${draft.filename ? `· ${safe(draft.filename)}` : ''}</span><input id="import-file" type="file" accept=".csv,.txt,.tsv,text/csv,text/plain,text/tab-separated-values"></label>
        <div class="actions import-actions"><button class="text-btn" type="button" data-action="sample">Load example CSV</button><button class="text-btn" type="button" data-action="template">Download example CSV</button></div>
      </section>
      ${draft.text ? `<section class="panel"><h2>File settings</h2><div class="mapping-grid fields-padded">${menu('delimiter','Delimiter',[[',','Comma'],[';','Semicolon'],['\t','Tab']],draft.delimiter,'data-import')}${menu('decimal','Decimal separator',[['.','Period'],[',','Comma']],draft.decimal,'data-import')}${input('header','Header line',draft.header,'number','data-import min="1" step="1"')}${input('skip','Skip CSV lines',draft.skip,'text','data-import placeholder="e.g. 6, 12–15"')}</div>
        <p class="muted compact">Line numbers include any title rows. Skip subtotals, headers and overlapping contribution rows.</p>
        ${table ? `<div class="table-scroll"><table class="data-table"><caption>Source preview · ${table.rows.length} nonblank data ${table.rows.length === 1 ? 'record' : 'records'}</caption><thead><tr><th>CSV line</th>${table.headers.map((value,i) => `<th>${safe(value || `Column ${i+1}`)}</th>`).join('')}</tr></thead><tbody>${table.rows.slice(0,6).map(row => `<tr><td>${row.line}</td>${table.headers.map((_,i) => `<td>${safe(row.values[i])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}
      </section>` : ''}
      ${table ? `<section class="panel"><h2>Map fields</h2><p class="muted compact">Check each suggested match. Environmental quantities need a documented monetary factor in the study currency.</p>
        ${menu('sign','Sign convention',[['explicit','Use explicit cost or benefit'],['signed-quantity','Quantity sign: positive cost, negative benefit'],['signed-price','Price sign: positive cost, negative benefit']],draft.sign,'data-import')}
        <div class="mapping-grid fields-padded">${columns.filter(([key]) => key !== 'direction' || draft.sign === 'explicit').map(([key,label]) => menu(`map_${key}`,label,[['',key === 'label' ? 'Choose column' : 'Use a default'],...table.headers.map((value,i) => [i,value || `Column ${i+1}`])],draft.map[key] ?? '','data-import')).join('')}</div>
        <h3>Defaults for unmapped fields</h3><div class="mapping-grid fields-padded">${importDefaults()}</div>
        ${result?.issues.length ? `<div class="inline-alert fields-padded" role="status"><strong>${result.issues.length} ${result.issues.length === 1 ? 'row needs' : 'rows need'} attention</strong><ul class="tips">${result.issues.slice(0,8).map(issue => `<li>Line ${issue.line} · ${safe(issue.message)}</li>`).join('')}</ul>${result.issues.length > 8 ? '<p>More rows need review.</p>' : ''}</div>` : ''}
        ${result?.items.length ? `<div class="table-scroll fields-padded"><table class="data-table"><caption>Mapped preview · ${result.items.length} ready, ${result.skipped} skipped</caption><thead><tr><th>Item / CSV origin</th><th>Layer and direction</th><th>Timing</th><th class="amount">Qty × unit price</th></tr></thead><tbody>${result.items.slice(0,6).map(item => `<tr><td>${safe(item.label)}<span class="meta">${safe(item.source)}</span></td><td>${safe(item.stage)}<span class="meta">${layerLabel(item.layer)} · ${safe(item.direction)}</span></td><td>${safe(schedule(item))}</td><td class="amount">${safe(number(item.quantity,6))} ${safe(item.unit)} × ${safe(money(item.unit_cost,4))}</td></tr>`).join('')}</tbody></table></div>` : ''}
        <label class="check-field fields-padded"><input name="acknowledged" type="checkbox" data-import ${draft.acknowledged ? 'checked' : ''}><span>I checked the quantity units, ${safe(study.currency)} prices, functional-unit scaling and overlap with existing rows.</span></label>
        <button class="btn btn-primary fields-padded" type="button" data-action="import" ${error || result?.issues.length || !result?.items.length || !draft.acknowledged ? 'disabled' : ''}>Add ${result?.items.length ?? 0} ${result?.items.length === 1 ? 'item' : 'items'}</button>
      </section>` : ''}
      ${error ? `<p class="inline-alert" role="status">${safe(error)}</p>` : ''}
      </div><aside class="panel"><h2>Before importing</h2><ul class="tips">
        <li>Use one base-year currency across the study. Convert prices before import.</li>
        <li>Record the quantity per scheduled event. If the export already represents the full life cycle, document the timing assumption and enter it once.</li>
        <li>For impact quantities such as kg CO₂e, use the environmental layer and supply a factor with a source and matching units.</li>
        <li>Use explicit timing for each item. Year 0 is ${safe(study.base_year)}. The final permitted year offset is ${safe(study.horizon)}.</li>
      </ul><p class="muted compact">For Excel input or reproducible batch mapping, use the Python command-line interface in the repository.</p><a href="${repo}" class="btn btn-outline" target="_blank" rel="noopener noreferrer">Open Python repository</a></aside></div>`;
  }

  function method(study, result) {
    const exportButtons = '<button class="btn btn-outline" type="button" data-action="json">Download study JSON</button><button class="btn btn-outline" type="button" data-action="open-json">Open study JSON</button>';
    const value = result.value;
    return `${heading('Method & checks','Trace how dated events become present-value costs.',exportButtons)}
      <div class="result-grid"><div class="stack"><section class="panel"><h2>Discounted cash flow</h2><p class="muted compact">Enter prices in ${safe(study.base_year)} ${safe(study.currency)}. Year 0 is immediate. Later events occur at year end. A benefit enters the ledger as a negative amount.</p>
        <code class="formula">Real event cost = sign × quantity × base-year unit price × (1 + real escalation)<sup>t</sup></code>
        <code class="formula">Present value = real event cost ÷ (1 + real discount rate)<sup>t</sup></code>
        <p class="compact">When using nominal rates, the model also inflates the event by (1 + inflation)<sup>t</sup> and discounts at the nominal rate. The implied real rate is (1 + nominal rate) ÷ (1 + inflation) − 1.</p>
        <p class="compact">Recurring costs occur at offsets start, start + interval, and so on through their last allowable year. Equivalent annual cost allocates selected present value over the study horizon using the real discount rate. Cost per functional unit divides selected PV by the undiscounted lifetime quantity.</p>
        <p class="compact">Discounting and annualization reference. <a href="${handbook}" target="_blank" rel="noopener noreferrer">NIST Handbook 135 (2025)</a></p>
      </section><section class="panel"><h2>Environmental valuation</h2><p class="compact">Place independently monetized environmental effects in the environmental layer with a source, matching units and an explicit year or recurrence. Keep study boundaries and valuation scope aligned. Include them in the selected result only after checking overlap with prices and other cost items.</p><p class="compact">Sensitivity changes the chosen discount rate and scales positive financial costs. Benefits and environmental values keep their original amounts.</p></section></div>
      <section class="panel"><h2>Current study checks</h2>${result.error ? `<p class="inline-alert" role="status">${safe(result.error)}</p>` : `<ul class="tips"><li>${study.items.length} cost or benefit lines generate ${value.ledger.length} dated events.</li><li>Base year ${safe(study.base_year)}, ${safe(study.horizon)} years and ${safe(study.currency)}.</li><li>Real rate ${safe(percentage(value.real_discount_rate))} · nominal rate ${safe(percentage(value.nominal_discount_rate))}.</li><li>${safe(number(study.functional_units,6))} lifetime functional units · ${safe(study.functional_unit)}.</li><li>${study.include_externalities ? 'Environmental PV is included in selected LCC.' : 'Environmental PV is reported separately from selected financial LCC.'}</li></ul>`}
        <h3>Checks to document</h3><p class="compact">Verify actual price sources and validity dates, timing, taxes and treatment of recoveries. Keep the same perspective and functional unit for comparisons.</p><a href="${repo}" class="btn btn-outline" target="_blank" rel="noopener noreferrer">View source and tests</a></section></div>`;
  }

  function render() {
    const route = page();
    document.querySelectorAll('[data-nav]').forEach(link => {
      if (link.dataset.nav === route) link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    });
    const study = project();
    const result = resultFor(study);
    document.getElementById('nav-count').textContent = study.items.length || '';
    document.getElementById('study-status').textContent = active().sample ? 'Demo data' : 'Working';
    document.getElementById('remove-study').hidden = state.scenarios.length < 2;
    const routes = {overview,costs,import:importView,method};
    view.innerHTML = routes[route](study,result);
  }

  function selectScenario(index) {
    if (!state.scenarios[index]) return;
    state.selected = index;
    chartPoint = 0;
    costFilter = 'all';
    draft = blankDraft(draft.format);
    save();
    renderSettings();
    render();
  }

  function updateSetting(event) {
    const field = event.target;
    const key = field.name;
    if (key === 'selected') { selectScenario(Number(field.value)); return; }
    if (key !== 'scenario_name') draft.acknowledged = false;
    if (key === 'scenario_name') {
      active().name = field.value.trim() || `Scenario ${state.selected + 1}`;
      settings.elements.selected.options[state.selected].textContent = active().name;
    } else if (key === 'include_externalities') project()[key] = field.checked;
    else if (['discount_rate','inflation'].includes(key)) project()[key] = field.value === '' ? null : field.valueAsNumber / 100;
    else if (field.type === 'number') project()[key] = field.value === '' ? null : field.valueAsNumber;
    else if (key === 'currency') project()[key] = field.value.trim().toUpperCase();
    else if (Object.hasOwn(project(),key)) project()[key] = field.value;
    save();
    render();
  }

  function addScenario({copy = false, study = null} = {}) {
    const origin = active();
    const data = study ?? structuredClone(origin.project);
    if (!copy && !study) { data.project = 'New study'; data.items = []; }
    const name = study ? data.project : copy ? `${origin.name} — copy` : `Scenario ${state.scenarios.length + 1}`;
    state.scenarios.push({name, project:data, sample:copy && origin.sample});
    selectScenario(state.scenarios.length - 1);
    showNotice(`${name} is active.`);
    if (location.hash !== (copy ? '#overview' : '#costs')) location.hash = copy ? '#overview' : '#costs';
  }

  function nextId() {
    const used = new Set(project().items.map(item => item.id));
    let index = 1;
    while (used.has(`L${String(index).padStart(3,'0')}`)) index += 1;
    return `L${String(index).padStart(3,'0')}`;
  }

  function openItem(id) {
    const study = project();
    const existing = study.items.find(item => item.id === id);
    const item = existing ?? {id:nextId(), label:'', stage:'Acquisition', layer:'financial', direction:'cost', quantity:1, unit:'', unit_cost:'', start_year:0, end_year:0, interval:1, real_escalation:0, source:''};
    modal.innerHTML = `<h2 id="dialog-title">${existing ? 'Edit cost item' : 'Add cost item'}</h2><form id="item-form" data-item="${safe(item.id)}">
      ${input('label','Item label',item.label,'text','required autofocus maxlength="160"')}
      <div class="field-row">${menu('stage','Life cycle stage',stages,item.stage)}${menu('layer','Cost layer',layers.map(line => [line,layerLabel(line)]),item.layer)}</div>
      <div class="field-row">${menu('direction','Direction',directions.map(line => [line,line === 'cost' ? 'Cost' : 'Benefit']),item.direction)}${input('unit','Quantity unit',item.unit,'text','required maxlength="80" placeholder="e.g. kWh"')}</div>
      <div class="field-row">${input('quantity','Quantity per event',item.quantity,'number','required min="0" step="any"')}${input('unit_cost',`Unit price (${study.currency})`,item.unit_cost,'number','required min="0" step="any"')}</div>
      <div class="field-row">${input('start_year','First year offset',item.start_year,'number','required min="0" step="1"')}${input('end_year','Last year offset',item.end_year,'number','required min="0" step="1"')}</div>
      <div class="field-row">${input('interval','Repeat every (years)',item.interval,'number','required min="1" max="100" step="1"')}${input('real_escalation','Real escalation (%)',rateEntry(item.real_escalation),'number','required step="any"')}</div>
      <label class="form-group"><span>Source / assumptions</span><textarea name="source" required maxlength="800" placeholder="Quote, measured output, valuation factor or study assumption">${safe(item.source)}</textarea></label>
      <p class="inline-alert dialog-error" role="alert" hidden></p>
      <div class="actions">${existing ? `<button type="button" class="text-btn danger" data-remove="${safe(item.id)}">Remove item</button>` : ''}<button type="button" class="btn btn-outline" data-close>Cancel</button><button type="submit" class="btn btn-primary">Save cost item</button></div>
      </form>`;
    modal.setAttribute('aria-labelledby','dialog-title');
    modal.showModal();
  }

  function modalAlert(message) {
    const element = modal.querySelector('.dialog-error');
    element.textContent = message;
    element.hidden = false;
  }

  function confirmAction(title, text, label, action) {
    if (modal.open) modal.close();
    modal.innerHTML = `<h2 id="dialog-title">${safe(title)}</h2><p>${safe(text)}</p><div class="actions"><button class="btn btn-outline" type="button" data-close autofocus>Cancel</button><button class="btn btn-primary" type="button" id="confirm-action">${safe(label)}</button></div>`;
    modal.setAttribute('aria-labelledby','dialog-title');
    modal.querySelector('#confirm-action').addEventListener('click',() => { modal.close(); action(); },{once:true});
    modal.showModal();
  }

  function updateImport(field) {
    const key = field.name;
    if (key.startsWith('map_')) draft.map[key.slice(4)] = field.value;
    else if (key.startsWith('default_')) draft.defaults[key.slice(8)] = field.value;
    else if (key === 'acknowledged') draft.acknowledged = field.checked;
    else if (key === 'header') draft.header = field.valueAsNumber;
    else draft[key] = field.value;
    if (key !== 'acknowledged') draft.acknowledged = false;
    if (key === 'header' || key === 'delimiter') {
      try { draft.map = suggestions(readTable(draft.text,draft).headers); }
      catch { draft.map = {}; }
    }
    rerenderKeepingFocus(field);
  }

  async function loadCsv(file) {
    if (!file) return;
    try {
      const current = draft;
      if (file.size > 2_000_000) throw new Error('Choose a CSV smaller than 2 MB. Use the Python importer for larger data.');
      const content = await file.text();
      if (draft !== current) return;
      draft = {...blankDraft(current.format), filename:file.name, text:content, delimiter:file.name.toLowerCase().endsWith('.tsv') ? '\t' : current.delimiter};
      try { draft.map = suggestions(readTable(draft.text,draft).headers); }
      catch { /* The file settings let the user repair unresolved headers. */ }
      render();
      if (!content.trim()) showNotice('The selected file is empty.');
    } catch (error) { showNotice(error.message); }
  }

  function loadSample() {
    draft = {...blankDraft(draft.format), text:sampleCsv, filename:'example-cost-items.csv'};
    draft.map = suggestions(readTable(draft.text,draft).headers);
    render();
  }

  function download(filename,text,type) {
    const url = URL.createObjectURL(new Blob([text],{type}));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url),2000);
  }

  function exportLedger() {
    const result = resultFor(project());
    if (result.error) { showNotice(result.error); return; }
    const headings = ['id','label','year','calendar_year','stage','layer','direction','amount','present_value','currency','rate_basis','selected','source'];
    const csvValue = value => {
      if (typeof value !== 'string') return value;
      const sanitized = /^[ \r\n\t]*[=+\-@\t\r\n]/.test(value) ? `'${value}` : value;
      return `"${sanitized.replace(/"/g,'""')}"`;
    };
    const {base_year,currency,rate_basis,include_externalities} = project();
    const rows = result.value.ledger.map(event => [event.id,event.label,event.year,base_year + event.year,event.stage,event.layer,event.direction,event.amount,event.present_value,currency,rate_basis,Number(event.layer === 'financial' || include_externalities),event.source]);
    download('cyclecost-ledger.csv',[headings,...rows].map(row => row.map(csvValue).join(',')).join('\r\n')+'\r\n','text/csv;charset=utf-8');
  }

  function openJson() {
    modal.innerHTML = '<h2 id="dialog-title">Open study JSON</h2><form id="json-form"><label class="form-group"><span>CycleCost project file</span><input type="file" name="project_file" accept=".json,application/json" required></label><p class="inline-alert dialog-error" role="alert" hidden></p><div class="actions"><button type="button" class="btn btn-outline" data-close>Cancel</button><button type="submit" class="btn btn-primary">Open as scenario</button></div></form>';
    modal.setAttribute('aria-labelledby','dialog-title');
    modal.showModal();
  }

  function rerenderKeepingFocus(control) {
    const selector = control.id ? `#${control.id}` : `[name="${control.name}"]`;
    render();
    view.querySelector(selector)?.focus({preventScroll:true});
  }

  settings.addEventListener('submit',event => event.preventDefault());
  settings.addEventListener('input',event => { if (['text','number'].includes(event.target.type)) updateSetting(event); });
  settings.addEventListener('change',event => {
    if (['text','number'].includes(event.target.type)) {
      if (event.target.name === 'scenario_name') event.target.value = active().name;
      if (event.target.name === 'currency') event.target.value = project().currency;
      return;
    }
    updateSetting(event);
  });
  document.getElementById('mobile-settings').addEventListener('click',event => {
    const button = event.currentTarget;
    const open = button.getAttribute('aria-expanded') === 'true';
    button.setAttribute('aria-expanded',String(!open));
    button.textContent = open ? 'Show settings' : 'Hide settings';
    document.getElementById('setting-controls').classList.toggle('expanded',!open);
  });
  document.getElementById('new-study').addEventListener('click',() => addScenario());
  document.getElementById('duplicate').addEventListener('click',() => addScenario({copy:true}));
  document.getElementById('remove-study').addEventListener('click',() => confirmAction('Remove active scenario?', 'This removes the active scenario from this browser.', 'Remove scenario', () => {
    if (state.scenarios.length < 2) return;
    state.scenarios.splice(state.selected,1);
    selectScenario(Math.min(state.selected,state.scenarios.length - 1));
    showNotice('Scenario removed.');
  }));
  document.getElementById('reset-demo').addEventListener('click',() => confirmAction('Reset to demo?', 'This removes all saved scenarios from this browser.', 'Reset demo', () => {
    state = initialState();
    selectScenario(0);
    location.hash = '#overview';
    showNotice('Demo restored.');
  }));

  view.addEventListener('click',event => {
    const button = event.target.closest('button');
    if (!button) return;
    const {format,edit,action,activate,chartPoint:point} = button.dataset;
    if (format && format !== draft.format) {
      draft.format = format;
      draft.acknowledged = false;
      render();
      view.querySelector(`[data-format="${format}"]`)?.focus();
    } else if (edit) openItem(edit);
    else if (activate !== undefined) selectScenario(Number(activate));
    else if (point !== undefined) {
      chartPoint = Number(point);
      document.getElementById('chart-readout').textContent = button.title;
    } else if (action === 'add') openItem();
    else if (action === 'sample') loadSample();
    else if (action === 'template') download('example-cost-items.csv',sampleCsv,'text/csv;charset=utf-8');
    else if (action === 'ledger') exportLedger();
    else if (action === 'json') download('cyclecost-study.json',JSON.stringify(project(),null,2)+'\n','application/json');
    else if (action === 'open-json') openJson();
    else if (action === 'import') {
      const {result,error} = importModel();
      if (error || result?.issues.length || !result?.items.length || !draft.acknowledged) return;
      try { calculate({...project(),items:[...project().items,...result.items]}); }
      catch (failure) { showNotice(failure.message); return; }
      project().items.push(...result.items);
      save();
      showNotice(`${result.items.length} ${result.items.length === 1 ? 'item added' : 'items added'}.`);
      draft = blankDraft(draft.format);
      location.hash = '#costs';
    }
  });

  view.addEventListener('change',event => {
    const field = event.target;
    if (field.id === 'import-file') loadCsv(field.files[0]);
    else if (field.matches('[data-import]')) updateImport(field);
    else if (field.id === 'chart-mode') { chartMode = field.value; rerenderKeepingFocus(field); }
    else if (field.id === 'cost-filter') { costFilter = field.value; rerenderKeepingFocus(field); }
    else if (field.matches('[data-sensitivity]')) {
      if (field.value === '' || !field.checkValidity()) { showNotice('Enter a valid nonnegative shift. Cost shifts can be at most 100%.'); rerenderKeepingFocus(field); return; }
      if (field.name === 'rate_step') rateStep = field.valueAsNumber;
      else costStep = field.valueAsNumber;
      rerenderKeepingFocus(field);
    }
  });

  modal.addEventListener('click',event => {
    const button = event.target.closest('button');
    if (button?.hasAttribute('data-close')) modal.close();
    const id = button?.dataset.remove;
    if (id) confirmAction('Remove cost item?', 'This removes the item from the active scenario.', 'Remove item', () => {
      project().items = project().items.filter(item => item.id !== id);
      save(); render(); showNotice('Cost item removed.');
    });
  });

  modal.addEventListener('submit',async event => {
    event.preventDefault();
    const form = event.target;
    const data = new FormData(form);
    try {
      if (form.id === 'json-form') {
        const file = data.get('project_file');
        if (!file?.size || file.size > 2_000_000) throw new Error('Choose a nonempty CycleCost project under 2 MB.');
        const study = JSON.parse(await file.text());
        calculate(study);
        if (form !== modal.querySelector('form') || !modal.open) return;
        modal.close(); addScenario({study}); return;
      }
      const item = {id:form.dataset.item};
      for (const [key,value] of data) {
        if (['quantity','unit_cost','start_year','end_year','interval'].includes(key)) item[key] = Number(value);
        else if (key === 'real_escalation') item[key] = Number(value) / 100;
        else item[key] = value.trim();
      }
      calculate({...project(),items:[item]});
      const index = project().items.findIndex(line => line.id === item.id);
      if (index >= 0) project().items[index] = item;
      else project().items.push(item);
      if (costFilter !== 'all' && item.layer !== costFilter) costFilter = 'all';
      modal.close(); save(); render(); showNotice('Cost item saved.');
    } catch (error) { if (form === modal.querySelector('form') && modal.open) modalAlert(error.message); }
  });

  window.addEventListener('hashchange',() => {
    render();
    document.getElementById('workspace').focus({preventScroll:true});
    window.scrollTo({top:0});
  });
  renderSettings();
  render();
})();
