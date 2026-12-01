globalThis.CycleCostDemo = {
  project: 'Industrial pump system', perspective: 'Asset owner',
  functional_unit: 'm³ of water delivered', functional_units: 100000,
  currency: 'EUR', base_year: 2026, horizon: 10, rate_basis: 'real',
  discount_rate: 0.04, inflation: 0.02, include_externalities: false,
  items: [
    {id:'P01', label:'Pump and installation', stage:'Acquisition', layer:'financial', direction:'cost', quantity:1, unit:'system', unit_cost:18000, start_year:0, end_year:0, interval:1, real_escalation:0, source:'Illustrative capital estimate'},
    {id:'P02', label:'Electricity', stage:'Operation', layer:'financial', direction:'cost', quantity:8000, unit:'kWh', unit_cost:0.20, start_year:1, end_year:10, interval:1, real_escalation:0.01, source:'Illustrative annual use and tariff'},
    {id:'P03', label:'Routine service', stage:'Maintenance', layer:'financial', direction:'cost', quantity:1, unit:'service', unit_cost:450, start_year:1, end_year:10, interval:1, real_escalation:0, source:'Illustrative service budget'},
    {id:'P04', label:'Overhaul', stage:'Maintenance', layer:'financial', direction:'cost', quantity:1, unit:'overhaul', unit_cost:2400, start_year:5, end_year:5, interval:1, real_escalation:0, source:'Illustrative year-five overhaul'},
    {id:'P05', label:'Decommissioning', stage:'End of life', layer:'financial', direction:'cost', quantity:1, unit:'job', unit_cost:900, start_year:10, end_year:10, interval:1, real_escalation:0, source:'Illustrative disposal estimate'},
    {id:'P06', label:'Salvage proceeds', stage:'Residual value', layer:'financial', direction:'benefit', quantity:1, unit:'system', unit_cost:1500, start_year:10, end_year:10, interval:1, real_escalation:0, source:'Illustrative resale estimate'},
    {id:'P07', label:'Electricity climate damages', stage:'Operation', layer:'environmental', direction:'cost', quantity:2100, unit:'kg CO₂e', unit_cost:0.10, start_year:1, end_year:10, interval:1, real_escalation:0, source:'Illustrative climate quantity and valuation factor'}
  ]
};
if (typeof module !== 'undefined') module.exports = globalThis.CycleCostDemo;
