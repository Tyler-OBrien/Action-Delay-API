import { createHash, timingSafeEqual } from 'node:crypto';

const allowed = Buffer.from(process.env.APIKEY_SHA256 ?? '', 'hex');

/** Answers only requests with Core's key, and times `read`. */
export const handlerFor = (name, read) => async (event) => {
	const key = createHash('sha256').update(event.headers?.apikey ?? '').digest();
	if (allowed.length !== key.length || !timingSafeEqual(key, allowed)) return { statusCode: 403, body: 'Bad Human' };

	const started = performance.now();
	const headers = () => ({ 'x-adp-dur': String(Math.round(performance.now() - started)) });
	try {
		await read();
		return { statusCode: 200, headers: headers(), body: '' };
	} catch (error) {
		console.error(error);
		return { statusCode: 500, headers: headers(), body: `Error ${name} GET: ${error.name}: ${error.message}` };
	}
};
