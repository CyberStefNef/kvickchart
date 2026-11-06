import {mkdir,copyFile,rm,readFile,writeFile} from 'node:fs/promises';
await rm(new URL('./assets/',import.meta.url),{recursive:true,force:true});
await mkdir(new URL('./assets/',import.meta.url),{recursive:true});
await copyFile(new URL('../../packages/python/src/kvickchart/viewer.js',import.meta.url),new URL('./assets/viewer.js',import.meta.url));
console.log('Adapter renderer assets ready.');

const contract=JSON.parse(await readFile(new URL('../../packages/python/src/kvickchart/_compatibility.json',import.meta.url),'utf8'));
const manifest=JSON.parse(await readFile(new URL('./package.json',import.meta.url),'utf8'));
await writeFile(new URL('./compatibility.json',import.meta.url),JSON.stringify({...contract,adapterVersion:manifest.version},null,2)+'\n');

await copyFile(new URL('../../packages/python/THIRD_PARTY_NOTICES.txt',import.meta.url),new URL('./assets/THIRD_PARTY_NOTICES.txt',import.meta.url));
