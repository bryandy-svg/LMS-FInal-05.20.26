const assert=require('node:assert/strict'),vm=require('node:vm');const {functions}=require('../source.cjs');
const c=vm.createContext({receiptInvoiceGroups:p=>p.groups,poTotal:()=>1873.95,poReceivedTotal:p=>(p._receipts||[]).reduce((s,r)=>s+r.amount,0),poApSummary:p=>({invoice_no:p._receipts[0].invoice,invoice_amount:p._receipts[0].amount,match:'Matched',payment:'Ready to Pay'}),isBeginningBalanceApRecord:()=>false,isLandedCostPayable:()=>false,roundCurrency:n=>Math.round(Number(n)*100)/100,uniqueTextList:a=>[...new Set(a)],activeReceipts:p=>p._receipts||[],checkRunUsesPrintedCheck:()=>false,poSupportDetails:()=>({})});
vm.runInContext(functions(['accountsPayableRows','checkRunEligiblePayables','assignedCheckRunDocumentKeys','normalizeCheckRunDocumentKey','splitCheckRunDocumentValues','parseCheckRunNotes','checkRunPaymentForApRow']),c);
const vendor='HYSTER-YALE ASIA PACIFIC';const old='91277694',fresh='91281397';
const data={pos:[{id:'po',po_no:'PO-7104',vendor,payment_status:'Paid',groups:[{key:old,rows:[{invoice:old,amount:300.19}]},{key:fresh,rows:[{invoice:fresh,amount:1573.76}]}]}],allGl:[old,fresh].map(invoice_no=>({reference:'PO-7104',invoice_no,source:'Purchase Order',account:'Accounts Payable',credit:1,status:'Posted'})),checkRuns:[{check_run_no:'CHK-1098',reference:'PO-7104',invoice_no:old,vendor,status:'Printed'}]};
let rows=c.accountsPayableRows(data);assert.equal(rows.find(r=>r.invoice_no===old).balance,0);assert.equal(rows.find(r=>r.invoice_no===fresh).balance,1573.76);assert.deepEqual(Array.from(c.checkRunEligiblePayables(data),r=>r.invoice_no),[fresh]);
data.checkRuns.push({reference:'PO-7104',invoice_no:fresh,vendor,status:'For Printing'});assert.equal(c.checkRunEligiblePayables(data).length,0);assert.equal(c.accountsPayableRows(data).find(r=>r.invoice_no===fresh).balance,1573.76);
data.checkRuns[1].status='Void';assert.equal(c.checkRunEligiblePayables(data).length,1);
data.checkRuns[1].status='Printed';assert.equal(c.checkRunEligiblePayables(data).length,0);assert.equal(c.accountsPayableRows(data).find(r=>r.invoice_no===fresh).balance,0);
data.checkRuns[1].vendor='Another vendor';assert.equal(c.checkRunEligiblePayables(data).length,1);
data.allGl.push({reference:'PO-7104',invoice_no:old,source:'AP Write-Off',account:'Accounts Payable',debit:10,status:'Posted'});assert.equal(c.accountsPayableRows(data).find(r=>r.invoice_no===fresh).balance,1573.76);
data.allGl.push({reference:'PO-7104',invoice_no:fresh,source:'AP Write-Off',account:'Accounts Payable',debit:10,status:'Posted'});assert.equal(c.accountsPayableRows(data).find(r=>r.invoice_no===fresh).balance,1563.76);
console.log('PASS invoice-specific balance, assignment, settlement, void, vendor and write-off isolation');
vm.runInContext(functions(['checkRunPayableSelectionKey']),c);
assert.notEqual(c.checkRunPayableSelectionKey({vendor,po_no:'PO-7104',invoice_no:old}),c.checkRunPayableSelectionKey({vendor,po_no:'PO-7104',invoice_no:fresh}),'Invoices on same PO have independent checkboxes');
const {source}=require('../source.cjs');assert.equal((source.match(/CSS.escape\(checkRunPayableSelectionKey\(row\)\)/g)||[]).length,2,'Both single and grouped check runs read invoice-specific checkboxes');

{
  const ctx = Object.fromEntries('esc badge formatDisplayDate money poPartsSubtotal poFreight poTotal poReceivedTotal purchaseOrderWaybillNumbers'.split(' ').map(k=>[k,()=> '']));
  require('node:vm').runInNewContext(require('../source.cjs').functions('purchaseOrderRowHtml isPendingLandedCostPurchaseOrder hasPaidPartialReceipt isClosedPurchaseOrder isBlanketPurchaseOrder isLandedCostPayable linkedLandedSourcePoNos poReceiptStatus activeReceipts isReversedGoodsReceipt purchaseOrderLineReceiptKey purchaseOrderReceiptKey normalizedPurchaseLink purchaseOrderPurpose isCustomerPurchaseOrder'.split(' ')),ctx);
  const check=require('node:assert/strict');
  const po={po_no:'PO-7104',payment_status:'Paid',status:'Partially Received',match_status:'Matched',_lines:[{sku:'A',qty:3},{sku:'B',qty:1}],_receipts:[{sku:'A',received_qty:3}]};
  const html=ctx.purchaseOrderRowHtml(po);
  check.match(html,/data-po-gr=/);
  check.match(html,/data-po-edit=/);
  check.doesNotMatch(html,/data-po-(pay|close|match)=/);
  for(const patch of [{status:'Closed PO'},{status:'Cancelled'},{status:'Void'},{status:'Reversed'},{po_type:'Blanket'},{_receipts:[...po._receipts,{sku:'B',received_qty:1}]}]){
    check.doesNotMatch(ctx.purchaseOrderRowHtml({...po,...patch}),/data-po-(gr|edit)=/);
  }
}
