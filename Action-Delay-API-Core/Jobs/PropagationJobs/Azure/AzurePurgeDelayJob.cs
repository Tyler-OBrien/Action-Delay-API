using Action_Delay_API_Core.Broker.Azure;
using Action_Delay_API_Core.Broker.Google;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Errors;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS.Responses;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services.Locations;
using Microsoft.Extensions.Options;
using System.Net;

namespace Action_Delay_API_Core.Jobs.PropagationJobs.Azure
{
    public class AzurePurgeDelayJob : BaseAzureFrontDoorDelayJob
    {
        private readonly IGoogleComputeAPIBroker _googleBroker;
        private string _valueToLookFor = "";
        private bool _cachedSomewhere;

        public AzurePurgeDelayJob(IAzureAPIBroker apiBroker, IGoogleComputeAPIBroker googleBroker, IOptions<LocalConfig> config, ILogger<AzurePurgeDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(apiBroker, config, logger, queue, clickHouse, dbContext, locationProvider)
        {
            _googleBroker = googleBroker;
        }

        protected override BaseConfig? Section => _config.AzureDelay?.FrontDoor?.Purge;
        protected override string Path => $"/{FrontDoor.Purge!.ObjectName}";

        public override int TargetExecutionSecond => 46;

        public override string Name => "Azure Front Door Purge Delay Job";
        public override string InternalName => "azurepurge";
        public override string JobDescription => "Warm up a file until all locations see it cached, replace its text, purge its path from Azure Front Door and check until the new text is being served on edge";

        private const int WarmTries = 4;
        public TimeSpan WarmRetryDelay { get; set; } = TimeSpan.FromSeconds(1);

        /// <summary>Asks until the edge answers from its cache, so there is something to purge.</summary>
        public override async Task PreWarmRunLocation(Location location)
        {
            for (int i = 0; i < WarmTries; i++)
            {
                var response = await Get(location, CancellationToken.None);
                if (response.IsSuccess && response.Value.Headers?.Any(header => header.Key.Equals("X-Cache", StringComparison.OrdinalIgnoreCase) && header.Value.Contains("HIT")) == true)
                {
                    _cachedSomewhere = true;
                    return;
                }
                await Task.Delay(WarmRetryDelay);
            }
            _logger.LogInformation($"{Name}: {location.Name} has no cached copy after {WarmTries} tries, purging anyway");
        }

        public override async Task RunAction()
        {
            // Cloud Storage reads are consistent as soon as a write returns, so anything the edge fetches after the
            // purge is this run's text. Not "no-store" as for the other providers: Front Door never caches that,
            // whatever its rules say. With max-age=0 it does, and Cloud Storage still doesn't.
            _valueToLookFor = $"Date: {DateTime.UtcNow:R} GUID: {Guid.NewGuid():D} By Action-Delay-API {Program.VERSION} {_config.Location}";
            var file = FrontDoor.Purge!;
            ThrowIfFailed(await _googleBroker.UploadTextObject(file.BucketName, file.ObjectName, _valueToLookFor, file.ServiceAccountJson, CancellationToken.None,
                "public, max-age=0"), "updating the file to purge");
            // Without a cached copy, the new text shows up at once whether the purge works or not.
            if (!_cachedSomewhere) throw new CustomAPIError("No location has the file cached, so there is nothing to purge");
            await RunRepeatableAction();
        }

        public override async Task RunRepeatableAction() =>
            JobData.APIResponseTimeUtc = ThrowIfFailed(await _apiBroker.PurgeFrontDoor(_config.AzureDelay!, Path, CancellationToken.None), "purging Azure Front Door");

        protected override bool SeesChange(SerializableHttpResponse response) =>
            response.StatusCode == HttpStatusCode.OK && response.Body == _valueToLookFor;
    }
}
