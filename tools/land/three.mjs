// Lets the tools in this folder import the game's own modules under Node: 'three' means the copy the game ships.
import { register } from 'node:module';
const at = new URL('../../vendor/three.module.min.js', import.meta.url).href;
register('data:text/javascript,' + encodeURIComponent(`export const resolve=(s,c,n)=>s==='three'?{url:${JSON.stringify(at)},shortCircuit:true}:n(s,c);`));
