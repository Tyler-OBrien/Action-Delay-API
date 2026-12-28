using Action_Delay_API_Core.Broker.Vercel;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS.Responses;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services;
using Action_Delay_API_Core.Services.Locations;
using Microsoft.Extensions.Options;
using System.Net;

namespace Action_Delay_API_Core.Jobs.PropagationJobs.Vercel
{
    public class VercelPurgeDelayJob : BaseVercelDelayJob
    {
        private readonly IPurgeText _purgeText;
        private string _valueToLookFor = "";

        public VercelPurgeDelayJob(IVercelAPIBroker apiBroker, IOptions<LocalConfig> config, ILogger<VercelPurgeDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider, IPurgeText purgeText) : base(apiBroker, config, logger, queue, clickHouse, dbContext, locationProvider)
        {
            _purgeText = purgeText;
        }

        protected override BaseConfig? Section => _config.VercelDelay?.Purge;
        protected override string Path => "/purge";

        public override int TargetExecutionSecond => 20 * 60 + 52;

        public override string Name => "Vercel Purge Delay Job";
        public override string InternalName => "vercelpurge";
        public override string JobDescription => "Warm up a file until all locations see it cached, replace its text, purge its cache tag from Vercel and check until the new text is being served on edge";

        // Done within half a second at most locations, so that is where the few questions we can afford go
        public override TimeSpan CalculateBackoff(double totalWaitTimeInSeconds) => totalWaitTimeInSeconds switch
        {
            < 0.6 => TimeSpan.FromSeconds(0.2),
            <= 2 => TimeSpan.FromSeconds(0.5),
            _ => base.CalculateBackoff(totalWaitTimeInSeconds),
        };

        private const int WarmTries = 4;
        public TimeSpan WarmRetryDelay { get; set; } = TimeSpan.FromSeconds(1);

        /// <summary>Asks until the edge answers from its cache, so there is something to purge.</summary>
        public override async Task PreWarmRunLocation(Location location)
        {
            for (int i = 0; i < WarmTries; i++)
            {
                var response = await Get(location, CancellationToken.None);
                if (response.IsSuccess && Header(response.Value, "X-Vercel-Cache") == "HIT") return;
                await Task.Delay(WarmRetryDelay);
            }
            _logger.LogInformation($"{Name}: {location.Name} has no cached copy after {WarmTries} tries, purging anyway");
        }

        public override async Task RunAction()
        {
            _valueToLookFor = await _purgeText.Replace(InternalName, CancellationToken.None);
            await RunRepeatableAction();
        }

        // Deleted rather than invalidated: Vercel answers the first request after an invalidation with the old text.
        public override async Task RunRepeatableAction() =>
            JobData.APIResponseTimeUtc = ThrowIfFailed(await _apiBroker.PurgeTag(VercelConfig, "purge-probe", CancellationToken.None), "purging Vercel");

        protected override bool SeesChange(SerializableHttpResponse response) =>
            response.StatusCode == HttpStatusCode.OK && response.Body == _valueToLookFor;
    }
}
