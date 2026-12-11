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
	let decoder = new TextDecoder('utf-8');
	let reader = readableStream.getReader();
	let { done, value } = await reader.read();
	let line = '';
	var output: StreamResponse[] = [];
	// The largest usage.completion_tokens seen. Not a sum: the last chunk repeats the running total.
	var completionTokens = 0;
	var lastError: string | null = null;
	var errorParsingCount = 0;
	var instantlyDone: boolean = done;
	let lastToken = Date.now();
	while (!done) {
		let segment = decoder.decode(value);

		for (let character of segment) {
			if (character === '\n' && line.length > 0) {
				if (line.endsWith('[DONE]')) {
					done = true;
					break;
				}
				var findPosition = line.indexOf('{');
				var findLastPosition = line.lastIndexOf('}');
				if (findLastPosition == -1 || findLastPosition == -1) {
					lastError = `Failed to parse json out of ${line}, got first pos ${findPosition}, last ${findLastPosition}`;
					errorParsingCount++;
					console.log(lastError);
					break;
				}
				var jsonString = line.substring(findPosition, findLastPosition + 1);
				try {
					var parsedData = JSON.parse(jsonString);
					var reported = Number(parsedData?.usage?.completion_tokens);
					if (reported > completionTokens) completionTokens = reported;

					var text = chunkText(parsedData);
					if (text.length > 0) {
						output.push({
							token: text,
							delay: Date.now() - lastToken,
						});
						lastToken = Date.now();
					} else if (!isKnownChunk(parsedData)) {
						lastError = `Failed to parse ${jsonString} out of ${line}, nothing in response ${JSON.stringify(parsedData)}`;
						errorParsingCount++;
						console.log(lastError);
					}
				} catch (error) {
					console.error(error);
					lastError = `Failed to parse ${jsonString} out of ${line}, error: ${error}`;
					errorParsingCount++;
					console.log(lastError);
				}

				line = '';
			} else {
				line += character;
			}
		}

		let result = await reader.read();
		done = result.done;
		value = result.value;
	}
	if (output.length == 0) {
		let extraErrorInfo = '';
		if (lastError) extraErrorInfo = ' ' + lastError + ` Error Count: ${errorParsingCount}`;
		if (instantlyDone) extraErrorInfo = ' Instantly Done.';
		throw new CustomError('Empty Stream Response, no tokens returned.' + extraErrorInfo);
	}
	// Some models send several tokens per chunk, so the model's own count wins when it is larger.
	return { chunks: output, tokens: Math.max(output.length, completionTokens) };
}
