(function () {
  'use strict';

  const {stages, layers, directions} = globalThis.CycleCost;
  const columns = [
    ['label', 'Label', ['label', 'item', 'name', 'cost item', 'flow', 'process', 'impact category', 'indicator']],
    ['quantity', 'Quantity', ['quantity', 'amount', 'flow amount', 'value', 'result']],
    ['unit', 'Quantity unit', ['unit', 'units', 'quantity unit']],
    ['unit_cost', 'Unit price / total', ['unit cost', 'unit price', 'cost per unit', 'price', 'total cost']],
    ['stage', 'Life cycle stage', ['stage', 'lifecycle stage', 'life cycle stage']],
    ['layer', 'Cost layer', ['layer', 'cost layer']],
    ['direction', 'Direction', ['direction', 'cost benefit']],
    ['start_year', 'First year offset', ['start year', 'first year']],
    ['end_year', 'Last year offset', ['end year', 'last year']],
    ['interval', 'Repeat every (years)', ['interval', 'repeat every', 'frequency']],
    ['real_escalation', 'Real escalation (%)', ['real escalation', 'real escalation (%)']],
    ['currency', 'Price currency', ['currency', 'price currency']],
    ['source', 'Reference', ['source', 'reference', 'provenance']],
  ];

  function parse(text, delimiter) {
    if (![',', ';', '\t'].includes(delimiter)) throw new Error('Choose a valid delimiter.');
    const records = [];
    let fields = [], value = '', line = 1, start = 1, quoted = false, closed = false;
    const appendField = () => { fields.push(value.trim()); value = ''; closed = false; };
    const appendRow = () => { appendField(); records.push({line:start, values:fields}); fields = []; };
    const input = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    for (let i = 0; i < input.length; i++) {
      const character = input[i];
      if (quoted) {
        if (character === '"' && input[i + 1] === '"') { value += '"'; i += 1; }
        else if (character === '"') { quoted = false; closed = true; }
        else { value += character; if (character === '\n') line += 1; }
      } else if (character === delimiter) {
        appendField();
      } else if (character === '\n') {
        appendRow(); line += 1; start = line;
      } else if (character === '"' && !value.trim() && !closed) {
        value = ''; quoted = true;
      } else if (closed) {
        if (character.trim()) throw new Error(`Unexpected text after a quote on line ${line}.`);
      } else {
        if (character === '"') throw new Error(`Unexpected quote on line ${line}.`);
        value += character;
      }
    }
    if (quoted) throw new Error(`Unclosed quoted field starting on line ${start}.`);
    if (value !== '' || fields.length || closed) appendRow();
    return records;
  }

  function readTable(text, {delimiter, header}) {
    const records = parse(text, delimiter);
    if (!Number.isInteger(header) || header < 1) throw new Error('Header line must be a positive whole number.');
    const heading = records.find(record => record.line === header);
    if (!heading || heading.values.length < 2) throw new Error('The header needs at least two columns. Check the delimiter and header line.');
    const rows = records.filter(record => record.line > header && record.values.some(Boolean));
    if (!rows.length) throw new Error('No data records follow the selected header.');
    return {headers:heading.values, rows};
  }

  function suggestions(headers) {
    const normalize = value => value.trim().toLowerCase().replace(/_/g, ' ');
    return Object.fromEntries(columns.map(([key, , aliases]) => {
      const matches = headers.flatMap((heading, index) => aliases.includes(normalize(heading)) ? [index] : []);
      return [key, matches.length === 1 ? String(matches[0]) : ''];
    }));
  }

  function parseExclusions(input) {
    const intervals = input.split(',').map(part => part.trim()).filter(Boolean).map(part => {
      const match = part.match(/^(\d+)(?:\s*[-–−]\s*(\d+))?$/);
      if (!match) throw new Error('Enter skipped CSV lines as numbers or ranges, separated by commas.');
      const start = Number(match[1]), end = Number(match[2] ?? match[1]);
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || start > end) throw new Error('Enter valid ascending line ranges.');
      return [start, end];
    });
    return line => intervals.some(([start, end]) => line >= start && line <= end);
  }

  function numeric(input, decimal, field) {
    let value = String(input).trim();
    const expression = decimal === ',' ? /^[+-]?(?:\d+(?:,\d*)?|,\d+)(?:e[+-]?\d+)?$/i : /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
    if (!expression.test(value)) throw new Error(`${field} needs a number in the selected decimal format, without thousands separators.`);
    if (decimal === ',') value = value.replace(',', '.');
    const result = Number(value);
    if (!Number.isFinite(result)) throw new Error(`${field} exceeds the calculation range.`);
    return result;
  }

  function prepare(table, options) {
    const {map, defaults, decimal, skip, sign, source, horizon, currency, ids} = options;
    const excluded = parseExclusions(skip);
    const seen = new Set(ids ?? []);
    const rows = table.rows.filter(row => !excluded(row.line));
    const issues = [], items = [];
    for (const row of rows) {
      const col = key => map[key] !== '' && map[key] != null ? row.values[Number(map[key])] : defaults[key];
      const required = (key, title) => {
        const value = col(key);
        if (value == null || !String(value).trim()) throw new Error(`${title} is required.`);
        return String(value).trim();
      };
      const convert = (key, title) => numeric(required(key, title), decimal, title);
      const choose = (key, title, allowed) => {
        const raw = required(key, title);
        const canonical = allowed.find(value => value.toLowerCase() === raw.toLowerCase());
        if (!canonical) throw new Error(`${title} must be ${allowed.join(', ')}.`);
        return canonical;
      };
      try {
        if (row.values.length !== table.headers.length) throw new Error(`Expected ${table.headers.length} columns and found ${row.values.length}.`);
        const label = required('label', 'Label');
        if (rows.length > 1 && /^(?:grand |sub|overall )?totals?(?:\s|$|:)/i.test(label)) throw new Error('This label looks like a total. Skip this line to import detail, or skip detail rows to import only this aggregate.');
        const mappedCurrency = required('currency', 'Price currency').toUpperCase();
        if (mappedCurrency !== currency) throw new Error(`Price currency ${mappedCurrency} differs from study currency ${currency}. Convert it before import.`);
        let quantity = convert('quantity', 'Quantity');
        let price = convert('unit_cost', 'Unit price');
        let direction;
        if (sign === 'explicit') {
          direction = choose('direction', 'Direction', directions);
          if (price < 0 || quantity < 0) throw new Error('Quantity and price must be nonnegative with explicit direction.');
        } else if (sign === 'signed-quantity') {
          if (price < 0) throw new Error('Price must be nonnegative when quantity carries the sign.');
          direction = quantity < 0 ? 'benefit' : 'cost';
          quantity = Math.abs(quantity);
        } else {
          if (quantity < 0) throw new Error('Quantity must be nonnegative when price carries the sign.');
          direction = price < 0 ? 'benefit' : 'cost';
          price = Math.abs(price);
        }
        const start = convert('start_year', 'First year');
        const end = convert('end_year', 'Last year');
        const interval = convert('interval', 'Repeat interval');
        const escalation = convert('real_escalation', 'Real escalation') / 100;
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > horizon) throw new Error(`Event years must be whole offsets from 0 to ${horizon}, with first year at or before last year.`);
        if (!Number.isInteger(interval) || interval < 1 || interval > 100) throw new Error('Repeat interval must be a whole number from 1 to 100.');
        if (escalation <= -1) throw new Error('Real escalation must be above −100%.');
        const prefix = `CSV-${row.line}`;
        let id = prefix, index = 1;
        while (seen.has(id)) { index += 1; id = `${prefix}-${index}`; }
        seen.add(id);
        const provenance = col('source')?.trim();
        const layer = choose('layer', 'Cost layer', layers);
        if (layer === 'environmental' && !provenance) throw new Error('Provide the reference for the environmental valuation factor.');
        items.push({id, label, stage:choose('stage', 'Life cycle stage', stages), layer, direction,
          quantity, unit:required('unit', 'Quantity unit'), unit_cost:price, start_year:start, end_year:end, interval,
          real_escalation:escalation, source:`${source}, CSV line ${row.line}${provenance ? ` · ${provenance}` : ''}`});
      } catch (error) {
        issues.push({line:row.line, message:error.message});
      }
    }
    return {items, issues, skipped:table.rows.length - rows.length};
  }

  globalThis.CycleCostImport = {columns, parse, readTable, suggestions, prepare};
  if (typeof module !== 'undefined') module.exports = globalThis.CycleCostImport;
})();
