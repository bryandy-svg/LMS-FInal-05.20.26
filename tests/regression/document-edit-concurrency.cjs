const assert=require('node:assert/strict'), vm=require('node:vm'), {functions}=require('../source.cjs');
(async()=>{
 let revision=3, active=null, writes=0, conflicts=[], alerts=[]; const first={};const body={firstElementChild:first,inert:false,contains:x=>x===first};const buttons=Object.fromEntries(['modalSave','modalCancel','modalClose'].map(k=>[k,{disabled:false}]));
 const ctx={editing:{id:'doc'},documentEditorSnapshot:{table:'work_orders',id:'doc',revision:3},documentEditorSavePending:false,crypto:require('node:crypto').webcrypto,$:id=>id==='modalBody'?body:buttons[id],setInterval:()=>1,clearInterval:()=>{},alert:x=>alerts.push(x),showDocumentEditConflict:x=>conflicts.push(x),supabase:{rpc:async(_name,p)=>{
 if(p.p_action==='read')return {data:{record:{id:'doc',notes:'latest',_parts:[]},revision}};
 if(p.p_action==='begin'){if(active||p.p_revision!==revision)return {error:{message:'Record changed'}};active=p.p_token;return {data:{revision}};}
 if(p.p_action==='end'){assert.equal(p.p_token,active);active=null;return {data:{revision}};}
 return {data:{revision}};
 }}};vm.createContext(ctx);vm.runInContext(functions(['sortDocumentPartRows','readVersionedDocument','runVersionedDocumentSave','versionedDocumentOpener']),ctx);
 const firstSnapshot=ctx.documentEditorSnapshot;
 assert.equal(await ctx.runVersionedDocumentSave('work_orders',async()=>{assert.equal(body.inert,true);assert.ok(ctx.__lmsDocumentEditToken);writes++;revision++;return 'saved';}),'saved');assert.equal(firstSnapshot.revision,4);assert.equal(active,null);assert.equal(body.inert,false);assert.equal(ctx.__lmsDocumentEditToken,null);
 ctx.documentEditorSnapshot={table:'work_orders',id:'doc',revision:3};await ctx.runVersionedDocumentSave('work_orders',async()=>writes++);assert.equal(writes,1);assert.equal(conflicts.length,1);assert.equal(ctx.editing.id,'doc');assert.equal(body.inert,false);assert.equal(buttons.modalSave.disabled,false);
 ctx.documentEditorSnapshot={table:'work_orders',id:'doc',revision:4};await ctx.runVersionedDocumentSave('work_orders',async()=>{throw Error('network interrupted')});assert.equal(active,null);assert.equal(ctx.documentEditorSavePending,false);assert.match(alerts.at(-1),/network interrupted/);
 let release;const held=ctx.runVersionedDocumentSave('work_orders',()=>new Promise(r=>release=r));await new Promise(r=>setImmediate(r));assert.equal(await ctx.runVersionedDocumentSave('work_orders',()=>writes++),null);release('done');await held;
 ctx.documentEditorSnapshot=null;await ctx.runVersionedDocumentSave('work_orders',()=>writes++);assert.equal(writes,1);
 const open=ctx.versionedDocumentOpener('work_orders',row=>{ctx.editing=row;return row});const row=await open({id:'doc',notes:'stale'});assert.equal(row.notes,'latest');assert.equal(ctx.documentEditorSnapshot.revision,4);
 await ctx.runVersionedDocumentSave('work_orders',async()=>{body.firstElementChild={};body.contains=()=>false;ctx.editing={id:'receipt-form'};});assert.equal(buttons.modalClose.disabled,false,'PO save opening another form must restore shared X');assert.equal(buttons.modalCancel.disabled,false);body.firstElementChild=first;
 ctx.editing=null;await ctx.runVersionedDocumentSave('work_orders',()=>writes++);assert.equal(writes,2);
 let sent=[],invalidations=0; const transport={requestPortalRestricted:()=>false,SUPABASE_URL:'https://db',Headers,viewWritesInProgress:0,__lmsDocumentEditToken:'lease',invalidateChangedTable:()=>invalidations++,notifyCommittedDatabaseWrite:()=>{},fetch:async(url,init)=>{sent.push({url,init});return {ok:true}}};vm.createContext(transport);vm.runInContext(functions(['sortDocumentPartRows','appDatabaseFetch']),transport);
 await transport.appDatabaseFetch('https://db/rest/v1/work_orders',{method:'PATCH',headers:{Authorization:'Bearer test'}});assert.equal(sent[0].init.headers.get('x-lms-edit-token'),'lease');assert.equal(sent[0].init.headers.get('Authorization'),'Bearer test');
 await transport.appDatabaseFetch('https://other/rest/v1/test',{method:'POST'});assert.equal(sent[1].init.headers,undefined);
 const before=invalidations;await transport.appDatabaseFetch('https://db/rest/v1/rpc/document_edit',{method:'POST'});assert.equal(invalidations,before,'Snapshot and lease RPCs must not invalidate business-data caches');
 transport.__lmsDocumentEditFailure='Lease lost';await assert.rejects(()=>transport.appDatabaseFetch('https://db/rest/v1/work_orders',{method:'PATCH'}),/Lease lost/);
 console.log('Document save guard: first save, stale rejection, retained form, cleanup, double-click prevention, fresh snapshot and new records passed');
})().catch(e=>{console.error(e);process.exitCode=1});
