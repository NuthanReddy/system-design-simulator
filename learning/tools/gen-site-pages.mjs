// Builds the readable site and crawler files from authoritative game content, without a development build.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { groups, problems } from '../content/problems/index.js';
import { lessons, lessonById } from '../content/lessons/index.js';
import { createCatalog } from '../sim/catalog.js';
import { dailyFor } from '../compete/daily.js';
import { API_LIVE } from '../account/config.js';
import { SITE, REPO, navigation, esc, para, link, relative, primaryHref, json, page, breadcrumb, textOf, themeHead } from './site-template.mjs';
import { problemBody, lessonBody, lessonIntro, problemCards, relatedProblems, listLinks } from './site-content.mjs';
import { captureBox, gateReading, gateData } from './site-capture.mjs';
import { makeInterviewPages } from './site-interview.mjs';
import { homeFaqs, readingLinks } from '../content/site-reading.js';
import { canonical, replaceSeoTags, faqData } from './site-seo.mjs';
import { ABOUT, aboutPage } from './site-about.mjs';
import { heroHtml } from '../ui/shell/hero-markup.js';

const MANIFEST = 'tools/site-pages-manifest.json';
const HOME_HEAD = /  <!-- site:head:start -->[\s\S]*?<!-- site:head:end -->\n?/;
const HOME_BODY = /<!-- site:body:start -->[\s\S]*?<!-- site:body:end -->/;
const faqs = homeFaqs;
const beatScript = `(function(){function forward(){var h=location.hash||'';if(h.indexOf('#/beat/')===0)location.replace(new URL('../../',location.href).href+h);}addEventListener('hashchange',forward);forward();})();`;
const rootCrumb = ['Home','index.html'];
const collection = { '@type':'CollectionPage' };
const learnForward = (file, lesson) => `<style>html[data-root-learn-forward]{color-scheme:light dark;background:Canvas;color:CanvasText}html[data-root-learn-forward] body{visibility:hidden}html[data-root-learn-forward]::before{content:"Opening Learn...";display:block;padding:24px;font:14px system-ui}</style><script data-root-learn-bridge>(function(){
var source=new URL(location.href),target=new URL(${json(primaryHref(file,{workspace:'learn',...(lesson?{lesson}: {})}))},source);
var hash=source.hash.slice(1).split('?'),route=hash[0].split('/'),hashQuery=new URLSearchParams(hash[1]||'');
var recognized=route[1]==='learn'||route[1]==='intro',params=recognized&&hash[1]?hashQuery:source.searchParams;
if(!target.searchParams.has('lesson')){
if(route[1]==='intro')target.searchParams.set('lesson','intro');
else if(route[1]==='learn'&&route[2])target.searchParams.set('lesson',new URLSearchParams('lesson='+route[2]).get('lesson'));
else{var topic=params.get('lesson')||params.get('topic');if(topic)target.searchParams.set('topic',topic);}
}
var q=params.get('q'),step=params.get('step');if(q!==null)target.searchParams.set('q',q);
if(step!==null&&/^\\d+$/.test(step.trim())&&Number.isSafeInteger(Number(step)))target.searchParams.set('step',String(Number(step)));
document.documentElement.setAttribute('data-root-learn-forward','');
location.replace(target.href);
})();</script>`;
export function buildSitePages(root = process.cwd(), {dailyDates = []} = {}) {
  const read = f=>fs.readFileSync(path.join(root,f),'utf8');
  const exists = f=>fs.existsSync(path.join(root,f));
  const catalog = createCatalog(Object.fromEntries(['elements','requests','events','world'].map(k=>[k,JSON.parse(read(`catalog/${k}.json`))])));
  const interviews = makeInterviewPages({problems,catalog});
  const outputs = new Map();
  const previous = exists(MANIFEST) ? JSON.parse(read(MANIFEST)) : {};
  const manifest = {};
  const today = new Date().toISOString().slice(0,10);
  function add(file, html) {
    const sha = createHash('sha256').update(html).digest('hex');
    const lastmod = previous[file]?.sha === sha ? previous[file].lastmod : today;
    manifest[file] = { sha, lastmod };
    outputs.set(file,html.replaceAll('__SITE_LASTMOD__',lastmod));
  }
  const action = (file,route,label)=>`<a class="site-button" href="${relative(file,'index.html#/'+route)}">${esc(label)}</a>`;
  const image = (file,id)=>`<img src="${relative(file,`assets/scenes/${id}.svg`)}" width="240" height="180" alt="${esc(lessonById.get(id)?.summary || 'System design learning illustration')}">`;
  for (const p of problems) {
    const file = `p/${p.id}/index.html`;
    const description = `${p.brief} Practise this ${p.difficulty.toLowerCase()} system design problem for free without signing up.`;
    add(file,page(file,{
      title:p.title,metaTitle:p.title+': system design practice',description,
      kicker:`${p.difficulty} · ${groups.find(g=>g.id===p.group).title}`,
      crumbs:[rootCrumb,['Problems','problems/index.html'],[p.title,file]],
      preview:`p/${p.id}/preview.jpg`,script:beatScript,
      body:problemBody(p,catalog,problems,lessonById,file,action(file,'practice/'+p.id,'Play this problem'))+captureBox(file),
      data:[faqData((p.clarify || []).map(c=>[c.q,c.a])),{'@type':'LearningResource',learningResourceType:'Practice problem',educationalLevel:p.difficulty,description,teaches:p.concepts.map(id=>lessonById.get(id)?.title || id),about:groups.find(g=>g.id===p.group).title,isPartOf:{'@type':'WebApplication',name:'System Designer',url:SITE}}]
    }));
  }
  for (const l of lessons) {
    const file = `learn/${l.id}/index.html`;
    add(file,page(file,{
      title:l.title,metaTitle:l.title+': system design lesson',description:l.summary,
      headScript:learnForward(file,l.id),
      kicker:`${l.track} · ${l.minutes} minutes`,image:image(file,l.id),
      crumbs:[rootCrumb,['Learn','learn/index.html'],[l.title,file]],
      preview:exists(`learn/${l.id}/preview.jpg`)?`learn/${l.id}/preview.jpg`:undefined,
      action:`<a class="site-button" href="${esc(primaryHref(file,{workspace:'learn',lesson:l.id}))}">Open this lesson</a>`,
      body:gateReading(file,lessonIntro(l),lessonBody(l,problems,file,{skipFirstRead:true})+`<p>${link(relative(file,'learn/index.html'),'Continue through the lesson tracks')}</p>`),
      data:[{'@type':'LearningResource',...gateData,learningResourceType:'Lesson',timeRequired:`PT${l.minutes}M`,description:l.summary,teaches:l.takeaway,isPartOf:{'@type':'Course',name:l.track,provider:{'@type':'Organization',name:'System Designer'}}},{'@type':'WebPage',...gateData}]
    }));
  }
  const pIndex = 'problems/index.html';
  add(pIndex,page(pIndex,{
    title:'System design practice problems',preview:'assets/share/problems.png',description:`${problems.length} free system design problems across ${groups.length} industries. Choose an industry and difficulty, read the requirements, then build and test your own design.`,
    crumbs:[rootCrumb,['Problems',pIndex]],data:[collection],
    body:`<nav class="site-toc" aria-label="Industries">${groups.map(g=>link('#'+g.id,g.title)).join('')}</nav>`+groups.map(g=>`<section id="${g.id}"><h2>${esc(g.title)}</h2>${para(g.blurb)}${['Easy','Medium','Hard'].map(d=>{
      const ps = g.problems.filter(p=>p.difficulty===d); return ps.length ? `<h3>${d}</h3>${problemCards(ps,pIndex).replaceAll('<h3>','<h4>').replaceAll('</h3>','</h4>')}`:'';
    }).join('')}</section>`).join('')
  }));
  const tracks = [...new Set(lessons.map(l=>l.track))];
  const lIndex = 'learn/index.html';
  add(lIndex,page(lIndex,{
    title:'Learn system design, one idea at a time',preview:'assets/share/learn.png',description:`${lessons.length} free lessons, from requests and caching to consistency, data storage and leading a design discussion. Follow the tracks or choose one idea.`,
    headScript:learnForward(lIndex),
    crumbs:[rootCrumb,['Learn',lIndex]],data:[collection],
    body:`<nav class="site-toc" aria-label="Lesson tracks">${tracks.map((t,i)=>link('#track-'+i,t)).join('')}</nav>`+tracks.map((t,i)=>`<section id="track-${i}"><h2>${esc(t)}</h2><ul class="site-grid">${lessons.filter(l=>l.track===t).map(l=>`<li><span class="site-tag">${l.minutes} minutes</span><h3>${link(relative(lIndex,`learn/${l.id}/index.html`),l.title)}</h3>${para(l.summary)}</li>`).join('')}</ul></section>`).join('')
  }));
  for (const entry of interviews) add(entry.file,page(entry.file,{
    title:entry.title,description:entry.description,preview:'assets/share/interview.png',
    kicker:'System design interview preparation',
    crumbs:[rootCrumb,['Problems',pIndex],[entry.title,entry.file]],
    action:action(entry.file,'practice/'+entry.problemId,'Play the matching problem'),
    body:entry.body,
    data:[{'@type':'LearningResource',learningResourceType:'Interview preparation',description:entry.description},...(entry.faqs ? [faqData(entry.faqs)] : [])]
  }));
  add(ABOUT,page(ABOUT,aboutPage({problems,lessons,groups})));
  const dates = [...new Set([...dailyDates,...(exists('d')?fs.readdirSync(path.join(root,'d')).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&exists(`d/${d}/index.html`)):[])])].sort();
  for (const date of dates) {
    const daily = dailyFor(date,problems);
    const p = problems.find(p=>p.id===daily.problemId);
    const file = `d/${date}/index.html`;
    add(file,page(file,{
      title:`${p.title}: daily challenge, ${date}`,metaTitle:`Daily ${date}: ${p.title}`,description:`The shared System Designer challenge for ${date}: ${p.title}. Build a design and test the same seeded traffic day as everyone else. Free and open to guests.`,
      crumbs:[rootCrumb,['Daily challenge, '+date,file]],preview:`d/${date}/preview.jpg`,
      action:action(file,'challenge/'+date,'Open the challenge'),
      body:`<div class="site-prose">${para(p.brief)}<p>The daily scenario changes the event schedule and pressure. ${link(relative(file,`p/${p.id}/index.html`),'Read the base problem')} for its requirements and concepts, then open this date’s challenge to see the daily variant.</p></div><section><h2>Related problems</h2>${problemCards(relatedProblems(p,problems),file)}</section>`,
      script:beatScript,
      data:[{'@type':'LearningResource',learningResourceType:'Daily challenge',educationalLevel:p.difficulty}]
    }));
  }
  const homeOpts = {
    title:'System design simulator',description:`A free browser game for learning system design. Practise ${problems.length} problems across ${groups.length} industries, study ${lessons.length} lessons and see how your architecture handles spikes, outages and retries.`,
    metaDescription:`Practise system design with ${problems.length} problems and ${lessons.length} lessons. Build an architecture, test traffic spikes and outages, then learn from the results. Free to play.`,
    crumbs:[rootCrumb],action:action('index.html','intro','Build your first system'),
    body:`<section><h2>Learn by making a design work</h2>${para('Set requirements, Design, Simulate and Evaluate. Keep assumptions distinct from observations, then use the run summary and recommendations to test one change. The simulator is free to use in your browser and the code is open source (MIT).')}<p>${link('problems/','Browse the practice problems')} or ${link('learn/','read the lessons')} before you play.</p></section><section><h2>System design interview preparation</h2>${listLinks(readingLinks.slice(2))}</section><section><h2>Start here</h2>${listLinks([['learn/intro/','Your first system'],['p/url-shortener/','URL shortener practice']])}</section><section><h2>Common questions</h2>${faqs.map(([q,a])=>`<h3>${esc(q)}</h3>${para(a)}`).join('')}</section>`
  };
  const homeData = {'@context':'https://schema.org','@graph':[
    {'@type':'WebSite','@id':SITE+'#website',name:'System Designer',url:SITE,potentialAction:{'@type':'SearchAction',target:{'@type':'EntryPoint',urlTemplate:SITE+'#/practice?q={search_term_string}'},'query-input':'required name=search_term_string'}},
    {'@type':'SoftwareApplication','@id':SITE+'#app',name:'System Designer',url:SITE,description:homeOpts.description,applicationCategory:'EducationalApplication',operatingSystem:'Any modern browser',browserRequirements:'JavaScript is required for interactive lessons and simulation.',isAccessibleForFree:true,offers:{'@type':'Offer',price:'0',priceCurrency:'USD'}},
    {'@type':'LearningResource',name:'System Designer learning library',url:SITE,learningResourceType:'Interactive system design practice',isAccessibleForFree:true,educationalLevel:'Beginner to advanced',hasPart:[{ '@type':'CollectionPage',url:SITE+'problems/'},{'@type':'CollectionPage',url:SITE+'learn/'}]},
    breadcrumb([rootCrumb]),faqData(faqs)
  ]};
  const headBlock = `  <!-- site:head:start -->\n  <link rel="stylesheet" href="assets/site.css">\n  <!-- site:head:end -->\n`;
  const earlyTheme = html => html.replace(/<!-- theme:start -->[\s\S]*?<!-- theme:end -->|<script src="assets\/theme.js"><\/script>/, () => themeHead).replace('</head>', html.includes('assets/analytics.js') ? '</head>' : '<script type="module" src="assets/analytics.js"></script>\n</head>');
  let home = earlyTheme(read('index.html'));
  if (!home.includes('assets/email-capture.js')) home = home.replace('</head>', '<script type="module" src="assets/email-capture.js"></script>\n</head>');
  home = HOME_HEAD.test(home) ? home.replace(HOME_HEAD,()=>headBlock) : home.replace('  <meta name="theme-color"',headBlock+'  <meta name="theme-color"');
  // The first screen is the game's own hero (same markup as ui/shell/home.js), inside the same frame the game draws, so the game
  // takes over without a change. The readable page (description, links, questions) follows it for readers without scripts and for search.
  const hero = heroHtml();
  const readable = `<div class="site site-below"><div class="site-prose"><p class="site-lead">${esc(homeOpts.description)}</p>${homeOpts.body}</div><footer class="site-footer"><p>System Designer · Free system design practice in your browser. Open source under the MIT License.</p><nav aria-label="Footer">${link('problems/','All problems')} ${link('learn/','All lessons')} ${link('about/','About')} ${link('privacy.html','Privacy')} ${link(REPO,'Source on GitHub')}</nav></footer></div>`;
  const homeBlock = `<!-- site:body:start -->\n<div id="app"><div class="sh-shell" data-immersive="0" data-nav="0">${navigation('index.html').replace('<script src="assets/header.js"></script>','<script src="assets/header.js" defer></script>')}<main id="content" class="sh-main" tabindex="-1"><div class="sh-view sh-view--still">${hero}<div class="sh-page sh-home-page">${readable}</div></div></main></div></div>\n  <div id="overlay"></div>\n  <noscript><p class="site site-note">JavaScript is needed to play. Read the <a href="problems/">problems</a> and <a href="learn/">lessons</a> without it.</p></noscript>\n<!-- site:body:end -->`;
  home = HOME_BODY.test(home) ? home.replace(HOME_BODY,()=>homeBlock) : home.replace(/  <div id="app">[\s\S]*?<\/noscript>/,()=>homeBlock);
  home = replaceSeoTags(home,'index.html',homeOpts,homeData);
  add('index.html',home);
  let privacy = earlyTheme(read('privacy.html'));
  privacy = privacy.replace(/<!-- site:privacy:start -->[\s\S]*?<!-- site:privacy:end -->/, '');
  privacy = replaceSeoTags(privacy,'privacy.html',{title:'Privacy',description:'What System Designer stores when you sign in, and how to delete it.'},{'@context':'https://schema.org',...breadcrumb([rootCrumb,['Privacy','privacy.html']])});
  privacy = privacy.replace(/<!-- site:header:start -->[\s\S]*?<!-- site:header:end -->/,()=>`<!-- site:header:start -->\n  ${navigation('privacy.html')}\n  <!-- site:header:end -->`);
  add('privacy.html',privacy);
  let notFound = earlyTheme(read('404.html'));
  notFound = notFound.replace(/<!-- site:header:start -->[\s\S]*?<!-- site:header:end -->/,()=>`<!-- site:header:start -->\n${navigation('404.html',{absolute:true})}\n<!-- site:header:end -->`);
  notFound = replaceSeoTags(notFound,'404.html',{title:'Page not found',description:'This page could not be found. Open Learn or Simulator, or browse the practice problems.'},{'@context':'https://schema.org','@type':'WebPage',name:'Page not found',url:SITE+'404.html'});
  outputs.set('404.html', notFound.replace('src="assets/analytics.js"', 'src="/assets/analytics.js"'));
  outputs.set('assets/site.css',read('assets/palette.css')+'\n'+read('assets/header.css')+'\n'+read('ui/shell/workspace-theme.css')+'\n'+read('tools/site-styles.css'));
  const publicFiles = Object.keys(manifest).sort();
  outputs.set('sitemap.xml',`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${publicFiles.map(f=>`  <url><loc>${canonical(f)}</loc><lastmod>${manifest[f].lastmod}</lastmod></url>`).join('\n')}\n</urlset>\n`);
  const crawlers = ['*','GPTBot','OAI-SearchBot','ChatGPT-User','ClaudeBot','Claude-SearchBot','Claude-User','PerplexityBot','Perplexity-User','Google-Extended','Googlebot','bingbot','Applebot-Extended','Amazonbot','cohere-ai'];
  outputs.set('robots.txt',`# Public reading pages and game assets are open to crawlers.\n${crawlers.map(c=>`User-agent: ${c}\nAllow: /\n`).join('\n')}\nSitemap: ${SITE}sitemap.xml\n`);
  const entries = (items,url,desc)=>items.map(item=>`- [${item.title}](${SITE+url(item)}): ${textOf(desc(item))}`).join('\n');
  const llms = `# System Design Simulator

> Free system design practice with ${problems.length} problems, ${lessons.length} lessons and a simulated traffic day.

Set requirements, Design, Simulate and Evaluate. Test spikes, outages and retries; compare reliability, speed and data safety. Figures are teaching approximations. Traffic measurements and protocol correctness checks are distinct. Adapted from System Designer by Aditya Reddy under the MIT license.

## Start here

- [Home](${SITE}): Interactive practice and common questions.
- [Problems](${SITE}problems/): Scenarios grouped by industry and difficulty.
- [Lessons](${SITE}learn/): Every lesson in track order.
- [About](${canonical(ABOUT)}): Attribution and scope.

## Interview preparation

${entries(interviews,g=>'interview/'+g.id+'/',g=>g.description)}

## Problems

${entries(problems,p=>'p/'+p.id+'/',p=>p.difficulty+'. '+p.brief)}

## Lessons

${entries(lessons,l=>'learn/'+l.id+'/',l=>l.track+'. '+l.summary)}

## Optional

- [Full text](${SITE}llms-full.txt): Interview reading and problem and lesson catalogues.
- [Sitemap](${SITE}sitemap.xml): Canonical pages and modification dates.
- [Privacy](${canonical('privacy.html')}): Stored progress and data deletion.
`;
  outputs.set('llms.txt',llms);
  outputs.set('llms-full.txt',`# System Design Simulator\n\n${textOf(homeOpts.description)}\n\n## Interview preparation\n\n${interviews.map(g=>`# ${g.title}\n${SITE}interview/${g.id}/\n\n${textOf(g.body)}`).join('\n\n')}\n\n## Problem catalogue\n\n${problems.map(p=>`### ${p.title}\n${SITE}p/${p.id}/\n${p.difficulty}; ${groups.find(g=>g.id===p.group).title}.\n${p.brief}\nAudience: ${p.requirements.users}; normal peak ≈ ${(p.requirements.peakRps*(p.traffic.curve==='drop'?.1:1)).toLocaleString('en-US')} requests/s.\nConcepts: ${p.concepts.map(id=>lessonById.get(id)?.title || id).join(', ')}.`).join('\n\n')}\n\n## Lesson catalogue\n\n${lessons.map(l=>`### ${l.title}\n${SITE}learn/${l.id}/\n${l.track}; ${l.minutes} minutes. ${l.summary}\nKey point: ${l.takeaway}`).join('\n\n')}\n`);
  outputs.set(MANIFEST,JSON.stringify(Object.fromEntries(Object.entries(manifest).sort(([a],[b])=>a.localeCompare(b))),null,2)+'\n');
  return outputs;
}
export function removeRetiredGuidePages(root) {
  root = fs.realpathSync(root);
  const manifestPath = path.join(root, MANIFEST);
  if (!fs.existsSync(manifestPath)) return;
  const previous = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  for (const file of Object.keys(previous)) {
    if (!/^guides\/(?:[a-z0-9-]+\/)?index\.html$/.test(file)) continue;
    const target = path.join(root, file);
    if (fs.existsSync(target) && fs.realpathSync(target) === target
        && !fs.lstatSync(target).isSymbolicLink()
        && fs.readFileSync(target, 'utf8').includes('<!-- Readable content generated by tools/gen-site-pages.mjs. -->')) {
      fs.unlinkSync(target);
    }
  }
}
export function writeSitePages(root=process.cwd(),options={}) {
  const outputs = buildSitePages(root,options);
  removeRetiredGuidePages(root);
  for (const [file,body] of outputs) {
    const target=path.join(root,file);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    if (!fs.existsSync(target)||fs.readFileSync(target,'utf8')!==body) fs.writeFileSync(target,body);
  }
  return outputs;
}
if (process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href) {
  if (process.argv.includes('--check')) {
    const first=buildSitePages(),second=buildSitePages();
    const stale=[...first].filter(([f,body])=>!fs.existsSync(f)||fs.readFileSync(f,'utf8')!==body).map(([f])=>f);
    if (JSON.stringify([...first])!==JSON.stringify([...second])) throw Error('Site generator is not deterministic');
    if (stale.length) throw Error('Regenerate site pages: '+stale.join(', '));
    console.log('PASS generated site matches content and is deterministic');
  } else {
    const output=writeSitePages();
    console.log(`Wrote ${[...output.keys()].filter(f=>f.endsWith('.html')).length} readable pages, crawler files and shared styles.`);
  }
}
