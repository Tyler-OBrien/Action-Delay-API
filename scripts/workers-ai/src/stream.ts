export interface StreamResponse {
	token: string;
	delay: number;
}

export interface StreamResult {
	/** One entry per chunk that carried text. */
	chunks: StreamResponse[];
	/** Generated tokens: the model's own count when it reports one, otherwise the number of text chunks. */
	tokens: number;
}

export class CustomError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'CustomError';
	}
}

/**
 * The text one stream chunk carries, or '' if it carries none. Workers AI's own format puts it in
 * `response`; OpenAI-style models put it in `choices[0].delta`, where reasoning models use
 * `reasoning_content` or `reasoning` while they think.
 */
export function chunkText(parsed: any): string {
	const delta = parsed?.choices?.[0]?.delta;
	const text = parsed?.response || delta?.content || delta?.reasoning_content || delta?.reasoning || '';
	return typeof text === 'string' ? text : String(text);
}

/** Chunks we understand even when they carry no text: role/finish deltas, usage totals, tool calls. */
function isKnownChunk(parsed: any): boolean {
	return parsed?.response != null || Array.isArray(parsed?.choices) || parsed?.usage != null || parsed?.tool_calls != null;
}

export async function processLineByLine(readableStream: ReadableStream): Promise<StreamResult> {
	const decoder = new TextDecoder('utf-8');
	const reader = readableStream.getReader();
	const output: StreamResponse[] = [];
	// The largest usage.completion_tokens seen. Not a sum: the last chunk repeats the running total.
	let completionTokens = 0;
	let lastError: string | null = null;
	let errorParsingCount = 0;
	// What the text-less chunks held, for the error when a stream has no text at all.
	let knownChunks = 0;
	const deltaKeys = new Set<string>();
	const finishReasons = new Set<string>();
	let lastToken = Date.now();
	let sawDone = false;

	const fail = (message: string) => {
		lastError = message;
		errorParsingCount++;
		console.log(message);
	};

	const handleLine = (rawLine: string) => {
		const line = rawLine.trim(); // also drops the \r of a \r\n line ending
		if (line.length == 0 || line.startsWith(':')) return; // blank separator or SSE comment (keep-alive)
		if (line.endsWith('[DONE]')) {
			sawDone = true;
			return;
		}
		const findPosition = line.indexOf('{');
		const findLastPosition = line.lastIndexOf('}');
		if (findPosition == -1 || findLastPosition < findPosition) {
			if (line.startsWith('data:')) fail(`Failed to parse json out of ${line}, got first pos ${findPosition}, last ${findLastPosition}`);
			return; // other SSE fields (event:, id:, retry:) carry no chunk
		}
		const jsonString = line.substring(findPosition, findLastPosition + 1);
		let parsedData: any;
		try {
			parsedData = JSON.parse(jsonString);
		} catch (error) {
			fail(`Failed to parse ${jsonString} out of ${line}, error: ${error}`);
			return;
		}
		const reported = Number(parsedData?.usage?.completion_tokens);
		if (reported > completionTokens) completionTokens = reported;

		const text = chunkText(parsedData);
		if (text.length > 0) {
			output.push({ token: text, delay: Date.now() - lastToken });
			lastToken = Date.now();
		} else if (isKnownChunk(parsedData)) {
			knownChunks++;
			const choice = parsedData?.choices?.[0];
			for (const key of Object.keys(choice?.delta ?? {})) deltaKeys.add(key);
			if (choice?.finish_reason) finishReasons.add(String(choice.finish_reason));
		} else {
			fail(`Failed to parse ${jsonString} out of ${line}, nothing in response ${JSON.stringify(parsedData)}`);
		}
	};

	let line = '';
	let { done, value } = await reader.read();
	const instantlyDone: boolean = done;
	while (!done && !sawDone) {
		// stream: true keeps a multi-byte character that is split across two reads intact.
		line += decoder.decode(value, { stream: true });
		let newline: number;
		while (!sawDone && (newline = line.indexOf('\n')) !== -1) {
			handleLine(line.substring(0, newline));
			line = line.substring(newline + 1);
		}
		if (sawDone) break;
		({ done, value } = await reader.read());
	}
	// A last line with no newline after it.
	if (!sawDone) handleLine(line + decoder.decode());

	if (output.length == 0) {
		let extraErrorInfo = '';
		if (knownChunks > 0) {
			extraErrorInfo += ` ${knownChunks} chunks without text`;
			if (finishReasons.size > 0) extraErrorInfo += `, finish_reason ${[...finishReasons].join('/')}`;
			if (deltaKeys.size > 0) extraErrorInfo += `, delta keys ${[...deltaKeys].join('/')}`;
			if (completionTokens > 0) extraErrorInfo += `, usage reports ${completionTokens} tokens`;
			extraErrorInfo += '.';
		}
		if (lastError) extraErrorInfo += ' ' + lastError + ` Error Count: ${errorParsingCount}`;
		if (instantlyDone) extraErrorInfo = ' Instantly Done.';
		throw new CustomError('Empty Stream Response, no tokens returned.' + extraErrorInfo);
	}
	// Some models send several tokens per chunk, so the model's own count wins when it is larger.
	return { chunks: output, tokens: Math.max(output.length, completionTokens) };
}
