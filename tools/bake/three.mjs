// lets node find the copy of three that ships with the page, and read the sources as modules
import { register } from 'node:module';
const three = new URL('../../vendor/three.module.min.js', import.meta.url).href;
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,n){return s==='three'?{url:${JSON.stringify(three)},shortCircuit:true,format:'module'}:n(s,c)} export async function load(u,c,n){return n(u,u.endsWith('.js')&&!u.includes('node_modules')?{...c,format:'module'}:c)}`));
