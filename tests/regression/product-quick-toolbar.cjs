const vm=require('vm'),assert=require('assert/strict'),{functions}=require('../source.cjs');
const elements=new Map(),reads=[],calls=[];
const element=id=>{if(!elements.has(id))elements.set(id,{disabled:true,click:()=>calls.push(id)});return elements.get(id);};
const host={isConnected:true,querySelector:s=>element(s.slice(1))};
const c={$:element,currentView:'products',productMeta:{},getViewRows:async table=>{reads.push(table);return [{name:table}];},alert:message=>{throw Error(message);}};
for(const name of ['openProductModal','quickCreateMaster','openCreateMotherPartModal','downloadProductImportTemplate','downloadProductQtyCostUpdateTemplate','importProductTemplateFile','importProductQtyCostUpdateFile'])c[name]=()=>calls.push(name);
vm.createContext(c);vm.runInContext(functions(['ensureProductToolMetadata','installProductQuickToolbar']),c);c.installProductQuickToolbar(host);
(async()=>{
  assert.equal(reads.length,0);
  await element('productTemplateBtn').onclick();assert.equal(reads.length,0);
  await element('addProductBtn').onclick();assert.deepEqual(reads.sort(),['categories','units','vendors','warehouses']);assert(calls.includes('openProductModal'));
  assert.equal(element('addProductBtn').disabled,false);
  await element('productUploadBtn').onclick();assert(calls.includes('productFileImport'));
  host.isConnected=false;const before=calls.length;await element('addProductBtn').onclick();assert.equal(calls.length,before,'Do not open a modal after leaving Products');
  console.log('PASS: final-layout tools work during loading; metadata is on demand and stale navigation is ignored.');
})().catch(e=>{console.error(e);process.exitCode=1;});
