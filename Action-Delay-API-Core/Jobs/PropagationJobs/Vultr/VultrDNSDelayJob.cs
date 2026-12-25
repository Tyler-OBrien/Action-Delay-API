using Action_Delay_API_Core.Broker.Vultr;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services.Locations;
using FluentResults;
using Microsoft.Extensions.Options;

namespace Action_Delay_API_Core.Jobs.PropagationJobs.Vultr
{
    public class VultrDNSDelayJob : BaseTxtRecordDelayJob
    {
        private readonly IVultrAPIBroker _apiBroker;
        private VultrDNSDelayJobConfig? JobConfig => _config.VultrDelay?.DNS;

        public VultrDNSDelayJob(IVultrAPIBroker apiBroker, IOptions<LocalConfig> config, ILogger<VultrDNSDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(config, logger, queue, clickHouse, dbContext, locationProvider)
        {
            _apiBroker = apiBroker;
        }

        protected override BaseConfig? Section => JobConfig;
        protected override string QueryName => $"{JobConfig!.RecordName}.{JobConfig.ZoneName}";
        protected override string NameServer => JobConfig!.NameServer;
        protected override Task<Result<double>> UpdateRecord(string value, CancellationToken token) => _apiBroker.SetTxtRecord(_config.VultrDelay!, value, token);

        // Vultr's name servers get changes once a minute, so always starting at the same second would always wait as long.
        // The run's clock starts after this.
        public override async Task RunAction()
        {
            await Task.Delay(TimeSpan.FromSeconds(Random.Shared.NextDouble() * 60));
            await base.RunAction();
        }

        public override int TargetExecutionSecond => 48;
        public override int RunEveryMinutes => JobConfig?.RunEveryMinutes ?? 5;

        public override string Name => "Vultr DNS Delay Job";
        public override string InternalName => "vultrdns";
        public override string JobType => "VultrDelay";
        public override string JobDescription => "Delay of an updated DNS Record being reflected globally, updating a simple TXT Record via Vultr DNS";
    }
}
