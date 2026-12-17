import React, {useEffect} from 'react';
import {Link, Navigate, useParams} from 'react-router-dom';
import {ArrowLeft, ArrowRight, BookOpen, Check, Clock, Lightbulb} from 'lucide-react';
import type {GuideProgress} from '../hooks/useGuideProgress';
import {guideMinutes} from './Learn';
import './learn.css';

export default function LearnGuide({progress}: {progress: GuideProgress}) {
 const {slug} = useParams();
 const {steps, markRead} = progress;
 const index = steps.findIndex(step => step.guide.slug === slug);

 useEffect(() => { if (slug && index >= 0) markRead(slug); }, [index, markRead, slug]);

 if (index < 0) return <Navigate to="/learn" replace/>;
 const {guide, done, note} = steps[index];
 const next = steps[index + 1]?.guide;

 return (
  <article className="learn learn-guide">
   <Link to="/learn" className="learn-back"><ArrowLeft size={16} aria-hidden="true"/> All guides</Link>
   <div className="kicker">Step {index + 1} of {steps.length}</div>
   <h1>{guide.title}</h1>
   <p className="learn-lede">{guide.payoff}</p>
   <div className="learn-meta">
    {!progress.loaded ? null : done
     ? <span className="learn-chip is-done"><Check size={12} aria-hidden="true"/> {guide.doneLabel}</span>
     : <span className="learn-chip">To do</span>}
    <span><Clock size={12} aria-hidden="true"/> {guideMinutes(guide)} min read</span>
   </div>

   {note && <p className="learn-tip">{note}</p>}

   <section className="learn-why" aria-label="Why it matters">
    <h2>Why it matters</h2>
    <p>{guide.why}</p>
   </section>

   <h2 className="learn-section-title">How to do it</h2>
   <ol className="learn-howto">
    {guide.steps.map(step => <li key={step}>{step}</li>)}
   </ol>

   {guide.tip && (
    <p className="learn-tip"><Lightbulb size={18} aria-hidden="true"/> <span>{guide.tip}</span></p>
   )}

   <div className="learn-actions">
    <Link className="learn-button" to={guide.cta.to}>{guide.cta.label} <ArrowRight size={16} aria-hidden="true"/></Link>
    {next && <Link className="learn-button is-quiet" to={`/learn/${next.slug}`}>Next: {next.title}</Link>}
   </div>

   <a className="learn-pick learn-next-read" href={guide.next.path} onClick={() => markRead(guide.next.path)}>
    <BookOpen size={18} aria-hidden="true"/>
    <span className="learn-label">Go deeper</span>
    <strong>{guide.next.label}</strong>
   </a>
  </article>
 );
}
