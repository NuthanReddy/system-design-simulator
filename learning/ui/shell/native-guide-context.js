export const NATIVE_GUIDES = Object.freeze(Object.fromEntries(
  ['url-shortener', 'social-feed', 'rate-limiter-service', 'notification-service', 'chat-app']
    .map(id => [id + '-walkthrough', id])));
const STAGES = new Set(['requirements', 'design', 'simulate', 'evaluate']);
const ALIASES = { 'set-requirements': 'requirements', clarify: 'requirements', numbers: 'requirements',
  draw: 'design', day: 'simulate', 'traffic-day': 'simulate', debrief: 'evaluate', summary: 'evaluate' };
export function nativeGuideStage(stage = 'requirements') {
  return STAGES.has(stage) ? stage : Object.hasOwn(ALIASES, stage) ? ALIASES[stage] : 'requirements';
}
export function nativeGuideEntry() {
  return null;
}
export function nativeGuideReturn() {
  // Saved attempts retain their metadata, but retired articles never remain live UI destinations.
  return null;
}
