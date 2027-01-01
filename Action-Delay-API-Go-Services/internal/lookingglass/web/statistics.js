'use strict';
// What the page statistics (Umami) get: only which kind of page. The title names what somebody checked, and the address
// of a result opens it.
// The campaign tags (utm_…) somebody arrived with go with the first view.
const tags = new URLSearchParams([...new URLSearchParams(location.search)].filter(([name]) => name.startsWith('utm_'))).toString();
let arrived = false;
window.probeStatistics = (type, payload) => {
	if (type === 'error') return payload; // script errors go as they are, also when they name what was checked
	const kind = (address) => '/' + new URL(address, location.href).pathname.split('/')[1];
	const own = new URL(payload.referrer || '/', location.href).origin === location.origin;
	const first = type === 'event' && !payload.name && !arrived;
	if (first) arrived = true;
	return { ...payload, title: 'Probe', url: kind(payload.url) + (first && tags ? `?${tags}` : ''), referrer: payload.referrer && own ? kind(payload.referrer) : payload.referrer };
};
