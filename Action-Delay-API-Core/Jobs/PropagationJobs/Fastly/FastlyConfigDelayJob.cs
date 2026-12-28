using Action_Delay_API_Core.Broker.Fastly;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS.Responses;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services.Locations;
using FluentResults;
using Microsoft.Extensions.Options;

namespace Action_Delay_API_Core.Jobs.PropagationJobs.Fastly
{
    public class FastlyConfigDelayJob : BaseFastlyDelayJob
    {
        private string _target = "";

        public FastlyConfigDelayJob(IFastlyBroker fastlyBroker, IOptions<LocalConfig> config, ILogger<FastlyConfigDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(fastlyBroker, config, logger, queue, clickHouse, dbContext, locationProvider)
        {
        }

        protected override FastlyServiceDelayJobConfig? Section => _config.FastlyDelay?.Config;
        protected override string Path => "/redirect";

        // 5 minutes past the dictionary job: changes in one account seconds apart reached the edge at the same moment.
        public override int TargetExecutionSecond => 5 * 60 + 44;
        // Every run leaves a version behind that Fastly keeps for good.
        public override int RunEveryMinutes => Section?.RunEveryMinutes ?? 30;

        public override string Name => "Fastly Config Update Delay Job";
        public override string InternalName => "fastlyconfig";
        public override string JobDescription => "Point a redirect at a new address in a new version of a Fastly service, activate that version and request the redirect until all locations get the new address";

        public override async Task RunAction()
        {
            _target = $"https://example.com/{Guid.NewGuid():N}";
            await RunRepeatableAction();
        }

        protected override Task<Result<double>> Change() =>
            _fastlyBroker.DeploySnippet(FastlyConfig.Token, Section!.ServiceId, "target", $"set req.http.X-Target = \"{_target}\";", CancellationToken.None);

        protected override bool SeesChange(SerializableHttpResponse response) =>
            response.Headers?.Any(header => header.Key.Equals("Location", StringComparison.OrdinalIgnoreCase) && header.Value == _target) == true;
    }
}
