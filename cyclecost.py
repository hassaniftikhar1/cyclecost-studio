"""Discounted life cycle costing and explicit result-table mapping."""

import argparse
import csv
import json
import math
import re
import sys
from pathlib import Path


STAGES = ('Acquisition', 'Operation', 'Maintenance', 'End of life', 'Residual value')
LAYERS = ('financial', 'environmental')
DIRECTIONS = ('cost', 'benefit')
VENDORS = ('openLCA', 'SimaPro', 'Manual')


def number(value, field, minimum, maximum=math.inf, *, integer=False, open_min=False):
    finite = type(value) in (int, float) and math.isfinite(value)
    if not finite or (integer and value != int(value)) or value > maximum or value < minimum or (open_min and value == minimum):
        raise ValueError(f'{field} is outside its valid range ({minimum} to {maximum}).')
    return int(value) if integer else value


def required_text(value, field):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f'{field} is required.')
    return value.strip()


def option(value, field, choices):
    if value not in choices:
        raise ValueError(f'{field} must be one of {", ".join(choices)}.')
    return value


def calculate(project, cost_multiplier=1):
    """Return present-value totals, annual schedule, stage totals and event ledger."""
    for field in ('project', 'perspective', 'functional_unit'):
        required_text(project.get(field), field)
    currency = required_text(project.get('currency'), 'Currency')
    if not re.fullmatch('[A-Z]{3}', currency):
        raise ValueError('Currency must be a three-letter uppercase code.')
    number(project.get('base_year'), 'Base year', 1900, 9999, integer=True)
    horizon = number(project.get('horizon'), 'Horizon', 1, 100, integer=True)
    units = number(project.get('functional_units'), 'Lifetime functional units', 0, open_min=True)
    rate = number(project.get('discount_rate'), 'Discount rate', -1, open_min=True)
    inflation = number(project.get('inflation'), 'Inflation rate', -1, open_min=True)
    number(cost_multiplier, 'Financial cost multiplier', 0)
    nominal = option(project.get('rate_basis'), 'Rate basis', ('real', 'nominal')) == 'nominal'
    include = project.get('include_externalities')
    if type(include) is not bool:
        raise ValueError('Choose whether to include externalities.')
    items = project.get('items')
    if not isinstance(items, list) or not items:
        raise ValueError('Add at least one cost or benefit line.')

    real_rate = (rate - inflation) / (1 + inflation) if nominal else rate
    nominal_rate = rate if nominal else rate + inflation + rate * inflation
    years = [{'year': year, 'financial_cash': 0, 'environmental_cash': 0,
              'financial_pv': 0, 'environmental_pv': 0} for year in range(horizon + 1)]
    stages = {stage: {'stage': stage, 'financial_pv': 0, 'environmental_pv': 0} for stage in STAGES}
    ledger = []
    identifiers = set()

    for index, item in enumerate(items, start=1):
        field = f'Line {index}'
        if not isinstance(item, dict):
            raise ValueError(f'{field} must be an object.')
        identifier = required_text(item.get('id'), f'{field} ID')
        if identifier in identifiers:
            raise ValueError(f'Duplicate line ID {identifier}.')
        identifiers.add(identifier)
        label = required_text(item.get('label'), f'{field} label')
        source = required_text(item.get('source'), f'{field} source')
        required_text(item.get('unit'), f'{field} unit')
        stage = option(item.get('stage'), f'{field} stage', STAGES)
        layer = option(item.get('layer'), f'{field} layer', LAYERS)
        direction = option(item.get('direction'), f'{field} direction', DIRECTIONS)
        quantity = number(item.get('quantity'), f'{field} quantity', 0)
        price = number(item.get('unit_cost'), f'{field} unit price', 0)
        start = number(item.get('start_year'), f'{field} first year', 0, horizon, integer=True)
        end = number(item.get('end_year'), f'{field} last year', start, horizon, integer=True)
        interval = number(item.get('interval'), f'{field} interval', 1, 100, integer=True)
        escalation = number(item.get('real_escalation'), f'{field} real escalation', -1, open_min=True)
        scale = cost_multiplier if layer == 'financial' and direction == 'cost' else 1
        sign = 1 if direction == 'cost' else -1

        for year in range(start, end + 1, interval):
            try:
                amount = sign * quantity * price * scale * (1 + escalation) ** year
                if nominal:
                    amount *= (1 + inflation) ** year
                present_value = amount / (1 + rate) ** year
            except (OverflowError, ZeroDivisionError) as exc:
                raise ValueError(f'{field} exceeds the calculation range.') from exc
            if not all(map(math.isfinite, (amount, present_value))):
                raise ValueError(f'{field} exceeds the calculation range.')
            years[year][f'{layer}_cash'] += amount
            years[year][f'{layer}_pv'] += present_value
            stages[stage][f'{layer}_pv'] += present_value
            ledger.append(dict(id=identifier, label=label, year=year, stage=stage, layer=layer,
                               direction=direction, amount=amount, present_value=present_value, source=source))

    def selected(financial, environmental):
        return financial + environmental if include else financial

    cumulative = 0
    for year in years:
        year['selected_cash'] = selected(year['financial_cash'], year['environmental_cash'])
        year['selected_pv'] = selected(year['financial_pv'], year['environmental_pv'])
        cumulative += year['selected_pv']
        year['cumulative_pv'] = cumulative
    for stage_result in stages.values():
        stage_result['selected_pv'] = selected(stage_result['financial_pv'], stage_result['environmental_pv'])

    financial_pv = sum(year['financial_pv'] for year in years)
    environmental_pv = sum(year['environmental_pv'] for year in years)
    combined_pv = financial_pv + environmental_pv
    selected_pv = selected(financial_pv, environmental_pv)
    if real_rate == 0:
        annual = selected_pv / horizon
    elif real_rate > -1 and math.isfinite(real_rate):
        exponent = -horizon * math.log1p(real_rate)
        annual = 0.0 if exponent > 709 else selected_pv * (real_rate / -math.expm1(exponent))
    else:
        raise ValueError('The equivalent real rate exceeds the calculation range.')
    per_unit = selected_pv / units
    metrics = dict(financial_pv=financial_pv, environmental_pv=environmental_pv,
                   combined_pv=combined_pv, selected_pv=selected_pv, equivalent_annual_cost=annual,
                   pv_per_functional_unit=per_unit, real_discount_rate=real_rate, nominal_discount_rate=nominal_rate)
    values = list(metrics.values())
    values += [value for year in years for value in year.values()]
    values += [value for stage in stages.values() for key, value in stage.items() if key != 'stage']
    if not all(map(math.isfinite, values)):
        raise ValueError('The model exceeds the calculation range.')
    return {**metrics, 'by_stage': list(stages.values()), 'years': years, 'ledger': ledger}


def sensitivity(project, rate_step=.02, cost_step=.20):
    """Vary the selected discount-rate basis and the financial cost magnitudes."""
    number(rate_step, 'Rate step', 0)
    number(cost_step, 'Cost step', 0, 1)
    rate = project['discount_rate']
    return [dict(discount_rate=r, cost_multiplier=m,
                 selected_pv=calculate({**project, 'discount_rate': r}, m)['selected_pv'] if r > -1 else None)
            for r in (rate - rate_step, rate, rate + rate_step) for m in (1 - cost_step, 1, 1 + cost_step)]


def table_rows(path, config):
    """Yield source record numbers and values for a CSV or selected XLSX sheet."""
    if path.suffix.lower() == '.csv':
        delimiter = option(config.get('delimiter', ','), 'Delimiter', (',', ';', '\t'))
        with path.open(encoding='utf-8-sig', newline='') as stream:
            yield from enumerate(csv.reader(stream, delimiter=delimiter, strict=True), 1)
        return
    if path.suffix.lower() != '.xlsx':
        raise ValueError('Choose an .xlsx or UTF-8 .csv result table.')
    try:
        from openpyxl import load_workbook
    except ImportError as exc:
        raise ValueError('For XLSX support, install with python3 -m pip install -r requirements.txt.') from exc
    workbook = load_workbook(path, data_only=True, read_only=True, keep_links=False)
    try:
        sheet = required_text(config.get('sheet'), 'Workbook sheet name')
        if sheet not in workbook.sheetnames:
            raise ValueError(f'Sheet {sheet!r} is not in this workbook. Available: {", ".join(workbook.sheetnames)}.')
        worksheet = workbook[sheet]
        worksheet.reset_dimensions()
        yield from enumerate(worksheet.iter_rows(values_only=True), 1)
    finally:
        workbook.close()


def parse_value(raw, decimal, field):
    if type(raw) in (int, float) and math.isfinite(raw):
        return raw
    if isinstance(raw, str):
        mark = re.escape(decimal)
        if re.fullmatch(rf'[+-]?(?:[0-9]+(?:{mark}[0-9]*)?|{mark}[0-9]+)(?:[eE][+-]?[0-9]+)?', raw.strip()):
            value = float(raw.strip().replace(decimal, '.'))
            if math.isfinite(value):
                return value
    raise ValueError(f'{field} requires a finite number without thousands separators.')


def map_table(path, config):
    """Map one homogeneous rectangular result block with explicitly declared units and schedule."""
    vendor = option(config.get('vendor'), 'Vendor', VENDORS)
    header = number(config.get('header_row', 1), 'Header record', 1, integer=True)
    last = config.get('last_row')
    if last is not None:
        last = number(last, 'Last record', header + 1, integer=True)
    skip = {number(row, 'Skipped record', header + 1, integer=True) for row in config.get('skip_rows', [])}
    decimal = option(config.get('decimal', '.'), 'Decimal mark', ('.', ','))
    columns = config.get('columns', {})
    defaults = config.get('defaults', {})
    mode = option(config.get('value_kind'), 'Value kind', ('amount', 'quantity'))
    unit = required_text(config.get('expected_unit'), 'Expected source unit')
    evidence = required_text(config.get('source_note'), 'Source and conversion note')
    sign = option(config.get('sign'), 'Sign convention', ('unsigned', 'cost_positive', 'benefit_positive'))
    prefix = required_text(config.get('id_prefix'), 'ID prefix')
    if mode == 'amount':
        currency = required_text(config.get('model_currency'), 'Model currency')
        if not re.fullmatch('[A-Z]{3}', currency) or unit != currency:
            raise ValueError('Amounts must already use the declared model currency as expected_unit.')
        if defaults.get('unit_cost', 1) != 1:
            raise ValueError('A monetary amount must use 1 as unit cost.')
        price = 1
    else:
        price = number(defaults.get('unit_cost'), 'Unit price or valuation factor', 0)
    stage = option(defaults.get('stage'), 'Stage', STAGES)
    layer = option(defaults.get('layer'), 'Layer', LAYERS)
    if sign == 'unsigned':
        option(defaults.get('direction'), 'Direction', DIRECTIONS)
    start = number(defaults.get('start_year'), 'First year', 0, 100, integer=True)
    end = number(defaults.get('end_year'), 'Last year', start, 100, integer=True)
    interval = number(defaults.get('interval'), 'Interval', 1, 100, integer=True)
    escalation = number(defaults.get('real_escalation'), 'Real escalation', -1, open_min=True)
    if 'unit' not in columns and config.get('confirm_blank_unit') is not True:
        raise ValueError('Map the unit column or explicitly set confirm_blank_unit after verifying all source units.')

    positions = None
    items = []
    for row_number, row in table_rows(path, config):
        if row_number < header:
            continue
        if row_number == header:
            labels = [str(value).strip() if value is not None else '' for value in row]
            positions = {}
            for field in ('label', 'value', 'unit'):
                if field == 'unit' and field not in columns:
                    continue
                name = required_text(columns.get(field), f'{field} column name')
                if labels.count(name) != 1:
                    raise ValueError(f'Header {name!r} must occur exactly once in record {header}.')
                positions[field] = labels.index(name)
            if len(set(positions.values())) != len(positions):
                raise ValueError('Map label, value, and unit to distinct columns.')
            continue
        if last is not None and row_number > last:
            break
        if row_number in skip or not any(value is not None and str(value).strip() for value in row):
            continue
        if max(positions.values()) >= len(row):
            raise ValueError(f'Record {row_number} has missing mapped fields.')
        label = required_text(row[positions['label']], f'Record {row_number} label')
        if 'unit' in positions and row[positions['unit']] != unit:
            raise ValueError(f'Record {row_number} unit differs from {unit!r}. Map a homogeneous subset or convert first.')
        value = parse_value(row[positions['value']], decimal, f'Record {row_number} value')
        if sign == 'unsigned' and value < 0:
            raise ValueError(f'Record {row_number} is negative. Select the correct source sign convention.')
        direction = defaults.get('direction') if sign == 'unsigned' else ('cost' if (value >= 0) == (sign == 'cost_positive') else 'benefit')
        location = f'{path.name}/{config["sheet"]}' if path.suffix.lower() == '.xlsx' else path.name
        items.append(dict(id=f'{prefix}-{row_number}', label=label, stage=stage, layer=layer, direction=direction,
                          quantity=abs(value), unit=unit, unit_cost=price, start_year=start, end_year=end,
                          interval=interval, real_escalation=escalation,
                          source=f'{vendor} · {location} · record {row_number} · {evidence}'))
    if not items:
        raise ValueError('No result records matched the selected table.')
    return items


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def write_json(data, path=None):
    content = json.dumps(data, ensure_ascii=False, allow_nan=False, indent=2) + '\n'
    if path is None:
        print(content, end='')
    else:
        path.write_text(content, encoding='utf-8')


def write_csv(rows, path):
    def cell(value):
        if isinstance(value, str) and (value.startswith(('\t', '\r', '\n')) or value.lstrip().startswith(('=', '+', '-', '@'))):
            return "'" + value
        return value

    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows({key: cell(value) for key, value in row.items()} for row in rows)


def main(argv=None):
    cli = argparse.ArgumentParser(description=__doc__)
    commands = cli.add_subparsers(dest='command', required=True)
    run = commands.add_parser('run', help='Calculate a project and produce an audit bundle.')
    run.add_argument('project', type=Path)
    run.add_argument('--out', type=Path, help='Directory for summary, annual schedule, ledger and sensitivity.')
    mapping = commands.add_parser('map', help='Map an exported calculation table into model lines.')
    mapping.add_argument('table', type=Path)
    mapping.add_argument('config', type=Path)
    mapping.add_argument('--project', type=Path, help='Append to this project and validate the resulting model.')
    mapping.add_argument('--out', type=Path, help='Save the mapped lines or merged project as JSON.')
    args = cli.parse_args(argv)
    try:
        if args.command == 'map':
            config = read_json(args.config)
            items = map_table(args.table, config)
            if args.project:
                project = read_json(args.project)
                if config.get('value_kind') == 'amount' and project.get('currency') != config.get('model_currency'):
                    raise ValueError('The mapping currency differs from the project currency.')
                project['items'] = project.get('items', []) + items
                calculate(project)
                write_json(project, args.out)
            else:
                write_json(items, args.out)
            return 0
        project = read_json(args.project)
        result = calculate(project)
        grid = sensitivity(project)
        summary = {key: value for key, value in result.items() if key not in ('years', 'ledger')}
        summary['assumptions'] = {key: value for key, value in project.items() if key != 'items'}
        if args.out:
            args.out.mkdir(parents=True, exist_ok=True)
            write_json(summary, args.out / 'summary.json')
            write_json(project, args.out / 'project.json')
            write_csv(result['years'], args.out / 'annual.csv')
            write_csv(result['ledger'], args.out / 'ledger.csv')
            write_csv(grid, args.out / 'sensitivity.csv')
        write_json(summary)
        return 0
    except (ValueError, KeyError, TypeError, AttributeError, OSError, csv.Error, ArithmeticError) as exc:
        print(f'CycleCost: {exc}', file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
