/** Comparable configuration changes, with original collection identifiers. */
export const PROPAGATION_JOBS: Record<string, {label:string; purpose:string; context:string}> = {
  googledns: {label:'Google Cloud DNS', purpose:'dns-update', context:'Updates a TXT record and probes for the new value.'},
  awsdns: {label:'AWS Route 53', purpose:'dns-update', context:'Updates a TXT record and probes for the new value. Runs every 2 minutes.'},
  dns: {label:'Cloudflare DNS · Paid', purpose:'dns-update', context:'Updates a TXT record and probes for the new value.'},
  dnsfree: {label:'Cloudflare DNS · Free', purpose:'dns-update', context:'Updates a TXT record and probes for the new value.'},
  googlearmor: {label:'Google Cloud Armor', purpose:'custom-rule-update', context:'Updates a rule blocking a marker header and probes for the block. Polls every 10 seconds initially, then every 5 seconds after 90 seconds; longer waits use backoff.'},
  awswaf: {label:'AWS WAF', purpose:'custom-rule-update', context:'Adds a rule blocking every country and probes for the block, then removes it. Runs every 30 minutes.'},
  waf: {label:'Cloudflare Custom Rules', purpose:'custom-rule-update', context:'Updates a blocking rule matching hostname and path, then probes for the block. Polling intervals differ from Cloud Armor.'},
  googlelb: {label:'Google Load Balancer · Redirect', purpose:'redirect-update', context:'Updates a URL-map redirect target and probes for the new Location header. Polls every 10 seconds initially, then every 5 seconds after 60 seconds; longer waits use backoff.'},
  googlepurge: {label:'Google Cloud CDN · Purge', purpose:'purge', context:'Replaces a cached file, invalidates its URL and probes for the new text. Runs every 20 minutes.'},
  awspurge: {label:'AWS CloudFront · Purge', purpose:'purge', context:'Replaces a cached file, invalidates its path and probes for the new text. Runs every 20 minutes.'},
  purge: {label:'Cloudflare · Purge by URL', purpose:'purge', context:'Changes a cached response, purges its URL and probes for the new text.'},
  pagerule: {label:'Cloudflare Page Rules · Redirect', purpose:'redirect-update', context:'Updates a redirect target and probes for the new Location header. Polling intervals differ from Google Load Balancer.'},
};
export const PROPAGATION_COMPARISONS = [
  {id:'propagation-google-cloudflare', label:'Google vs Cloudflare propagation', description:'Compare tested DNS, blocking-rule, purge and redirect changes. These are different operations, so the overview has no overall ranking.', jobs:['googledns','dns','dnsfree','googlearmor','waf','googlepurge','purge','googlelb','pagerule']},
  {id:'propagation-dns', label:'DNS updates', description:'TXT-record update propagation across Google Cloud DNS, AWS Route 53 and Cloudflare paid and free zones.', jobs:['googledns','awsdns','dns','dnsfree']},
  {id:'propagation-blocking-rules', label:'Blocking rules', description:'Cloud Armor, AWS WAF and Cloudflare Custom Rules: how long until probes observe the updated block? Polling intervals differ.', jobs:['googlearmor','awswaf','waf']},
  {id:'propagation-purge', label:'Cache purges', description:'Cloud CDN and CloudFront invalidations and Cloudflare Purge by URL: how long until probes get the new text?', jobs:['googlepurge','awspurge','purge']},
  {id:'propagation-redirects', label:'Redirect changes', description:'Google Load Balancer URL-map redirects and Cloudflare Page Rules: how long until probes see the new redirect target? Polling intervals differ.', jobs:['googlelb','pagerule']},
];
