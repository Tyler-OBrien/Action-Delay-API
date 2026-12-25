using Action_Delay_API_Core.Broker.Vercel;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services.Locations;
using FluentResults;
using Microsoft.Extensions.Options;

namespace Action_Delay_API_Core.Jobs.PropagationJobs.Vercel
{
    public class VercelDNSDelayJob : BaseTxtRecordDelayJob
    {
        private readonly IVercelAPIBroker _apiBroker;
        private VercelDNSDelayJobConfig? JobConfig => _config.VercelDelay?.DNS;

        public VercelDNSDelayJob(IVercelAPIBroker apiBroker, IOptions<LocalConfig> config, ILogger<VercelDNSDelayJob> logger, IQueue queue, IClickHouseService clickHouse, ActionDelayDatabaseContext dbContext, ILocationProvider locationProvider) : base(config, logger, queue, clickHouse, dbContext, locationProvider)
        {
            _apiBroker = apiBroker;
        }

        protected override BaseConfig? Section => JobConfig;
        protected override string QueryName => $"{JobConfig!.RecordName}.{JobConfig.ZoneName}";
        protected override string NameServer => JobConfig!.NameServer;
        protected override Task<Result<double>> UpdateRecord(string value, CancellationToken token) => _apiBroker.SetTxtRecord(_config.VercelDelay!, value, token);

        public override int TargetExecutionSecond => 38;
        public override int RunEveryMinutes => JobConfig?.RunEveryMinutes ?? 5;

        public override string Name => "Vercel DNS Delay Job";
        public override string InternalName => "verceldns";
        public override string JobType => "VercelDelay";
        public override string JobDescription => "Delay of an updated DNS Record being reflected globally, updating a simple TXT Record via Vercel DNS";
    }
}
