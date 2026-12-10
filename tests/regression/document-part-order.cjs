const assert = require('node:assert/strict');
const vm = require('node:vm');
const { functions } = require('../source.cjs');
(async () => {
  const rows = [
    {id:'a',sku:'SAME',entry_order:102},
    {id:'z',sku:'SAME',entry_order:100},
    {id:'b',sku:'OTHER',entry_order:101},
    {id:'legacy-z'}, {id:'legacy-a',entry_order:null}
  ];
  const ctx = {supabase:{rpc:async()=>({data:{record:{_lines:rows,_parts:rows},revision:7}})}};
  vm.createContext(ctx);
  vm.runInContext(functions(['sortDocumentPartRows','readVersionedDocument']),ctx);
  const expected=['legacy-a','legacy-z','z','b','a'];
  for (const [table,childTable,key] of [
    ['purchase_orders','purchase_order_lines','_lines'],
    ['sales_orders','sales_order_lines','_lines'],
    ['work_orders','work_order_parts','_parts']
  ]) {
    assert.deepEqual(Array.from(ctx.sortDocumentPartRows(rows,childTable),x=>x.id),expected);
    const opened=await ctx.readVersionedDocument(table,{id:'document'});
    assert.deepEqual(Array.from(opened.row[key],x=>x.id),expected);
    assert.equal(opened.revision,7);
    const updated=rows.map(x=>({...x,qty:8,status:'Accepted'}));
    assert.deepEqual(Array.from(ctx.sortDocumentPartRows(updated,childTable),x=>x.id),expected);
  }
  assert.deepEqual(rows.map(x=>x.id),['a','z','b','legacy-z','legacy-a'],'Must not mutate cached arrays');
  assert.equal(ctx.sortDocumentPartRows(rows,'products'),rows,'Unrelated modules keep their existing order');
  console.log('Part entry order: PO/SO/WO reloads, duplicate SKUs, legacy rows, updates and cache immutability passed');
})().catch(e=>{console.error(e);process.exitCode=1});
