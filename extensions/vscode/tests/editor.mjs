// Starts a real editor with a profile of its own, for the checks that drive its interface.
import {chromium,expect} from '@playwright/test';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,open} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {createServer} from 'node:net';
export const delay=ms=>new Promise(done=>setTimeout(done,ms));
export const interpreter=process.env.KVICKCHART_PYTHON || resolve(import.meta.dirname,'../../../examples/python/.venv/bin/python');
export const rows=page=>page.locator('.quick-input-list .monaco-list-row');
export const quickInput=page=>page.locator('.quick-input-widget input:not([type=checkbox]):visible').first();

/** A new profile folder that is also the home folder, and the environment to start the editor with. */
export async function createProfile(settings){
 const profile=await mkdtemp(resolve(tmpdir(),'kvickchart-editor-profile-'));
 await mkdir(resolve(profile,'User'));
 await writeFile(resolve(profile,'User/settings.json'),JSON.stringify({'python.defaultInterpreterPath':interpreter,'python.useEnvironmentsExtension':false,'security.workspace.trust.enabled':false,'workbench.startupEditor':'none','extensions.autoUpdate':false,'extensions.autoCheckUpdates':false,'telemetry.telemetryLevel':'off','git.openRepositoryInParentFolders':'never','window.restoreWindows':'none',...settings}));
 const env={...process.env,HOME:profile,USERPROFILE:profile};
 for(const key of ['ELECTRON_RUN_AS_NODE','VSCODE_IPC_HOOK_CLI','VSCODE_PID','KVICKCHART_DISPLAY','KVICKCHART_IDE_ENDPOINT','KVICKCHART_IDE_TOKEN'])delete env[key];
 return {profile,env};
}

export async function launchEditor({executable='/usr/share/code/code',profile,env,software,args,logFile}){
 const socket=createServer();await new Promise(done=>socket.listen(0,'127.0.0.1',done));const port=socket.address().port;await new Promise(done=>socket.close(done));
 const log=await open(logFile,'w');
 const app=spawn(executable,[...(process.platform==='linux'?['--ozone-platform=x11']:[]),...(software?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:[]),`--user-data-dir=${profile}`,`--remote-debugging-port=${port}`,'--skip-welcome','--skip-release-notes','--new-window',...args],{env,stdio:['ignore',log.fd,log.fd]});
 let browser;
 const close=async()=>{app.kill('SIGTERM');if(browser)await browser.close();await log.close();};
 try{
  for(let i=0;i<120;i++){try{if((await fetch(`http://127.0.0.1:${port}/json/version`)).ok)break;}catch{}await delay(300);}
  browser=await chromium.connectOverCDP(`http://127.0.0.1:${port}`);const context=browser.contexts()[0];
  for(let i=0;i<200;i++){
   for(const page of context.pages())try{if(await page.locator('.monaco-workbench').count()){
    // A fresh profile can inherit a narrow window; keep the charts visible and hittable.
    await page.setViewportSize({width:1500,height:1000});
    return {page,close};
   }}catch{}
   await delay(300);
  }
  throw new Error('The editor opened no window');
 }catch(error){await close();throw error;}
}

/** Runs a command by its full title, as soon as the extension that owns it has registered it. */
export async function command(page,title){
 await expect(async()=>{
  await page.keyboard.press('Escape');await page.keyboard.press('Control+Shift+P');
  await quickInput(page).fill('>'+title,{timeout:2000});
  await rows(page).filter({hasText:title.split(': ').at(-1)}).first().click({timeout:2000});
 },`Command ${title}`).toPass({timeout:60000});
}

/** Switches the actual workbench theme; nothing injects colors into a chart. */
export async function useDarkTheme(page){
 await page.keyboard.press('Control+k');await page.keyboard.press('Control+t');
 await rows(page).filter({hasText:'Dark Modern'}).first().click();
}

/** The webview or notebook output once it has this many rendered charts. */
export async function chartFrame(page,count=1){
 for(let i=0;i<160;i++){
  for(const p of page.context().pages())for(const frame of p.frames())try{if(await frame.locator('[data-status="rendered"]').count()>=count)return frame;}catch{}
  await delay(500);
 }
 throw new Error(`No output with ${count} rendered charts`);
}
