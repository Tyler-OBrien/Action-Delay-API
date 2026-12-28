using Action_Delay_API_Core.Broker;
using Action_Delay_API_Core.Models.CloudflareAPI.PurgeCache;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services;
using Action_Delay_API_Core.Services.Locations;
using Microsoft.Extensions.Options;

namespace Action_Delay_API_Core.Jobs
{
    /// <summary>The single URL purge test with a URL of its own, purged by the tag it is cached under.</summary>
    public class CacheTagDelayJob : CacheDelayJob
    {
        public CacheTagDelayJob(ICloudflareAPIBroker apiBroker, IOptions<LocalConfig> config, ILogger<CacheTagDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider, IPurgeText purgeText) : base(apiBroker, config, logger, queue, clickHouse, dbContext, locationProvider, purgeText) { }

        protected override CacheTagDelayJobConfig? JobConfig => _config.CacheTagJob;

        protected override PurgeCacheRequest PurgeRequest => new() { Tags = [JobConfig!.Tag] };

        public override string Name => "Purge by Tag Delay Job";

        public override string InternalName => "purgetag";

        public override string JobDescription => "Warm up an endpoint until all locations see cache response headers, update the endpoint's response text, call the Purge by Tag API and check until the new text is being served on edge";

        public override int TargetExecutionSecond => 18;
    }
}
