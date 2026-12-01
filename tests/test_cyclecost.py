import csv
import importlib.util
import json
import math
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

from cyclecost import calculate, map_table, sensitivity


ROOT = Path(__file__).resolve().parents[1]
DEMO = ROOT / 'examples' / 'pump.json'


class CostModelTests(unittest.TestCase):
    def setUp(self):
        self.project = json.loads(DEMO.read_text(encoding='utf-8'))

    def test_pump_controls_and_reconciliation(self):
        result = calculate(self.project)
        self.assertAlmostEqual(result['financial_pv'], 36886.22649295898)
        self.assertAlmostEqual(result['environmental_pv'], 1703.288113664556)
        self.assertAlmostEqual(result['combined_pv'], 38589.51460662353)
        self.assertAlmostEqual(result['equivalent_annual_cost'], 4547.737697092212)
        self.assertAlmostEqual(result['pv_per_functional_unit'], 0.3688622649295898)
        self.assertEqual(result['selected_pv'], result['financial_pv'])
        for layer in ('financial', 'environmental'):
            with self.subTest(layer=layer):
                key = f'{layer}_pv'
                self.assertAlmostEqual(result[key], sum(row[key] for row in result['by_stage']))
                self.assertAlmostEqual(result[key], sum(row[key] for row in result['years']))
                self.assertAlmostEqual(result[key], sum(row['present_value'] for row in result['ledger'] if row['layer'] == layer))
        included = calculate({**self.project, 'include_externalities': True})
        self.assertEqual(included['selected_pv'], result['combined_pv'])
        self.assertAlmostEqual(included['years'][-1]['cumulative_pv'], included['selected_pv'])

    def test_real_and_nominal_pv_reconcile(self):
        real = calculate(self.project)
        nominal = calculate({**self.project, 'rate_basis': 'nominal', 'discount_rate': .0608})
        self.assertAlmostEqual(nominal['real_discount_rate'], .04)
        for metric in ('financial_pv', 'environmental_pv', 'combined_pv', 'equivalent_annual_cost'):
            self.assertAlmostEqual(real[metric], nominal[metric])
        self.assertAlmostEqual(nominal['years'][1]['financial_cash'], real['years'][1]['financial_cash'] * 1.02)

    def test_zero_rate_periodic_cost_and_residual(self):
        line = {**self.project['items'][0], 'quantity': 1, 'unit_cost': 100, 'start_year': 1,
                'end_year': 6, 'interval': 2, 'real_escalation': 0}
        salvage = {**line, 'id': 'salvage', 'stage': 'Residual value', 'direction': 'benefit',
                   'unit_cost': 60, 'start_year': 6}
        project = {**self.project, 'horizon': 6, 'functional_units': 2, 'discount_rate': 0,
                   'items': [line, salvage]}
        result = calculate(project)
        self.assertEqual([row['year'] for row in result['ledger']], [1, 3, 5, 6])
        self.assertEqual([row['amount'] for row in result['ledger']], [100, 100, 100, -60])
        self.assertEqual(result['selected_pv'], 240)
        self.assertEqual(result['equivalent_annual_cost'], 40)
        self.assertEqual(result['pv_per_functional_unit'], 120)
        self.assertEqual(calculate({**project, 'items': [{**line, 'quantity': 0}]})['selected_pv'], 0)
        with self.assertRaisesRegex(ValueError, 'quantity'):
            calculate({**project, 'items': [{**line, 'quantity': None}]})

    def test_cost_sensitivity_keeps_benefits_and_environmental_costs_fixed(self):
        project = {**self.project, 'include_externalities': True}
        result = calculate(project)
        grid = sensitivity(project)
        self.assertEqual(len(grid), 9)
        self.assertEqual(grid[4]['selected_pv'], result['selected_pv'])
        self.assertEqual(grid[4]['discount_rate'], .04)
        all_financial_costs = sum(row['present_value'] for row in result['ledger']
                                  if row['layer'] == 'financial' and row['direction'] == 'cost')
        self.assertAlmostEqual(grid[5]['selected_pv'] - grid[4]['selected_pv'], .2 * all_financial_costs)
        self.assertLess(grid[7]['selected_pv'], grid[1]['selected_pv'])

    @unittest.skipUnless(shutil.which('node'), 'Node.js is required for browser engine parity.')
    def test_browser_engine_parity(self):
        script = """
const fs = require('node:fs');
const engine = require('./dist/engine.js');
const demo = require('./dist/demo.js');
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const results = input.map(project => [engine.calculate(project), engine.sensitivity(project)]);
process.stdout.write(JSON.stringify({demo, results}));
"""
        projects = [self.project,
                    {**self.project, 'rate_basis': 'nominal', 'discount_rate': .0608, 'include_externalities': True},
                    {**self.project, 'discount_rate': 0}]
        run = subprocess.run(['node', '-e', script], cwd=ROOT, input=json.dumps(projects),
                             text=True, capture_output=True, check=True)
        browser = json.loads(run.stdout)
        self.assertEqual(self.project, browser['demo'])
        for project, (result, grid) in zip(projects, browser['results'], strict=True):
            expected = calculate(project)
            for key, value in expected.items():
                if isinstance(value, list):
                    self._assert_rows_close(value, result[key])
                else:
                    self.assertTrue(math.isclose(value, result[key], rel_tol=1e-12, abs_tol=1e-10), key)
            self._assert_rows_close(sensitivity(project), grid)

    def _assert_rows_close(self, expected, actual):
        for expected_row, actual_row in zip(expected, actual, strict=True):
            self.assertEqual(expected_row.keys(), actual_row.keys())
            for key, value in expected_row.items():
                if isinstance(value, (int, float)):
                    self.assertTrue(math.isclose(value, actual_row[key], rel_tol=1e-12, abs_tol=1e-10), key)
                else:
                    self.assertEqual(value, actual_row[key])

    def test_cli_writes_audit_bundle(self):
        with tempfile.TemporaryDirectory() as output:
            run = subprocess.run([sys.executable, str(ROOT / 'cyclecost.py'), 'run', str(DEMO), '--out', output],
                                 text=True, capture_output=True, check=True)
            bundle = Path(output)
            self.assertEqual({path.name for path in bundle.iterdir()},
                             {'summary.json', 'project.json', 'annual.csv', 'ledger.csv', 'sensitivity.csv'})
            summary = json.loads((bundle / 'summary.json').read_text(encoding='utf-8'))
            self.assertEqual(summary, json.loads(run.stdout))
            self.assertAlmostEqual(summary['selected_pv'], 36886.22649295898)
            with (bundle / 'annual.csv').open(encoding='utf-8-sig', newline='') as stream:
                annual = list(csv.DictReader(stream))
            self.assertEqual([int(row['year']) for row in annual], list(range(11)))
            self.assertAlmostEqual(float(annual[-1]['cumulative_pv']), summary['selected_pv'])


class ImportTests(unittest.TestCase):
    def setUp(self):
        self.config = {
            'vendor': 'openLCA', 'id_prefix': 'OL', 'value_kind': 'amount', 'sign': 'cost_positive',
            'expected_unit': 'EUR', 'model_currency': 'EUR', 'source_note': 'Synthetic result at base-year prices',
            'columns': {'label': 'Process', 'value': 'Net costs', 'unit': 'Unit'},
            'defaults': {'stage': 'Operation', 'layer': 'financial', 'start_year': 1, 'end_year': 2,
                         'interval': 1, 'real_escalation': 0},
        }

    def test_openlca_cost_and_credit_with_localized_csv(self):
        config = {**self.config, 'header_row': 2, 'delimiter': ';', 'decimal': ',', 'skip_rows': [5]}
        with tempfile.TemporaryDirectory() as directory:
            table = Path(directory) / 'openlca.csv'
            table.write_text('Source result\nProcess;Net costs;Unit\n"Input; process";132,40;EUR\n'
                             'Recovered material;-27,50;EUR\nTotal;104,90;EUR\n', encoding='utf-8-sig')
            mapped = map_table(table, config)
            with self.assertRaisesRegex(ValueError, 'model currency'):
                map_table(table, {**config, 'model_currency': 'USD'})
        self.assertEqual([(item['id'], item['label'], item['direction'], item['quantity'], item['unit_cost'])
                          for item in mapped],
                         [('OL-3', 'Input; process', 'cost', 132.4, 1), ('OL-4', 'Recovered material', 'benefit', 27.5, 1)])
        self.assertIn('openlca.csv · record 3', mapped[0]['source'])

    @unittest.skipUnless(importlib.util.find_spec('openpyxl'), 'openpyxl is required for XLSX mapping tests.')
    def test_simapro_workbook_selects_named_sheet_and_reads_stale_dimensions(self):
        from openpyxl import Workbook

        defaults = {**self.config['defaults'], 'layer': 'environmental', 'unit_cost': .1, 'direction': 'cost'}
        config = {**self.config, 'vendor': 'SimaPro', 'id_prefix': 'SP', 'value_kind': 'quantity', 'sign': 'unsigned',
                  'sheet': 'Selected scenario', 'header_row': 2, 'last_row': 3, 'expected_unit': 'kg CO2 eq',
                  'columns': {'label': 'Impact category', 'value': 'Value', 'unit': 'Unit'}, 'defaults': defaults}
        with tempfile.TemporaryDirectory() as directory:
            intermediate = Path(directory) / 'original.xlsx'
            table = Path(directory) / 'simapro.xlsx'
            workbook = Workbook()
            workbook.active.title = 'Different scenario'
            sheet = workbook.create_sheet('Selected scenario')
            sheet.append(['Assessment results'])
            sheet.append(['Impact category', 'Value', 'Unit'])
            sheet.append(['Global warming', 912.5, 'kg CO2 eq'])
            sheet.append(['Acidification', 5.2, 'mol H+ eq'])
            workbook.save(intermediate)
            workbook.close()
            with ZipFile(intermediate) as source, ZipFile(table, 'w') as destination:
                for entry in source.infolist():
                    payload = source.read(entry)
                    if entry.filename == 'xl/worksheets/sheet2.xml':
                        payload = re.sub(rb'<dimension ref="[^"]+"', b'<dimension ref="A1:A1"', payload)
                    destination.writestr(entry, payload)
            mapped = map_table(table, config)
            with self.assertRaisesRegex(ValueError, 'unit differs'):
                map_table(table, {**config, 'last_row': 4})
        self.assertEqual(len(mapped), 1)
        self.assertEqual((mapped[0]['label'], mapped[0]['direction'], mapped[0]['layer']),
                         ('Global warming', 'cost', 'environmental'))
        self.assertAlmostEqual(mapped[0]['quantity'] * mapped[0]['unit_cost'], 91.25)
        self.assertIn('simapro.xlsx/Selected scenario · record 3', mapped[0]['source'])


if __name__ == '__main__':
    unittest.main()
