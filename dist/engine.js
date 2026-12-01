(function () {
  'use strict';

  const stages = ['Acquisition', 'Operation', 'Maintenance', 'End of life', 'Residual value'];
  const layers = ['financial', 'environmental'];
  const directions = ['cost', 'benefit'];

  function number(value, field, min, max = Infinity, integer = false, exclusiveMin = false) {
    if (!Number.isFinite(value) || (integer && !Number.isInteger(value)) || value > max ||
        (exclusiveMin ? value <= min : value < min)) {
      throw new Error(`${field} must be ${integer ? 'an integer' : 'a number'} ${exclusiveMin ? 'greater than' : 'at least'} ${min}${Number.isFinite(max) ? ` and at most ${max}` : ''}.`);
    }
    return value;
  }

  function requiredText(value, field) {
    if (typeof value !== 'string' || !value.trim()) throw new Error(`${field} is required.`);
    return value.trim();
  }

  function option(value, field, options) {
    if (!options.includes(value)) throw new Error(`${field} must be one of ${options.join(', ')}.`);
  }

  function calculate(project, costMultiplier = 1) {
    for (const field of ['project', 'perspective', 'functional_unit']) requiredText(project[field], field);
    if (typeof project.currency !== 'string' || !/^[A-Z]{3}$/.test(project.currency)) throw new Error('Currency must be a three-letter uppercase code.');
    number(project.base_year, 'Base year', 1900, 9999, true);
    const horizon = number(project.horizon, 'Horizon', 1, 100, true);
    const units = number(project.functional_units, 'Lifetime functional units', 0, Infinity, false, true);
    const rate = number(project.discount_rate, 'Discount rate', -1, Infinity, false, true);
    const inflation = number(project.inflation, 'Inflation rate', -1, Infinity, false, true);
    number(costMultiplier, 'Financial cost multiplier', 0);
    option(project.rate_basis, 'Rate basis', ['real', 'nominal']);
    if (typeof project.include_externalities !== 'boolean') throw new Error('Choose whether to include externalities.');
    if (!Array.isArray(project.items) || !project.items.length) throw new Error('Add at least one cost or benefit line.');
    const nominal = project.rate_basis === 'nominal';
    const realRate = nominal ? (rate - inflation) / (1 + inflation) : rate;
    const nominalRate = nominal ? rate : rate + inflation + rate * inflation;
    const years = Array.from({length: horizon + 1}, (_, year) => ({year, financial_cash:0, environmental_cash:0, financial_pv:0, environmental_pv:0}));
    const by_stage = stages.map(stage => ({stage, financial_pv:0, environmental_pv:0}));
    const ledger = [];
    const identifiers = new Set();
    project.items.forEach((item, index) => {
      const field = `Line ${index + 1}`;
      const id = requiredText(item.id, `${field} ID`);
      if (identifiers.has(id)) throw new Error(`Duplicate line ID ${id}.`);
      identifiers.add(id);
      const label = requiredText(item.label, `${field} label`);
      const source = requiredText(item.source, `${field} source`);
      requiredText(item.unit, `${field} unit`);
      option(item.stage, `${field} stage`, stages);
      option(item.layer, `${field} layer`, layers);
      option(item.direction, `${field} direction`, directions);
      const quantity = number(item.quantity, `${field} quantity`, 0);
      const price = number(item.unit_cost, `${field} unit price`, 0);
      const start = number(item.start_year, `${field} first year`, 0, horizon, true);
      const end = number(item.end_year, `${field} last year`, start, horizon, true);
      const interval = number(item.interval, `${field} interval`, 1, 100, true);
      const escalation = number(item.real_escalation, `${field} real escalation`, -1, Infinity, false, true);
      const scale = item.layer === 'financial' && item.direction === 'cost' ? costMultiplier : 1;
      const sign = item.direction === 'cost' ? 1 : -1;
      const stage = by_stage[stages.indexOf(item.stage)];
      for (let year = start; year <= end; year += interval) {
        const amount = sign * quantity * price * scale * (1 + escalation) ** year * (nominal ? (1 + inflation) ** year : 1);
        const present_value = amount / (1 + rate) ** year;
        if (!Number.isFinite(amount) || !Number.isFinite(present_value)) throw new Error(`${field} exceeds the calculation range.`);
        years[year][`${item.layer}_cash`] += amount;
        years[year][`${item.layer}_pv`] += present_value;
        stage[`${item.layer}_pv`] += present_value;
        ledger.push({id, label, year, stage:item.stage, layer:item.layer, direction:item.direction, amount, present_value, source});
      }
    });
    const select = (financial, environmental) => project.include_externalities ? financial + environmental : financial;
    let cumulative = 0;
    for (const year of years) {
      year.selected_cash = select(year.financial_cash, year.environmental_cash);
      year.selected_pv = select(year.financial_pv, year.environmental_pv);
      cumulative += year.selected_pv;
      year.cumulative_pv = cumulative;
    }
    for (const stage of by_stage) stage.selected_pv = select(stage.financial_pv, stage.environmental_pv);
    const financial_pv = years.reduce((sum, year) => sum + year.financial_pv, 0);
    const environmental_pv = years.reduce((sum, year) => sum + year.environmental_pv, 0);
    const combined_pv = financial_pv + environmental_pv;
    const selected_pv = select(financial_pv, environmental_pv);
    const equivalent_annual_cost = realRate === 0 ? selected_pv / horizon :
      selected_pv * realRate / -Math.expm1(-horizon * Math.log1p(realRate));
    const pv_per_functional_unit = selected_pv / units;
    if (![financial_pv, environmental_pv, combined_pv, equivalent_annual_cost, pv_per_functional_unit, realRate, nominalRate].every(Number.isFinite)) {
      throw new Error('The model exceeds the calculation range.');
    }
    return {financial_pv, environmental_pv, combined_pv, selected_pv, equivalent_annual_cost, pv_per_functional_unit,
      real_discount_rate:realRate, nominal_discount_rate:nominalRate, by_stage, years, ledger};
  }

  function sensitivity(project, rateStep = 0.02, costStep = 0.20) {
    number(rateStep, 'Rate step', 0);
    number(costStep, 'Cost step', 0, 1);
    const output = [];
    for (const discount_rate of [project.discount_rate - rateStep, project.discount_rate, project.discount_rate + rateStep]) {
      for (const cost_multiplier of [1 - costStep, 1, 1 + costStep]) {
        const selected_pv = discount_rate > -1 ? calculate({...project, discount_rate}, cost_multiplier).selected_pv : null;
        output.push({discount_rate, cost_multiplier, selected_pv});
      }
    }
    return output;
  }

  globalThis.CycleCost = {calculate, sensitivity, stages, layers, directions};
  if (typeof module !== 'undefined') module.exports = globalThis.CycleCost;
})();
