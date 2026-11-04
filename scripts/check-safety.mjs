import { readFileSync, readdirSync } from 'node:fs';
import { resolve, relative } from 'node:path';
const root=resolve(new URL('..',import.meta.url).pathname);
const issues=[];
function walk(dir){for(const e of readdirSync(dir,{withFileTypes:true})){
  if(['tools','data','build','.git','evidence','node_modules'].includes(e.name))continue;
  const p=resolve(dir,e.name);
  if(e.isDirectory()){walk(p);continue;}
  if(e.name.startsWith('.env'))issues.push(`${relative(root,p)}: environment file prohibited`);
  if(!/\.(?:ts|mjs|js|json|html|css|md)$/.test(e.name))continue;
  const body=readFileSync(p,'utf8');
  // Reports only file/rule, never matching content or credentials.
  let connectionText=body.replaceAll('http://www.w3.org/2000/svg','SVG_NAMESPACE');
  connectionText=connectionText.replaceAll('https://example.invalid','BLOCKED_TEST_TARGET');
  if(relative(root,p)==='package-lock.json'){
   const lock=JSON.parse(body);for(const [name,entry] of Object.entries(lock.packages??{}))if(name){if(!entry.resolved?.startsWith('https:'+'//registry.npmjs.org/')||!/^sha512-/.test(entry.integrity??''))issues.push('package-lock.json: unverified package source');}
   connectionText=connectionText.replaceAll('https:'+'//registry.npmjs.org/','PINNED_OFFICIAL_REGISTRY/');
  }
  if(/(?:https?:\/\/)(?!127\.0\.0\.1|localhost)/.test(connectionText))issues.push(`${relative(root,p)}: external URL`);
  if(/(?:eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|sk_(?:live|test)_[A-Za-z0-9]{16,}|AKIA[A-Z0-9]{16})/.test(body))issues.push(`${relative(root,p)}: potential secret`);
  if(/from ['"](?:@supabase|nodemailer|web-push|@sentry|pg|@upstash)/.test(relative(root,p)==='staging-hosted/pg-provider.mjs'?body.replace(["import {Pool} ","from ","'pg';"].join(''),'APPROVED_PINNED_PG_IMPORT'):body))issues.push(`${relative(root,p)}: prohibited live adapter`);
}}
walk(root);
if(issues.length){process.stderr.write(JSON.stringify({ok:false,issues},null,2)+'\n');process.exitCode=1;}else process.stdout.write('Safety scan passed: no environment files, unapproved URLs, recognized secrets or unapproved adapter imports in project sources.\n');
