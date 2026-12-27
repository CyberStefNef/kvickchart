import {setTimeout as delay} from 'node:timers/promises';
/** The picture once two in a row are equal, and once it differs from `before`. */
export async function settled(canvas,before,message='The picture keeps changing'){
 let last;
 for(const end=Date.now()+15_000;Date.now()<end;await delay(100)){
  const picture=await canvas.screenshot();
  if(last?.equals(picture) && !before?.equals(picture))return picture;
  last=picture;
 }
 throw new Error(message);
}
