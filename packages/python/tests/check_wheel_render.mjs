// Render the HTML produced by the isolated installed-wheel check.
import {chromium} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const root=resolve(import.meta.dirname,'../../..');
const html=await readFile(resolve(root,'output/python-native/wheel-output.html'),'utf8');
const browser=await chromium.launch({channel:'chromium',args:['--enable-gpu']});
try{
 const page=await browser.newPage({viewport:{width:1000,height:600}}),errors=[];
 page.on('pageerror',error=>errors.push(String(error)));
 await page.route('http://wheel.test/**',route=>route.fulfill({contentType:'text/html',body:html}));
 await page.goto('http://wheel.test/');
 await page.locator('[data-status="rendered"]').waitFor({timeout:30000}).catch(async error=>{throw new Error(`${error} / ${await page.locator('body').innerText()} / ${errors.join('; ')}`);});
 const canvas=page.locator('canvas');await canvas.click();const before=await canvas.screenshot();
 await page.mouse.wheel(0,-400);await page.waitForTimeout(700);
 assert(!before.equals(await canvas.screenshot()),'Installed viewer must render interactive GPU content');
 assert.deepEqual(errors,[]);
 // A saved chart.html is usually opened from disk, where module workers cannot start.
 const saved=await browser.newPage();
 await saved.goto(pathToFileURL(resolve(root,'output/python-native/wheel-output.html')).href);
 await saved.locator('[data-status="rendered"]').waitFor({timeout:30000}).catch(async error=>{throw new Error(`Opened from disk: ${error} / ${await saved.locator('body').innerText()}`);});
 console.log('PASS: installed wheel renderer and interaction, also opened from disk');
}finally{await browser.close();}
