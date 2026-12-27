import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { DynamoDBClient, GetItemCommand, PutItemCommand } from '@aws-sdk/client-dynamodb';
import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';

const KEEP_DAYS = 30;
const { APIKEY_SHA256 = '', QUEUE_URL: QueueUrl, TABLE: TableName } = process.env;
const allowed = Buffer.from(APIKEY_SHA256, 'hex');
const sqs = new SQSClient();
const db = new DynamoDBClient();

/** Called by the queue with messages, and by Core over HTTPS. */
export const handler = async (event) => {
	const now = Date.now();
	return event.Records ? receive(event.Records, now) : answer(event);
};

async function answer({ headers, rawPath, queryStringParameters, requestContext }) {
	const key = createHash('sha256').update(headers?.apikey ?? '').digest();
	if (allowed.length !== key.length || !timingSafeEqual(key, allowed)) return json(403, { error: 'Bad Human' });

	const route = `${requestContext.http.method} ${rawPath}`;
	if (route === 'POST /send') return send();
	if (route === 'GET /result') return result(queryStringParameters?.id);
	return json(404, { error: 'Not found' });
}

async function send() {
	const message = { id: randomUUID(), sentAt: Date.now() };
	try {
		await sqs.send(new SendMessageCommand({ QueueUrl, MessageBody: JSON.stringify(message) }));
	} catch (error) {
		console.error(error);
		return json(502, { error: `Queue did not take the message: ${error.name}` });
	}
	return json(200, { ...message, sendMs: Date.now() - message.sentAt });
}

/** If saving fails, the queue delivers the message again later, and `attempts` tells Core that the saved time is not when it first arrived. */
async function receive(records, receivedAt) {
	for (const { body, attributes } of records) {
		const { id, sentAt } = JSON.parse(body);
		const item = { sentAt, receivedAt, attempts: Number(attributes.ApproximateReceiveCount), expires: Math.floor(sentAt / 1000) + KEEP_DAYS * 86_400 };
		try {
			await db.send(new PutItemCommand({
				TableName,
				Item: { id: { S: id }, ...Object.fromEntries(Object.entries(item).map(([name, value]) => [name, { N: String(value) }])) },
				ConditionExpression: 'attribute_not_exists(id)', // SQS can deliver twice: the first time counts
			}));
		} catch (error) {
			if (error.name !== 'ConditionalCheckFailedException') throw error;
		}
	}
}

async function result(id) {
	if (!id) return json(400, { error: 'No id' });
	const { Item } = await db.send(new GetItemCommand({ TableName, Key: { id: { S: id } }, ConsistentRead: true }));
	// Not there yet is a normal answer while we wait, so it isn't an error
	if (!Item) return json(200, { received: false });
	return json(200, { received: true, sentAt: Number(Item.sentAt.N), receivedAt: Number(Item.receivedAt.N), attempts: Number(Item.attempts.N) });
}

const json = (statusCode, body) => ({ statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
