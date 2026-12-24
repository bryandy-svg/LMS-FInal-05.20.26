const assert=require('node:assert/strict'),vm=require('node:vm'),{functions}=require('../source.cjs');
(async()=>{
 const calls=[];const ctx={getViewData:(_,fn)=>fn({}),supabase:{from:table=>{let offset; const q={select:()=>q,ilike:(column,pattern)=>{calls.push({table,column,pattern});return q},order:()=>q,range:n=>{offset=n;return q},abortSignal:async()=>({data:Array.from({length:offset?1:500},(_,i)=>({id:offset+i}))})};return q}}};vm.createContext(ctx);vm.runInContext(functions(['equipmentHistoryAssetRows']),ctx);assert.equal((await ctx.equipmentHistoryAssetRows('work_orders','asset_tag','OC_%')).length,501);assert.equal(calls[0].pattern,'%OC\\_\\%%');
 const requests=[];Object.assign(ctx,{equipmentHistoryAssetRows:async(table,col)=>table==='work_orders'?[{id:1,asset_tag:' oc-1036 '},{id:2,asset_tag:'OC-10360'}]:table==='trucking_request_lines'?[{request_no:'R1',asset_tag:'OC-1036'},{request_no:'R2',asset_tag:'LMS-1'}]:[{id:3,asset_tag:'OC-1036'}],getAll:async(table,opts)=>{assert.equal(table,'equipment_requests');assert(!opts.columns.includes('signature'));return [{asset_items:[{asset_tag:'OC-1036'}]},{asset_tag:'LMS-1'}]},salesDeliveryRows:async(table,col,ids)=>{requests.push({table,ids});return []}});vm.runInContext(functions(['fleetReportAssetTagsFromRequest','loadEquipmentHistory']),ctx);const result=await ctx.loadEquipmentHistory('OC-1036');assert.equal(result.workOrders.length,1);assert.equal(result.equipmentRequests.length,1);assert.equal(result.fuelLogs.length,1);assert.equal(result.truckingRequestLines.length,1);for(const r of requests)assert.equal(JSON.stringify(r.ids),JSON.stringify(r.table==='trucking_requests'?['R1']:[1]));
 console.log('Scoped history, pagination, wildcard escaping and shared outside/fleet matching passed');
})().catch(e=>{console.error(e);process.exit(1)});

{
  const c = vm.createContext({today:()=>'2026-12-24', esc:String,formatDisplayDate:String,money:String,
    truckingSimpleTable:rows=>JSON.stringify(rows)});
  vm.runInContext(functions(['fleetStayCost','fleetStayRows','fleetReportPreviousDate','fleetReportDate','buildFleetLocationIntervals','filteredFleetReportData','fleetReportTable','fleetEquipmentReportMarkup','fleetExportRows']),c);
  const rate={asset_id:'1',monthly_rate:1000,weekly_rate:300,daily_rate:50};
  assert.equal(c.fleetStayCost('2026-11-01','2026-12-17',rate).internal_cost,1750);
  assert.equal(c.fleetStayCost('2024-02-01','2024-02-29',rate).internal_cost,1000);
  assert.equal(c.fleetStayCost('2026-12-01','2026-12-01',rate).internal_cost,50);
  assert.equal(c.fleetStayCost('2026-12-01','2026-12-01').internal_cost,null);
  const assets=[{asset_tag:'A',id:'1',location:'B'}];
  const events=['2026-11-01','2026-11-10','2026-12-18','2026-12-18'].map((event_date,i)=>({asset_tag:'A',location:['A','A','C','B'][i],source:'Fleet Location',event_date}));
  const intervals=c.buildFleetLocationIntervals(events,assets);
  assert.equal(intervals.length,2);
  c.productMeta={fleetReportData:{assets,events,intervals,rates:[rate]}};
  const report=c.filteredFleetReportData({location:'A',sections:['location_history']});
  assert.equal(report.intervals[0].internal_cost,1750);
  assert.equal(report.activity[0].internal_cost,1750);
  assert.equal(c.fleetExportRows(report).length,1);
  assert.doesNotMatch(c.fleetEquipmentReportMarkup(report,true),/Equipment Activity Summary/);
  const clipped=c.filteredFleetReportData({from:'2026-12-11',to:'2026-12-17',sections:['activity_summary']});
  assert.equal(clipped.activity[0].internal_cost,300);
  assert.doesNotMatch(c.fleetEquipmentReportMarkup(clipped),/Equipment Location History/);
}
