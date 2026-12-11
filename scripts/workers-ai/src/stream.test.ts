// Run with: pnpm test   (node --test, no dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import { processLineByLine } from './stream.ts';

/** A stream that hands the text over in the given pieces (or one piece per `size` bytes). */
function streamOf(text: string, size = 1 << 20): ReadableStream {
	const bytes = new TextEncoder().encode(text);
	return new ReadableStream({
		start(controller) {
			for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.subarray(i, i + size));
			controller.close();
		},
	});
}
const data = (chunk: object) => `data: ${JSON.stringify(chunk)}\n\n`;
const delta = (d: object, extra: object = {}) => data({ choices: [{ index: 0, delta: d }], ...extra });

test('Workers AI format: counts response chunks, ignores the empty usage chunk', async () => {
	const sse = data({ response: 'Hello' }) + data({ response: ' world' }) + data({ response: '', usage: { completion_tokens: 2 } }) + 'data: [DONE]\n\n';
	const result = await processLineByLine(streamOf(sse));
	assert.equal(result.chunks.map((c) => c.token).join(''), 'Hello world');
	assert.equal(result.tokens, 2);
});

test('OpenAI format: reads content and both reasoning fields', async () => {
	const sse =
		delta({ role: 'assistant', content: '' }) +
		delta({ reasoning_content: 'think ' }) +
		delta({ reasoning: 'more ' }) +
		delta({ content: 'answer' }) +
		data({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) +
		'data: [DONE]\n\n';
	const result = await processLineByLine(streamOf(sse));
	assert.equal(result.chunks.map((c) => c.token).join(''), 'think more answer');
	assert.equal(result.tokens, 3);
});

test('multi-token chunks: the largest usage count wins, and is not summed', async () => {
	const sse =
		delta({ content: 'several tokens here' }, { usage: { completion_tokens: 3 } }) +
		delta({ content: ' and more' }, { usage: { completion_tokens: 5 } }) +
		data({ choices: [], usage: { completion_tokens: 5 } }) +
		'data: [DONE]\n\n';
	assert.equal((await processLineByLine(streamOf(sse))).tokens, 5);
});

test('a multi-byte character split across reads survives', async () => {
	const sse = data({ response: 'héllo — 你好 🙂' }) + data({ response: ' ok' });
	for (const size of [1, 2, 3, 5, 7]) {
		const result = await processLineByLine(streamOf(sse, size));
		assert.equal(result.chunks.map((c) => c.token).join(''), 'héllo — 你好 🙂 ok', `read size ${size}`);
	}
});

test('comments, event lines and CRLF endings do not lose the chunks after them', async () => {
	const sse = ': keep-alive\r\n\r\nevent: message\r\n' + `data: ${JSON.stringify({ response: 'a' })}\r\n\r\n` + 'data: not json\r\n\r\n' + `data: ${JSON.stringify({ response: 'b' })}\r\n\r\n` + 'data: [DONE]\r\n\r\n' + data({ response: 'after done' });
	const result = await processLineByLine(streamOf(sse));
	assert.equal(result.chunks.map((c) => c.token).join(''), 'ab');
});

test('a last line with no newline is still read', async () => {
	const sse = data({ response: 'a' }) + `data: ${JSON.stringify({ response: 'b' })}`;
	assert.equal((await processLineByLine(streamOf(sse))).tokens, 2);
});

test('a stream with no text fails and says what it did hold', async () => {
	const sse = delta({ role: 'assistant', tool_calls: [] }) + data({ choices: [{ index: 0, delta: {}, finish_reason: 'length' }], usage: { completion_tokens: 100 } }) + 'data: [DONE]\n\n';
	await assert.rejects(processLineByLine(streamOf(sse)), (error: Error) => {
		assert.equal(error.name, 'CustomError');
		assert.match(error.message, /^Empty Stream Response, no tokens returned\. 2 chunks without text, finish_reason length, delta keys role\/tool_calls, usage reports 100 tokens\.$/);
		return true;
	});
});

test('an empty stream fails as instantly done', async () => {
	await assert.rejects(processLineByLine(streamOf('')), /Instantly Done/);
});
