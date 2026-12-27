import { DynamoDBClient, GetItemCommand } from '@aws-sdk/client-dynamodb';
import { handlerFor } from './handler.js';

const client = new DynamoDBClient();
const request = { TableName: process.env.TABLE, Key: { id: { S: '1' } }, ConsistentRead: true };

export const handler = handlerFor('DynamoDB', async () => {
	const { Item } = await client.send(new GetItemCommand(request));
	if (!Item?.value?.S) throw new Error('The row is missing');
});
