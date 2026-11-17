// Product-learning events for the public site. Events go to Google Analytics
// through window.gtag, which prerender.mjs adds to public pages when
// VITE_GA_MEASUREMENT_ID is set; otherwise they are no-ops. Nothing is stored locally.
export type PublicEvent =
 | 'calculator_started' | 'calculator_completed' | 'workout_example_viewed'
 | 'guide_to_tool' | 'tool_to_signup' | 'fit_info_viewed' | 'training_plan_cta'
 | 'related_resource_selected' | 'fit_downloaded';

export function track(event: PublicEvent, params: Record<string, string | number> = {}) {
 if (typeof window === 'undefined') return;
 const gtag = (window as any).gtag;
 if (typeof gtag === 'function') gtag('event', event, params);
}
