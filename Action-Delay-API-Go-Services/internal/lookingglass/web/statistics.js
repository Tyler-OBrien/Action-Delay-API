'use strict';
// What the page statistics (Umami) get: only which kind of page. The title names what somebody checked, and the address
// of a result opens it.
window.probeStatistics = (type, payload) => {
	const kind = (address) => '/' + new URL(address, location.href).pathname.split('/')[1];
	const own = new URL(payload.referrer || '/', location.href).origin === location.origin;
	return { ...payload, title: 'Probe', url: kind(payload.url), referrer: payload.referrer && own ? kind(payload.referrer) : payload.referrer };
};
