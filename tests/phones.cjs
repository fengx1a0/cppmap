// Phone browser profiles only. These are desktop engines with mobile inputs,
// not a physical handset. Playwright Firefox does not support isMobile.
'use strict';
const {devices}=require('playwright-core');
const profiles={
  webkit:{...devices['iPhone 15'],viewport:{width:393,height:852}},
  chromium:{...devices['Pixel 7'],viewport:{width:412,height:915}},
  firefox:{viewport:{width:360,height:800},deviceScaleFactor:2,
    userAgent:'Mozilla/5.0 (Android 15; Mobile; rv:145.0) Gecko/145.0 Firefox/145.0'}
};

module.exports=function phone(engine,viewport=profiles[engine].viewport){
  return {...profiles[engine],viewport,screen:viewport,hasTouch:true,reducedMotion:'reduce'};
};
