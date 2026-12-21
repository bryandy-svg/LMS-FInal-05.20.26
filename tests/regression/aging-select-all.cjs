const assert = require('node:assert/strict');
const vm = require('node:vm');
const { functions } = require('../source.cjs');
const all = { checked: false, disabled: false, indeterminate: false };
const rows = ['Customer A', 'Customer B', 'Customer C'].map(name => ({ hidden: false, style: {}, children: [{textContent:''},{textContent:name}], querySelector:()=>null }));
const boxes = rows.map(row => ({ checked:false, disabled:false, closest:()=>row }));
const input = { dataset:{col:'1'}, value:'', closest:()=>table };
const table = {
 querySelector(selector) { return selector === '[data-aging-select-all]' ? all : selector === 'tbody' ? { querySelectorAll:()=>rows } : null; },
 querySelectorAll(selector) {
  if (selector === '.column-filter') return [input];
  if (selector === '.column-sort') return [];
  return boxes;
 },
 closest:selector=>selector === ".trucking-ticket-multifilter" ? null : {}
};
const ctx = vm.createContext({
 esc:x=>String(x??''), money:x=>String(x), agingCell:()=>'',
 document:{activeElement:null}, selectedExcelFilterValues:()=>[], excelFilterValue:x=>x,
 updateTableState:()=>{},updateExcelFilterButtonStates:()=>{},rememberTransientTableState:()=>{}
});
vm.runInContext(functions(['agingCfg','agingTableHtml','visibleAgingChecks','syncAgingSelectAll','bindAgingSelectAll','applyColumnFilters','enhanceExcelHeaderFilters']),ctx);
assert.match(ctx.agingTableHtml([], 'detail'), /<thead>[\s\S]*data-aging-select-all/);
assert.doesNotMatch(ctx.agingTableHtml([], 'summary'), /data-aging-select-all/);
const root={querySelector:()=>table};ctx.bindAgingSelectAll(root);
all.checked=true;all.onchange();assert.ok(boxes.every(b=>b.checked));
boxes[0].checked=false;boxes[0].onchange();assert.equal(all.indeterminate,true);
input.value='Customer A';ctx.applyColumnFilters({target:input});
assert.equal(all.checked,false);assert.equal(all.indeterminate,false);
all.checked=true;all.onchange();assert.equal(boxes[0].checked,true);
all.checked=false;all.onchange();assert.deepEqual(boxes.map(b=>b.checked),[false,true,true]);
input.value='no matches';ctx.applyColumnFilters({target:input});assert.equal(all.disabled,true);assert.equal(all.checked,false);
input.value='';ctx.applyColumnFilters({target:input});assert.equal(all.disabled,false);assert.equal(all.indeterminate,true);
boxes[2].disabled=true;all.checked=false;all.onchange();assert.deepEqual(boxes.map(b=>b.checked),[false,false,true]);
// Rebinding after a table render must restore the handler and state.
ctx.bindAgingSelectAll(root);assert.equal(all.indeterminate,false);
// Shared header enhancement must never replace a selection checkbox with a filter button.
let overwritten=false;
const header={querySelector:selector=>selector==='input[type="checkbox"]'?all:null,set innerHTML(value){overwritten=true;}};
ctx.document.querySelectorAll=()=>[{querySelectorAll:selector=>selector==='.column-filter'?[{dataset:{col:'0'}}]:[header]}];
ctx.enhanceExcelHeaderFilters();assert.equal(overwritten,false);
console.log('PASS aging select all: header, filter changes, partial/empty state, disabled/hidden rows, rebind, header enhancement');

{
  vm.runInContext(functions(['agingInvoiceDetails','agingInvoiceInRange']),ctx);
  const invoices = [{id:1,source_ref:'W1'}, {id:2,source_ref:'SO-2'}, {id:3,customer_po:'P3'}];
  const info = ctx.agingInvoiceDetails({invoices, workOrders:[{id:9,wo_no:'W1',customer_po:'P1',description:'Repair'}],
    issues:[{wo_id:9,issue:'Leak'},{wo_id:9,issue:'Leak'}],orders:[{order_no:'SO-2',customer_po:'P2'}],
    invoiceLines:[{invoice_id:2,description:'Filter'}]});
  assert.equal(info.get(1).description_issue,'Repair; Leak');
  assert.equal(info.get(2).description_issue,'Filter');
  for (const id of [1,2,3]) assert.equal(info.get(id).customer_po,'P'+id);
  const inRange = (invoice_date,from='2026-11-01',to='2026-12-31') => ctx.agingInvoiceInRange({invoice_date},from,to);
  assert(inRange('2026-11-01') && inRange('2026-12-31'));
  assert(!inRange('2026-10-31') && !inRange('2027-01-01') && !inRange(''));
  assert(inRange('2026-10-31','') && inRange('2027-01-01',undefined,''));
  assert.match(ctx.agingTableHtml([], 'detail'), /Customer PO.*Description \/ Issue/);
  assert.doesNotMatch(ctx.agingTableHtml([], 'detail','ap'), /Customer PO/);
}

{
  const controls = {agingSearch:{value:''}, agingType:{value:'ar'}, agingMode:{value:'summary'}, agingNotice:{}, agingAsOf:{value:'2026-12-31'}};
  const drill = vm.createContext({$:id=>controls[id],productMeta:{aging:{}},agingSummarySearchBeforeDrill:'',
    parseFlexibleDate:x=>x, agingNoticeText:()=>'',renderFilteredAging:()=>{},
    agingRows:()=>[{name:'A',days30:20},{name:'A',current:5},{name:'B',days30:10}]});
  vm.runInContext(functions(['agingCfg','drillIntoAgingName','applyAgingFilters']),drill);
  drill.drillIntoAgingName('A','days30');
  drill.applyAgingFilters();
  assert.equal(drill.currentRows.length,1);
  assert.equal(drill.currentRows[0].days30,20);
}
