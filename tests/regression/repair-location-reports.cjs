const assert=require('node:assert/strict'),vm=require('node:vm');const {source}=require('../source.cjs');
const start=source.indexOf('async function renderRepairReportView');const body=source.slice(start);const group=body.slice(body.indexOf('  const group ='),body.indexOf('  const table ='));const render=body.slice(body.indexOf('  const locationReport ='),body.indexOf('  const preferenceKey ='));const tables=[];
const c=vm.createContext({esc:v=>String(v),isBryanOwner:()=>false,formats:{},managementReportTotalFooter:()=>[],truckingSimpleTable:(rows,columns,options)=>{tables.push({rows,columns,options});return 'table';}});vm.runInContext(group+render+'\nthis.renderLocation=locationReport;',c);
const base={is_open:true,labor_hours:2,parts_cost:10,labor_cost:20,operational_cost:30,income:50,profit:20,turnaround_days:null};const rows=[{...base,wo_no:'W1',jobsite:'Job A',actual_location:'Yard'},{...base,wo_no:'W2',jobsite:'Job B',actual_location:'Yard'},{...base,wo_no:'W3',jobsite:'Job A',actual_location:''}];
c.renderLocation('Report by Jobsite',rows,'jobsite','Jobsite');assert.equal(tables[0].rows.length,2);assert.equal(tables[0].rows.find(r=>r.label==='Job A').work_orders,2);assert.equal(tables[0].rows.reduce((n,r)=>n+r.income,0),150);
tables.length=0;c.renderLocation('Report by Actual Location',rows,'actual_location','Actual Location');assert.equal(tables[0].rows.find(r=>r.label==='Yard').work_orders,2);assert.equal(tables[0].rows.find(r=>r.label==='Unspecified').work_orders,1);assert.equal(tables[1].options.groupBy(rows[2]),'Unspecified');assert(tables[1].columns.includes('jobsite'));assert(tables[1].columns.includes('actual_location'));
assert.match(body,/actual_location: wo.actual_location/);assert.match(body,/locationReport\("Report by Actual Location", reportRows/);assert.match(body,/value="jobsite">Report by Jobsite/);console.log('PASS separate jobsite and actual location grouping, missing locations and summary totals');
{
  const helpers = {formatDisplayDate:x=>x};
  require('node:vm').runInNewContext(require('../source.cjs').functions(['repairPartsEta','waitingPartsDates','repairPartsOrders','poReceivedQuantityByLine','purchaseOrderReceiptKey','purchaseOrderLineReceiptKey','normalizedPurchaseLink','activeReceipts','isReversedGoodsReceipt']),helpers);
  const check=require('node:assert/strict');
  const po={id:1,po_no:'PO-1',status:'Partially Received',po_date:'2026-12-28',backorder_days:7};
  const wo={wo_no:'W1',status:'Waiting Parts'};
  const pending=helpers.repairPartsOrders([po,{...po,id:2,po_no:'PO-2',backorder_days:null}], [{po_id:1,sku:'A',qty:2,wo_no:'W1'},{po_id:1,sku:'B',qty:1,wo_no:'W2'},{po_id:2,sku:'C',qty:1,wo_no:'W1'}],[{po_id:1,sku:'A',received_qty:1},{po_id:1,sku:'B',received_qty:1}]);
  check.equal(helpers.waitingPartsDates(wo,pending).parts_eta,'PO-1 2027-01-04 · PO-2 Pending');
  check.equal(pending.has('W2'),false);
  check.equal(helpers.waitingPartsDates({...wo,status:'Open'},pending).parts_eta,undefined);
  check.equal(helpers.repairPartsEta({...po,backorder_days:0}),po.po_date);
  check.equal(helpers.repairPartsEta({expected_date:'2026-12-30'}),'2026-12-30');
}

{
  const describe = require('node:vm').runInNewContext('(' + require('../source.cjs').functions(['repairReportDescription']) + ')');
  const check = require('node:assert/strict');
  check.equal(describe({description:'SYK11015AT5W01707'}, [{issue:'Install Teeth'}]), 'Install Teeth');
  for (const issue of ['Low Power','Limp Mode']) check.equal(describe({description:null}, [{issue}]), issue);
  check.equal(describe({description:'Original'}, [{issue:'  '}]), 'Original');
  check.equal(describe({}, [{issue:'Leak'}, {issue:' Leak '}, {issue:'Low Power'}]), 'Leak; Low Power');
}
