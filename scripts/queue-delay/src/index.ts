interface Env {
	API_KEY: string;
	ARRIVALS_KEY: string;
	ARRIVALS_URL: string;
	QUEUE: Queue<Message>;
}

interface Message {
	id: string;
	/** Counts from 1. Core sends a message again when nothing arrived for ten minutes. */
	attempt: number;
}

export default {
	async fetch(request, env) {
		if (!env.API_KEY || request.headers.get('apikey') !== env.API_KEY) return new Response('Bad Human', { status: 403 });
		const url = new URL(request.url);
		const id = url.searchParams.get('id');
		const attempt = Number(url.searchParams.get('attempt')) || 1;
		if (request.method !== 'POST' || url.pathname !== '/send' || !id) return new Response('Not found', { status: 404 });

		const sentAt = Date.now();
		try {
			await env.QUEUE.send({ id, attempt });
		} catch (error) {
			return Response.json({ error: `Queue did not take the message: ${error}` }, { status: 502 });
		}
		// The clock in a Worker only moves on when something from outside comes back, such as the queue's answer
		return Response.json({ sentAt, sendMs: Date.now() - sentAt });
	},

	async queue(batch, env) {
		const receivedAt = Date.now();
		for (const { body, attempts } of batch.messages) await report(env, body.id, receivedAt, Math.max(attempts, body.attempt ?? 1));
	},
} satisfies ExportedHandler<Env, Message>;

/**
 * Tells our API when the message arrived. Tries a few times before giving up. If all fail, the queue delivers the
 * message again later, and `attempt` tells Core that this is not when it first arrived. Queues can also deliver
 * twice: the API takes the first report.
 */
async function report(env: Env, id: string, receivedAt: number, attempt: number) {
	for (let tries = 1; ; tries++) {
		try {
			const response = await fetch(env.ARRIVALS_URL, {
				method: 'POST',
				headers: { apikey: env.ARRIVALS_KEY, 'content-type': 'application/json' },
				body: JSON.stringify([{ job: 'queue', id, receivedAt, attempt }]),
				signal: AbortSignal.timeout(5000),
			});
			if (response.ok) return;
			throw new Error(`Our API answered ${response.status}: ${(await response.text()).slice(0, 200)}`);
		} catch (error) {
			if (tries === 5) throw error;
			await scheduler.wait(250 * 2 ** tries);
		}
	}
}
