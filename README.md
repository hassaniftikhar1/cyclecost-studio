# CycleCost Studio

Find out what a product, machine, or project costs over its useful life. Add purchase, operation, maintenance, and disposal costs, then subtract money recovered at the end. See what future costs are worth at the start of your study.

## Start here

| Choose | How to start |
| --- | --- |
| **Excel** | [Download the workbook](https://raw.githubusercontent.com/hassaniftikhar1/cyclecost-studio/main/dist/assets/CycleCost.xlsx) and open it in Excel. The pump example is already filled in. |
| **Browser** | [Download the project ZIP](https://github.com/hassaniftikhar1/cyclecost-studio/archive/refs/heads/main.zip), unzip it, then double-click `dist/index.html`. No installation or sign-in is needed. |
| **Python** | Download and unzip the project, then follow [Run it with Python](#run-it-with-python). |

### Make it your own

1. **Set up your study.** Choose the currency, the year your prices are based on, the number of years to include, and the discount rate. Set the unit of service you want to measure, such as a cubic metre of water delivered.
2. **Enter your costs.** In Excel, edit **Assumptions** and replace the example rows on **Cost Lines**. In the browser, choose **New scenario** and add your own **Cost items**. For each item, enter the quantity, unit price, year or repeat schedule, and where the number came from.
3. **Read the result.** Open **Summary** in Excel or **Overview** in the browser. Review the total at the start of the study, the equivalent cost per year, and the cost per unit of service. Check the annual breakdown to see when each cost occurs.

## Bring in openLCA or SimaPro results

1. In **openLCA**, export the calculation results to Excel. Turn on **Include Cost Calculation** when your model contains cost data and you want to export those costs.
2. In **SimaPro**, copy the calculation results table into Excel. In SimaPro Cloud, use the results export where available.
3. Keep the table you need, with one header row. In the browser, save that table as CSV, then choose **Import data**, select your source, and check the preview before adding the rows. In Excel, use **Import Guide** and enter the checked rows on **Cost Lines**. Python reads CSV or a selected `.xlsx` sheet.

Use the same currency and price year for every cost. A result in kilograms of CO₂e needs a documented price per kilogram before it can count as money. The tool shows these environmental costs separately and lets you choose whether to include them. If you enter the individual contributions, leave out their total to avoid counting the same cost twice.

## Run it with Python

With Python 3.10 or later, open a terminal in the extracted folder and run this command.

```bash
python3 cyclecost.py run examples/pump.json --out results
```

On Windows, use `py` in place of `python3`. Open `results/summary.json` for the totals, `annual.csv` for each year's cash flow, and `ledger.csv` to trace each cost. See [Python import instructions](METHODS.md#map-tables-with-python) for CSV and Excel imports.

## Check the example

The 10-year pump example should show **€36,886.23** in financial life cycle cost. Including the illustrative environmental costs brings it to **€38,589.51**. All example prices are illustrative. [Read the calculation methods and sources](METHODS.md).

Prepared for **Hassan Iftikhar**.
