// Read-only lexical dependency inventory for prepared replay SQL. Never executes migrations.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

function tokenize(sql) {
  const out=[]; let i=0,line=1,opaqueBodies=0,unterminated=0;
  const word=/[A-Za-z_][A-Za-z_0-9$]*/y, dollar=/\$(?:[A-Za-z_][A-Za-z_0-9]*)?\$/y;
  function consume(end){for(;i<end;i++)if(sql[i]==='\n')line++}
  while(i<sql.length){
    const c=sql[i],next=sql[i+1],start=i,l=line;
    if(/\s/.test(c)){consume(i+1);continue}
    if(c==='-'&&next==='-'){const end=sql.indexOf('\n',i);consume(end<0?sql.length:end);continue}
    if(c==='/'&&next==='*'){let depth=1,j=i+2;while(j<sql.length&&depth){if(sql.startsWith('/*',j)){depth++;j+=2}else if(sql.startsWith('*/',j)){depth--;j+=2}else j++}if(depth)unterminated++;consume(j);continue}
    if(c==='$'){dollar.lastIndex=i;const m=dollar.exec(sql);if(m){const end=sql.indexOf(m[0],dollar.lastIndex);opaqueBodies++;if(end<0)unterminated++;consume(end<0?sql.length:end+m[0].length);continue}}
    if(c==="'"||((c==='e'||c==='E')&&next==="'"&&(i===0||!/[A-Za-z_0-9$]/.test(sql[i-1])))){
      let escaped=c!=="'",j=i+(escaped?2:1),closed=false;
      while(j<sql.length){if(escaped&&sql[j]==='\\'){j+=2;continue}if(sql[j]==="'"){if(sql[j+1]==="'"){j+=2;continue}j++;closed=true;break}j++}if(!closed)unterminated++;consume(Math.min(j,sql.length));continue
    }
    if(c==='"'){let j=i+1,value='',closed=false;while(j<sql.length){if(sql[j]==='"'){if(sql[j+1]==='"'){value+='"';j+=2;continue}j++;closed=true;break}value+=sql[j++]}if(!closed)unterminated++;out.push({v:value,line:l,quoted:true});consume(j);continue}
    word.lastIndex=i;const m=word.exec(sql);if(m){out.push({v:m[0].toLowerCase(),line:l,quoted:false});consume(word.lastIndex);continue}
    if('.;,()'.includes(c))out.push({v:c,line:l,quoted:false});
    consume(start+1);
  }
  return {tokens:out,opaqueBodies,unterminated};
}

function extract(sql) {
  const {tokens:t,opaqueBodies,unterminated}=tokenize(sql),events=[];
  const valid=/^[a-z_][a-z0-9_]{0,62}$/;
  const is=(i,v)=>t[i]&&!t[i].quoted&&t[i].v===v;
  const name=(i)=>t[i]&&t[i+1]&&t[i+2]&&is(i+1,'.')&&valid.test(t[i].v)&&valid.test(t[i+2].v)?`${t[i].v}.${t[i+2].v}`:null;
  const rel=(i)=>is(i,'table')||is(i,'view')?{kind:t[i].v,next:i+1}:is(i,'materialized')&&is(i+1,'view')?{kind:'materialized_view',next:i+2}:null;
  const skipExists=i=>is(i,'if')&&is(i+1,'not')&&is(i+2,'exists')?i+3:is(i,'if')&&is(i+1,'exists')?i+2:i;
  for(let i=0;i<t.length;i++){
    const emit=(action,object,kind='relation')=>{if(object)events.push({action,object,kind,line:t[i].line,token:i})};
    if(is(i,'create')||is(i,'drop')||is(i,'alter')){
      const verb=t[i].v;let j=i+1;
      if(is(j,'or')&&is(j+1,'replace'))j+=2;
      if(is(j,'temporary')||is(j,'temp')||is(j,'unlogged'))j++;
      const kind=rel(j);
      if(kind){j=skipExists(kind.next);if(is(j,'only'))j++;const object=name(j);
        emit(verb==='create'?'define':verb==='drop'?'drop':'reference',object,kind.kind);
        if(verb==='alter'&&object&&is(j+3,'rename')&&is(j+4,'to')&&t[j+5]&&valid.test(t[j+5].v)){
          emit('drop',object,kind.kind);emit('define',object.split('.')[0]+'.'+t[j+5].v,kind.kind)
        }
      }
      if(verb==='create'&&(is(j,'function')||is(j,'procedure')||is(j,'index')||is(j,'trigger')||is(j,'policy')||is(j,'extension')))emit('inventory',name(skipExists(j+1)),t[j].v);
    }
    if(is(i,'from')||is(i,'join')||is(i,'references')||is(i,'update')||is(i,'into')||is(i,'truncate')){
      let j=i+1;if(is(j,'only')||is(j,'table'))j++;
      // Qualified calls after FROM/JOIN are not relation references.
      if(!is(j+3,'(')||is(i,'references')||is(i,'into'))emit('reference',name(j));
    }
  }
  return {events,opaqueBodies,unterminated};
}

function analyze(files){
  const definitions=new Map(),history=new Map(),refs=[],edges=new Map(),forward=[],unresolved=[],counts={files:files.length,opaqueBodies:0,unterminated:0,events:0,definitions:0,references:0};
  files.forEach((file,index)=>{const result=extract(file.sql);counts.opaqueBodies+=result.opaqueBodies;counts.unterminated+=result.unterminated;for(const e of result.events){const event={...e,file:file.name,index};counts.events++;if(e.action==='define'){counts.definitions++;if(!definitions.has(e.object))definitions.set(e.object,[]);definitions.get(e.object).push(event)}if(e.action==='reference'){counts.references++;refs.push(event)}if(!history.has(e.object))history.set(e.object,[]);history.get(e.object).push(event)}});
  const before=(a,b)=>a.index<b.index||(a.index===b.index&&a.token<b.token);
  for(const ref of refs){
    const hist=history.get(ref.object);
    let active=null;
    for(const event of hist){if(!before(event,ref))break;if(event.action==='define')active=event;if(event.action==='drop')active=null}
    const next=(definitions.get(ref.object)||[]).find(e=>before(ref,e));
    const owner=active||next;
    if(owner&&owner.file!==ref.file){const k=JSON.stringify([ref.file,owner.file]);if(!edges.has(k))edges.set(k,{consumer:ref.file,provider:owner.file,objects:new Set(),forward:false});const edge=edges.get(k);edge.objects.add(ref.object);edge.forward ||= !active}
    if(!active){const item={consumer:ref.file,line:ref.line,object:ref.object};if(next)forward.push({...item,provider:next.file,providerLine:next.line});else unresolved.push(item)}
  }
  const graph=[...edges.values()].map(e=>({...e,objects:[...e.objects].sort()}));
  // A migration-level cycle is a candidate, not proof of an object-level cycle.
  const adjacency=new Map(files.map(f=>[f.name,[]]));for(const edge of graph)adjacency.get(edge.consumer).push(edge.provider);
  let serial=0;const stack=[],index=new Map(),low=new Map(),onStack=new Set(),cycles=[];
  function visit(v){index.set(v,serial);low.set(v,serial++);stack.push(v);onStack.add(v);for(const w of adjacency.get(v)){if(!index.has(w)){visit(w);low.set(v,Math.min(low.get(v),low.get(w)))}else if(onStack.has(w))low.set(v,Math.min(low.get(v),index.get(w)))}if(low.get(v)===index.get(v)){const group=[];let w;do{w=stack.pop();onStack.delete(w);group.push(w)}while(w!==v);if(group.length>1)cycles.push(group.sort())}}
  for(const f of files)if(!index.has(f.name))visit(f.name);
  const ownership=[...history.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([object,events])=>({object,events:events.filter(e=>e.action!=='reference').map(({action,kind,file,line})=>({action,kind,file,line}))})).filter(x=>x.events.length);
  return {classification:'static_candidates_not_runtime_evidence',counts,ownership,graph,forward,unresolved,cycles,limitations:['qualified relation references only; lexical scan, not PostgreSQL AST','function bodies and dynamic SQL omitted; routine overloads, implicit search paths, columns, grants and complex DDL not resolved','managed bootstrap objects may be external','cycles and forward references may be intentional or false positives; never reorder from this report alone']};
}

// Rank the entire unverified suffix without inferring that an unresolved
// lexical reference is a missing database object.
function suffixCandidates(report,names,count){
  const suffix=new Set(names.slice(count))
  const forward=report.forward.filter(x=>suffix.has(x.consumer))
  const unresolved=report.unresolved.filter(x=>suffix.has(x.consumer))
  const groups=new Map()
  for(const x of unresolved){
    if(!groups.has(x.object))groups.set(x.object,{object:x.object,references:0,firstConsumer:x.consumer})
    groups.get(x.object).references++
  }
  return {remaining:names.length-count,forward,unresolvedReferences:unresolved.length,
    unresolvedObjects:[...groups.values()].sort((a,b)=>b.references-a.references||a.object.localeCompare(b.object))}
}


// Candidate signatures are deliberately conservative lexical indicators, not SQL validity claims.
function compatibilityCandidates(sql){
  const flags=[]
  if(/insert\s+into\s+public\.source_registry\b/i.test(sql)&&/'(?:national_drug_authority|health_ministry|health_regulator|executive_government|justice_legislation|cannabis_regulator|executive_legal|medicines_regulator|government)'/i.test(sql))flags.push('taxonomy_review')
  if(/insert\s+into\s+public\.regulatory_market_access_evidence\b/i.test(sql))flags.push('active_evidence_identity_review')
  if(/insert\s+into\s+public\.regulatory_citations\b/i.test(sql)&&/\be\.id\b/i.test(sql))flags.push('citation_identity_review')
  if(/\b(?:security\s+definer|grant\s+|revoke\s+|row\s+level\s+security)\b/i.test(sql))flags.push('authorization_review')
  if(/\b(?:cron\.schedule|net\.http_|http_post|vault\.)/i.test(sql))flags.push('side_effect_review')
  if(/\b(?:drop\s+(?:table|view|function|schema)|truncate\s|delete\s+from)\b/i.test(sql))flags.push('destructive_or_replacement_review')
  if(/\b(?:now\(\)|current_date|clock_timestamp\(\))\b/i.test(sql)||/\bnow\(\)/i.test(sql))flags.push('temporal_review')
  return flags
}

function selfTest(){
  const fixture=[{name:'001.sql',sql:`-- CREATE TABLE public.fake(x int);
    /* nested /* CREATE TABLE public.fake2(x int); */ comment */
    create view public.a as select * from public.b;
    select 'from public.secret'; select E'\\'from public.hidden';
    do $body$ begin perform 'from public.dynamic'; end $body$;
    create table public.old(x int); alter table public.old rename to renamed;`},{name:'002.sql',sql:`create table public.b(x int); create view public.c as select * from public.a join public.renamed on true; select * from public.external; drop table public.b; select * from public.b;`},{name:'003.sql',sql:`create table public.b(x int); create view public.d as select * from public.c;`}];
  const report=analyze(fixture),check=(value,label)=>{if(!value)throw Error('dependency self-test: '+label)};
  check(report.forward.some(x=>x.object==='public.b'&&x.consumer==='001.sql'&&x.provider==='002.sql'),'forward');
  check(report.forward.some(x=>x.object==='public.b'&&x.consumer==='002.sql'&&x.provider==='003.sql'),'drop/recreate');
  check(report.unresolved.some(x=>x.object==='public.external'),'external');
  check(report.graph.some(x=>x.consumer==='002.sql'&&x.provider==='001.sql'&&x.objects.includes('public.renamed')),'rename');
  check(report.cycles.some(x=>x.includes('001.sql')&&x.includes('002.sql')),'cycle');
  check(report.counts.opaqueBodies===1&&report.counts.unterminated===0,'lexical boundaries');
  check(!/public\.(fake|secret|hidden|dynamic)/.test(JSON.stringify(report)),'ignore non-executable text');
  check(analyze(fixture).counts.events===report.counts.events,'deterministic');
  const suffix=suffixCandidates(report,fixture.map(x=>x.name),1)
  check(suffix.remaining===2&&suffix.forward.length===1&&suffix.forward[0].consumer==='002.sql','suffix forward scope')
  check(suffix.unresolvedReferences===1&&suffix.unresolvedObjects[0].object==='public.external','suffix unresolved scope')
  check(suffixCandidates(report,fixture.map(x=>x.name),3).remaining===0,'empty suffix')
  check(compatibilityCandidates("insert into public.regulatory_citations select e.id;").includes('citation_identity_review'),'citation candidate')
  check(compatibilityCandidates("insert into public.source_registry values ('cannabis_regulator');").includes('taxonomy_review'),'taxonomy candidate')
  check(compatibilityCandidates('select 1;').length===0,'empty signature')
  return {checks:14,fixtureFiles:fixture.length,forward:report.forward.length,cycles:report.cycles.length};
}

if(process.argv[2]==='--self-test'){
  console.log('HV002_DEPENDENCY_SELF_TEST='+JSON.stringify(selfTest()))
}else{
  const [directory,output,checkpoint]=process.argv.slice(2)
  if(!directory||!output||!/^\d+$/.test(checkpoint||''))throw Error('expected prepared migration directory, local report path, verified prefix count')
  const names=readdirSync(directory).filter(n=>/^\d{14}_[a-zA-Z0-9_.-]+\.sql$/.test(n)).sort()
  const allSql=readdirSync(directory).filter(n=>n.endsWith('.sql'))
  if(names.length!==allSql.length||Number(checkpoint)>names.length)throw Error('unexpected migration filenames or prefix count')
  const files=names.map(name=>({name,sql:readFileSync(join(directory,name),'utf8')}))
  const report=analyze(files)
  const sha=x=>createHash('sha256').update(x).digest('hex')
  // Fingerprint exact raw bytes, not decoded SQL text.
  const manifest=names.map(name=>({name,sha256:sha(readFileSync(join(directory,name)))}))
  report.manifest=manifest
  report.suffixCompatibility=files.slice(Number(checkpoint)).map((f,i)=>({ordinal:Number(checkpoint)+i+1,name:f.name,sha256:manifest[Number(checkpoint)+i].sha256,candidates:compatibilityCandidates(f.sql)}))
  if(report.suffixCompatibility.length!==names.length-Number(checkpoint))throw Error('suffix compatibility coverage mismatch')
  console.log('HV002_SUFFIX_COMPATIBILITY_INVENTORY='+JSON.stringify({count:report.suffixCompatibility.length,classification:'lexical_candidates_not_runtime_evidence',sha256:sha(JSON.stringify(report.suffixCompatibility))}))
  for(const item of report.suffixCompatibility)console.log('HV002_SUFFIX_COMPATIBILITY_FILE='+JSON.stringify(item))
  report.preparedPlanSha256=sha(JSON.stringify(manifest))
  report.verifiedPrefixCount=Number(checkpoint)
  report.prefixSha256=sha(JSON.stringify(manifest.slice(0,Number(checkpoint))))
  writeFileSync(output,JSON.stringify(report,null,2)+'\n',{mode:0o600})
  console.log('HV002_DEPENDENCY_INVENTORY='+JSON.stringify({counts:report.counts,forward:report.forward.length,unresolved:report.unresolved.length,cycles:report.cycles.length,planSha256:report.preparedPlanSha256,prefixSha256:report.prefixSha256,classification:report.classification}))
  // Emit bounded, source-derived candidates for all remaining files, not just
  // the next migration. Full report remains local, no raw SQL is uploaded.
  const suffix=suffixCandidates(report,names,Number(checkpoint))
  console.log('HV002_SUFFIX_DEPENDENCY_SUMMARY='+JSON.stringify({remaining:suffix.remaining,forward:suffix.forward.length,unresolvedReferences:suffix.unresolvedReferences,distinctUnresolvedObjects:suffix.unresolvedObjects.length,classification:report.classification}))
  for(const x of suffix.forward.slice(0,30))console.log('HV002_SUFFIX_FORWARD_CANDIDATE='+JSON.stringify(x))
  for(const x of suffix.unresolvedObjects.slice(0,20))console.log('HV002_SUFFIX_UNRESOLVED_CANDIDATE='+JSON.stringify(x))
  // Keep next-migration diagnostics for existing consumers.
  const next=names[Number(checkpoint)]
  for(const x of report.forward.filter(x=>x.consumer===next).slice(0,20))console.log('HV002_NEXT_FORWARD_CANDIDATE='+JSON.stringify(x))
}
