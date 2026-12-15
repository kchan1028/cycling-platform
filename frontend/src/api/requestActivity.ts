// One delay per continuous stretch of activity, even when requests overlap.
let pending = 0;
let visible = false;
let timer: ReturnType<typeof setTimeout>;
const listeners = new Set<() => void>();

export function subscribeToRequests(listener: () => void) {
 listeners.add(listener);
 return () => { listeners.delete(listener); };
}

export function isLoading() {
 return visible;
}

function setVisible(next: boolean) {
 if (visible === next) return;
 visible = next;
 listeners.forEach(listener => listener());
}

export function trackRequest<T>(request: Promise<T>): Promise<T> {
 if (++pending === 1) timer = setTimeout(() => setVisible(true), 400);
 return request.finally(() => {
  if (--pending === 0) {
   clearTimeout(timer);
   setVisible(false);
  }
 });
}
