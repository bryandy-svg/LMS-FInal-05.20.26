const vm=require('vm'),assert=require('assert/strict'),{functions,source}=require('../source.cjs');
const rows=[{id:1,qty:3,status:'Active'},{id:2,qty:0,status:'Active'},{id:3,qty:4,status:'Inactive'},{id:4,qty:0,status:'Inactive'},{id:5,qty:-2,status:null}];
const inputs={productIncludeZero:{checked:false},productIncludeInactive:{checked:false}};
let requests=[],keys=[];
const c={currentRows:rows,$:id=>inputs[id],getViewData:async(key,fn)=>{keys.push(key);return fn({});},pacedReadPage:fn=>fn({}),supabase:{from:table=>{
  assert.equal(table,'products');let zero=true,inactive=true,offset=0;const q={select(){return q},order(){return q},neq(k,v){assert.equal(k,'qty');assert.equal(v,0);zero=false;return q},or(v){assert(v.includes('status.is.null'));assert(v.includes('discontinued'));inactive=false;return q},range(a,b){offset=a;requests.push([a,b]);return q},abortSignal(){return Promise.resolve({data:rows.filter(r=>(zero||r.qty!==0)&&(inactive||c.isSelectableProduct(r))).slice(offset,offset+2)})}};return q}}};
vm.createContext(c);vm.runInContext(functions(['loadProductScope','isSelectableProduct','filteredProductRows']),c);
(async()=>{
 for(const zero of [false,true])for(const inactive of [false,true]){
   requests=[];const actual=await c.loadProductScope({zero,inactive});
   const expected=rows.filter(r=>(zero||r.qty!==0)&&(inactive||c.isSelectableProduct(r)));
   assert.deepEqual(Array.from(actual,r=>r.id),expected.map(r=>r.id));
   assert.equal(requests.at(-1)[0],expected.length,'Read until empty even if server caps page size');
   inputs.productIncludeZero.checked=zero;inputs.productIncludeInactive.checked=inactive;
   assert.deepEqual(Array.from(c.filteredProductRows(),r=>r.id),expected.map(r=>r.id));
 }
 assert.equal(new Set(keys).size,4,'Separate caches for each scope');
 const render=functions(['renderProductsView']);assert(!render.includes('getViewRows("products"),'),'Default page does not request every product');
 assert(source.includes('products: productMeta.products || []'),'Scoped list must not replace full picker cache');
 console.log('PASS: balance/inactive scopes, negative and null-status balances, capped pagination, and separate caches.');
})().catch(e=>{console.error(e);process.exitCode=1;});
