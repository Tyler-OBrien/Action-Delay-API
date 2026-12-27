interface Env {
	API_KEY: string;
	DB: D1Database;
	QUEUE: Queue<Message>;
}

interface Message {
	id: string;
	sentAt: number;
	colo: string;
}

const KEEP_DAYS = 30;

export default {
	async fetch(request, env) {
		if (!env.API_KEY || request.headers.get('apikey') !== env.API_KEY) return new Response('Bad Human', { status: 403 });
		const url = new URL(request.url);

		if (request.method === 'POST' && url.pathname === '/send') {
			const message: Message = { id: crypto.randomUUID(), sentAt: Date.now(), colo: String(request.cf?.colo ?? '') };
			try {
				await env.QUEUE.send(message);
			} catch (error) {
				return Response.json({ error: `Queue did not take the message: ${error}` }, { status: 502 });
			}
			// The clock in a Worker only moves on when something from outside comes back, such as the queue's answer
			return Response.json({ ...message, sendMs: Date.now() - message.sentAt });
		}

		if (request.method === 'GET' && url.pathname === '/result') {
			const row = await env.DB.prepare(
				'SELECT sent_at AS sentAt, received_at AS receivedAt, attempts, sent_colo AS sentColo, received_colo AS receivedColo FROM messages WHERE id = ?1',
			)
				.bind(url.searchParams.get('id') ?? '')
				.first();
			// Not there yet is a normal answer while we wait, so it isn't an error
			return Response.json({ received: row !== null, ...row });
		}

		return new Response('Not found', { status: 404 });
	},

	async queue(batch, env) {
		const receivedAt = Date.now();
		const colo = await currentColo();
		for (const { body, attempts } of batch.messages) await save(env, body, receivedAt, attempts, colo);
	},

	async scheduled(_controller, env) {
		await env.DB.prepare('DELETE FROM messages WHERE sent_at < ?1')
			.bind(Date.now() - KEEP_DAYS * 86_400_000)
			.run();
	},
} satisfies ExportedHandler<Env, Message>;

/**
 * Tries a few times before giving up. If all fail, the queue delivers the message again later, and `attempts`
 * tells Core that the saved time is not when it first arrived. Queues can also deliver twice: the first row counts.
 */
async function save(env: Env, message: Message, receivedAt: number, attempts: number, colo: string) {
	for (let attempt = 1; ; attempt++) {
		try {
			await env.DB.prepare('INSERT OR IGNORE INTO messages (id, sent_at, received_at, attempts, sent_colo, received_colo) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
				.bind(message.id, message.sentAt, receivedAt, attempts, message.colo, colo)
				.run();
			return;
		} catch (error) {
			if (attempt === 5) throw error;
			await scheduler.wait(250 * 2 ** attempt);
		}
	}
}

/** A queue handler isn't told where it runs, so it asks. */
async function currentColo() {
	try {
		const trace = await (await fetch('https://www.cloudflare.com/cdn-cgi/trace', { signal: AbortSignal.timeout(3000) })).text();
		return /^colo=(\w+)$/m.exec(trace)?.[1] ?? '';
	} catch {
		return '';
	}
}
