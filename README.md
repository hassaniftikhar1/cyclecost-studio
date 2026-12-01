# CycleCost Studio

Life cycle costing for a defined asset or product system. Prepared for Hassan Iftikhar. Use the Excel workbook, browser calculator, or Python CLI with manually entered costs or explicitly mapped result tables from openLCA and SimaPro.

## Choose an interface

| Interface | Use it for |
|---|---|
| [Excel workbook](dist/assets/CycleCost.xlsx) | Edit the example or paste approved result rows. Inspect the formula-driven annual schedule and one-way discount-rate sensitivity. |
| Browser | Open the [private hosted calculator](https://cyclecost-studio-hassan.devotedbamboo.chatgpt.site) or `dist/index.html` from the extracted source tree. Enter costs directly or preview and map openLCA or SimaPro CSV result tables. Edit cost lines and export project JSON and cash-flow audit files. The calculator processes input in the browser. |
| Python 3.10+ | Run reproducible calculations from JSON and map either UTF-8 CSV or a selected `.xlsx` worksheet. Install `requirements.txt` for XLSX mapping. |

The model subtracts benefits from costs and discounts each scheduled event to year 0. It reports private or organizational financial costs and monetized environmental externalities separately, with an optional combined selection. A physical LCIA score requires a documented valuation factor in a compatible unit, currency and price year before it can enter the externality calculation.

## Run the pump example

```bash
python3 cyclecost.py run examples/pump.json --out results
python3 -m unittest discover -s tests -v
```

The outputs in `results/` include `summary.json`, the input `project.json`, `annual.csv`, `ledger.csv` and `sensitivity.csv`. The default illustrative case has a 10-year horizon, EUR 2026 prices and a 4% real discount rate. Financial present value is €36,886.23. The separately reported externality present value is €1,703.29, giving €38,589.51 when selected. The optional sensitivity varies the selected discount rate by ±2 percentage points and financial cost magnitudes by ±20%. Benefits and externalities retain their original magnitudes.

## Map a result table

```bash
python3 cyclecost.py map examples/openlca-costs.csv examples/openlca-mapping.json --out openlca-lines.json
python3 cyclecost.py map examples/simapro-impacts.csv examples/simapro-mapping.json --out simapro-lines.json
```

The sample result tables are synthetic. Replace them with a homogeneous exported selection and edit the mapping. For `.xlsx`, set `sheet` to the exact tab name and use `header_row` and `last_row` to select the rectangular table. For CSV, set `delimiter`, `decimal`, and the header record. CSV record numbering counts parsed records, including the header and blank records. `skip_rows` can explicitly omit known subtotals. Mapping consumes cached XLSX calculation values. Recalculate and save a formula-based source workbook before import.

An `amount` must already be in the model's base-year currency and uses a unit price of one. A `quantity` is priced using a documented unit price or environmental valuation factor. A mapping applies one stage, one layer, one unit and one schedule to its selected records. Use a separate mapping for each differing set of assumptions. `sign` accepts `unsigned`, `cost_positive` or `benefit_positive`. For `unsigned`, declare the direction in `defaults`. The workbook and web mapper have their own intake controls.

Use the optional `--project project.json` to append to an existing project and validate its combined inputs. Use only complementary lines. The example mappings overlap with entries in the pump example and should be used separately or as replacements. Currency conversion, price-year conversion, allocation, timing, matched functional units and aggregate-to-detail overlap are analyst decisions. Whole-life or already-discounted totals require a documented timing treatment before entering a schedule.

See [Methods and sources](METHODS.md) for the calculation equations, assumptions register, validation examples, and openLCA and SimaPro export guidance.
