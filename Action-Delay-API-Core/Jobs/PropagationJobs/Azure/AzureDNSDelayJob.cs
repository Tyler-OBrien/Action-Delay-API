using Action_Delay_API_Core.Broker.Azure;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services.Locations;
using FluentResults;
using Microsoft.Extensions.Options;

namespace Action_Delay_API_Core.Jobs.PropagationJobs.Azure
{
    public class AzureDNSDelayJob : BaseTxtRecordDelayJob
    {
        private readonly IAzureAPIBroker _apiBroker;
        private AzureDNSDelayJobConfig? JobConfig => _config.AzureDelay?.DNS;

        public AzureDNSDelayJob(IAzureAPIBroker apiBroker, IOptions<LocalConfig> config, ILogger<AzureDNSDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(config, logger, queue, clickHouse, dbContext, locationProvider)
        {
            _apiBroker = apiBroker;
        }

        protected override BaseConfig? Section => JobConfig;
        protected override string QueryName => $"{JobConfig!.RecordName}.{JobConfig.ZoneName}";
        protected override string NameServer => JobConfig!.NameServer;
        protected override Task<Result<double>> UpdateRecord(string value, CancellationToken token) => _apiBroker.SetTxtRecord(_config.AzureDelay!, value, token);

        public override int TargetExecutionSecond => 28;
        public override int RunEveryMinutes => JobConfig?.RunEveryMinutes ?? 5;

        public override string Name => "Azure DNS Delay Job";
        public override string InternalName => "azuredns";
        public override string JobType => "AzureDelay";
        public override string JobDescription => "Delay of an updated DNS Record being reflected globally, updating a simple TXT Record via Azure DNS";
    }
}
