const assert=require('node:assert/strict'),vm=require('node:vm'),{functions}=require('../source.cjs');
(async()=>{
let opened=[],alerts=[],answers=[],orders=[];
const expiry={value:'2020-01-01',focus(){}},status={value:'Expired'};
const c={Date,today:()=> '2026-12-10',document:{querySelector:s=>s.includes('expires_on')?expiry:status},currentRows:[{quote_no:'Q1',status:'Expired',expires_on:'2020-01-01',customer_name:'Customer',scope_of_work:'Repair'}],alert:m=>alerts.push(m),confirm:()=>answers.shift(),getAll:async()=>orders,activeWorkOrdersForRepairQuote:()=>[],renderRepairsView:async()=>{},openNewWorkOrderModal:r=>opened.push(r)};
vm.createContext(c);vm.runInContext(functions(['equipmentRepairQuoteEffectiveStatus','dateAfterDays','reactivateEquipmentRepairQuoteForm','convertEquipmentRepairQuote']),c);
c.reactivateEquipmentRepairQuoteForm();assert.equal(expiry.value,'2027-01-09');assert.equal(status.value,'Pending');
answers=[false];await c.convertEquipmentRepairQuote('Q1');assert.equal(opened.length,0);
answers=[true,true];await c.convertEquipmentRepairQuote('Q1');assert.equal(opened.length,1);assert.equal(opened[0].sourceRepairQuoteNo,'Q1');assert.equal(c.currentRows[0].status,'Expired','Opening conversion must not mutate original quote');
orders=[{source_repair_quote_no:'Q1',wo_no:'W1'}];answers=[true];await c.convertEquipmentRepairQuote('Q1');assert.equal(opened.length,1);assert.match(alerts.at(-1),/already has work order W1/);
c.currentRows[0].work_order_no='W1';await c.convertEquipmentRepairQuote('Q1');assert.equal(opened.length,1);
console.log('Expired quotes: renewal, cancellation, direct conversion and duplicate guard passed');
})().catch(e=>{console.error(e);process.exitCode=1});
