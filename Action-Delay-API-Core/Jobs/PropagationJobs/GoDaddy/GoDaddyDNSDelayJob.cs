using Action_Delay_API_Core.Broker.GoDaddy;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services.Locations;
using FluentResults;
using Microsoft.Extensions.Options;

namespace Action_Delay_API_Core.Jobs.PropagationJobs.GoDaddy
{
    public class GoDaddyDNSDelayJob : BaseTxtRecordDelayJob
    {
        private readonly IGoDaddyAPIBroker _apiBroker;
        private GoDaddyDNSDelayJobConfig? JobConfig => _config.GoDaddyDelay?.DNS;

        public GoDaddyDNSDelayJob(IGoDaddyAPIBroker apiBroker, IOptions<LocalConfig> config, ILogger<GoDaddyDNSDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(config, logger, queue, clickHouse, dbContext, locationProvider)
        {
            _apiBroker = apiBroker;
        }

        protected override BaseConfig? Section => JobConfig;
        protected override string QueryName => $"{JobConfig!.RecordName}.{JobConfig.ZoneName}";
        protected override string NameServer => JobConfig!.NameServer;
        protected override Task<Result<double>> UpdateRecord(string value, CancellationToken token) => _apiBroker.SetTxtRecord(_config.GoDaddyDelay!, value, token);

        public override int TargetExecutionSecond => 58;
        public override int RunEveryMinutes => JobConfig?.RunEveryMinutes ?? 5;

        public override string Name => "GoDaddy DNS Delay Job";
        public override string InternalName => "godaddydns";
        public override string JobType => "GoDaddyDelay";
        public override string JobDescription => "Delay of an updated DNS Record being reflected globally, updating a simple TXT Record via GoDaddy DNS";
    }
}
