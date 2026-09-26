// Product-learning events for the public site. There is no analytics
// provider in this project yet: events go to window.gtag only if a provider
// is added later, and are otherwise no-ops. Nothing is stored locally.
export type PublicEvent =
 | 'calculator_started' | 'calculator_completed' | 'workout_example_viewed'
 | 'guide_to_tool' | 'tool_to_signup' | 'fit_info_viewed' | 'training_plan_cta'
 | 'related_resource_selected' | 'fit_downloaded';

export function track(event: PublicEvent, params: Record<string, string | number> = {}) {
 if (typeof window === 'undefined') return;
 const gtag = (window as any).gtag;
 if (typeof gtag === 'function') gtag('event', event, params);
}
