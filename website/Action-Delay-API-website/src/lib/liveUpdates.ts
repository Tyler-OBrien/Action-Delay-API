import { API_URL } from './provider';

/** What a run is doing now, as the API sends it. */
export interface LiveJob {
  jobName: string;
  status: string | null;
  runLength: number | null;
  runTime: string | null;
}

/**
 * Follows one job (`{ job }`) or the jobs of one type (`{ type }`) while their runs are going on, and
 * shows in `status` whether that works.
 */
export function followLive(topic: { job: string } | { type: string }, status: HTMLElement, onJob: (job: LiveJob) => void) {
  const show = (text: string, connected: boolean) => {
    status.innerText = text;
    status.classList.toggle('websocket-connected', connected);
  };
  const source = new EventSource(`${API_URL}/v2/live?${new URLSearchParams(topic)}`);
  source.onopen = () => show('Live updates: connected', true);
  source.onerror = () => {
    show('Reconnecting: Not Live', false);
    // The browser connects again by itself, except after an error answer.
    if (source.readyState === EventSource.CLOSED) setTimeout(() => followLive(topic, status, onJob), 5000);
  };
  source.addEventListener('job', (event) => {
    show(`Live updates: connected - Last Update: ${new Date().toLocaleTimeString()}`, true);
    onJob(JSON.parse(event.data));
  });
}
