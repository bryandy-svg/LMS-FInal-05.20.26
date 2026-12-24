const assert=require('node:assert/strict'),vm=require('node:vm'),{functions}=require('../source.cjs');
(async()=>{
 const calls=[];const ctx={getViewData:(_,fn)=>fn({}),supabase:{from:table=>{let offset; const q={select:()=>q,ilike:(column,pattern)=>{calls.push({table,column,pattern});return q},order:()=>q,range:n=>{offset=n;return q},abortSignal:async()=>({data:Array.from({length:offset?1:500},(_,i)=>({id:offset+i}))})};return q}}};vm.createContext(ctx);vm.runInContext(functions(['equipmentHistoryAssetRows']),ctx);assert.equal((await ctx.equipmentHistoryAssetRows('work_orders','asset_tag','OC_%')).length,501);assert.equal(calls[0].pattern,'%OC\\_\\%%');
 const requests=[];Object.assign(ctx,{equipmentHistoryAssetRows:async(table,col)=>table==='work_orders'?[{id:1,asset_tag:' oc-1036 '},{id:2,asset_tag:'OC-10360'}]:table==='trucking_request_lines'?[{request_no:'R1',asset_tag:'OC-1036'},{request_no:'R2',asset_tag:'LMS-1'}]:[{id:3,asset_tag:'OC-1036'}],getAll:async(table,opts)=>{assert.equal(table,'equipment_requests');assert(!opts.columns.includes('signature'));return [{asset_items:[{asset_tag:'OC-1036'}]},{asset_tag:'LMS-1'}]},salesDeliveryRows:async(table,col,ids)=>{requests.push({table,ids});return []}});vm.runInContext(functions(['fleetReportAssetTagsFromRequest','loadEquipmentHistory']),ctx);const result=await ctx.loadEquipmentHistory('OC-1036');assert.equal(result.workOrders.length,1);assert.equal(result.equipmentRequests.length,1);assert.equal(result.fuelLogs.length,1);assert.equal(result.truckingRequestLines.length,1);for(const r of requests)assert.equal(JSON.stringify(r.ids),JSON.stringify(r.table==='trucking_requests'?['R1']:[1]));
 console.log('Scoped history, pagination, wildcard escaping and shared outside/fleet matching passed');
})().catch(e=>{console.error(e);process.exit(1)});

{
  const c = vm.createContext({today:()=>'2026-12-24', esc:String,formatDisplayDate:String,money:String,
    truckingSimpleTable:rows=>JSON.stringify(rows)});
  vm.runInContext(functions(['fleetStayCost','fleetStayRows','fleetReportPreviousDate','fleetReportDate','buildFleetLocationIntervals','groupedFleetStays','filteredFleetReportData','fleetReportTable','fleetEquipmentReportMarkup','fleetExportRows']),c);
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

{
  const c=vm.createContext({today:()=>'2026-12-24'});
  vm.runInContext(functions(['fleetReportDate','fleetReportPreviousDate','buildFleetLocationIntervals','recordedFleetIntervals','fleetStayEvidence','fleetStayCost','fleetStayRows','fleetExportRows']),c);
  const assets=[{id:'u',asset_tag:'A'}];
  const events=[['09-01','Site'],['09-19','Other','Work Order'],['10-02','Other','Move Request'],['11-15','Site']].map(([day,location,source])=>({event_date:'2026-'+day,asset_tag:'A',location,source:source||'Fleet Location'}));
  const data={intervals:c.recordedFleetIntervals(events,assets),rates:[{asset_id:'u',monthly_rate:1000,weekly_rate:300,daily_rate:50}]};
  const recorded=c.fleetStayRows(data,{},assets);
  assert.equal(recorded.length,1);
  assert.equal(recorded[0].arrival,'2026-09-01');
  assert.equal(recorded[0].to_date,'2026-12-24');
  assert.equal(recorded[0].duration_days,115);
  assert.equal(recorded[0].internal_cost,4050);
  assert.equal(c.fleetExportRows({recorded,filters:{sections:['equipment_stays']}}).length,1);
  const clipped=c.fleetStayRows(data,{from:'2026-12-01'},assets)[0];
  assert.equal(clipped.arrival,'2026-09-01');
  assert.equal(clipped.duration_days,24);
  events.push({...events[0],location:'B',event_date:'2026-12-01'},{...events[0],event_date:'2026-12-11'});
  assert.equal(c.recordedFleetIntervals(events,assets).length,3);
  const history=c.fleetStayEvidence({assets,events:[],fuelLogs:[{asset_tag:'A',fuel_date:'2026-08-07',jobsite:'Old'}],workOrders:[{asset_tag:'A',actual_location:'Andersen',wo_date:'2026-08-28'}],truckingRequests:[],truckingRequestLines:[]},
    ['Finalized','Scheduled'].map((status,i)=>({status,move_date:i?'2026-08-29':'2026-08-27',destination:'Mall Lot',requested_equipment_label:'A | Truck',service:'Equipment Move'})),v=>v==='Old'?'Andersen':v);
  const stays=c.recordedFleetIntervals(history,assets);
  assert.equal(stays.length,3);
  assert.equal(stays[1].location,'Mall Lot');
  assert.equal(stays[1].to_date,'2026-08-27');
}

{
 const c=vm.createContext({formatDisplayDate:String,money:String});
 vm.runInContext(functions(['groupedFleetStays']),c);
 const rows=['Site B','Site A','site b'].map((location,i)=>({asset_tag:'A'+i,location,description:'Loader',duration_days:3,internal_cost:30}));
 assert.equal(c.groupedFleetStays(rows).map(r=>r.asset_tag).join(','),'A1,A0,A2');
 assert.equal(c.groupedFleetStays(rows,{location:'site b',description:'LOAD'}).length,2);
 assert.equal(c.groupedFleetStays(rows,{location:'unknown'}).length,0);
}

{
 const c=vm.createContext({today:()=>'2026-12-24'});
 vm.runInContext(functions(['fleetStayRows','fleetStayCost','fleetReportPreviousDate','fleetReportDate']),c);
 const assets=[{asset_tag:'T1',id:1}];
 const rate={asset_id:1,effective_from:'2026-11-01',monthly_rate:1000,weekly_rate:300,daily_rate:50};
 const data={intervals:[{asset_tag:'T1',location:'Shop',from_date:'2026-10-31',to_date:'2026-12-10'}],rates:[rate]};
 const rows=(filters={})=>c.fleetStayRows(data,filters,assets);
 const past=rows({to:'2026-11-30'})[0];
 data.rates.unshift({...rate,effective_from:'2026-12-01',weekly_rate:350,daily_rate:60},{...rate,effective_from:'2027-01-01',daily_rate:99});
 assert.deepEqual(rows({to:'2026-11-30'})[0],past);
 assert.equal(rows().length,1);
 assert.equal(rows()[0].internal_cost,1530);
 assert.equal(rows()[0].unpriced_days,1);
 assert.equal(rows({from:'2026-12-01',to:'2026-12-01'})[0].internal_cost,60);
 assert.equal(rows({to:'2026-10-31'})[0].internal_cost,null);
}

(async()=>{
  const fields = {}, saved = [], messages = [];
  const $ = id => fields[id] ||= {dataset:{},isConnected:true,reportValidity:()=>true};
  const c = vm.createContext({$,today:()=>'2026-12-24',esc:String,money:String,formatDisplayDate:String,
    alert:m=>messages.push(m),invalidateViewReads:()=>{},supabase:{from:t=>{
      assert.equal(t,'fleet_internal_rates');
      return {insert:async row=>{saved.push(row);return {}}};
    }}});
  vm.runInContext(functions(['fleetRateEditorHtml','bindFleetRates']),c);
  assert.match(c.fleetRateEditorHtml(),/Effective From/);
  const rates=[{asset_id:7,effective_from:'2026-12-01',daily_rate:20,weekly_rate:90,monthly_rate:300}];
  c.bindFleetRates({rates},{id:7,asset_tag:'TEST'});
  assert.equal($('fleetdaily_rate').value,20);
  const save=()=>$('saveFleetRates').onclick({currentTarget:$('saveFleetRates')});
  $('fleetRateStart').value='2027-01-01';
  $('fleetdaily_rate').value='25';
  await save();
  assert.equal(saved[0].asset_id,7);
  assert.equal(saved[0].daily_rate,25);
  assert.equal($('fleetdaily_rate').value,20);
  assert.match($('fleetRateHistory').innerHTML,/Scheduled/);
  $('fleetRateStart').value='2027-01-01';
  await save();
  assert.equal(saved.length,1);
  assert.match(messages.at(-1),/already/);
})().catch(e=>{console.error(e);process.exitCode=1});
