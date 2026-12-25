// Single source for edition-specific ticket names, dates and access text.
// Stable catalog IDs and CP33.W1 belong to this edition only.
(function () {
 'use strict';
 const id='CP33', venue='国家会展中心（上海）', year=2026, month=12, days=[26,27];
 const shortDate=month+'.'+days.join(' – '), fullDate=year+'.'+shortDate;
 const writtenDate=year+' 年 '+month+' 月 '+days.join('–')+' 日';
 const accessTypes={
 normal:['常服普票','7.1 馆普票入口','#086fb3',['west','drop5','drop20'],'沿西侧向南，绕过 5.1、6.1 馆，经南广场向东，在 7.1 馆外侧排队。'],
 cos:['COS','东登录厅','#8447a5',['west'],'沿西侧向南，经南广场绕过 7.1 馆。沿 8.1 馆外侧往北，经过 16 号门附近，向西进东登录厅。'],
 vip:['VIP','1.1 与 2.1 馆间','#a65117',['north','west'],'沿北广场向东，绕到东北侧，从 1.1 与 2.1 馆之间的 VIP 通道进入。'],
 nh33:['摊主','北登录厅 NH','#18744b',['north','west'],'到北广场停车场南侧，沿路向东至正中，向南进北登录厅 NH。'],
 ex33:['展商','3.1 与 4.1 馆间','#264b95',['west'],'沿 4.1 馆外侧向东北走，在 3.1 与 4.1 馆之间右转进展商通道。'],
 pro33:['邀请函 / 专业观众','2.1 馆货区','#b3276a',['north','west'],'经北广场向东，到 2.1 馆北端，按邀请函及专业观众标识进货区。']
};
 const accessStops={west:'2 号线 5 号口',north:'17 号线 15 号口',drop5:'5 号门下车',drop20:'20 号门下车'};
 function directions(k,accessStart){
 const item=accessTypes[k];
 var source=accessStart==='north'?'从国家会展中心站 15 号口经地下通道，往 10 号门方向走，再向南。':accessStart==='west'?'从国家会展中心站 5 号口出站。':'';
 if(accessStart==='west'&&item[3][0]==='north')source+='沿 4.1、3.1 馆外侧绕至北广场。';
 return accessStart==='drop20'?'下车点在场馆东南侧。原图没有画出接入排队区的步行线，请跟随现场普票指引。':source+item[4];
 }
 function notes(k){
 return (k==='normal'?'7.1 馆单向，检票后走广场侧 01 门。':k==='pro33'?'起点在 2.1 馆北门内，靠近货区。':'馆内起点在入口附近。')+'分流以现场为准。';
 }
 const parking='<div class="accessStops"><h3>到馆与返程</h3>'+
 '<p><b>常服普票下车</b>5 号门、20 号门</p><p><b>接驳车上车</b>P2 停车场、北广场</p><p><b>网约车上车</b>P16 停车场、虹桥枢纽商圈</p><p><b>停车场</b>北广场、西侧 P2、东南侧室外停车场</p>'+
 '<small>西侧天桥靠近 6 号门。P16 在原图中仅有文字说明，未标具体位置。</small></div>';

 window.CPEvent=Object.freeze({id,venue,shortDate,fullDate,writtenDate,accessTypes,accessStops,directions,notes,parking});
})();
