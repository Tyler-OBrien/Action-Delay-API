import { createHash, timingSafeEqual } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';

const { APIKEY_SHA256 = '', QUEUE_URL: QueueUrl, ARRIVALS_URL, ARRIVALS_KEY } = process.env;
const allowed = Buffer.from(APIKEY_SHA256, 'hex');
const sqs = new SQSClient();

/** Called by the queue with messages, and by Core over HTTPS. */
export const handler = async (event) => {
	const now = Date.now();
	return event.Records ? receive(event.Records, now) : answer(event);
};

async function answer({ headers, rawPath, queryStringParameters, requestContext }) {
	const key = createHash('sha256').update(headers?.apikey ?? '').digest();
	if (allowed.length !== key.length || !timingSafeEqual(key, allowed)) return json(403, { error: 'Bad Human' });

	const id = queryStringParameters?.id;
	// Counts from 1. Core sends a message again when nothing arrived for ten minutes.
	const attempt = Number(queryStringParameters?.attempt) || 1;
	if (`${requestContext.http.method} ${rawPath}` !== 'POST /send' || !id) return json(404, { error: 'Not found' });

	const sentAt = Date.now();
	try {
		await sqs.send(new SendMessageCommand({ QueueUrl, MessageBody: JSON.stringify({ id, attempt }) }));
	} catch (error) {
		console.error(error);
		return json(502, { error: `Queue did not take the message: ${error.name}` });
	}
	return json(200, { sentAt, sendMs: Date.now() - sentAt });
}

async function receive(records, receivedAt) {
	for (const { body, attributes } of records) {
		const { id, attempt = 1 } = JSON.parse(body);
		await report({ job: 'awsqueue', id, receivedAt, attempt: Math.max(Number(attributes.ApproximateReceiveCount), attempt) });
	}
}

/**
 * Tells our API when the message arrived. If all tries fail, the queue delivers the message again later, and `attempt`
 * tells Core that this is not when it first arrived. SQS can also deliver twice: the API takes the first report.
 */
async function report(arrival) {
	for (let tries = 1; ; tries++) {
		try {
			const response = await fetch(ARRIVALS_URL, {
				method: 'POST',
				headers: { apikey: ARRIVALS_KEY, 'content-type': 'application/json' },
				body: JSON.stringify([arrival]),
				signal: AbortSignal.timeout(2000),
			});
			if (response.ok) return;
			throw new Error(`Our API answered ${response.status}: ${(await response.text()).slice(0, 200)}`);
		} catch (error) {
			if (tries === 3) throw error;
			await setTimeout(300 * tries);
		}
	}
}

const json = (statusCode, body) => ({ statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
