// The greeting for the rider's own clock; a missing name leaves just the greeting.
export function greeting(name: string, now = new Date()): string {
 const hour = now.getHours();
 const part = hour >= 4 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 18 ? 'Good afternoon' : 'Good evening';
 const firstName = name.trim().split(/\s+/)[0];
 return firstName ? `${part}, ${firstName}.` : `${part}.`;
}
