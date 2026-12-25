using Action_Delay_Api_HealthChecks.Alerting;
using Action_Delay_Api_HealthChecks.Roster;

namespace Action_Delay_Api_HealthChecks
{
    public class Worker : BackgroundService
    {
        /// <summary>Cold starts alert on nothing until the roster has settled.</summary>
        private const int ColdStartQuietCycles = 2;

        private readonly RosterAlerter _alerter;
        private readonly LocalConfig _localConfig;
        private readonly ILogger<Worker> _logger;
        private readonly NATSQueue _natsQueue;
        private readonly RosterOptions _options;
        private readonly LocationProber _prober;
        private readonly RosterStateRepository _stateRepository;
        private readonly RosterStore _store;

        private int _completedCycles;
        private bool _restoredFromDisk;
        private RosterState _state = new();

        public Worker(ILogger<Worker> logger, LocalConfig localConfig, RosterOptions options, NATSQueue natsQueue,
            LocationProber prober, RosterStore store, RosterStateRepository stateRepository, RosterAlerter alerter)
        {
            _logger = logger;
            _localConfig = localConfig;
            _options = options;
            _natsQueue = natsQueue;
            _prober = prober;
            _store = store;
            _stateRepository = stateRepository;
            _alerter = alerter;
        }

        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            var restored = _stateRepository.Load();
            if (restored is not null)
            {
                _state = restored;
                _restoredFromDisk = true;
                _store.Publish(RosterFromRestoredState());
            }

            // PeriodicTimer plus the explicit await means a slow cycle delays the next tick rather than
            // overlapping with it; the old code slept a fixed 30s *after* the work and drifted.
            using var timer = new PeriodicTimer(TimeSpan.FromSeconds(Math.Max(5, _options.CheckIntervalSeconds)));

            do
            {
                try
                {
                    await RunCycle(stoppingToken);
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
                {
                    return;
                }
                catch (Exception ex)
                {
                    _logger.LogError(ex, "Error running roster cycle");
                }
            } while (await timer.WaitForNextTickAsync(stoppingToken));
        }

        private async Task RunCycle(CancellationToken stoppingToken)
        {
            var configured = _localConfig.Locations ?? new List<Location>();
            var toProbe = configured.Where(location => location.Disabled == false).ToList();

            if (toProbe.Count == 0)
            {
                _logger.LogWarning("No enabled locations configured, nothing to probe");
                return;
            }

            var probes = await _prober.ProbeAll(toProbe, stoppingToken);
            if (stoppingToken.IsCancellationRequested)
                return;

            var suppressAlerts = _restoredFromDisk == false && _completedCycles < ColdStartQuietCycles;

            var evaluator = new RosterEvaluator(_localConfig, _options);
            var result = evaluator.Evaluate(_state, probes, _natsQueue.IsConnected, suppressAlerts);

            _state = result.State;
            _store.Publish(result.Response);

            if (result.BreakOpen == false)
                _stateRepository.Save(_state);

            await _alerter.Emit(result.Transitions, stoppingToken);

            _completedCycles++;

            _logger.LogInformation(
                $"Roster cycle complete: status={result.Response.Status} enabled={result.Response.EnabledCount}/{result.Response.TotalConfigured}" +
                (result.BreakOpen ? " (BROKEN OPEN - serving configured roster, state frozen)" : string.Empty));
        }

        /// <summary>
        /// Serve the last known-good roster immediately on restart instead of an empty list or a
        /// full-config list we already know is wrong.
        /// </summary>
        private Models.Roster.RosterResponse RosterFromRestoredState()
        {
            var response = RosterStore.BuildFromConfig(_localConfig, _options, Models.Roster.RosterStatus.Degraded,
                "Restored from the last persisted snapshot; first probe cycle has not run yet.");

            foreach (var entry in response.Locations)
            {
                if (entry.Disabled || _state.Locations.TryGetValue(entry.Name, out var state) == false)
                    continue;

                entry.Disabled = state.Disabled;
                entry.NetType = state.AdvertisedNetType;
            }

            response.EnabledCount = response.Locations.Count(entry => entry.Disabled == false);
            return response;
        }
    }
}
