import { randomUUID } from 'node:crypto';
import { DsqlSigner } from '@aws-sdk/dsql-signer';
import pg from 'pg';
import { handlerFor } from './handler.js';

const signer = new DsqlSigner({ hostname: process.env.PGHOST, region: process.env.AWS_REGION });
let connection;

async function connect() {
	const client = new pg.Client({
		host: process.env.PGHOST,
		user: process.env.PGUSER,
		database: 'postgres',
		password: await signer.getDbConnectAuthToken(),
		ssl: true,
		connectionTimeoutMillis: 5000,
	});
	// Lambda pauses the program between requests, so a connection can end without anyone noticing
	client.on('error', () => (connection = undefined));
	await client.connect();
	return (connection = client);
}

async function read(client) {
	const value = randomUUID();
	const { rows } = await client.query({ name: 'read', text: 'SELECT $1::text AS echo, key, value FROM read_test WHERE key = 1', values: [value] });
	if (rows[0]?.echo !== value) throw new Error('Did not return our input');
}

export const handler = handlerFor('DSQL', async () => {
	const existing = connection;
	if (!existing) return read(await connect());
	try {
		await read(existing);
	} catch {
		// DSQL ends every connection after an hour at most: open a new one and ask once more
		connection = undefined;
		existing.end().catch(() => {});
		await read(await connect());
	}
});
