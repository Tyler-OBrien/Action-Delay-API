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
    public class FastlyDictionaryDelayJob : BaseFastlyDelayJob
    {
        private string _value = "";

        public FastlyDictionaryDelayJob(IFastlyBroker fastlyBroker, IOptions<LocalConfig> config, ILogger<FastlyDictionaryDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(fastlyBroker, config, logger, queue, clickHouse, dbContext, locationProvider)
        {
        }

        protected override FastlyServiceDelayJobConfig? Section => _config.FastlyDelay?.Dictionary;
        protected override string Path => "/value";

        public override int TargetExecutionSecond => 44;
        public override int RunEveryMinutes => Section?.RunEveryMinutes ?? 20;

        public override string Name => "Fastly Dictionary Update Delay Job";
        public override string InternalName => "fastlydictionary";
        public override string JobDescription => "Change a value in a Fastly dictionary, which needs no new version of the service, and request a page that shows it until all locations get the new value";

        public override async Task RunAction()
        {
            _value = Guid.NewGuid().ToString("N");
            await RunRepeatableAction();
        }

        protected override Task<Result<double>> Change() =>
            _fastlyBroker.SetDictionaryItem(FastlyConfig.Token, Section!.ServiceId, Section.DictionaryId!, "value", _value, CancellationToken.None);

        protected override bool SeesChange(SerializableHttpResponse response) => response.Body == _value;
    }
}
