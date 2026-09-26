import React from 'react';
import {Link} from 'react-router-dom';
import {AdSlot, PageHead, PublicLayout} from './components';
import {PageMeta} from './site';

export interface Source {label: string; href?: string; note?: string}

// Guide/hub layout: headline + lede + dates, readable prose column, and a
// sticky aside with the page outline and the tools that apply what it teaches.
export default function Article({meta, lede, outline, tools, sources, methodology, children}: {
 meta: PageMeta;
 lede: React.ReactNode;
 outline: {id: string; label: string}[];
 tools?: {to: string; label: string}[];
 sources?: Source[];
 methodology?: React.ReactNode;
 children: React.ReactNode;
}) {
 return (
  <PublicLayout meta={meta}>
   <PageHead meta={meta} lede={lede}/>
   <div className="wrap article-layout">
    <article className="prose">
     {children}
     {methodology && (
      <section aria-labelledby="method">
       <h2 id="method">How this guide was written</h2>
       {methodology}
      </section>
     )}
     {sources && sources.length > 0 && (
      <section aria-labelledby="sources">
       <h2 id="sources">Sources</h2>
       <ul>
        {sources.map(s => (
         <li key={s.label}>{s.href ? <a href={s.href} rel="noopener" target="_blank">{s.label}</a> : s.label}{s.note ? ` — ${s.note}` : ''}</li>
        ))}
       </ul>
      </section>
     )}
    </article>
    <aside className="aside" aria-label="On this page">
     <h2>On this page</h2>
     <ul>{outline.map(o => <li key={o.id}><a href={`#${o.id}`}>{o.label}</a></li>)}</ul>
     {tools && tools.length > 0 && (
      <>
       <h2>Put it into practice</h2>
       <ul>{tools.map(t => <li key={t.to}><Link to={t.to} data-track="guide_to_tool">{t.label}</Link></li>)}</ul>
      </>
     )}
    </aside>
   </div>
   <AdSlot slot="article"/>
  </PublicLayout>
 );
}
