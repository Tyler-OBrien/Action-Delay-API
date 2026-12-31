using Action_Delay_API_Core.Models.NATS;

namespace Action_Delay_API_Core.Models.Local
{
    public class LocalConfig
    {
        public string CoreName { get; set; }

        public string SENTRY_DSN { get; set; }

        public string API_ENDPOINT { get; set; }

        public string NATSConnectionURL { get; set; }
        public string? NATSConnectionURLClickhouse { get; set; }

        public bool UsingNATS { get; set; }

        public bool NATSRequestCompression { get; set; }


        public bool? BackgroundLocationDataRefresh { get; set; }

        public List<string>? BackgroundRefreshProviders { get; set; }

        public string PostgresConnectionString { get; set; }

        /// <summary>Where the purge tests' text is served. Without it, Core doesn't wait for the copies of the database.</summary>
        public PurgeTextConfig? PurgeText { get; set; }


        /// <summary>Every row written to ClickHouse is also published to NATS JetStream, for the other servers.</summary>
        public bool SendClickhouseResultsToNATS { get; set; }

        /// <summary>
        /// Rows are only published to NATS JetStream and never written to ClickHouse from here. clickhouse-sync inserts
        /// them, on every server that has a copy, so a restart of ClickHouse loses nothing. Needs clickhouse-sync to run.
        /// </summary>
        public bool ClickhouseOnlyThroughNATS { get; set; }

        public string ClickhouseConnectionString { get; set; }

        /// <summary>For tests: every request to a provider goes to this address instead, so none can reach a real account.</summary>
        public string? ProviderStandIn { get; set; }

        public string ActionDelayProxySecret { get; set; }






        public string Location { get; set; }

        public string NodeName { get; set; }

        public List<Location> Locations { get; set; }

        /// <summary>Floor on how small the roster service is allowed to shrink the fleet. 0 disables the check.</summary>
        public int Min_Locations { get; set; }

        public LocationRosterConfig? LocationRoster { get; set; }

        public WorkerDelayJobConfig? DelayJob { get; set; }
        public WorkerDelayJobConfig? WorkerDelayJobTesting { get; set; }

        public WfPDelayJobConfig? WfPJob { get; set; }


        public DNSDelayJobConfig? DNSJob { get; set; }
        public DNSDelayJobConfig? DNSJobFree { get; set; }

        public DNSDelayJobConfig? BunnyDNSJob { get; set; }
        public GoogleCloudDNSDelayJobConfig? GoogleCloudDNSJob { get; set; }
        public GoogleCloudLoadBalancerDelayJobConfig? GoogleCloudLoadBalancerJob { get; set; }
        public GoogleCloudArmorDelayJobConfig? GoogleCloudArmorJob { get; set; }
        public GoogleCloudCDNPurgeDelayJobConfig? GoogleCloudCDNPurgeJob { get; set; }
        public AWSDelayConfig? AWSDelay { get; set; }
        public AzureDelayConfig? AzureDelay { get; set; }
        public VercelDelayConfig? VercelDelay { get; set; }
        public VultrDelayConfig? VultrDelay { get; set; }
        public GoDaddyDelayConfig? GoDaddyDelay { get; set; }
        public FastlyPurgeDelayJobConfig? FastlyPurgeJob { get; set; }

        public FastlyDelayConfig? FastlyDelay { get; set; }
        public BunnyEdgeScriptDelayJobConfig? BunnyEdgeScriptJob { get; set; }
        public BunnyEdgeRuleDelayJobConfig? BunnyEdgeRuleJob { get; set; }
        public BunnyUploadReplicationDelayJobConfig? BunnyUploadReplicationJob { get; set; }
        public BunnyCacheDelayJobConfig? BunnyCacheJob { get; set; }
        public BunnyShieldRuleDelayJobConfig? BunnyShieldRuleJob { get; set; }


        public CustomRuleUpdateConfig? WAFJob { get; set; }
        public CacheDelayJobConfig? CacheJob { get; set; }
        public CacheTagDelayJobConfig? CacheTagJob { get; set; }
        public ZoneAnalyticDelayJob? ZoneAnalyticsDelayJob { get; set; }
        public PageRuleUpdateConfig? PageRuleJob { get; set; }
        public AIConfig? AI { get; set; }


        public WorkerAnalyticDelayJob? WorkerAnalyticsDelayJob { get; set; }
        public WorkerLogsDelayJob? WorkerLogsDelayJob { get; set; }
        public QueueDelayJob? QueueDelayJob { get; set; }
        public QueueDelayJob? AWSQueueDelayJob { get; set; }
        public QueueDelayJob? FastlyLogDelayJob { get; set; }

        public CustomHostnamesDelayJob? CustomHostnamesDelayJob { get; set; }
        public CertificateRenewalDelayJob? CertRenewalDelayJob { get; set; }

        public CloudflareLogpushDelayJob? CloudflareLogpushDelayJob { get; set; }
        public BunnyLogForwarderDelayJob? BunnyLogForwarderDelayJob { get; set; }
        public PerfConfig? PerfConfig { get; set; }



    }

    public class CloudflareLogpushDelayJob : BaseConfig
    {

        public string API_Key { get; set; }
    }

    public class BunnyLogForwarderDelayJob : BaseConfig
    {

        public string AccessKey { get; set; }
    }

    public class PerfConfig : BaseConfig
    {
        // .NET reads an empty list in the settings as null, hence the defaults.
        public List<DownloadJobGeneric> BasicDownloadJobList { get; set; } = new();

        public List<UploadS3Job> S3Jobs { get; set; } = new();
        public List<DownloadS3Job> S3DownloadJobs { get; set; } = new();
        public List<UploadJobGeneric> UploadJobs { get; set; } = new();

        // Seconds of each minute the perf probes are spread across (see PerfSplay). Null = 45, 0 = fire everything at once.
        public int? SplayWindowSeconds { get; set; }

        // Sent with every request, just basic auth on endpoints
        public string Secret { get; set; }
    }

    public abstract class PerfJobGeneric
    {
        // For targets billed or limited per request, aligned to the clock: 10 runs at :00, :10, :20. Null = every minute.
        public int? RunEveryMinutes { get; set; }

        // The first location asks at this second of the minute and the others follow one second apart. Without it, all
        // locations of a test ask within a moment, which is too much at once for the functions of one AWS account or a
        // very small server.
        public int? StartSecond { get; set; }

        // For Azure Blob Storage: signs every request with this key of the storage account.
        public string? AzureStorageKey { get; set; }

        public bool IsDue(DateTime nowUtc) => nowUtc.Ticks / TimeSpan.TicksPerMinute % Math.Max(1, RunEveryMinutes ?? 1) == 0;
    }

    public class DownloadJobGeneric : PerfJobGeneric
    {
        public string Name { get; set; }

        public string Description { get; set; }

        public string Endpoint { get; set; }

        public string PrewarmEndpoint { get; set; }

        public Dictionary<string, string>? CustomHeaders { get; set; }

        public string[]? AllowedEdgeLocations { get; set; }
        public Dictionary<string, string>? EdgeLocationCustomDNSNameserverOverride { get; set; }

        public Dictionary<string, NetType>? EdgeLocationForceNetType { get; set; }


        public string? CustomDNSNameserver { get; set; }
        public string? DNSResolveOverride { get; set; }

        public NetType? ForceNetType { get; set; }

        public bool DisablePrewarmup { get; set; }
        
        public bool NoConnectionKeepAlive { get; set; }

        // 3 = HTTP/3 only, 1 = HTTP/1.1 only. Null = HTTP/2 where the server has it.
        public int? HttpType { get; set; }

        public int? CountOfRequests { get; set; }

        // Fire at the start of the run instead of taking a slot in the minute, e.g. for cold start tests.
        public bool DisableSplay { get; set; }
    }


    public class UploadJobGeneric : PerfJobGeneric
    {
        public string Name { get; set; }

        public string Description { get; set; }

        public string Endpoint { get; set; }

        public string PrewarmEndpoint { get; set; }

        public int? Size { get; set; }



        public Dictionary<string, string> CustomHeaders { get; set; }

        public string[] AllowedEdgeLocations { get; set; }

        public NetType? ForceNetType { get; set; }

        public bool? CheckUploadedContentHash { get; set; }

        public bool DisableSplay { get; set; }
    }


    public class DownloadS3Job : PerfJobGeneric
    {
        public string Name { get; set; }

        public string Description { get; set; }

        public string Endpoint { get; set; }

        public string BucketName { get; set; }

        public string Region { get; set; }

        public string AccessKey { get; set; }

        public string SecretKey { get; set; }

        public string[] AllowedEdgeLocations { get; set; }

        public NetType? ForceNetType { get; set; }

        public string? ObjectName { get; set; }

        public bool? UsePathStyle { get; set; }

        // Fastly doesn't take signatures in the address.
        public bool SignInHeaders { get; set; }

        public bool DisableSplay { get; set; }
    }

    public class UploadS3Job : PerfJobGeneric
    {
        public string Name { get; set; }

        public string Description { get; set; }

        public string Endpoint { get; set; }

        public bool? UnsignedPayload { get; set; }

        public int? Size { get; set; }

        public string BucketName { get; set; }

        public string Region { get; set; }

        public string AccessKey { get; set; }

        public string SecretKey { get; set; }

        public string[] AllowedEdgeLocations { get; set; }

        public NetType? ForceNetType { get; set; }
        public bool? CheckUploadedContentHash { get; set; }

        public bool? KeepOldAndDumpToDiskOnMisMatch { get; set; }

        public bool? DeleteWithVersionId { get; set; }

        public bool? UsePathStyle { get; set; }

        // Fastly doesn't take signatures in the address.
        public bool SignInHeaders { get; set; }

        public bool DisableSplay { get; set; }
    }

    public class CertificateRenewalDelayJob : BaseConfig
    {
        public string API_Key { get; set; }

        public string ZoneId { get; set; }

        public string TargetHostname { get; set; }

        public string[] OtherCertificateHostnames { get; set; }

    }

    public class CustomHostnamesDelayJob : BaseConfig
    {
        public string API_Key { get; set; }

        public string ZoneId { get; set; }

        public string TargetHostname { get; set; }

    }

    public class WorkerAnalyticDelayJob : BaseConfig
    {
        public string API_Key { get; set; }

        public string ScriptName { get; set; }

        public string AccountId { get; set; }

    }

    /// <summary>The Worker in scripts/queue-delay, the Lambda function in scripts/queue-delay-aws or the service in scripts/fastly-log-delay.</summary>
    public class QueueDelayJob : BaseConfig
    {
        // Without a slash at the end
        public string Endpoint { get; set; }

        public string API_Key { get; set; }
    }

    public class WorkerLogsDelayJob : BaseConfig
    {
        public string API_Key { get; set; }

        public string ScriptName { get; set; }

        public string AccountId { get; set; }

    }


    public class AIConfig : BaseConfig
    {
        public string API_Key { get; set; }
        public string AccountId { get; set; }
        public string AIWorkerHostname { get; set; }
        public string AIWorkerSecret { get; set; }
        public List<string> Locations { get; set; }

    }

    public class PageRuleUpdateConfig : BaseConfig
    {
        public string API_Key { get; set; }
        public string ZoneId { get; set; }

        public string PageRuleId { get; set; }

        public string PageRuleHostname { get; set; }

    }

    public class ZoneAnalyticDelayJob : BaseConfig
    {
        public string API_Key { get; set; }

        public string ZoneId { get; set; }

    }
    public class WfPDelayJobConfig : BaseConfig
    {
        public string API_Key { get; set; }

        public string AccountId { get; set; }

        public string ScriptName { get; set; }

        public string NamespaceName { get; set; }



        public string ScriptUrl { get; set; }

    }


    public class WorkerDelayJobConfig : BaseConfig
    {
        public string API_Key { get; set; }

        public string AccountId { get; set; }

        public string ScriptName { get; set; }


        public string ScriptUrl { get; set; }

    }

    public class BunnyEdgeScriptDelayJobConfig : BaseConfig
    {
        public string API_Key { get; set; }

        public string ScriptId { get; set; }

        public string ScriptUrl { get; set; }

    }

    public class BunnyShieldRuleDelayJobConfig : BaseConfig
    {
        public string API_Key { get; set; }

        /// <summary>Id of an existing custom WAF rule on a Shield zone that is in Block mode; the job rewrites its value every run.</summary>
        public string RuleId { get; set; }

        /// <summary>Hostname of the pull zone the Shield zone protects.</summary>
        public string TargetHostname { get; set; }
    }

    public class BunnyEdgeRuleDelayJobConfig : BaseConfig
    {
        public string API_Key { get; set; }

        public string ZoneId { get; set; }

        public string TargetBaseHostname { get; set; }


        public string EdgeRuleGuid { get; set; }

    }


    public class BunnyUploadReplicationDelayJobConfig : BaseConfig
    {
        public string API_Key { get; set; }

        public string StorageAccount { get; set; }

        public string Url { get; set; }

    }

    public class DNSDelayJobConfig : BaseConfig
    {
        public string API_Key { get; set; }
        public string ZoneId { get; set; }

        public string RecordId { get; set; }
        public string Name { get; set; }
        public string NameServers { get; set; }

    }

    public class GoogleCloudDNSDelayJobConfig : BaseConfig
    {
        // Service-account JSON key (inline). Used to mint an OAuth2 bearer token for DNS record writes.
        public string ServiceAccountJson { get; set; }
        public string ProjectId { get; set; }
        public string ZoneName { get; set; }
        public string RecordName { get; set; }
        public string NameServers { get; set; }

        // Every query is billed, see BaseJob.RunEveryMinutes. Null = 1.
        public int? RunEveryMinutes { get; set; }
    }

    public class GoogleCloudLoadBalancerDelayJobConfig : BaseConfig
    {
        // Service-account JSON key (inline). Used to mint an OAuth2 bearer token for compute writes.
        public string ServiceAccountJson { get; set; }
        public string ProjectId { get; set; }
        public string UrlMapName { get; set; }
        public string PathMatcherName { get; set; }

        // Full selfLink of the backend service the path matcher falls back to. Sent on every patch
        // because pathMatchers is replaced wholesale, and a path matcher must name a default.
        public string DefaultService { get; set; }

        // Fixed path the redirect rule matches on; only the redirect target changes per run.
        public string ProbePath { get; set; }

        // Hostname resolving to the load balancer's anycast VIP.
        public string LbHostname { get; set; }

        // Base hostname the probe path is redirected to; the per-run marker is prefixed onto it.
        public string TargetRedirectHostname { get; set; }
    }

    public class GoogleCloudArmorDelayJobConfig : BaseConfig
    {
        // Service-account JSON key (inline). Used to mint an OAuth2 bearer token for compute writes.
        public string ServiceAccountJson { get; set; }
        public string ProjectId { get; set; }
        public string SecurityPolicyName { get; set; }

        // Priority of the rule the job rewrites each run. The rule must already exist.
        public int RulePriority { get; set; }

        // Request header carrying the per-run marker the Cloud Armor rule matches on.
        public string ProbeHeaderName { get; set; }

        // A path the backend serves 200 for, so the pre-propagation state is unambiguous.
        public string ProbePath { get; set; }

        // Hostname resolving to the load balancer's anycast VIP.
        public string LbHostname { get; set; }

        // Every probe is billed, see BaseJob.RunEveryMinutes. Null = 1.
        public int? RunEveryMinutes { get; set; }
    }

    public class FastlyPurgeDelayJobConfig : BaseConfig
    {
        public string Hostname { get; set; }

        // Every probe is billed, see BaseJob.RunEveryMinutes. Null = 5.
        public int? RunEveryMinutes { get; set; }
    }

    /// <summary>The services in scripts/fastly-delay. One token for both jobs; each job is on when its section is there and not disabled.</summary>
    public class FastlyDelayConfig
    {
        public string Token { get; set; }

        public FastlyServiceDelayJobConfig? Config { get; set; }
        public FastlyServiceDelayJobConfig? Dictionary { get; set; }
    }

    public class FastlyServiceDelayJobConfig : BaseConfig
    {
        public string ServiceId { get; set; }
        public string Hostname { get; set; }

        // Only for the dictionary job.
        public string? DictionaryId { get; set; }

        // Every probe is billed, see BaseJob.RunEveryMinutes. Null = 30 for the config, 20 for the dictionary.
        public int? RunEveryMinutes { get; set; }
    }

    /// <summary>The AWS delay jobs. One key for all four; each job is on when its section is there and not disabled.</summary>
    public class AWSDelayConfig
    {
        public string AccessKeyId { get; set; }
        public string SecretAccessKey { get; set; }

        public AWSDNSDelayJobConfig? DNS { get; set; }
        public AWSFunctionDelayJobConfig? Function { get; set; }
        public AWSPurgeDelayJobConfig? Purge { get; set; }
        public AWSWAFDelayJobConfig? WAF { get; set; }
    }

    public class AWSDNSDelayJobConfig : BaseConfig
    {
        public string HostedZoneId { get; set; }
        public string RecordName { get; set; }
        public string NameServer { get; set; }

        // Every query is billed, see BaseJob.RunEveryMinutes. Null = 2.
        public int? RunEveryMinutes { get; set; }
    }

    public class AWSFunctionDelayJobConfig : BaseConfig
    {
        public string FunctionName { get; set; }

        // Address the function answers on.
        public string Url { get; set; }

        // Every probe is billed, see BaseJob.RunEveryMinutes. Null = 5.
        public int? RunEveryMinutes { get; set; }
    }

    public class AWSPurgeDelayJobConfig : BaseConfig
    {
        // Bucket behind the distribution, and the object in it the job rewrites each run.
        public string BucketName { get; set; }
        public string ObjectName { get; set; }
        public string DistributionId { get; set; }
        public string Hostname { get; set; }

        // Purges after the first 1,000 a month are billed, see BaseJob.RunEveryMinutes. Null = 20.
        public int? RunEveryMinutes { get; set; }
    }

    public class AWSWAFDelayJobConfig : BaseConfig
    {
        // Web ACL of a distribution used for nothing else: the job blocks everybody on it while it runs.
        public string WebAclName { get; set; }
        public string WebAclId { get; set; }
        public string Url { get; set; }

        // The free plan has 1 million requests a month, see BaseJob.RunEveryMinutes. Null = 30.
        public int? RunEveryMinutes { get; set; }
    }

    /// <summary>The Vercel delay jobs. They all change one small project, see scripts/vercel-delay.</summary>
    public class VercelDelayConfig
    {
        public string Token { get; set; }
        public string TeamId { get; set; }
        public string ProjectId { get; set; }
        public string Hostname { get; set; }

        // For all but DNS. The free plan has 1 million requests a month, see BaseVercelDelayJob. Null = 30.
        public int? RunEveryMinutes { get; set; }

        public BaseConfig? Purge { get; set; }
        public VercelRuleDelayJobConfig? Firewall { get; set; }
        public VercelDNSDelayJobConfig? DNS { get; set; }
    }

    public class VercelDNSDelayJobConfig : BaseConfig
    {
        // Its own: a token limited to the project, which is all the other jobs need, can't reach domains.
        public string Token { get; set; }
        public string ZoneName { get; set; }

        // Within the zone: "probe", not "probe.example.com".
        public string RecordName { get; set; }
        public string NameServer { get; set; }

        // Lookups don't count as requests, so more often than the others. Null = 5.
        public int? RunEveryMinutes { get; set; }
    }

    public class VercelRuleDelayJobConfig : BaseConfig
    {
        public string RuleId { get; set; }
    }

    /// <summary>The Vultr delay jobs. The key is a service user's, with DNS as its only permission.</summary>
    public class VultrDelayConfig
    {
        public string ApiKey { get; set; }

        public VultrDNSDelayJobConfig? DNS { get; set; }
    }

    public class VultrDNSDelayJobConfig : BaseConfig
    {
        public string ZoneName { get; set; }

        // Within the zone: "probe", not "probe.example.com". Vultr's API takes the record's ID, the locations ask for its name.
        public string RecordName { get; set; }
        public string RecordId { get; set; }
        public string NameServer { get; set; }

        // Null = 5.
        public int? RunEveryMinutes { get; set; }
    }

    /// <summary>The GoDaddy delay jobs. The token may only read domains and change DNS, but in the whole account, and lasts a year at most.</summary>
    public class GoDaddyDelayConfig
    {
        public string ApiToken { get; set; }

        public GoDaddyDNSDelayJobConfig? DNS { get; set; }
    }

    public class GoDaddyDNSDelayJobConfig : BaseConfig
    {
        public string ZoneName { get; set; }

        // Within the zone, like Vultr's
        public string RecordName { get; set; }
        public string RecordId { get; set; }
        public string NameServer { get; set; }

        // Null = 5.
        public int? RunEveryMinutes { get; set; }
    }

    /// <summary>The Azure delay jobs, with the app registration they sign in as. What it needs is in scripts/azure-delay.</summary>
    public class AzureDelayConfig
    {
        public string TenantId { get; set; }
        public string ClientId { get; set; }
        public string ClientSecret { get; set; }
        public string SubscriptionId { get; set; }
        public string ResourceGroup { get; set; }

        public AzureDNSDelayJobConfig? DNS { get; set; }
        public AzureFrontDoorConfig? FrontDoor { get; set; }
    }

    /// <summary>The Front Door jobs. They share one small Front Door, see scripts/azure-delay.</summary>
    public class AzureFrontDoorConfig
    {
        public string ProfileName { get; set; }
        public string EndpointName { get; set; }
        public string Hostname { get; set; }

        // Every probe is billed, see BaseJob.RunEveryMinutes. Null = 20.
        public int? RunEveryMinutes { get; set; }

        public BaseConfig? Purge { get; set; }
        public AzureFirewallDelayJobConfig? Firewall { get; set; }
    }

    public class AzureFirewallDelayJobConfig : BaseConfig
    {
        // Used for nothing else: the job replaces every rule in it.
        public string PolicyName { get; set; }
    }

    public class AzureDNSDelayJobConfig : BaseConfig
    {
        public string ZoneName { get; set; }

        // Within the zone: "probe", not "probe.example.com".
        public string RecordName { get; set; }
        public string NameServer { get; set; }

        // Every query is billed, see BaseJob.RunEveryMinutes. Null = 5.
        public int? RunEveryMinutes { get; set; }
    }

    public class GoogleCloudCDNPurgeDelayJobConfig : BaseConfig
    {
        // Service-account JSON key (inline). Used to mint OAuth2 bearer tokens for storage and compute writes.
        public string ServiceAccountJson { get; set; }
        public string ProjectId { get; set; }

        // Must not be the map GoogleCloudLoadBalancerJob patches: an invalidation is an operation on the map.
        public string UrlMapName { get; set; }

        // Bucket behind the map's CDN-enabled backend bucket, and the object in it the job rewrites each run.
        public string BucketName { get; set; }
        public string ObjectName { get; set; }

        // Hostname the map serves the object on.
        public string Hostname { get; set; }

        // Every probe is billed, see BaseJob.RunEveryMinutes. Null = 20.
        public int? RunEveryMinutes { get; set; }
    }

    public class CustomRuleUpdateConfig : BaseConfig
    {
        public string API_Key { get; set; }
        public string ZoneId { get; set; }

        public string RuleSetId { get; set; }
        public string RuleId { get; set; }

        public string HostName { get; set; }

    }

    public class PurgeTextConfig
    {
        // Our REST API's address of the texts, without the job's name
        public string Url { get; set; }

        // The servers which read a copy of the database, as their X-Location-Header spells them
        public List<string> Copies { get; set; } = new();
    }

    public class CacheDelayJobConfig : BaseConfig
    {
        public string API_Key { get; set; }
        public string ZoneId { get; set; }

        public string URL { get; set; }

        public string ProxyURL { get; set; }

        public string ProxyAPIKey { get; set; }

    }

    public class CacheTagDelayJobConfig : CacheDelayJobConfig
    {
        // What the URL answers with in its Cache-Tag header
        public string Tag { get; set; }
    }

    public class BunnyCacheDelayJobConfig : BaseConfig
    {
        public string API_Key { get; set; }

        public string URL { get; set; }
    }

    public class BaseConfig
    {
        public bool? Enabled { get; set; }

        /// <summary>Propagation jobs: overlap each location's probes (see BasePropagationJob.OverlapProbes).</summary>
        public bool? OverlapProbes { get; set; }
    }
}
